"""
AWS Lambda handler for Secret Santa Guesses module.

Handles the "Guess Your Secret Santa" game where recipients guess
who sent them their gift. Guesses remain confidential until final reveal.
"""

import logging
from typing import Any, Dict

from app.core.database import get_table
from app.core.exceptions import ValidationError
from app.core.http import (
    error_response,
    get_http_method,
    get_query_params,
    get_request_path,
    handle_exception,
    json_response,
    parse_json_body,
)
from app.core.permissions import require_group_membership
from app.core.security import resolve_authenticated_user
from app.schemas.guess import SantaGuessSubmitRequest
from app.services.guess_service import GuessService

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Guesses Lambda handler."""
    try:
        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "OK"})

        users_table = get_table("table_users")
        current_user = resolve_authenticated_user(event, users_table)

        path = get_request_path(event)
        subpath = path[len("/guesses"):] if path.startswith("/guesses") else path
        subpath = subpath or "/"
        params = get_query_params(event)
        parts = [p for p in subpath.split("/") if p]

        if subpath == "/status" and method == "GET":
            return _handle_status(str(params.get("event_id", "")).strip(), current_user)
        if subpath == "/submit" and method == "POST":
            return _handle_submit(parse_json_body(event), current_user)
        if subpath == "/my-guess" and method == "GET":
            return _handle_my_guess(str(params.get("event_id", "")).strip(), current_user)
        if subpath == "/reveal-comparison" and method == "POST":
            body = parse_json_body(event)
            return _handle_reveal_comparison(str(body.get("event_id") or params.get("event_id") or "").strip(), current_user)

        # Support /{event_id}/status, /{event_id}/submit, /{event_id}/my-guess, /{event_id}/reveal-comparison
        if len(parts) == 2:
            eid, action = parts
            if action == "status" and method == "GET":
                return _handle_status(eid, current_user)
            if action == "submit" and method == "POST":
                body = parse_json_body(event)
                body["event_id"] = eid
                return _handle_submit(body, current_user)
            if action == "my-guess" and method == "GET":
                return _handle_my_guess(eid, current_user)
            if action == "reveal-comparison" and method in {"POST", "GET"}:
                return _handle_reveal_comparison(eid, current_user)

        if len(parts) == 1 and method == "POST":
            return _handle_reveal_comparison(parts[0], current_user)

        return error_response(404, f"Guesses endpoint {subpath} not found")

    except ValueError as exc:
        return error_response(400, str(exc))
    except Exception as exc:
        return handle_exception(exc)


def _handle_status(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    if not event_id:
        raise ValidationError("event_id is required")
    service = GuessService()
    availability = service.check_guess_availability(event_id=event_id, user_id=current_user["user_id"])
    return json_response(
        200,
        {"message": "Guess status retrieved successfully", "availability": availability},
    )


def _handle_submit(body: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    req = SantaGuessSubmitRequest(**body)
    service = GuessService()
    saved = service.submit_guess(
        event_id=req.event_id,
        recipient_user_id=current_user["user_id"],
        guessed_santa_user_id=req.guessed_santa_user_id,
        guess_note=req.guess_note,
    )
    return json_response(
        200,
        {"message": "Guess submitted successfully", "guess": saved},
    )


def _handle_my_guess(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    if not event_id:
        raise ValidationError("event_id is required")
    service = GuessService()
    guesses = service.get_my_guesses(event_id=event_id, recipient_user_id=current_user["user_id"])
    latest = guesses[0] if guesses else None
    return json_response(
        200,
        {
            "message": "Your guesses retrieved successfully",
            "latest_guess": latest,
            "guesses": guesses,
            "total_guesses": len(guesses),
        },
    )


def _handle_reveal_comparison(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    if not event_id:
        raise ValidationError("event_id is required")
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    ev = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if ev:
        require_group_membership(memberships_table, ev["group_id"], current_user["user_id"])
    service = GuessService()
    comparison = service.compare_guesses_with_actual(event_id=event_id)
    return json_response(
        200,
        {"message": "Guess comparison retrieved successfully", **comparison},
    )
