"""
AWS Lambda handler for Secret Santa Authentication & User Profile module.

Supports:
- Phone-based registration & OTP verification via Amazon SNS + DynamoDB OTPChallenges
- Amazon Cognito User Pool integration when COGNITO_USER_POOL_ID is configured
- Signed JWT issuance and refresh for OTP login flows
- Authenticated profile retrieval & update (GET /auth/me, PATCH /auth/me)
"""

from datetime import datetime, timezone
import logging
from typing import Any, Dict, Optional
import uuid

from app.core.config import get_settings
from app.core.database import Key, from_dynamodb_compatible, get_table, to_dynamodb_compatible
from app.core.exceptions import (
    AuthorizationError,
    InvalidOTPError,
    PhoneNumberAlreadyRegisteredError,
    UserNotFoundError,
    ValidationError,
)
from app.core.http import (
    error_response,
    get_http_method,
    get_request_path,
    handle_exception,
    json_response,
    parse_json_body,
)
from app.core.security import (
    SecurityUtils,
    normalize_phone_number,
    otp_manager,
    resolve_authenticated_user,
)
from app.models.user import User, UserRole
from app.schemas.user import UserProfileUpdate

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _send_otp_via_sns(phone_e164: str, otp_code: str) -> bool:
    """Publish OTP SMS via Amazon SNS when configured."""
    settings = get_settings()
    try:
        import boto3
        sns = boto3.client("sns", region_name=settings.aws_region)
        if settings.sns_otp_topic_arn:
            sns.publish(
                TopicArn=settings.sns_otp_topic_arn,
                Message=f"Your Secret Santa OTP is: {otp_code}. Valid for 5 minutes.",
            )
        else:
            sns.publish(
                PhoneNumber=phone_e164,
                Message=f"Your Secret Santa OTP is: {otp_code}. Valid for 5 minutes.",
                MessageAttributes={
                    "AWS.SNS.SMS.SenderID": {
                        "DataType": "String",
                        "StringValue": settings.sns_sender_id or "SecretSanta",
                    },
                    "AWS.SNS.SMS.SMSType": {
                        "DataType": "String",
                        "StringValue": "Transactional",
                    },
                },
            )
        return True
    except Exception as exc:
        logger.warning("SNS publish unavailable/skipped in current environment: %s", exc)
        return False


def _sync_cognito_user(phone_e164: str, name: Optional[str] = None, email: Optional[str] = None) -> Optional[str]:
    """Create or look up user in Amazon Cognito User Pool if configured."""
    settings = get_settings()
    if not settings.cognito_user_pool_id:
        return None
    try:
        import boto3
        cognito = boto3.client("cognito-idp", region_name=settings.cognito_region)
        attrs = [
            {"Name": "phone_number", "Value": phone_e164},
            {"Name": "phone_number_verified", "Value": "true"},
        ]
        if name:
            attrs.append({"Name": "name", "Value": name})
        if email:
            attrs.append({"Name": "email", "Value": email})
        try:
            resp = cognito.admin_create_user(
                UserPoolId=settings.cognito_user_pool_id,
                Username=phone_e164,
                UserAttributes=attrs,
                MessageAction="SUPPRESS",
            )
            user_attrs = resp.get("User", {}).get("Attributes", [])
            for a in user_attrs:
                if a.get("Name") == "sub":
                    return a.get("Value")
        except cognito.exceptions.UsernameExistsException:
            resp = cognito.admin_get_user(
                UserPoolId=settings.cognito_user_pool_id,
                Username=phone_e164,
            )
            for a in resp.get("UserAttributes", []):
                if a.get("Name") == "sub":
                    return a.get("Value")
    except Exception as exc:
        logger.warning("Cognito user sync skipped: %s", exc)
    return None


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Authentication Lambda handler supporting both REST paths and legacy action-body routing."""
    try:
        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "OK"})

        path = get_request_path(event)
        subpath = path[len("/auth"):] if path.startswith("/auth") else path
        subpath = subpath or "/"

        if subpath in {"/me", "/profile"}:
            if method == "GET":
                return _handle_get_profile(event)
            if method in {"PATCH", "PUT"}:
                return _handle_update_profile(event)
            return error_response(405, "Method not allowed")

        if subpath == "/logout" and method == "POST":
            return json_response(200, {"message": "Logged out successfully"})

        if subpath == "/refresh" and method == "POST":
            body = parse_json_body(event)
            return _handle_refresh(body)

        if method != "POST":
            return error_response(405, "Method not allowed")

        body = parse_json_body(event)
        action = subpath.strip("/") if subpath != "/" else str(body.get("action", "")).strip().lower()

        if action == "register":
            return _handle_register(body)
        if action in {"send-otp", "send_otp"}:
            return _handle_send_otp(body)
        if action in {"verify-otp", "verify_otp"}:
            return _handle_verify_otp(body)
        if action == "login":
            return _handle_login(body)

        return error_response(400, f"Unknown auth action: {action}")

    except ValueError as exc:
        return error_response(400, str(exc))
    except Exception as exc:
        return handle_exception(exc)


def _find_user_by_phone(users_table: Any, phone_e164: str) -> Optional[Dict[str, Any]]:
    resp = users_table.query(
        IndexName="PhoneIndex",
        KeyConditionExpression=Key("phone_number").eq(phone_e164),
    )
    items = resp.get("Items", [])
    return items[0] if items else None


def _handle_register(body: Dict[str, Any]) -> Dict[str, Any]:
    phone_raw = str(body.get("phone_number", "")).strip()
    phone_e164 = normalize_phone_number(phone_raw)
    digits = "".join(c for c in phone_e164 if c.isdigit())
    if len(digits) < 10 or len(digits) > 20:
        raise ValidationError("Invalid phone number format")

    users_table = get_table("table_users")
    otp_table = get_table("table_otp_challenges")

    if _find_user_by_phone(users_table, phone_e164):
        raise PhoneNumberAlreadyRegisteredError()

    name = (body.get("name") or "").strip() or f"User_{digits[-4:]}"
    email = (body.get("email") or "").strip().lower() or None
    cognito_sub = _sync_cognito_user(phone_e164, name=name, email=email)
    user_id = f"usr_{uuid.uuid4().hex[:12]}"

    user = User(
        user_id=user_id,
        phone_number=phone_e164,
        cognito_sub=cognito_sub or user_id,
        email=email,
        name=name,
        role=UserRole.PARTICIPANT.value,
        phone_verified=False,
        is_active=True,
        created_at=_utc_iso(),
    )
    users_table.put_item(
        Item=to_dynamodb_compatible(user.to_dynamodb()),
        ConditionExpression="attribute_not_exists(user_id)",
    )

    otp_code, expiry = otp_manager.generate(phone_e164, code_length=6, otp_table=otp_table, purpose="register")
    sns_sent = _send_otp_via_sns(phone_e164, otp_code)

    payload: Dict[str, Any] = {
        "message": "Registration successful. OTP sent to your phone.",
        "user_id": user_id,
        "phone_number": phone_e164,
        "otp_expires_at": expiry,
        "sns_dispatched": sns_sent,
    }
    return json_response(201, payload)


def _handle_send_otp(body: Dict[str, Any]) -> Dict[str, Any]:
    phone_e164 = normalize_phone_number(str(body.get("phone_number", "")).strip())
    digits = "".join(c for c in phone_e164 if c.isdigit())
    if len(digits) < 10:
        raise ValidationError("Invalid phone number")

    users_table = get_table("table_users")
    otp_table = get_table("table_otp_challenges")

    user_item = _find_user_by_phone(users_table, phone_e164)
    if not user_item:
        raise UserNotFoundError("User not found. Please register first.")
    if not user_item.get("is_active", True):
        raise AuthorizationError("User account is disabled")

    otp_code, expiry = otp_manager.generate(phone_e164, code_length=6, otp_table=otp_table, purpose="login")
    sns_sent = _send_otp_via_sns(phone_e164, otp_code)

    return json_response(
        200,
        {
            "message": "OTP sent successfully",
            "phone_number": phone_e164,
            "otp_expires_at": expiry,
            "sns_dispatched": sns_sent,
        },
    )


def _handle_verify_otp(body: Dict[str, Any]) -> Dict[str, Any]:
    phone_e164 = normalize_phone_number(str(body.get("phone_number", "")).strip())
    otp_code = str(body.get("otp", "")).strip()
    if len("".join(c for c in phone_e164 if c.isdigit())) < 10:
        raise ValidationError("Invalid phone number")

    users_table = get_table("table_users")
    otp_table = get_table("table_otp_challenges")

    if not otp_manager.verify(phone_e164, otp_code, otp_table=otp_table):
        raise InvalidOTPError()

    user_item = _find_user_by_phone(users_table, phone_e164)
    if not user_item:
        raise UserNotFoundError("User not found")
    if not user_item.get("is_active", True):
        raise AuthorizationError("User account is disabled")

    now = _utc_iso()
    updated = users_table.update_item(
        Key={"user_id": user_item["user_id"]},
        UpdateExpression="SET phone_verified = :pv, last_login_at = :ll, updated_at = :now",
        ExpressionAttributeValues={":pv": True, ":ll": now, ":now": now},
        ReturnValues="ALL_NEW",
    ).get("Attributes") or {**user_item, "phone_verified": True, "last_login_at": now}

    settings = get_settings()
    tokens = SecurityUtils.generate_tokens(
        user_id=updated["user_id"],
        phone_number=updated["phone_number"],
        cognito_sub=updated.get("cognito_sub", updated["user_id"]),
        role=updated.get("role", "participant"),
        access_token_expire_minutes=settings.access_token_expire_minutes,
    )

    return json_response(
        200,
        {
            **tokens,
            "expires_in": settings.access_token_expire_minutes * 60,
            "user": from_dynamodb_compatible(updated),
        },
    )


def _handle_login(body: Dict[str, Any]) -> Dict[str, Any]:
    """
    If `otp` is supplied, verifies OTP and returns tokens;
    otherwise initiates OTP challenge for the verified phone number.
    """
    if body.get("otp"):
        return _handle_verify_otp(body)
    return _handle_send_otp(body)


def _handle_refresh(body: Dict[str, Any]) -> Dict[str, Any]:
    refresh_token = str(body.get("refresh_token", "")).strip()
    claims = SecurityUtils.decode_token(refresh_token)
    if claims.get("token_use") != "refresh":
        raise ValidationError("Provided token is not a refresh token")

    users_table = get_table("table_users")
    user_item = users_table.get_item(Key={"user_id": claims.get("user_id", "")}).get("Item")
    if not user_item or not user_item.get("is_active", True):
        raise AuthorizationError("User account is unavailable")

    settings = get_settings()
    tokens = SecurityUtils.generate_tokens(
        user_id=user_item["user_id"],
        phone_number=user_item["phone_number"],
        cognito_sub=user_item.get("cognito_sub", user_item["user_id"]),
        role=user_item.get("role", "participant"),
        access_token_expire_minutes=settings.access_token_expire_minutes,
    )
    return json_response(
        200,
        {
            **tokens,
            "expires_in": settings.access_token_expire_minutes * 60,
        },
    )


def _handle_get_profile(event: Dict[str, Any]) -> Dict[str, Any]:
    users_table = get_table("table_users")
    user = resolve_authenticated_user(event, users_table)
    return json_response(200, {"user": from_dynamodb_compatible(user)})


def _handle_update_profile(event: Dict[str, Any]) -> Dict[str, Any]:
    users_table = get_table("table_users")
    user = resolve_authenticated_user(event, users_table)
    body = parse_json_body(event)
    update_model = UserProfileUpdate(**body)

    updates = []
    values: Dict[str, Any] = {":now": _utc_iso()}
    names: Dict[str, str] = {}

    if update_model.name is not None:
        updates.append("#n = :n")
        names["#n"] = "name"
        values[":n"] = update_model.name
    if update_model.email is not None:
        updates.append("email = :e")
        values[":e"] = update_model.email
    if update_model.profile_picture is not None:
        updates.append("profile_picture = :pp")
        values[":pp"] = update_model.profile_picture

    if not updates:
        raise ValidationError("No valid profile fields provided for update")

    updates.append("updated_at = :now")
    update_kwargs: Dict[str, Any] = {
        "Key": {"user_id": user["user_id"]},
        "UpdateExpression": "SET " + ", ".join(updates),
        "ExpressionAttributeValues": values,
        "ReturnValues": "ALL_NEW",
    }
    if names:
        update_kwargs["ExpressionAttributeNames"] = names
    resp = users_table.update_item(**update_kwargs)
    # Remove None ExpressionAttributeNames if empty (real boto3 rejects empty dict)
    updated_user = resp.get("Attributes") or user
    return json_response(200, {"message": "Profile updated", "user": from_dynamodb_compatible(updated_user)})
