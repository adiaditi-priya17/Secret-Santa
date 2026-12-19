"""
Group-related Pydantic schemas.
"""

from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field


class GroupCreate(BaseModel):
    """Request schema for creating a new group."""

    group_name: str = Field(..., min_length=2, max_length=250)
    description: Optional[str] = Field(None, max_length=2000)


class GroupUpdate(BaseModel):
    """Request schema for updating a group."""

    group_name: Optional[str] = Field(None, min_length=2, max_length=250)
    description: Optional[str] = Field(None, max_length=2000)
    is_active: Optional[bool] = None


class GroupResponse(BaseModel):
    """Response schema for group information."""

    model_config = ConfigDict(from_attributes=True)

    group_id: str
    group_name: str
    description: Optional[str] = None
    created_by: str
    created_by_name: Optional[str] = None
    invitation_code: str
    is_active: bool = True
    member_count: int = 0
    created_at: str


class InvitationCode(BaseModel):
    """Response schema for invitation code."""

    group_id: str
    invitation_code: str
    invitation_link: str


class GroupParticipantResponse(BaseModel):
    """Response schema for group participant info."""

    membership_id: str
    user_id: str
    name: Optional[str] = None
    email: Optional[str] = None
    phone_number: Optional[str] = None
    role: str
    participation_status: str = "active"
    joined_at: str


class GroupListResponse(BaseModel):
    """Response schema for list of groups."""

    total: int
    groups: List[GroupResponse]


class GroupMembersResponse(BaseModel):
    """Response schema for group members list."""

    total_members: int
    members: List[GroupParticipantResponse]
