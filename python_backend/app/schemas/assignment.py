"""
Assignment-related Pydantic schemas.

Strict privacy: schemas never expose other participants' assignments prior to reveal.
"""

from typing import Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field


class RestrictedPairInput(BaseModel):
    """Inline restricted pairing input."""

    giver_user_id: str
    excluded_recipient_user_id: str
    mutual: bool = False


class AssignmentGenerateRequest(BaseModel):
    """Request schema for generating Secret Santa assignments."""

    event_id: str = Field(..., min_length=1)
    restricted_pairs: List[RestrictedPairInput] = Field(default_factory=list)
    ignore_historical: bool = Field(
        default=False,
        description="Must remain false unless organizer explicitly opts out of historical exclusions",
    )


class AssignmentDropoutRequest(BaseModel):
    """Request schema for handling a late participant dropout."""

    event_id: str = Field(..., min_length=1)
    withdrawn_user_id: Optional[str] = Field(
        None,
        description="User withdrawing (defaults to authenticated caller; organizer may specify a participant)",
    )
    reason: Optional[str] = Field(None, max_length=500)


class UserAssignmentResponse(BaseModel):
    """Response schema for the authenticated user's own Secret Santa assignment."""

    model_config = ConfigDict(from_attributes=True)

    assignment_id: str
    event_id: str
    santa_user_id: str
    recipient_user_id: str
    recipient_name: Optional[str] = None
    recipient_preferences: Optional[Dict] = None
    assigned_at: str
    assignment_status: str


class AssignmentStatusResponse(BaseModel):
    """Response schema for user's assignment status."""

    has_assignment: bool
    event_id: str
    event_status: str
    is_revealed: bool = False


class HistoricalPairResponse(BaseModel):
    """Response schema for historical pairing info (only for completed/past events)."""

    year: int
    previous_event_id: str
    santa_user_id: str
    santa_name: Optional[str] = None
    recipient_user_id: str
    recipient_name: Optional[str] = None


class AssignmentStatusInfo(BaseModel):
    """Response schema containing assignment status summary."""

    status: str
    can_generate: bool
    assignments_generated: bool
