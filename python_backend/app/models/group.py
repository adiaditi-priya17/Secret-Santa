"""
Group domain model for Secret Santa groups.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from app.models.membership import MembershipRole


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class Group:
    """Group model representing a Secret Santa group."""

    group_id: str
    group_name: str
    created_by: str
    invitation_code: str
    description: Optional[str] = None
    is_active: bool = True
    created_at: str = field(default_factory=_utc_iso)
    updated_at: Optional[str] = None

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "group_id": self.group_id,
            "group_name": self.group_name,
            "created_by": self.created_by,
            "invitation_code": self.invitation_code,
            "is_active": self.is_active,
            "created_at": self.created_at,
        }
        if self.description is not None:
            item["description"] = self.description
        if self.updated_at is not None:
            item["updated_at"] = self.updated_at
        return item

    @classmethod
    def from_dynamodb(cls, item: Dict[str, Any]) -> "Group":
        return cls(
            group_id=item["group_id"],
            group_name=item["group_name"],
            created_by=item["created_by"],
            invitation_code=item["invitation_code"],
            description=item.get("description"),
            is_active=bool(item.get("is_active", True)),
            created_at=item.get("created_at", _utc_iso()),
            updated_at=item.get("updated_at"),
        )


__all__ = ["Group", "MembershipRole"]
