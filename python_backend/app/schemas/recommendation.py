"""
AI Recommendation-related Pydantic schemas.
"""

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class GiftSuggestion(BaseModel):
    """Response schema for a single gift suggestion."""

    gift_name: str
    gift_category: str
    estimated_price: float
    currency: str = "INR"
    why_the_recipient_will_like_it: str
    personalization_ideas: List[str] = Field(default_factory=list)
    budget_friendly: bool = True
    product_links: Optional[List[str]] = None


class GiftRecommendationRequest(BaseModel):
    """Request schema for requesting gift recommendations."""

    event_id: str = Field(..., min_length=1)
    gender_category_preference: Optional[str] = None


class GiftRecommendationResponse(BaseModel):
    """Response schema for AI-generated gift recommendations."""

    event_id: str
    recipient_user_id: str
    recipient_name: Optional[str] = None
    recipient_preferences: Dict[str, Any] = Field(default_factory=dict)
    budget_range: Dict[str, Any] = Field(default_factory=dict)
    gift_category_preference: Optional[str] = None
    source: str = "bedrock"
    suggestions: List[GiftSuggestion]
    recommendation_summary: str
