"""
AWS Lambda handler for Secret Santa Preferences & Wishlists module.

Migrated from app/api/v1/preferences.py to DynamoDB + Cognito auth.
Supports:
- Saving/updating participant preferences, likes, dislikes, and gift wishlists
- Retrieving current user's preferences for an event
- Event preference completion summary & preference analysis validation
- Santa viewing ONLY their own assigned recipient's preferences & wishlist
"""

from datetime import datetime, timezone
import logging
from typing import Any, Dict, List
import uuid

from app.core.database import (
    Key,
    from_dynamodb_compatible,
    get_table,
    query_all,
    to_dynamodb_compatible,
)
from app.core.exceptions import (
    AssignmentNotFoundError,
    EventFinalizedError,
    EventNotFoundError,
    ValidationError,
)
from app.core.http import (
    error_response,
    get_http_method,
    get_query_params,
    get_request_path,
    handle_exception,
    json_response,
    parse_json_body,
)
from app.core.permissions import require_event_participant, require_group_membership
from app.core.security import resolve_authenticated_user
from app.models.event import EventStatus
from app.models.preference import Preference, PreferenceProfileReconstructed
from app.schemas.preference import PreferenceAnswersRequest

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _reconstruct_profile(req: PreferenceAnswersRequest) -> PreferenceProfileReconstructed:
    """Reconstruct structured preference profile from answers, wishlist, likes, dislikes."""
    profile = PreferenceProfileReconstructed(
        interests=list(req.interests),
        hobbies=list(req.hobbies),
        favorite_activities=list(req.favorite_activities),
        preferred_categories=list(req.preferred_categories),
        gift_styles=list(req.gift_styles),
        preferred_experiences=list(req.preferred_experiences),
        practical_vs_decorative=req.practical_vs_decorative or "none",
        other_gift_preferences=req.other_gift_preferences or "",
        wishlist=list(req.wishlist),
        likes=list(req.likes),
        dislikes=list(req.dislikes),
    )

    # Heuristic extraction from Q&A dict (preserved from original FastAPI module)
    for k, v in (req.answers or {}).items():
        text = f"{k} {v}".lower()
        if "book" in text or "read" in text:
            profile.interests.append("Reading")
        if "tech" in text or "gadget" in text:
            profile.interests.append("Technology")
        if "outdoor" in text:
            profile.favorite_activities.append("Outdoor activities")
        if "practical" in text and profile.practical_vs_decorative == "none":
            profile.practical_vs_decorative = "practical"
        if "decorative" in text and profile.practical_vs_decorative == "none":
            profile.practical_vs_decorative = "decorative"

    # Deduplicate lists while preserving order
    for attr in (
        "interests",
        "hobbies",
        "favorite_activities",
        "preferred_categories",
        "gift_styles",
        "preferred_experiences",
        "wishlist",
        "likes",
        "dislikes",
    ):
        vals = getattr(profile, attr)
        cleaned = list(dict.fromkeys(str(x).strip() for x in vals if str(x).strip()))
        setattr(profile, attr, cleaned)

    return profile


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Preferences Lambda handler."""
    try:
        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "OK"})

        users_table = get_table("table_users")
        current_user = resolve_authenticated_user(event, users_table)

        path = get_request_path(event)
        params = get_query_params(event)

        # Support both /events/{event_id}/preferences... and /preferences...
        event_id = params.get("event_id", "")
        subpath = path

        if path.startswith("/events/"):
            parts = [p for p in path.split("/") if p]
            if len(parts) >= 3 and parts[2] in {"preferences", "preference-analysis"}:
                event_id = parts[1]
                subpath = "/" + "/".join(parts[2:])
        elif path.startswith("/preferences"):
            subpath = path[len("/preferences"):] or "/"

        if subpath == "/me":
            if not event_id and method in {"POST", "PUT"}:
                body = parse_json_body(event)
                event_id = str(body.get("event_id", "")).strip()
            if not event_id:
                raise ValidationError("event_id is required")
            if method == "GET":
                return _handle_get_my_preference(event_id, current_user)
            if method in {"POST", "PUT"}:
                return _handle_save_my_preference(event_id, event, current_user)
            return error_response(405, "Method not allowed")

        if subpath == "/preferences/me":
            if not event_id and method in {"POST", "PUT"}:
                body = parse_json_body(event)
                event_id = str(body.get("event_id", "")).strip()
            if not event_id:
                raise ValidationError("event_id is required")
            if method == "GET":
                return _handle_get_my_preference(event_id, current_user)
            if method in {"POST", "PUT"}:
                return _handle_save_my_preference(event_id, event, current_user)
            return error_response(405, "Method not allowed")

        if subpath in {"/preferences", "/summary", "/"}:
            if not event_id:
                raise ValidationError("event_id is required")
            if method == "GET":
                return _handle_event_preference_summary(event_id, current_user)
            return error_response(405, "Method not allowed")

        if subpath in {"/preference-analysis", "/preferences/analysis"}:
            if not event_id:
                body = parse_json_body(event)
                event_id = str(body.get("event_id", "")).strip()
            if not event_id:
                raise ValidationError("event_id is required")
            if method == "POST":
                return _handle_preference_analysis(event_id, current_user)
            return error_response(405, "Method not allowed")

        if subpath in {"/preferences/recipient", "/recipient"}:
            if not event_id:
                raise ValidationError("event_id is required")
            if method == "GET":
                return _handle_get_recipient_preference(event_id, current_user)
            return error_response(405, "Method not allowed")

        return error_response(404, f"Preferences endpoint {path} not found")

    except ValueError as exc:
        return error_response(400, str(exc))
    except Exception as exc:
        return handle_exception(exc)


def _handle_get_my_preference(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    participants_table = get_table("table_event_participants")
    preferences_table = get_table("table_preferences")

    event_item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not event_item:
        raise EventNotFoundError()

    require_event_participant(participants_table, memberships_table, event_item, current_user["user_id"])

    pref = preferences_table.get_item(
        Key={"event_id": event_id, "user_id": current_user["user_id"]}
    ).get("Item")
    if not pref:
        return json_response(
            200,
            {
                "preference_id": None,
                "user_id": current_user["user_id"],
                "event_id": event_id,
                "is_completed": False,
                "completed_at": None,
                "submitted_at": None,
                "gender_category_preference": None,
                "preference_profile": {},
                "wishlist": [],
                "likes": [],
                "dislikes": [],
            },
        )
    return json_response(200, from_dynamodb_compatible(pref))


def _handle_save_my_preference(event_id: str, event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    participants_table = get_table("table_event_participants")
    preferences_table = get_table("table_preferences")

    event_item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not event_item:
        raise EventNotFoundError()

    require_event_participant(participants_table, memberships_table, event_item, current_user["user_id"])

    if event_item.get("event_status") not in {EventStatus.DRAFT.value, EventStatus.FINALIZED.value}:
        raise EventFinalizedError("Preferences can no longer be edited after assignments have been generated")

    body = parse_json_body(event)
    req = PreferenceAnswersRequest(**body)
    profile = _reconstruct_profile(req)

    existing = preferences_table.get_item(
        Key={"event_id": event_id, "user_id": current_user["user_id"]}
    ).get("Item")
    now = _utc_iso()
    pref_id = existing["preference_id"] if existing else f"pref_{uuid.uuid4().hex[:12]}"
    submitted_at = existing["submitted_at"] if existing else now

    pref = Preference(
        preference_id=pref_id,
        user_id=current_user["user_id"],
        event_id=event_id,
        answers=req.answers,
        preference_profile=profile.to_dict(),
        wishlist=profile.wishlist,
        likes=profile.likes,
        dislikes=profile.dislikes,
        gender_category_preference=req.gender_category_preference,
        is_completed=True,
        completed_at=now,
        submitted_at=submitted_at,
        updated_at=now,
    )
    item = to_dynamodb_compatible(pref.to_dynamodb())
    preferences_table.put_item(Item=item)
    return json_response(
        200,
        {"message": "Preferences and wishlist saved successfully", "preference": from_dynamodb_compatible(item)},
    )


def _handle_event_preference_summary(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    participants_table = get_table("table_event_participants")
    preferences_table = get_table("table_preferences")

    event_item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not event_item:
        raise EventNotFoundError()

    require_group_membership(memberships_table, event_item["group_id"], current_user["user_id"])

    parts = query_all(participants_table, KeyConditionExpression=Key("event_id").eq(event_id))
    active_parts = [p for p in parts if p.get("status", "active") == "active"]
    prefs = query_all(preferences_table, KeyConditionExpression=Key("event_id").eq(event_id))
    completed = sum(1 for p in prefs if p.get("is_completed", False))
    total = len(active_parts)
    pct = int((completed / total) * 100) if total > 0 else 0

    return json_response(
        200,
        {
            "event_id": event_id,
            "total_participants": total,
            "completed_preferences": completed,
            "completion_percentage": pct,
            "is_all_completed": total > 0 and completed >= total,
        },
    )


def _handle_preference_analysis(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    summary_resp = _handle_event_preference_summary(event_id, current_user)
    import json
    data = json.loads(summary_resp["body"])
    if data["completed_preferences"] < data["total_participants"]:
        raise ValidationError(
            f"Incomplete - Only {data['completed_preferences']}/{data['total_participants']} participants completed preferences"
        )
    return json_response(
        200,
        {
            "message": "Preference analysis completed successfully",
            "event_id": event_id,
            "total_participants": data["total_participants"],
            "completed_preferences": data["completed_preferences"],
        },
    )


def _handle_get_recipient_preference(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    """Allow an assigned Santa to view ONLY their assigned recipient's preferences & wishlist."""
    events_table = get_table("table_events")
    assignments_table = get_table("table_assignments")
    preferences_table = get_table("table_preferences")
    users_table = get_table("table_users")

    event_item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not event_item:
        raise EventNotFoundError()

    asg = assignments_table.get_item(
        Key={"event_id": event_id, "santa_user_id": current_user["user_id"]}
    ).get("Item")
    if not asg or asg.get("assignment_status") == "withdrawn":
        raise AssignmentNotFoundError("You do not have an active assignment in this event")

    recipient_id = asg["recipient_user_id"]
    recipient_user = users_table.get_item(Key={"user_id": recipient_id}).get("Item") or {}
    pref = preferences_table.get_item(
        Key={"event_id": event_id, "user_id": recipient_id}
    ).get("Item") or {}

    return json_response(
        200,
        {
            "event_id": event_id,
            "recipient_user_id": recipient_id,
            "recipient_name": recipient_user.get("name"),
            "preference_profile": from_dynamodb_compatible(pref.get("preference_profile", {})),
            "wishlist": from_dynamodb_compatible(pref.get("wishlist", [])),
            "likes": from_dynamodb_compatible(pref.get("likes", [])),
            "dislikes": from_dynamodb_compatible(pref.get("dislikes", [])),
        },
    )
