"""
AWS Lambda handler for Secret Santa AI Gift Recommendations module.

Derives the Santa's assigned recipient strictly from verified Cognito auth + DynamoDB Assignments,
then generates personalized suggestions using Amazon Bedrock (with preference-aware fallback).
"""

import logging
from typing import Any, Dict

from app.core.database import get_table
from app.core.exceptions import AssignmentNotFoundError, EventNotFoundError, ValidationError
from app.core.http import (
    error_response,
    get_http_method,
    get_query_params,
    get_request_path,
    handle_exception,
    json_response,
    parse_json_body,
)
from app.core.security import resolve_authenticated_user
from app.models.assignment import AssignmentStatus
from app.models.event import EventStatus
from app.schemas.recommendation import GiftRecommendationRequest
from app.services.ai_recommendation import get_recommendation_engine

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Recommendations Lambda handler."""
    try:
        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "OK"})

        users_table = get_table("table_users")
        current_user = resolve_authenticated_user(event, users_table)

        path = get_request_path(event)
        subpath = path[len("/recommendations"):] if path.startswith("/recommendations") else path
        subpath = subpath or "/"

        if subpath == "/my-recommendations" and method == "GET":
            params = get_query_params(event)
            event_id = str(params.get("event_id", "")).strip()
            gender_pref = params.get("gender_category_preference")
            if not event_id:
                raise ValidationError("event_id query parameter is required")
            return _generate_for_user(event_id, current_user, gender_pref)

        if subpath in {"/generate", "/"} and method == "POST":
            body = parse_json_body(event)
            params = get_query_params(event)
            event_id = str(body.get("event_id") or params.get("event_id") or "").strip()
            gender_pref = body.get("gender_category_preference") or params.get("gender_category_preference")
            if not event_id:
                raise ValidationError("event_id is required")
            return _generate_for_user(event_id, current_user, gender_pref)

        return error_response(404, f"Recommendations endpoint {subpath} not found")

    except ValueError as exc:
        return error_response(400, str(exc))
    except Exception as exc:
        return handle_exception(exc)


def _generate_for_user(
    event_id: str,
    current_user: Dict[str, Any],
    gender_category_preference: Any = None,
) -> Dict[str, Any]:
    events_table = get_table("table_events")
    assignments_table = get_table("table_assignments")

    event_item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not event_item:
        raise EventNotFoundError()

    if event_item.get("event_status") not in {
        EventStatus.ASSIGNMENTS_GENERATED.value,
        EventStatus.COMPLETED.value,
    }:
        raise ValidationError("Assignments have not been generated yet for this event")

    asg = assignments_table.get_item(
        Key={"event_id": event_id, "santa_user_id": current_user["user_id"]}
    ).get("Item")
    if not asg or asg.get("assignment_status") == AssignmentStatus.WITHDRAWN.value:
        raise AssignmentNotFoundError("You do not have an assigned recipient in this event")

    recipient_user_id = asg["recipient_user_id"]
    engine = get_recommendation_engine()
    req = GiftRecommendationRequest(
        event_id=event_id,
        gender_category_preference=gender_category_preference,
    )
    resp = engine.generate_recommendations(
        event_id=event_id,
        recipient_user_id=recipient_user_id,
        request=req,
    )

    return json_response(
        200,
        {
            "message": "Gift recommendations generated successfully",
            **resp.model_dump(),
        },
    )
