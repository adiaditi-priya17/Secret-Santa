"""
Notification domain model and types.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, Optional


class NotificationType(str, Enum):
    """Enumeration of notification types."""

    EVENT_CREATED = "event_created"
    EVENT_UPDATED = "event_updated"
    EVENT_PARTICIPANT_ADDED = "event_participant_added"
    EVENT_PARTICIPANT_REMOVED = "event_participant_removed"
    EVENT_FINALIZED = "event_finalized"
    ASSIGNMENT_GENERATED = "assignment_generated"
    ASSIGNMENT_CONFIRMED = "assignment_confirmed"
    ASSIGNMENT_REASSIGNED = "assignment_reassigned"
    PARTICIPANT_DROPOUT = "participant_dropout"
    GIFT_RECOMMENDATION_AVAILABLE = "gift_recommendation_available"
    DELIVERY_ADDRESS_REQUESTED = "delivery_address_requested"
    DELIVERY_STATUS_UPDATED = "delivery_status_updated"
    DELIVERY_NOTIFIED = "delivery_notified"
    GUESS_AVAILABLE = "guess_available"
    GUESS_SUBMITTED = "guess_submitted"
    REVEAL_COMPLETED = "reveal_completed"
    MESSAGE_RECEIVED = "message_received"
    ANNOUNCEMENT = "announcement"
    DEADLINE_REMINDER = "deadline_reminder"


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class Notification:
    """Notification stored in Notifications (PK: user_id, SK: created_at_id)."""

    notification_id: str
    user_id: str
    created_at_id: str
    notification_type: str
    title: str
    message: str
    event_id: Optional[str] = None
    metadata: Dict[str, Any] = field(default_factory=dict)
    method: str = "in_app"  # in_app, email, sms
    channel_confirmed: str = "confirmed"
    is_read: bool = False
    read_at: Optional[str] = None
    created_at: str = field(default_factory=_utc_iso)

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "notification_id": self.notification_id,
            "user_id": self.user_id,
            "created_at_id": self.created_at_id,
            "notification_type": self.notification_type,
            "title": self.title,
            "message": self.message,
            "metadata": self.metadata,
            "method": self.method,
            "channel_confirmed": self.channel_confirmed,
            "is_read": self.is_read,
            "created_at": self.created_at,
        }
        if self.event_id is not None:
            item["event_id"] = self.event_id
        if self.read_at is not None:
            item["read_at"] = self.read_at
        return item
