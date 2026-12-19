"""
Preference and wishlist domain models for gift preference tracking.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class PreferenceProfileReconstructed:
    """Reconstructed structured gift preference profile."""

    interests: List[str] = field(default_factory=list)
    hobbies: List[str] = field(default_factory=list)
    favorite_activities: List[str] = field(default_factory=list)
    preferred_categories: List[str] = field(default_factory=list)
    gift_styles: List[str] = field(default_factory=list)
    preferred_experiences: List[str] = field(default_factory=list)
    practical_vs_decorative: str = "none"
    other_gift_preferences: str = ""
    wishlist: List[str] = field(default_factory=list)
    likes: List[str] = field(default_factory=list)
    dislikes: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "interests": list(self.interests),
            "hobbies": list(self.hobbies),
            "favorite_activities": list(self.favorite_activities),
            "preferred_categories": list(self.preferred_categories),
            "gift_styles": list(self.gift_styles),
            "preferred_experiences": list(self.preferred_experiences),
            "practical_vs_decorative": self.practical_vs_decorative,
            "other_gift_preferences": self.other_gift_preferences,
            "wishlist": list(self.wishlist),
            "likes": list(self.likes),
            "dislikes": list(self.dislikes),
        }


@dataclass
class Preference:
    """Preference model stored in Preferences (PK: event_id, SK: user_id)."""

    preference_id: str
    user_id: str
    event_id: str
    answers: Dict[str, Any] = field(default_factory=dict)
    preference_profile: Dict[str, Any] = field(default_factory=dict)
    wishlist: List[str] = field(default_factory=list)
    likes: List[str] = field(default_factory=list)
    dislikes: List[str] = field(default_factory=list)
    gender_category_preference: Optional[str] = None
    is_completed: bool = False
    completed_at: Optional[str] = None
    submitted_at: str = field(default_factory=_utc_iso)
    updated_at: str = field(default_factory=_utc_iso)

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "preference_id": self.preference_id,
            "event_id": self.event_id,
            "user_id": self.user_id,
            "answers": self.answers,
            "preference_profile": self.preference_profile,
            "wishlist": self.wishlist,
            "likes": self.likes,
            "dislikes": self.dislikes,
            "is_completed": self.is_completed,
            "submitted_at": self.submitted_at,
            "updated_at": self.updated_at,
        }
        if self.gender_category_preference is not None:
            item["gender_category_preference"] = self.gender_category_preference
        if self.completed_at is not None:
            item["completed_at"] = self.completed_at
        return item
