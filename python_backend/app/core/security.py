"""
Security utilities for Amazon Cognito JWT validation, OTP handling, and identity resolution.
"""

import base64
import hashlib
import hmac
import json
import secrets
import time
import urllib.request
from typing import Any, Dict, Optional, Tuple

from app.core.config import get_settings
from app.core.exceptions import AuthenticationError, AuthorizationError

# Cache Cognito JWKS per user pool to avoid fetching on every Lambda invocation
_JWKS_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_JWKS_TTL_SECONDS = 3600


def normalize_phone_number(phone_number: str) -> str:
    """
    Normalize a phone number into E.164 format where possible.

    If a 10-digit Indian local number is supplied, prefixes +91.
    """
    if not phone_number:
        return ""
    digits = "".join(c for c in phone_number if c.isdigit())
    if not digits:
        return ""
    if phone_number.strip().startswith("+"):
        return f"+{digits}"
    if len(digits) == 10:
        return f"+91{digits}"
    return f"+{digits}"


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode(data + padding)


def _fetch_cognito_jwks(region: str, user_pool_id: str) -> Dict[str, Any]:
    cache_key = f"{region}:{user_pool_id}"
    now = time.time()
    cached = _JWKS_CACHE.get(cache_key)
    if cached and (now - cached[0]) < _JWKS_TTL_SECONDS:
        return cached[1]

    jwks_url = f"https://cognito-idp.{region}.amazonaws.com/{user_pool_id}/.well-known/jwks.json"
    with urllib.request.urlopen(jwks_url, timeout=5) as resp:
        jwks = json.loads(resp.read().decode("utf-8"))
    _JWKS_CACHE[cache_key] = (now, jwks)
    return jwks


class SecurityUtils:
    """Security utility functions for Cognito/JWT and hashing."""

    @staticmethod
    def hash_otp(phone_number: str, otp_code: str) -> str:
        """Compute a keyed SHA-256 hash for an OTP challenge."""
        settings = get_settings()
        salt = (settings.jwt_secret_key or settings.cognito_user_pool_id or "secret-santa-otp-salt").encode("utf-8")
        msg = f"{phone_number}:{otp_code}".encode("utf-8")
        return hmac.new(salt, msg, hashlib.sha256).hexdigest()

    @staticmethod
    def _effective_hs256_secret(jwt_secret: Optional[str] = None) -> str:
        settings = get_settings()
        secret = jwt_secret or settings.jwt_secret_key
        if not secret:
            if settings.is_production:
                raise AuthenticationError("JWT verification secret is not configured")
            secret = "dev-only-ephemeral-secret-configure-JWT_SECRET_KEY"
        return secret

    @staticmethod
    def create_access_token(
        user_id: str,
        phone_number: str = "",
        cognito_sub: str = "",
        role: str = "participant",
        jwt_secret: Optional[str] = None,
        algorithm: str = "HS256",
        expires_minutes: int = 1440,
    ) -> str:
        """Create a signed JWT access token."""
        now = int(time.time())
        payload = {
            "sub": cognito_sub or user_id,
            "user_id": user_id,
            "phone_number": phone_number,
            "role": role,
            "token_use": "access",
            "iat": now,
            "exp": now + expires_minutes * 60,
        }
        return SecurityUtils._encode_hs256(payload, SecurityUtils._effective_hs256_secret(jwt_secret))

    @staticmethod
    def generate_tokens(
        user_id: str,
        phone_number: str = "",
        cognito_sub: str = "",
        role: str = "participant",
        jwt_secret: Optional[str] = None,
        access_token_expire_minutes: int = 1440,
        refresh_token_expire_days: int = 30,
    ) -> Dict[str, str]:
        """Generate signed access and refresh tokens."""
        secret = SecurityUtils._effective_hs256_secret(jwt_secret)
        now = int(time.time())
        access_token = SecurityUtils.create_access_token(
            user_id=user_id,
            phone_number=phone_number,
            cognito_sub=cognito_sub,
            role=role,
            jwt_secret=secret,
            expires_minutes=access_token_expire_minutes,
        )
        refresh_payload = {
            "sub": cognito_sub or user_id,
            "user_id": user_id,
            "phone_number": phone_number,
            "token_use": "refresh",
            "iat": now,
            "exp": now + refresh_token_expire_days * 24 * 60 * 60,
        }
        refresh_token = SecurityUtils._encode_hs256(refresh_payload, secret)
        return {
            "access_token": access_token,
            "refresh_token": refresh_token,
            "token_type": "bearer",
        }

    @staticmethod
    def _encode_hs256(payload: Dict[str, Any], secret: str) -> str:
        header = {"alg": "HS256", "typ": "JWT"}
        header_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
        payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
        return f"{header_b64}.{payload_b64}.{_b64url_encode(sig)}"

    @staticmethod
    def _decode_hs256(token: str, secret: str) -> Dict[str, Any]:
        parts = token.split(".")
        if len(parts) != 3:
            raise AuthenticationError("Malformed JWT token")
        header_b64, payload_b64, sig_b64 = parts
        header = json.loads(_b64url_decode(header_b64))
        if header.get("alg") != "HS256":
            raise AuthenticationError("Unsupported JWT algorithm")
        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
        actual_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, actual_sig):
            raise AuthenticationError("Invalid token signature")
        payload = json.loads(_b64url_decode(payload_b64))
        exp = payload.get("exp")
        if exp is not None and int(time.time()) > int(exp):
            raise AuthenticationError("Token has expired")
        return payload

    @staticmethod
    def decode_token(token: str, jwt_secret: Optional[str] = None) -> Dict[str, Any]:
        """
        Verify and decode either a Cognito RS256 JWT or a signed HS256 JWT.
        """
        if not token:
            raise AuthenticationError("Missing authentication token")

        parts = token.split(".")
        if len(parts) != 3:
            raise AuthenticationError("Malformed JWT token")

        try:
            header = json.loads(_b64url_decode(parts[0]))
        except Exception as exc:
            raise AuthenticationError("Invalid JWT header") from exc

        alg = header.get("alg", "")
        settings = get_settings()

        if alg == "RS256":
            if not settings.cognito_user_pool_id:
                raise AuthenticationError("Cognito User Pool is not configured for RS256 verification")
            try:
                from jose import jwt as jose_jwt
            except ImportError as exc:
                raise AuthenticationError("RS256 verification requires python-jose") from exc

            jwks = _fetch_cognito_jwks(settings.cognito_region, settings.cognito_user_pool_id)
            kid = header.get("kid")
            key = next((k for k in jwks.get("keys", []) if k.get("kid") == kid), None)
            if not key:
                raise AuthenticationError("Matching Cognito signing key not found")

            issuer = f"https://cognito-idp.{settings.cognito_region}.amazonaws.com/{settings.cognito_user_pool_id}"
            try:
                claims = jose_jwt.decode(
                    token,
                    key,
                    algorithms=["RS256"],
                    issuer=issuer,
                    options={"verify_aud": False},
                )
                # Cognito access tokens carry client_id (not aud); ID tokens carry aud.
                if claims.get("token_use") != "access":
                    raise AuthenticationError("Cognito token must be an access token")
                if settings.cognito_client_id and claims.get("client_id") != settings.cognito_client_id:
                    raise AuthenticationError("Cognito token was issued for a different app client")
                return claims
            except Exception as exc:
                raise AuthenticationError(f"Invalid Cognito token: {exc}") from exc

        if alg == "HS256":
            return SecurityUtils._decode_hs256(token, SecurityUtils._effective_hs256_secret(jwt_secret))

        raise AuthenticationError(f"Unsupported JWT algorithm: {alg}")


class OTPManager:
    """OTP manager backed by DynamoDB (with optional in-memory map for unit tests)."""

    def __init__(self) -> None:
        self._memory_store: Dict[str, Dict[str, Any]] = {}

    def generate(
        self,
        phone_number: str,
        code_length: int = 6,
        ttl_seconds: int = 300,
        otp_table: Any = None,
        purpose: str = "auth",
    ) -> Tuple[str, int]:
        """Generate a cryptographically random OTP and store only its hash."""
        normalized = normalize_phone_number(phone_number)
        code = "".join(str(secrets.randbelow(10)) for _ in range(code_length))
        expiry = int(time.time()) + ttl_seconds
        otp_hash = SecurityUtils.hash_otp(normalized, code)

        record = {
            "phone_number": normalized,
            "otp_hash": otp_hash,
            "expires_at": expiry,
            "attempts": 0,
            "max_attempts": 5,
            "purpose": purpose,
        }

        if otp_table is not None:
            otp_table.put_item(Item=record)
        else:
            self._memory_store[normalized] = record

        return code, expiry

    def verify(
        self,
        phone_number: str,
        entered_code: str,
        otp_table: Any = None,
    ) -> bool:
        """Verify an OTP against DynamoDB or memory store."""
        normalized = normalize_phone_number(phone_number)
        if not normalized or not entered_code:
            return False

        if otp_table is not None:
            resp = otp_table.get_item(Key={"phone_number": normalized})
            stored = resp.get("Item")
        else:
            stored = self._memory_store.get(normalized)

        if not stored:
            return False

        now = int(time.time())
        if now > int(stored.get("expires_at", 0)):
            self.invalidate(normalized, otp_table=otp_table)
            return False

        attempts = int(stored.get("attempts", 0))
        max_attempts = int(stored.get("max_attempts", 5))
        if attempts >= max_attempts:
            self.invalidate(normalized, otp_table=otp_table)
            return False

        candidate_hash = SecurityUtils.hash_otp(normalized, entered_code.strip())
        if hmac.compare_digest(stored.get("otp_hash", ""), candidate_hash):
            self.invalidate(normalized, otp_table=otp_table)
            return True

        # Increment failed attempts
        if otp_table is not None:
            otp_table.update_item(
                Key={"phone_number": normalized},
                UpdateExpression="SET attempts = if_not_exists(attempts, :zero) + :inc",
                ExpressionAttributeValues={":zero": 0, ":inc": 1},
            )
        else:
            stored["attempts"] = attempts + 1
        return False

    def invalidate(self, phone_number: str, otp_table: Any = None) -> None:
        normalized = normalize_phone_number(phone_number)
        if otp_table is not None:
            otp_table.delete_item(Key={"phone_number": normalized})
        else:
            self._memory_store.pop(normalized, None)


otp_manager = OTPManager()


def extract_claims_from_event(event: Dict[str, Any]) -> Dict[str, Any]:
    """
    Extract verified Cognito/JWT claims from an API Gateway v1/v2 event.

    Priority:
    1. API Gateway Cognito / JWT Authorizer claims (`requestContext.authorizer`).
    2. Verified `Authorization: Bearer <token>` header.
    """
    request_context = event.get("requestContext") or {}
    authorizer = request_context.get("authorizer") or {}

    # REST API Cognito Authorizer puts claims directly in authorizer.claims
    claims = authorizer.get("claims")
    if isinstance(claims, dict) and (claims.get("sub") or claims.get("phone_number") or claims.get("user_id")):
        if claims.get("token_use") not in (None, "access"):
            raise AuthenticationError("An access token is required")
        return claims

    # HTTP API v2 JWT Authorizer puts claims in authorizer.jwt.claims
    jwt_block = authorizer.get("jwt")
    if isinstance(jwt_block, dict) and isinstance(jwt_block.get("claims"), dict):
        claims = jwt_block["claims"]
        if claims.get("token_use") not in (None, "access"):
            raise AuthenticationError("An access token is required")
        return claims

    # Fallback: verify Bearer token from Authorization header
    headers = event.get("headers") or {}
    auth_header = ""
    for k, v in headers.items():
        if k.lower() == "authorization":
            auth_header = v or ""
            break

    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        claims = SecurityUtils.decode_token(token)
        if claims.get("token_use") != "access":
            raise AuthenticationError("An access token is required")
        return claims

    raise AuthenticationError("Authentication required. Missing valid Cognito or Bearer token.")


def resolve_authenticated_user(event: Dict[str, Any], users_table: Any) -> Dict[str, Any]:
    """
    Resolve the authenticated user record from DynamoDB using verified token claims.

    Never trusts any user_id from request body or query string.
    """
    from app.core.database import Key

    claims = extract_claims_from_event(event)
    cognito_sub = claims.get("sub", "")
    claim_user_id = claims.get("user_id", "")
    phone_raw = claims.get("phone_number", "")
    phone_norm = normalize_phone_number(phone_raw) if phone_raw else ""

    user_item: Optional[Dict[str, Any]] = None

    # 1. Lookup by explicit user_id if present in verified token
    if claim_user_id:
        resp = users_table.get_item(Key={"user_id": claim_user_id})
        user_item = resp.get("Item")

    # 2. Lookup by Cognito sub via GSI
    if not user_item and cognito_sub:
        resp = users_table.query(
            IndexName="CognitoSubIndex",
            KeyConditionExpression=Key("cognito_sub").eq(cognito_sub),
        )
        items = resp.get("Items", [])
        if items:
            user_item = items[0]

    # 3. Lookup by normalized phone number via GSI
    if not user_item and phone_norm:
        resp = users_table.query(
            IndexName="PhoneIndex",
            KeyConditionExpression=Key("phone_number").eq(phone_norm),
        )
        items = resp.get("Items", [])
        if items:
            user_item = items[0]

    if not user_item:
        raise AuthenticationError("Authenticated user profile not found. Please complete registration.")

    if not user_item.get("is_active", True):
        raise AuthorizationError("User account is disabled")

    return user_item
