"""
Chat-related Pydantic schemas.
"""

from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class MessageCreate(BaseModel):
    """Request schema for creating a message."""

    chat_room_id: str = Field(..., min_length=1)
    message_content: str = Field(..., min_length=1, max_length=4000)
    message_type: str = Field("text", max_length=50)
    event_id: Optional[str] = None
    is_anonymous: bool = False


class MessageResponse(BaseModel):
    """Response schema for a message."""

    model_config = ConfigDict(from_attributes=True)

    message_id: str
    chat_room_id: str
    event_id: Optional[str] = None
    sender_user_id: Optional[str] = None  # Masked when is_anonymous=True
    sender_name: str
    message_content: str
    message_type: str
    is_anonymous: bool = False
    is_pinned: bool = False
    is_deleted: bool = False
    created_at: str


class ChatRoomResponse(BaseModel):
    """Response schema for a chat room."""

    chat_room_id: str
    group_id: str
    room_name: str
    room_type: str = "group"
    description: Optional[str] = None
    is_active: bool = True
    created_at: str
