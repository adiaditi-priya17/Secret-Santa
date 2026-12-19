"""
AWS Lambda handler for Secret Santa Delivery module.

Handles encrypted delivery address storage, recipient-only decryption,
non-sensitive Santa delivery readiness, and gift dispatch tracking.
"""

import logging
from typing import Any, Dict

from app.core.database import get_table
from app.core.exceptions import ValidationError
from app.core.http import (
    error_response,
    get_http_method,
    get_query_params,
    get_request_path,
    handle_exception,
    json_response,
    parse_json_body,
)
from app.core.permissions import require_group_membership
from app.core.security import resolve_authenticated_user
from app.models.notification import NotificationType
from app.schemas.delivery import DeliveryAddressCreate, DeliveryStatusUpdate
from app.services.delivery_service import DeliveryService
from app.services.notification_service import NotificationService

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Delivery Lambda handler."""
    try:
        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "OK"})

        users_table = get_table("table_users")
        current_user = resolve_authenticated_user(event, users_table)

        path = get_request_path(event)
        subpath = path[len("/delivery"):] if path.startswith("/delivery") else path
        subpath = subpath or "/"
        params = get_query_params(event)

        # Support both /delivery/address and /delivery/{event_id}/address
        parts = [p for p in subpath.split("/") if p]

        if subpath == "/address":
            if method == "POST":
                body = parse_json_body(event)
                return _handle_set_address(body, current_user)
            if method == "GET":
                event_id = str(params.get("event_id", "")).strip()
                return _handle_get_my_address(event_id, current_user)
            return error_response(405, "Method not allowed")

        if subpath == "/my-address" and method == "GET":
            event_id = str(params.get("event_id", "")).strip()
            return _handle_get_my_address(event_id, current_user)

        if subpath == "/recipient-readiness" and method == "GET":
            event_id = str(params.get("event_id", "")).strip()
            return _handle_recipient_readiness(event_id, current_user)

        if subpath == "/status" and method == "GET":
            event_id = str(params.get("event_id", "")).strip()
            return _handle_delivery_status(event_id, current_user)

        if len(parts) == 2 and parts[0] == "dispatch" and method == "POST":
            return _handle_dispatch(parts[1], parse_json_body(event), current_user)

        if len(parts) == 2 and parts[1] == "address" and method == "POST":
            body = parse_json_body(event)
            body["event_id"] = parts[0]
            return _handle_set_address(body, current_user)

        if len(parts) == 2 and parts[1] == "my-address" and method == "GET":
            return _handle_get_my_address(parts[0], current_user)

        if len(parts) == 2 and parts[1] == "status" and method == "GET":
            return _handle_delivery_status(parts[0], current_user)

        if len(parts) == 2 and parts[1] == "dispatch" and method == "POST":
            body = parse_json_body(event)
            gift_id = str(body.get("gift_id") or f"gift_{parts[0]}_{current_user['user_id']}")
            return _handle_dispatch(gift_id, body, current_user)

        return error_response(404, f"Delivery endpoint {subpath} not found")

    except ValueError as exc:
        return error_response(400, str(exc))
    except Exception as exc:
        return handle_exception(exc)


def _handle_set_address(body: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    # Support nested address_data from legacy client payloads as well as flat payloads
    if isinstance(body.get("address_data"), dict):
        merged = {**body["address_data"], "event_id": body.get("event_id", "")}
    else:
        merged = body

    req = DeliveryAddressCreate(**merged)
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")

    ev = events_table.get_item(Key={"event_id": req.event_id}).get("Item")
    if ev:
        require_group_membership(memberships_table, ev["group_id"], current_user["user_id"])

    service = DeliveryService()
    saved = service.set_recipient_address(
        event_id=req.event_id,
        recipient_user_id=current_user["user_id"],
        address_data=req.model_dump(),
    )

    return json_response(
        200,
        {
            "message": "Delivery address set successfully (encrypted)",
            "address_id": saved["address_id"],
            "event_id": saved["event_id"],
            "recipient_id": saved["recipient_user_id"],
            "recipient_name": saved["name"],
            "address": saved["encrypted_address"],
            "city": saved["city"],
            "state": saved.get("state"),
            "pin_code": saved.get("encrypted_pin_code"),
            "phone_number": saved.get("encrypted_phone"),
            "delivery_instructions": saved.get("encrypted_delivery_instructions"),
            "created_at": saved["created_at"],
            "updated_at": saved.get("updated_at"),
        },
    )


def _handle_get_my_address(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    if not event_id:
        raise ValidationError("event_id is required")
    service = DeliveryService()
    decrypted = service.get_my_decrypted_address(event_id=event_id, requester_user_id=current_user["user_id"])
    return json_response(200, {"message": "Delivery address retrieved", **decrypted})


def _handle_recipient_readiness(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    if not event_id:
        raise ValidationError("event_id is required")
    service = DeliveryService()
    readiness = service.get_santa_delivery_readiness(event_id=event_id, santa_user_id=current_user["user_id"])
    return json_response(200, readiness)


def _handle_delivery_status(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    if not event_id:
        raise ValidationError("event_id is required")
    service = DeliveryService()
    status_data = service.get_gift_status_for_user(event_id=event_id, user_id=current_user["user_id"])
    return json_response(200, {"message": "Delivery status retrieved", **status_data})


def _handle_dispatch(gift_id: str, body: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    # Normalize status field aliases ('status' or 'dispatch_status')
    payload = {
        "dispatch_status": body.get("dispatch_status") or body.get("status") or "dispatched",
        "tracking_reference": body.get("tracking_reference"),
        "gift_description": body.get("gift_description"),
    }
    req = DeliveryStatusUpdate(**payload)

    service = DeliveryService()
    updated = service.update_delivery_status(
        gift_id=gift_id,
        actor_user_id=current_user["user_id"],
        dispatch_status=req.dispatch_status,
        tracking_reference=req.tracking_reference,
        gift_description=req.gift_description,
    )

    # Notify recipient privately without revealing Santa identity
    notifier = NotificationService()
    recipient_id = updated.get("recipient_user_id")
    if recipient_id and recipient_id != current_user["user_id"]:
        notifier.send_notification(
            user_id=recipient_id,
            notification_type=NotificationType.DELIVERY_STATUS_UPDATED.value,
            title="Your Secret Santa gift status updated!",
            message=f"Gift status is now: {updated.get('dispatch_status')}.",
            event_id=updated.get("event_id"),
            send_email=True,
        )

    return json_response(
        200,
        {
            "message": "Gift dispatch status updated successfully",
            "gift": updated,
        },
    )
