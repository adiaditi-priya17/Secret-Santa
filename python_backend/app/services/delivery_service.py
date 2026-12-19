"""
Delivery Service backed by DynamoDB + AWS KMS (with deterministic Fernet fallback).

Critical privacy rules:
- Recipients set and view their own encrypted delivery address.
- Santas NEVER see complete street addresses, phone numbers, PIN codes, or private delivery instructions.
- Santas only see masked delivery readiness (city/state) and gift dispatch status.
"""

import base64
from datetime import datetime, timezone
import hashlib
import logging
from typing import Any, Dict, List, Optional
import uuid

from cryptography.fernet import Fernet

from app.core.config import get_settings
from app.core.database import (
    Key,
    from_dynamodb_compatible,
    get_table,
    query_all,
    to_dynamodb_compatible,
)
from app.core.exceptions import (
    AddressNotFoundError,
    AuthorizationError,
    EventNotFoundError,
    InvalidDeliveryStatusError,
)
from app.models.delivery import DeliveryAddress, DeliveryStatus, Gift

logger = logging.getLogger(__name__)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class DeliveryService:
    """Service for managing encrypted delivery addresses and gift dispatch tracking."""

    def __init__(self, kms_client: Optional[Any] = None) -> None:
        self.settings = get_settings()
        self._kms_client = kms_client
        self._fernet = self._init_fernet()
        self.table_addresses = get_table("table_delivery_addresses")
        self.table_gifts = get_table("table_gifts")
        self.table_events = get_table("table_events")
        self.table_assignments = get_table("table_assignments")

    def _init_fernet(self) -> Fernet:
        raw_secret = (
            self.settings.data_encryption_key
            or self.settings.jwt_secret_key
            or "secret-santa-dev-delivery-key"
        )
        digest = hashlib.sha256(raw_secret.encode("utf-8")).digest()
        fernet_key = base64.urlsafe_b64encode(digest)
        return Fernet(fernet_key)

    def _get_kms_client(self) -> Optional[Any]:
        if self._kms_client is not None:
            return self._kms_client
        if not self.settings.kms_key_id:
            return None
        try:
            import boto3
            self._kms_client = boto3.client("kms", region_name=self.settings.aws_region)
            return self._kms_client
        except Exception as exc:
            logger.warning("KMS client unavailable, using Fernet fallback: %s", exc)
            return None

    def encrypt_value(self, plaintext: Optional[str]) -> Optional[str]:
        if plaintext is None or plaintext == "":
            return None
        kms = self._get_kms_client()
        if kms is not None and self.settings.kms_key_id:
            resp = kms.encrypt(
                KeyId=self.settings.kms_key_id,
                Plaintext=plaintext.encode("utf-8"),
            )
            return "kms:" + base64.b64encode(resp["CiphertextBlob"]).decode("ascii")
        return "fernet:" + self._fernet.encrypt(plaintext.encode("utf-8")).decode("ascii")

    def decrypt_value(self, ciphertext: Optional[str]) -> Optional[str]:
        if ciphertext is None or ciphertext == "":
            return None
        if ciphertext.startswith("kms:"):
            kms = self._get_kms_client()
            if kms is None:
                raise AuthorizationError("KMS decryption unavailable in current environment")
            blob = base64.b64decode(ciphertext[4:])
            resp = kms.decrypt(CiphertextBlob=blob)
            return resp["Plaintext"].decode("utf-8")
        if ciphertext.startswith("fernet:"):
            return self._fernet.decrypt(ciphertext[7:].encode("ascii")).decode("utf-8")
        return self._fernet.decrypt(ciphertext.encode("ascii")).decode("utf-8")

    def set_recipient_address(
        self,
        event_id: str,
        recipient_user_id: str,
        address_data: Dict[str, Any],
    ) -> Dict[str, Any]:
        """Store or update the authenticated recipient's own encrypted delivery address."""
        event_resp = self.table_events.get_item(Key={"event_id": event_id})
        if not event_resp.get("Item"):
            raise EventNotFoundError()

        now = _utc_iso()
        existing = self.table_addresses.get_item(
            Key={"event_id": event_id, "recipient_user_id": recipient_user_id}
        ).get("Item")

        address_id = existing["address_id"] if existing else f"addr_{uuid.uuid4().hex[:12]}"
        created_at = existing["created_at"] if existing else now
        mode = "kms" if (self._get_kms_client() and self.settings.kms_key_id) else "fernet"

        record = DeliveryAddress(
            address_id=address_id,
            event_id=event_id,
            recipient_user_id=recipient_user_id,
            name=address_data.get("recipient_name", ""),
            encrypted_address=self.encrypt_value(address_data.get("address", "")) or "",
            encrypted_phone=self.encrypt_value(address_data.get("phone_number") or address_data.get("phone")),
            city=address_data.get("city", ""),
            state=address_data.get("state"),
            encrypted_pin_code=self.encrypt_value(address_data.get("pin_code")),
            encrypted_delivery_instructions=self.encrypt_value(address_data.get("delivery_instructions")),
            encryption_mode=mode,
            created_at=created_at,
            updated_at=now,
        )
        item = to_dynamodb_compatible(record.to_dynamodb())
        self.table_addresses.put_item(Item=item)
        return from_dynamodb_compatible(item)

    def get_my_decrypted_address(
        self,
        event_id: str,
        requester_user_id: str,
    ) -> Dict[str, Any]:
        """
        Retrieve and decrypt delivery address ONLY for the recipient themselves.
        """
        resp = self.table_addresses.get_item(
            Key={"event_id": event_id, "recipient_user_id": requester_user_id}
        )
        item = resp.get("Item")
        if not item:
            raise AddressNotFoundError()
        if item.get("recipient_user_id") != requester_user_id:
            raise AuthorizationError("Only the gift recipient may decrypt this delivery address")

        return {
            "address_id": item["address_id"],
            "event_id": item["event_id"],
            "recipient_id": item["recipient_user_id"],
            "recipient_name": item.get("name", ""),
            "address": self.decrypt_value(item.get("encrypted_address")) or "",
            "city": item.get("city", ""),
            "state": item.get("state"),
            "pin_code": self.decrypt_value(item.get("encrypted_pin_code")) or "",
            "phone_number": self.decrypt_value(item.get("encrypted_phone")) or "",
            "delivery_instructions": self.decrypt_value(item.get("encrypted_delivery_instructions")) or "",
            "created_at": item.get("created_at"),
            "updated_at": item.get("updated_at"),
        }

    def get_santa_delivery_readiness(
        self,
        event_id: str,
        santa_user_id: str,
    ) -> Dict[str, Any]:
        """
        Return ONLY non-sensitive regional delivery readiness (city/state, NO street/phone/PIN)
        for a Santa's assigned recipient.
        """
        asg_resp = self.table_assignments.get_item(
            Key={"event_id": event_id, "santa_user_id": santa_user_id}
        )
        assignment = asg_resp.get("Item")
        if not assignment:
            raise AuthorizationError("You do not have an active assignment in this event")

        recipient_id = assignment["recipient_user_id"]
        addr = self.table_addresses.get_item(
            Key={"event_id": event_id, "recipient_user_id": recipient_id}
        ).get("Item")

        return {
            "event_id": event_id,
            "recipient_user_id": recipient_id,
            "address_configured": addr is not None,
            "city": addr.get("city") if addr else None,
            "state": addr.get("state") if addr else None,
            "privacy_note": "Full street address and phone number are encrypted and hidden from Santas.",
        }

    def update_delivery_status(
        self,
        gift_id: str,
        actor_user_id: str,
        dispatch_status: str,
        tracking_reference: Optional[str] = None,
        gift_description: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Update gift delivery status.

        - Santa may update dispatch_status to not_dispatched, dispatched, out_for_delivery, delivered.
        - Recipient may confirm delivery ('delivered').
        """
        valid_statuses = [s.value for s in DeliveryStatus]
        if dispatch_status not in valid_statuses:
            raise InvalidDeliveryStatusError(f"Invalid delivery status. Valid: {valid_statuses}")

        gift_resp = self.table_gifts.get_item(Key={"gift_id": gift_id})
        gift = gift_resp.get("Item")
        if not gift:
            raise AddressNotFoundError("Gift record not found")

        is_santa = gift.get("santa_user_id") == actor_user_id
        is_recipient = gift.get("recipient_user_id") == actor_user_id

        if not is_santa and not is_recipient:
            raise AuthorizationError("You are not authorized to update this gift's delivery status")
        if is_recipient and not is_santa and dispatch_status != DeliveryStatus.DELIVERED.value:
            raise AuthorizationError("Recipients may only confirm gift delivery ('delivered')")

        now = _utc_iso()
        update_expr = "SET dispatch_status = :ds, updated_at = :now"
        expr_vals: Dict[str, Any] = {":ds": dispatch_status, ":now": now}

        if tracking_reference is not None:
            update_expr += ", tracking_reference = :tr"
            expr_vals[":tr"] = tracking_reference
        if gift_description is not None and is_santa:
            update_expr += ", gift_description = :gd"
            expr_vals[":gd"] = gift_description
        if dispatch_status == DeliveryStatus.DISPATCHED.value and not gift.get("dispatch_date"):
            update_expr += ", dispatch_date = :dd"
            expr_vals[":dd"] = now
        if dispatch_status == DeliveryStatus.DELIVERED.value:
            update_expr += ", delivered_at = :da"
            expr_vals[":da"] = now
            if is_recipient:
                update_expr += ", delivery_confirmed_by_recipient = :dcb"
                expr_vals[":dcb"] = True

        resp = self.table_gifts.update_item(
            Key={"gift_id": gift_id},
            UpdateExpression=update_expr,
            ExpressionAttributeValues=expr_vals,
            ReturnValues="ALL_NEW",
        )
        return from_dynamodb_compatible(resp.get("Attributes") or {**gift, "dispatch_status": dispatch_status})

    def get_gift_status_for_user(self, event_id: str, user_id: str) -> Dict[str, Any]:
        """Return outgoing (as Santa) and incoming (as Recipient, without Santa identity!) delivery statuses."""
        outgoing = query_all(
            self.table_gifts,
            IndexName="EventGiftsIndex",
            KeyConditionExpression=Key("event_id").eq(event_id) & Key("santa_user_id").eq(user_id),
        )
        incoming = query_all(
            self.table_gifts,
            IndexName="RecipientGiftsIndex",
            KeyConditionExpression=Key("event_id").eq(event_id) & Key("recipient_user_id").eq(user_id),
        )
        event_item = self.table_events.get_item(Key={"event_id": event_id}).get("Item") or {}
        is_revealed = bool(event_item.get("is_revealed", False))

        sanitized_incoming: List[Dict[str, Any]] = []
        for g in incoming:
            entry = {
                "gift_id": g["gift_id"],
                "event_id": g["event_id"],
                "dispatch_status": g.get("dispatch_status"),
                "tracking_reference": g.get("tracking_reference"),
                "dispatch_date": g.get("dispatch_date"),
                "delivered_at": g.get("delivered_at"),
                "delivery_confirmed_by_recipient": bool(g.get("delivery_confirmed_by_recipient", False)),
            }
            if is_revealed:
                entry["santa_user_id"] = g.get("santa_user_id")
            sanitized_incoming.append(entry)

        return {
            "event_id": event_id,
            "outgoing_gifts": [from_dynamodb_compatible(g) for g in outgoing],
            "incoming_gifts": [from_dynamodb_compatible(g) for g in sanitized_incoming],
        }
