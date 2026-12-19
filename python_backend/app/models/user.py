"""
User domain model and roles for DynamoDB persistence.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, Optional


class UserRole(str, Enum):
    """Enumeration of user roles."""

    PARTICIPANT = "participant"
    ADMIN = "admin"
    SUPER_ADMIN = "super_admin"


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class User:
    """User domain model representing registered users."""

    user_id: str
    phone_number: str
    cognito_sub: Optional[str] = None
    email: Optional[str] = None
    name: Optional[str] = None
    profile_picture: Optional[str] = None
    role: str = UserRole.PARTICIPANT.value
    phone_verified: bool = False
    is_active: bool = True
    last_login_at: Optional[str] = None
    created_at: str = field(default_factory=_utc_iso)
    updated_at: Optional[str] = None

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "user_id": self.user_id,
            "phone_number": self.phone_number,
            "role": self.role,
            "phone_verified": self.phone_verified,
            "is_active": self.is_active,
            "created_at": self.created_at,
        }
        if self.cognito_sub:
            item["cognito_sub"] = self.cognito_sub
        if self.email:
            item["email"] = self.email
        if self.name is not None:
            item["name"] = self.name
        if self.profile_picture is not None:
            item["profile_picture"] = self.profile_picture
        if self.last_login_at is not None:
            item["last_login_at"] = self.last_login_at
        if self.updated_at is not None:
            item["updated_at"] = self.updated_at
        return item

    @classmethod
    def from_dynamodb(cls, item: Dict[str, Any]) -> "User":
        return cls(
            user_id=item["user_id"],
            phone_number=item["phone_number"],
            cognito_sub=item.get("cognito_sub"),
            email=item.get("email"),
            name=item.get("name"),
            profile_picture=item.get("profile_picture"),
            role=item.get("role", UserRole.PARTICIPANT.value),
            phone_verified=bool(item.get("phone_verified", False)),
            is_active=bool(item.get("is_active", True)),
            last_login_at=item.get("last_login_at"),
            created_at=item.get("created_at", _utc_iso()),
            updated_at=item.get("updated_at"),
        )
