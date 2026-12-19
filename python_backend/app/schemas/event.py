"""
Event-related Pydantic schemas.
"""

from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator


class EventCreate(BaseModel):
    """Request schema for creating a new event."""

    group_id: str = Field(..., min_length=1)
    event_name: str = Field(..., min_length=2, max_length=250)
    description: Optional[str] = Field(None, max_length=2000)
    minimum_budget: float = Field(300.0, gt=0)
    maximum_budget: float = Field(10000.0, gt=0)
    currency: str = Field("INR", max_length=10)
    start_date: str = Field(...)
    end_date: str = Field(...)
    participation_deadline: str = Field(...)
    gift_delivery_deadline: Optional[str] = None
    reveal_date: Optional[str] = None
    max_guesses: int = Field(5, ge=1, le=20)

    @model_validator(mode="after")
    def check_budgets(self) -> "EventCreate":
        if self.minimum_budget > self.maximum_budget:
            raise ValueError("minimum_budget cannot exceed maximum_budget")
        return self


class EventUpdate(BaseModel):
    """Request schema for updating event settings."""

    event_name: Optional[str] = Field(None, min_length=2, max_length=250)
    description: Optional[str] = Field(None, max_length=2000)
    minimum_budget: Optional[float] = Field(None, gt=0)
    maximum_budget: Optional[float] = Field(None, gt=0)
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    participation_deadline: Optional[str] = None
    gift_delivery_deadline: Optional[str] = None
    reveal_date: Optional[str] = None
    max_guesses: Optional[int] = Field(None, ge=1, le=20)


class EventRestrictionCreate(BaseModel):
    """Request schema for restricting a Santa -> Recipient pairing."""

    giver_user_id: str = Field(..., min_length=1)
    excluded_recipient_user_id: str = Field(..., min_length=1)
    mutual: bool = Field(False, description="If true, neither participant may draw the other")
    reason: Optional[str] = Field(None, max_length=255)


class EventResponse(BaseModel):
    """Response schema for event information."""

    model_config = ConfigDict(from_attributes=True)

    event_id: str
    group_id: str
    group_name: Optional[str] = None
    event_name: str
    description: Optional[str] = None
    minimum_budget: float
    maximum_budget: float
    currency: str = "INR"
    start_date: str
    end_date: str
    participation_deadline: str
    gift_delivery_deadline: Optional[str] = None
    reveal_date: Optional[str] = None
    event_status: str
    is_revealed: bool = False
    is_reveal_ready: bool = False
    is_assignment_ready: bool = False
    max_guesses: int = 5
    participant_count: int = 0
    completed_preferences_count: int = 0
    created_by: str
    created_at: str
    updated_at: Optional[str] = None


class EventParticipantUpdate(BaseModel):
    """Request schema for finalizing event participants."""

    participant_ids: List[str] = Field(..., min_length=2)


class EventParticipantList(BaseModel):
    """Response schema for event participants."""

    total_participants: int
    participants: List[dict]


class EventStatusResponse(BaseModel):
    """Response schema for event-specific status."""

    event_status: str
    is_revealed: bool
    can_generate_assignments: bool
    can_submit_preferences: bool
    can_view_recipient: bool
    can_request_recommendations: bool
    can_manage_delivery: bool
    can_submit_guesses: bool
    can_view_reveal: bool
