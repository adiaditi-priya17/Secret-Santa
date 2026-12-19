"""
Chat domain models for group and anonymous Secret Santa communication.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, Optional


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class ChatRoom:
    """ChatRoom stored in ChatRooms (PK: chat_room_id)."""

    chat_room_id: str
    group_id: str
    room_name: str
    room_type: str = "group"  # "group" or "anonymous_santa"
    event_id: Optional[str] = None
    description: Optional[str] = None
    is_active: bool = True
    created_at: str = field(default_factory=_utc_iso)

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "chat_room_id": self.chat_room_id,
            "group_id": self.group_id,
            "room_name": self.room_name,
            "room_type": self.room_type,
            "is_active": self.is_active,
            "created_at": self.created_at,
        }
        if self.event_id is not None:
            item["event_id"] = self.event_id
        if self.description is not None:
            item["description"] = self.description
        return item


@dataclass
class Message:
    """Message stored in Messages (PK: chat_room_id, SK: created_at_id)."""

    message_id: str
    chat_room_id: str
    created_at_id: str
    sender_user_id: str
    message_content: str
    event_id: Optional[str] = None
    sender_alias: Optional[str] = None
    is_anonymous: bool = False
    message_type: str = "text"
    is_pinned: bool = False
    pinned_at: Optional[str] = None
    is_deleted: bool = False
    deleted_by: Optional[str] = None
    deleted_at: Optional[str] = None
    created_at: str = field(default_factory=_utc_iso)

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "message_id": self.message_id,
            "chat_room_id": self.chat_room_id,
            "created_at_id": self.created_at_id,
            "sender_user_id": self.sender_user_id,
            "message_content": self.message_content,
            "is_anonymous": self.is_anonymous,
            "message_type": self.message_type,
            "is_pinned": self.is_pinned,
            "is_deleted": self.is_deleted,
            "created_at": self.created_at,
        }
        if self.event_id is not None:
            item["event_id"] = self.event_id
        if self.sender_alias is not None:
            item["sender_alias"] = self.sender_alias
        if self.pinned_at is not None:
            item["pinned_at"] = self.pinned_at
        if self.deleted_by is not None:
            item["deleted_by"] = self.deleted_by
        if self.deleted_at is not None:
            item["deleted_at"] = self.deleted_at
        return item
