"""
AWS Lambda handler for Secret Santa Final Reveal module.

Handles:
- Triggering final reveal (POST /reveal/trigger or POST /reveal/{event_id}/trigger) — organizer/admin only
- Viewing reveal results & guess leaderboard (GET /reveal/status or GET /reveal/{event_id})
  Strictly guards assignment data until event is_revealed == True.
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
from app.core.exceptions import EventNotFoundError, RevealNotYetAllowedError, ValidationError
from app.core.http import (
    error_response,
    get_http_method,
    get_query_params,
    get_request_path,
    handle_exception,
    json_response,
    parse_json_body,
)
from app.core.permissions import require_event_organizer_or_group_admin, require_group_membership
from app.core.security import resolve_authenticated_user
from app.models.assignment import AssignmentStatus, AuditLog
from app.models.event import Event, EventStatus
from app.models.notification import NotificationType
from app.services.guess_service import GuessService
from app.services.notification_service import NotificationService

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Final Reveal Lambda handler."""
    try:
        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "OK"})

        users_table = get_table("table_users")
        current_user = resolve_authenticated_user(event, users_table)

        path = get_request_path(event)
        subpath = path[len("/reveal"):] if path.startswith("/reveal") else path
        subpath = subpath or "/"
        params = get_query_params(event)
        parts = [p for p in subpath.split("/") if p]

        if subpath == "/trigger" and method == "POST":
            body = parse_json_body(event)
            event_id = str(body.get("event_id") or params.get("event_id") or "").strip()
            force = bool(body.get("force", False))
            if not event_id:
                raise ValidationError("event_id is required")
            return _handle_trigger_reveal(event_id, current_user, force=force)

        if subpath in {"/", "/status"} and method == "GET":
            event_id = str(params.get("event_id", "")).strip()
            if not event_id:
                raise ValidationError("event_id query parameter is required")
            return _handle_get_reveal(event_id, current_user)

        if len(parts) == 1 and method == "GET":
            return _handle_get_reveal(parts[0], current_user)

        if len(parts) == 2 and parts[1] == "trigger" and method == "POST":
            body = parse_json_body(event)
            return _handle_trigger_reveal(parts[0], current_user, force=bool(body.get("force", False)))

        return error_response(404, f"Reveal endpoint {subpath} not found")

    except ValueError as exc:
        return error_response(400, str(exc))
    except Exception as exc:
        return handle_exception(exc)


def _handle_trigger_reveal(
    event_id: str,
    current_user: Dict[str, Any],
    force: bool = False,
) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    guesses_table = get_table("table_guesses")
    participants_table = get_table("table_event_participants")
    audit_table = get_table("table_audit_logs")

    event_item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not event_item:
        raise EventNotFoundError()

    require_event_organizer_or_group_admin(
        memberships_table, event_item, current_user["user_id"], current_user.get("role", "participant")
    )

    if event_item.get("event_status") not in {
        EventStatus.ASSIGNMENTS_GENERATED.value,
        EventStatus.COMPLETED.value,
    }:
        raise RevealNotYetAllowedError("Assignments must be generated before triggering reveal")

    ev = Event.from_dynamodb(from_dynamodb_compatible(event_item))
    if not force and not ev.is_reveal_ready and ev.reveal_date:
        raise RevealNotYetAllowedError(
            f"Reveal is scheduled for {ev.reveal_date}. Pass force=true as organizer to reveal early."
        )

    now = _utc_iso()
    if not ev.is_revealed:
        events_table.update_item(
            Key={"event_id": event_id},
            UpdateExpression="SET is_revealed = :ir, event_status = :st, updated_at = :now",
            ExpressionAttributeValues={
                ":ir": True,
                ":st": EventStatus.COMPLETED.value,
                ":now": now,
            },
        )

        # Reveal all submitted guesses
        all_guesses = query_all(guesses_table, KeyConditionExpression=Key("event_id").eq(event_id))
        for g in all_guesses:
            guesses_table.update_item(
                Key={"event_id": event_id, "guess_id": g["guess_id"]},
                UpdateExpression="SET is_revealed = :ir, updated_at = :now",
                ExpressionAttributeValues={":ir": True, ":now": now},
            )

        log_id = f"{now}#{uuid.uuid4().hex[:8]}"
        audit = AuditLog(
            log_id=log_id,
            event_id=event_id,
            action="event_revealed",
            actor_user_id=current_user["user_id"],
            details={"force": force},
            created_at=now,
        )
        audit_table.put_item(Item=to_dynamodb_compatible(audit.to_dynamodb()))

        # Notify participants
        notifier = NotificationService()
        parts = query_all(participants_table, KeyConditionExpression=Key("event_id").eq(event_id))
        for p in parts:
            if p.get("status", "active") == "active":
                notifier.send_notification(
                    user_id=p["user_id"],
                    notification_type=NotificationType.REVEAL_COMPLETED.value,
                    title=f"Secret Santa Reveal for {ev.event_name}!",
                    message="All Secret Santa identities and guess results are now revealed!",
                    event_id=event_id,
                    send_email=True,
                )

    return _handle_get_reveal(event_id, current_user)


def _handle_get_reveal(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    assignments_table = get_table("table_assignments")
    users_table = get_table("table_users")

    event_item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not event_item:
        raise EventNotFoundError()

    require_group_membership(memberships_table, event_item["group_id"], current_user["user_id"])
    ev = Event.from_dynamodb(from_dynamodb_compatible(event_item))

    if not ev.is_revealed:
        return json_response(
            200,
            {
                "event_id": event_id,
                "is_revealed": False,
                "is_reveal_ready": ev.is_reveal_ready,
                "reveal_date": ev.reveal_date,
                "message": "Reveal has not occurred yet. Pairings remain strictly confidential.",
            },
        )

    all_assignments = query_all(assignments_table, KeyConditionExpression=Key("event_id").eq(event_id))
    user_cache: Dict[str, str] = {}

    def _name(uid: str) -> str:
        if uid not in user_cache:
            u = users_table.get_item(Key={"user_id": uid}).get("Item") or {}
            user_cache[uid] = u.get("name") or "Unknown"
        return user_cache[uid]

    revealed_pairings: List[Dict[str, Any]] = []
    for a in all_assignments:
        if a.get("assignment_status") == AssignmentStatus.WITHDRAWN.value:
            continue
        revealed_pairings.append({
            "santa_user_id": a["santa_user_id"],
            "santa_name": _name(a["santa_user_id"]),
            "recipient_user_id": a["recipient_user_id"],
            "recipient_name": _name(a["recipient_user_id"]),
        })

    guess_comparison = GuessService().compare_guesses_with_actual(event_id)

    return json_response(
        200,
        {
            "event_id": event_id,
            "event_name": ev.event_name,
            "is_revealed": True,
            "pairings": revealed_pairings,
            "guess_summary": guess_comparison,
        },
    )
