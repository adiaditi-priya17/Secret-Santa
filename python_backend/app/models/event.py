"""
Event, EventParticipant, and EventRestriction domain models.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal
from enum import Enum
from typing import Any, Dict, Optional


class EventStatus(str, Enum):
    """Lifecycle states for a Secret Santa event."""

    DRAFT = "draft"
    ACTIVE = "active"
    FINALIZED = "finalized"
    ASSIGNMENTS_GENERATED = "assignments_generated"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_iso(dt_str: Optional[str]) -> Optional[datetime]:
    if not dt_str:
        return None
    normalized = dt_str.replace("Z", "+00:00")
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


@dataclass
class EventParticipant:
    """EventParticipant model stored in EventParticipants (PK: event_id, SK: user_id)."""

    event_participant_id: str
    event_id: str
    user_id: str
    group_id: str
    group_membership_id: str
    status: str = "active"
    joined_at: str = field(default_factory=_utc_iso)
    withdrawn_at: Optional[str] = None

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "event_participant_id": self.event_participant_id,
            "event_id": self.event_id,
            "user_id": self.user_id,
            "group_id": self.group_id,
            "group_membership_id": self.group_membership_id,
            "status": self.status,
            "joined_at": self.joined_at,
        }
        if self.withdrawn_at is not None:
            item["withdrawn_at"] = self.withdrawn_at
        return item


@dataclass
class EventRestriction:
    """Restricted pairing rule stored in EventRestrictions (PK: event_id, SK: restriction_id)."""

    restriction_id: str
    event_id: str
    giver_user_id: str
    excluded_recipient_user_id: str
    mutual: bool = False
    reason: Optional[str] = None
    created_by: Optional[str] = None
    created_at: str = field(default_factory=_utc_iso)

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "restriction_id": self.restriction_id,
            "event_id": self.event_id,
            "giver_user_id": self.giver_user_id,
            "excluded_recipient_user_id": self.excluded_recipient_user_id,
            "mutual": self.mutual,
            "created_at": self.created_at,
        }
        if self.reason is not None:
            item["reason"] = self.reason
        if self.created_by is not None:
            item["created_by"] = self.created_by
        return item


@dataclass
class Event:
    """Event model stored in Events (PK: event_id)."""

    event_id: str
    group_id: str
    event_name: str
    created_by: str
    start_date: str
    end_date: str
    participation_deadline: str
    description: Optional[str] = None
    minimum_budget: float = 300.0
    maximum_budget: float = 10000.0
    currency: str = "INR"
    gift_delivery_deadline: Optional[str] = None
    reveal_date: Optional[str] = None
    event_status: str = EventStatus.DRAFT.value
    is_revealed: bool = False
    max_guesses: int = 5
    version: int = 1
    created_at: str = field(default_factory=_utc_iso)
    updated_at: str = field(default_factory=_utc_iso)

    @property
    def is_reveal_ready(self) -> bool:
        """Check if reveal should now be allowed."""
        if self.is_revealed:
            return True
        now = datetime.now(timezone.utc)
        reveal_dt = _parse_iso(self.reveal_date)
        end_dt = _parse_iso(self.end_date)
        if reveal_dt is not None:
            return now >= reveal_dt
        if end_dt is not None:
            return now >= end_dt
        return False

    @property
    def assignments_ready(self) -> bool:
        return self.event_status == EventStatus.FINALIZED.value

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "event_id": self.event_id,
            "group_id": self.group_id,
            "event_name": self.event_name,
            "minimum_budget": Decimal(str(self.minimum_budget)),
            "maximum_budget": Decimal(str(self.maximum_budget)),
            "currency": self.currency,
            "start_date": self.start_date,
            "end_date": self.end_date,
            "participation_deadline": self.participation_deadline,
            "event_status": self.event_status,
            "is_revealed": self.is_revealed,
            "max_guesses": int(self.max_guesses),
            "version": int(self.version),
            "created_by": self.created_by,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }
        if self.description is not None:
            item["description"] = self.description
        if self.gift_delivery_deadline is not None:
            item["gift_delivery_deadline"] = self.gift_delivery_deadline
        if self.reveal_date is not None:
            item["reveal_date"] = self.reveal_date
        return item

    @classmethod
    def from_dynamodb(cls, item: Dict[str, Any]) -> "Event":
        return cls(
            event_id=item["event_id"],
            group_id=item["group_id"],
            event_name=item["event_name"],
            created_by=item["created_by"],
            start_date=item["start_date"],
            end_date=item["end_date"],
            participation_deadline=item["participation_deadline"],
            description=item.get("description"),
            minimum_budget=float(item.get("minimum_budget", 300.0)),
            maximum_budget=float(item.get("maximum_budget", 10000.0)),
            currency=item.get("currency", "INR"),
            gift_delivery_deadline=item.get("gift_delivery_deadline"),
            reveal_date=item.get("reveal_date"),
            event_status=item.get("event_status", EventStatus.DRAFT.value),
            is_revealed=bool(item.get("is_revealed", False)),
            max_guesses=int(item.get("max_guesses", 5)),
            version=int(item.get("version", 1)),
            created_at=item.get("created_at", _utc_iso()),
            updated_at=item.get("updated_at", _utc_iso()),
        )
