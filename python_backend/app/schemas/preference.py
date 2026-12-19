"""
Preference and wishlist Pydantic schemas.
"""

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field


class PreferenceAnswersRequest(BaseModel):
    """Request schema for submitting preference answers, likes/dislikes, and wishlist."""

    answers: Dict[str, Any] = Field(default_factory=dict)
    interests: List[str] = Field(default_factory=list)
    hobbies: List[str] = Field(default_factory=list)
    favorite_activities: List[str] = Field(default_factory=list)
    preferred_categories: List[str] = Field(default_factory=list)
    gift_styles: List[str] = Field(default_factory=list)
    preferred_experiences: List[str] = Field(default_factory=list)
    practical_vs_decorative: str = Field(default="none")
    other_gift_preferences: str = Field(default="")
    wishlist: List[str] = Field(default_factory=list)
    likes: List[str] = Field(default_factory=list)
    dislikes: List[str] = Field(default_factory=list)
    gender_category_preference: Optional[str] = None


class PreferenceProfileReconstructed(BaseModel):
    """Reconstructed preference profile structure."""

    interests: List[str] = Field(default_factory=list)
    hobbies: List[str] = Field(default_factory=list)
    favorite_activities: List[str] = Field(default_factory=list)
    preferred_categories: List[str] = Field(default_factory=list)
    gift_styles: List[str] = Field(default_factory=list)
    preferred_experiences: List[str] = Field(default_factory=list)
    practical_vs_decorative: str = "none"
    other_gift_preferences: str = ""
    wishlist: List[str] = Field(default_factory=list)
    likes: List[str] = Field(default_factory=list)
    dislikes: List[str] = Field(default_factory=list)


class PreferenceProfileResponse(BaseModel):
    """Response schema with reconstructed preference profile."""

    preference_profile: PreferenceProfileReconstructed
    gender_category_preference: Optional[str] = None


class PreferenceResponse(BaseModel):
    """Response schema for user's preference status."""

    model_config = ConfigDict(from_attributes=True)

    preference_id: Optional[str] = None
    user_id: str
    event_id: str
    is_completed: bool
    completed_at: Optional[str] = None
    submitted_at: Optional[str] = None
    gender_category_preference: Optional[str] = None
    preference_profile: Dict[str, Any] = Field(default_factory=dict)
    wishlist: List[str] = Field(default_factory=list)
    likes: List[str] = Field(default_factory=list)
    dislikes: List[str] = Field(default_factory=list)


class PreferenceStatusResponse(BaseModel):
    """Response schema for preference completion status."""

    is_completed: bool
    completion_percentage: int
