"""
Delivery and gift management domain models.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal
from enum import Enum
from typing import Any, Dict, Optional


class DeliveryStatus(str, Enum):
    """Enumeration of delivery statuses."""

    NOT_DISPATCHED = "not_dispatched"
    DISPATCHED = "dispatched"
    OUT_FOR_DELIVERY = "out_for_delivery"
    DELIVERED = "delivered"
    RETURNED = "returned"


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class DeliveryAddress:
    """DeliveryAddress stored in DeliveryAddresses (PK: event_id, SK: recipient_user_id)."""

    address_id: str
    event_id: str
    recipient_user_id: str
    name: str
    encrypted_address: str
    encrypted_phone: Optional[str] = None
    city: str = ""
    state: Optional[str] = None
    encrypted_pin_code: Optional[str] = None
    encrypted_delivery_instructions: Optional[str] = None
    encryption_mode: str = "fernet"
    created_at: str = field(default_factory=_utc_iso)
    updated_at: str = field(default_factory=_utc_iso)

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "address_id": self.address_id,
            "event_id": self.event_id,
            "recipient_user_id": self.recipient_user_id,
            "name": self.name,
            "encrypted_address": self.encrypted_address,
            "city": self.city,
            "encryption_mode": self.encryption_mode,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }
        if self.encrypted_phone is not None:
            item["encrypted_phone"] = self.encrypted_phone
        if self.state is not None:
            item["state"] = self.state
        if self.encrypted_pin_code is not None:
            item["encrypted_pin_code"] = self.encrypted_pin_code
        if self.encrypted_delivery_instructions is not None:
            item["encrypted_delivery_instructions"] = self.encrypted_delivery_instructions
        return item


@dataclass
class Gift:
    """Gift model stored in Gifts (PK: gift_id)."""

    gift_id: str
    event_id: str
    santa_user_id: str
    recipient_user_id: str
    gift_description: str = "Secret Santa Gift"
    gift_category: Optional[str] = None
    gift_value: Optional[float] = None
    gift_image_url: Optional[str] = None
    dispatch_status: str = DeliveryStatus.NOT_DISPATCHED.value
    dispatch_date: Optional[str] = None
    delivery_deadline: Optional[str] = None
    tracking_reference: Optional[str] = None
    delivery_confirmed_by_recipient: bool = False
    delivered_at: Optional[str] = None
    created_at: str = field(default_factory=_utc_iso)
    updated_at: str = field(default_factory=_utc_iso)

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "gift_id": self.gift_id,
            "event_id": self.event_id,
            "santa_user_id": self.santa_user_id,
            "recipient_user_id": self.recipient_user_id,
            "gift_description": self.gift_description,
            "dispatch_status": self.dispatch_status,
            "delivery_confirmed_by_recipient": self.delivery_confirmed_by_recipient,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }
        if self.gift_category is not None:
            item["gift_category"] = self.gift_category
        if self.gift_value is not None:
            item["gift_value"] = Decimal(str(self.gift_value))
        if self.gift_image_url is not None:
            item["gift_image_url"] = self.gift_image_url
        if self.dispatch_date is not None:
            item["dispatch_date"] = self.dispatch_date
        if self.delivery_deadline is not None:
            item["delivery_deadline"] = self.delivery_deadline
        if self.tracking_reference is not None:
            item["tracking_reference"] = self.tracking_reference
        if self.delivered_at is not None:
            item["delivered_at"] = self.delivered_at
        return item
