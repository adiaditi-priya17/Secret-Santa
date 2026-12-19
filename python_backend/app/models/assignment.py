"""
Assignment, AssignmentHistory, and AuditLog domain models.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, Optional


class AssignmentStatus(str, Enum):
    """Enumeration of assignment statuses."""

    PENDING = "pending"
    CONFIRMED = "confirmed"
    REASSIGNED = "reassigned"
    WITHDRAWN = "withdrawn"
    SUPERSEDED = "superseded"


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class Assignment:
    """Assignment model stored in Assignments (PK: event_id, SK: santa_user_id)."""

    assignment_id: str
    event_id: str
    santa_user_id: str
    recipient_user_id: str
    assignment_status: str = AssignmentStatus.CONFIRMED.value
    version: int = 1
    assigned_at: str = field(default_factory=_utc_iso)
    confirmed_at: Optional[str] = field(default_factory=_utc_iso)
    superseded_at: Optional[str] = None
    updated_at: str = field(default_factory=_utc_iso)

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "assignment_id": self.assignment_id,
            "event_id": self.event_id,
            "santa_user_id": self.santa_user_id,
            "recipient_user_id": self.recipient_user_id,
            "assignment_status": self.assignment_status,
            "version": int(self.version),
            "assigned_at": self.assigned_at,
            "updated_at": self.updated_at,
        }
        if self.confirmed_at is not None:
            item["confirmed_at"] = self.confirmed_at
        if self.superseded_at is not None:
            item["superseded_at"] = self.superseded_at
        return item


@dataclass
class AssignmentHistory:
    """AssignmentHistory stored in AssignmentHistory (PK: group_id, SK: history_id)."""

    history_id: str
    group_id: str
    santa_user_id: str
    recipient_user_id: str
    previous_event_id: str
    previous_year: int
    recorded_at: str = field(default_factory=_utc_iso)

    def to_dynamodb(self) -> Dict[str, Any]:
        return {
            "history_id": self.history_id,
            "group_id": self.group_id,
            "santa_user_id": self.santa_user_id,
            "recipient_user_id": self.recipient_user_id,
            "previous_event_id": self.previous_event_id,
            "previous_year": int(self.previous_year),
            "recorded_at": self.recorded_at,
        }


@dataclass
class AuditLog:
    """Audit trail record stored in AuditLogs (PK: event_id, SK: log_id)."""

    log_id: str
    event_id: str
    action: str
    actor_user_id: str
    details: Dict[str, Any] = field(default_factory=dict)
    created_at: str = field(default_factory=_utc_iso)

    def to_dynamodb(self) -> Dict[str, Any]:
        return {
            "log_id": self.log_id,
            "event_id": self.event_id,
            "action": self.action,
            "actor_user_id": self.actor_user_id,
            "details": self.details,
            "created_at": self.created_at,
        }
