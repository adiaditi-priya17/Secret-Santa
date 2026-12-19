"""
GroupMembership domain model representing user participation in groups.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, Optional


class MembershipRole(str, Enum):
    """Enumeration of membership roles in a group."""

    PARTICIPANT = "participant"
    ADMIN = "admin"


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class GroupMembership:
    """Group membership model stored in GroupMemberships (PK: group_id, SK: user_id)."""

    membership_id: str
    group_id: str
    user_id: str
    role: str = MembershipRole.PARTICIPANT.value
    participation_status: str = "active"
    joined_at: str = field(default_factory=_utc_iso)
    left_at: Optional[str] = None
    invite_accepted_at: Optional[str] = None

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "membership_id": self.membership_id,
            "group_id": self.group_id,
            "user_id": self.user_id,
            "role": self.role,
            "participation_status": self.participation_status,
            "joined_at": self.joined_at,
        }
        if self.left_at is not None:
            item["left_at"] = self.left_at
        if self.invite_accepted_at is not None:
            item["invite_accepted_at"] = self.invite_accepted_at
        return item

    @classmethod
    def from_dynamodb(cls, item: Dict[str, Any]) -> "GroupMembership":
        return cls(
            membership_id=item["membership_id"],
            group_id=item["group_id"],
            user_id=item["user_id"],
            role=item.get("role", MembershipRole.PARTICIPANT.value),
            participation_status=item.get("participation_status", "active"),
            joined_at=item.get("joined_at", _utc_iso()),
            left_at=item.get("left_at"),
            invite_accepted_at=item.get("invite_accepted_at"),
        )
