"""
AI Gift Recommendation Engine using Amazon Bedrock with preference-aware fallback.

Considers:
- Recipient preferences (interests, hobbies, activities, styles, practical vs decorative)
- Recipient wishlist items
- Recipient likes and dislikes
- Event budget range
"""

import json
import logging
from typing import Any, Dict, List, Optional

from app.core.config import get_settings
from app.core.database import from_dynamodb_compatible, get_table
from app.core.exceptions import EventNotFoundError
from app.schemas.recommendation import (
    GiftRecommendationRequest,
    GiftRecommendationResponse,
    GiftSuggestion,
)

logger = logging.getLogger(__name__)


class GiftRecommendationEngine:
    """Amazon Bedrock gift recommendation engine with deterministic fallback."""

    def __init__(self, bedrock_client: Optional[Any] = None) -> None:
        self.settings = get_settings()
        self._bedrock_client = bedrock_client
        self.table_events = get_table("table_events")
        self.table_preferences = get_table("table_preferences")
        self.table_users = get_table("table_users")

    def _get_bedrock_client(self) -> Optional[Any]:
        if self._bedrock_client is not None:
            return self._bedrock_client
        if self.settings.ai_provider.lower() != "bedrock":
            return None
        try:
            import boto3
            self._bedrock_client = boto3.client(
                "bedrock-runtime",
                region_name=self.settings.bedrock_region,
            )
            return self._bedrock_client
        except Exception as exc:
            logger.warning("Bedrock client unavailable, using fallback: %s", exc)
            return None

    def generate_recommendations(
        self,
        event_id: str,
        recipient_user_id: str,
        request: GiftRecommendationRequest,
    ) -> GiftRecommendationResponse:
        """Generate personalized gift recommendations for the Santa's assigned recipient."""
        event_resp = self.table_events.get_item(Key={"event_id": event_id})
        event_item = event_resp.get("Item")
        if not event_item:
            raise EventNotFoundError()
        event_item = from_dynamodb_compatible(event_item)

        user_resp = self.table_users.get_item(Key={"user_id": recipient_user_id})
        recipient_item = from_dynamodb_compatible(user_resp.get("Item") or {})
        recipient_name = recipient_item.get("name") or "Your Recipient"

        pref_resp = self.table_preferences.get_item(
            Key={"event_id": event_id, "user_id": recipient_user_id}
        )
        pref_item = from_dynamodb_compatible(pref_resp.get("Item") or {})
        preference_profile = dict(pref_item.get("preference_profile") or {})

        # Merge top-level wishlist, likes, dislikes into profile for unified prompt/fallback
        for field_name in ("wishlist", "likes", "dislikes"):
            if pref_item.get(field_name) and not preference_profile.get(field_name):
                preference_profile[field_name] = pref_item[field_name]

        budget_min = float(event_item.get("minimum_budget", 300.0))
        budget_max = float(event_item.get("maximum_budget", 10000.0))
        currency = event_item.get("currency", "INR")
        budget_info = {
            "minimum": budget_min,
            "maximum": budget_max,
            "currency": currency,
        }

        gender_pref = request.gender_category_preference or pref_item.get("gender_category_preference")
        prompt = self._build_prompt(
            recipient_name=recipient_name,
            preference_profile=preference_profile,
            budget_info=budget_info,
            event_name=event_item.get("event_name", "Secret Santa"),
            gender_category_preference=gender_pref,
        )

        source = "fallback"
        suggestions_raw: Optional[List[Dict[str, Any]]] = None

        if self.settings.ai_provider.lower() == "bedrock":
            suggestions_raw = self._invoke_bedrock(prompt, budget_min, budget_max, currency)
            if suggestions_raw:
                source = "bedrock"

        if not suggestions_raw:
            suggestions_raw = self._generate_fallback_recommendations(
                preference_profile=preference_profile,
                budget_info=budget_info,
            )
            source = "fallback"

        suggestions = [GiftSuggestion(**item) for item in suggestions_raw[:5]]
        return GiftRecommendationResponse(
            event_id=event_id,
            recipient_user_id=recipient_user_id,
            recipient_name=recipient_name,
            recipient_preferences=preference_profile,
            budget_range=budget_info,
            gift_category_preference=gender_pref,
            source=source,
            suggestions=suggestions,
            recommendation_summary=self._generate_summary(suggestions_raw[:5], currency),
        )

    def _build_prompt(
        self,
        recipient_name: str,
        preference_profile: Dict[str, Any],
        budget_info: Dict[str, Any],
        event_name: str,
        gender_category_preference: Optional[str] = None,
    ) -> str:
        prompt = (
            f"You are a Secret Santa gift recommendation assistant.\n"
            f"EVENT: {event_name}\n"
            f"RECIPIENT: {recipient_name}\n"
            f"BUDGET: {budget_info['minimum']:.0f} - {budget_info['maximum']:.0f} {budget_info['currency']}\n\n"
        )
        if preference_profile:
            prompt += "RECIPIENT PREFERENCES & WISHLIST:\n"
            for key in (
                "wishlist",
                "likes",
                "dislikes",
                "interests",
                "hobbies",
                "favorite_activities",
                "preferred_categories",
                "gift_styles",
                "preferred_experiences",
                "practical_vs_decorative",
                "other_gift_preferences",
            ):
                val = preference_profile.get(key)
                if val:
                    val_str = ", ".join(str(x) for x in val) if isinstance(val, list) else str(val)
                    prompt += f"- {key}: {val_str}\n"
        if gender_category_preference:
            prompt += f"- optional_category_filter: {gender_category_preference}\n"

        prompt += (
            "\nGenerate exactly 5 unique gift suggestions strictly respecting dislikes and budget. "
            "Output ONLY a valid JSON array of objects with keys: "
            "gift_name, gift_category, estimated_price, currency, why_the_recipient_will_like_it, "
            "personalization_ideas (list of strings), budget_friendly (bool), product_links (list of strings)."
        )
        return prompt

    def _invoke_bedrock(
        self,
        prompt: str,
        budget_min: float,
        budget_max: float,
        currency: str,
    ) -> Optional[List[Dict[str, Any]]]:
        client = self._get_bedrock_client()
        if client is None:
            return None
        try:
            if hasattr(client, "converse"):
                resp = client.converse(
                    modelId=self.settings.bedrock_model_id,
                    messages=[{"role": "user", "content": [{"text": prompt}]}],
                    inferenceConfig={
                        "maxTokens": self.settings.ai_max_tokens,
                        "temperature": self.settings.ai_temperature,
                    },
                )
                content_blocks = resp.get("output", {}).get("message", {}).get("content", [])
                text = "".join(b.get("text", "") for b in content_blocks).strip()
            else:
                body = json.dumps({
                    "anthropic_version": "bedrock-2023-05-31",
                    "max_tokens": self.settings.ai_max_tokens,
                    "temperature": self.settings.ai_temperature,
                    "messages": [{"role": "user", "content": prompt}],
                })
                resp = client.invoke_model(modelId=self.settings.bedrock_model_id, body=body)
                parsed_resp = json.loads(resp["body"].read().decode("utf-8"))
                text = "".join(b.get("text", "") for b in parsed_resp.get("content", [])).strip()

            # Strip markdown code fences if present
            if text.startswith("```"):
                lines = [ln for ln in text.splitlines() if not ln.strip().startswith("```")]
                text = "\n".join(lines).strip()

            parsed = json.loads(text)
            if not isinstance(parsed, list) or not parsed:
                return None

            normalized: List[Dict[str, Any]] = []
            for item in parsed[:5]:
                price = float(item.get("estimated_price", (budget_min + budget_max) / 2))
                price = max(budget_min, min(budget_max, price))
                normalized.append({
                    "gift_name": str(item.get("gift_name", "Thoughtful Gift")),
                    "gift_category": str(item.get("gift_category", "Personalised gifts")),
                    "estimated_price": round(price, 2),
                    "currency": currency,
                    "why_the_recipient_will_like_it": str(
                        item.get("why_the_recipient_will_like_it", "Matches recipient preferences")
                    ),
                    "personalization_ideas": [
                        str(p) for p in (item.get("personalization_ideas") or ["Include a handwritten note"])
                    ],
                    "budget_friendly": budget_min <= price <= budget_max,
                    "product_links": item.get("product_links") or [],
                })
            return normalized
        except Exception as exc:
            logger.warning("Amazon Bedrock invocation failed, using fallback: %s", exc)
            return None

    def _generate_fallback_recommendations(
        self,
        preference_profile: Dict[str, Any],
        budget_info: Dict[str, Any],
    ) -> List[Dict[str, Any]]:
        """
        Deterministic preference-aware fallback generator that incorporates
        wishlist, likes, interests, hobbies, dislikes, and budget bounds.
        """
        minimum = float(budget_info.get("minimum", 300.0))
        maximum = float(budget_info.get("maximum", 1000.0))
        currency = str(budget_info.get("currency", "INR"))
        span = max(0.0, maximum - minimum)

        wishlist = [str(w).strip() for w in preference_profile.get("wishlist", []) if str(w).strip()]
        interests = [
            str(x).strip()
            for x in (
                preference_profile.get("interests", [])
                + preference_profile.get("hobbies", [])
                + preference_profile.get("likes", [])
            )
            if str(x).strip()
        ]
        dislikes_lower = {str(d).strip().lower() for d in preference_profile.get("dislikes", []) if str(d).strip()}

        suggestions: List[Dict[str, Any]] = []

        # 1. Prioritize explicit wishlist items first
        for idx, wish_item in enumerate(wishlist[:2]):
            if any(d in wish_item.lower() for d in dislikes_lower):
                continue
            price = round(minimum + span * (0.4 + 0.2 * idx), 2)
            suggestions.append({
                "gift_name": f"{wish_item} (Wishlist Pick)",
                "gift_category": "Wishlist",
                "estimated_price": price,
                "currency": currency,
                "why_the_recipient_will_like_it": f"Directly requested on their Secret Santa wishlist: '{wish_item}'.",
                "personalization_ideas": [
                    "Wrap in festive paper with a riddle clue",
                    "Include a handwritten holiday card",
                ],
                "budget_friendly": True,
                "product_links": [],
            })

        # 2. Interest / hobby / likes tailored catalog
        interest_catalog = {
            "reading": ("Curated Hardcover Edition & Brass Bookmark", "Books and stationery", 0.45),
            "book": ("Indie Bookstore Gift Box & Reading Light", "Books and stationery", 0.5),
            "tech": ("Braided Cable & Tech Desk Organizer", "Technology", 0.55),
            "gadget": ("Compact Portable Desk Gadget Set", "Technology", 0.65),
            "coffee": ("Single-Origin Pour-Over Coffee Sampler", "Food and snacks", 0.4),
            "tea": ("Artisanal Loose-Leaf Tea & Infuser Mug", "Food and snacks", 0.35),
            "chocolate": ("Handcrafted Gourmet Chocolate Box", "Food and snacks", 0.3),
            "music": ("Retro Vinyl Coasters & Custom Playlist Card", "Hobby-related gifts", 0.35),
            "fitness": ("Insulated Stainless Steel Sports Bottle", "Hobby-related gifts", 0.5),
            "travel": ("Compact RFID Travel Passport & Cable Pouch", "Fashion accessories", 0.6),
            "art": ("Sketchbook & Fineliner Craft Kit", "Handmade gifts", 0.45),
            "gaming": ("Desk Mat & Coaster Set", "Technology", 0.55),
        }

        for interest in interests:
            if len(suggestions) >= 5:
                break
            lowered = interest.lower()
            if any(d in lowered for d in dislikes_lower):
                continue
            matched = False
            for keyword, (title, cat, ratio) in interest_catalog.items():
                if keyword in lowered and not any(d in title.lower() for d in dislikes_lower):
                    if not any(s["gift_name"] == title for s in suggestions):
                        suggestions.append({
                            "gift_name": title,
                            "gift_category": cat,
                            "estimated_price": round(minimum + span * ratio, 2),
                            "currency": currency,
                            "why_the_recipient_will_like_it": f"Tailored to their stated interest in {interest}.",
                            "personalization_ideas": [
                                f"Add a note referencing {interest}",
                                "Choose colors matching their style",
                            ],
                            "budget_friendly": True,
                            "product_links": [],
                        })
                        matched = True
                        break
            if not matched:
                gift_title = f"Curated {interest.title()} Starter Kit"
                if not any(s["gift_name"] == gift_title for s in suggestions):
                    suggestions.append({
                        "gift_name": gift_title,
                        "gift_category": "Hobby-related gifts",
                        "estimated_price": round(minimum + span * 0.5, 2),
                        "currency": currency,
                        "why_the_recipient_will_like_it": f"Specifically aligned with their interest in {interest}.",
                        "personalization_ideas": ["Add a custom tag", "Include a clue about your identity"],
                        "budget_friendly": True,
                        "product_links": [],
                    })

        # 3. Safe general items filtered against dislikes to fill up to 5 suggestions
        defaults = [
            ("Personalized Engraved Keepsake Mug", "Personalised gifts", 0.3),
            ("Cozy Winter Throw & Scented Candle", "Home decoration", 0.6),
            ("Artisanal Hot Chocolate & Cookie Tin", "Food and snacks", 0.35),
            ("Leatherette Dot-Grid Journal & Pen Set", "Books and stationery", 0.45),
            ("Experience Voucher (Cafe or Movie Pass)", "Experiences", 0.75),
        ]
        for title, cat, ratio in defaults:
            if len(suggestions) >= 5:
                break
            if any(d in title.lower() or d in cat.lower() for d in dislikes_lower):
                continue
            if any(s["gift_name"] == title for s in suggestions):
                continue
            suggestions.append({
                "gift_name": title,
                "gift_category": cat,
                "estimated_price": round(minimum + span * ratio, 2),
                "currency": currency,
                "why_the_recipient_will_like_it": "Thoughtful budget-friendly Secret Santa choice avoiding listed dislikes.",
                "personalization_ideas": ["Add recipient initials", "Include a handwritten festive card"],
                "budget_friendly": True,
                "product_links": [],
            })

        return suggestions[:5]

    def _generate_summary(self, suggestions: List[Dict[str, Any]], currency: str) -> str:
        if not suggestions:
            return "No recommendations available."
        prices = [float(s.get("estimated_price", 0)) for s in suggestions]
        lines = [
            f"Here are {len(suggestions)} gift recommendations within budget "
            f"({min(prices):.0f} - {max(prices):.0f} {currency}):"
        ]
        for i, s in enumerate(suggestions, 1):
            lines.append(
                f"{i}. {s['gift_name']} ({s['gift_category']}) - "
                f"{s['estimated_price']:.0f} {currency}: {s['why_the_recipient_will_like_it']}"
            )
        return "\n".join(lines)


_recommendation_engine: Optional[GiftRecommendationEngine] = None


def get_recommendation_engine() -> GiftRecommendationEngine:
    global _recommendation_engine
    if _recommendation_engine is None:
        _recommendation_engine = GiftRecommendationEngine()
    return _recommendation_engine


def reset_recommendation_engine() -> None:
    global _recommendation_engine
    _recommendation_engine = None
