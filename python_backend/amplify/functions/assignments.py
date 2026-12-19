"""
AWS Lambda handler for Secret Santa Assignments module.

Enforces strict assignment privacy:
- POST /assignments/generate NEVER returns the full assignment mapping.
- GET /assignments/me returns ONLY the authenticated user's own recipient.
- POST /assignments/dropout handles late participant withdrawal and minimum-disruption reassignment.
- GET /assignments/status returns user's assignment readiness across events or for a specific event.
- GET /assignments/history returns past completed/revealed events for group members.
"""

import logging
from typing import Any, Dict, List

from app.core.database import Key, from_dynamodb_compatible, get_table, query_all
from app.core.exceptions import (
    AssignmentNotFoundError,
    AuthorizationError,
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
from app.core.permissions import (
    require_event_organizer_or_group_admin,
    require_event_participant,
    require_group_membership,
)
from app.core.security import resolve_authenticated_user
from app.models.assignment import AssignmentStatus
from app.models.event import EventStatus
from app.schemas.assignment import AssignmentDropoutRequest, AssignmentGenerateRequest
from app.services.assignment_engine import AssignmentEngine

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Assignments Lambda handler."""
    try:
        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "OK"})

        users_table = get_table("table_users")
        current_user = resolve_authenticated_user(event, users_table)

        path = get_request_path(event)
        subpath = path[len("/assignments"):] if path.startswith("/assignments") else path
        subpath = subpath or "/"

        if subpath in {"/", "/status"} and method == "GET":
            return _handle_assignment_status(event, current_user)
        if subpath == "/me" and method == "GET":
            return _handle_my_assignment(event, current_user)
        if subpath == "/generate" and method == "POST":
            return _handle_generate_assignments(event, current_user)
        if subpath == "/dropout" and method == "POST":
            return _handle_dropout(event, current_user)
        if subpath == "/history" and method == "GET":
            return _handle_history(event, current_user)
        if subpath == "/audit-logs" and method == "GET":
            return _handle_audit_logs(event, current_user)

        return error_response(404, f"Assignments endpoint {subpath} not found")

    except ValueError as exc:
        return error_response(400, str(exc))
    except Exception as exc:
        return handle_exception(exc)


def _handle_assignment_status(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    params = get_query_params(event)
    event_id = params.get("event_id")

    events_table = get_table("table_events")
    assignments_table = get_table("table_assignments")
    memberships_table = get_table("table_memberships")
    participants_table = get_table("table_event_participants")

    if event_id:
        event_item = events_table.get_item(Key={"event_id": event_id}).get("Item")
        if not event_item:
            raise EventNotFoundError()
        require_group_membership(memberships_table, event_item["group_id"], current_user["user_id"])
        asg = assignments_table.get_item(
            Key={"event_id": event_id, "santa_user_id": current_user["user_id"]}
        ).get("Item")
        has_active = bool(asg and asg.get("assignment_status") != AssignmentStatus.WITHDRAWN.value)
        status = event_item.get("event_status", EventStatus.DRAFT.value)
        return json_response(
            200,
            {
                "event_id": event_id,
                "status": status,
                "can_generate": status == EventStatus.FINALIZED.value,
                "assignments_generated": status in {
                    EventStatus.ASSIGNMENTS_GENERATED.value,
                    EventStatus.COMPLETED.value,
                },
                "has_assignment": has_active,
                "is_revealed": bool(event_item.get("is_revealed", False)),
            },
        )

    # Otherwise list status across user's events
    part_rows = query_all(
        participants_table,
        IndexName="UserEventsIndex",
        KeyConditionExpression=Key("user_id").eq(current_user["user_id"]),
    )
    statuses: List[Dict[str, Any]] = []
    for p in part_rows:
        if p.get("status") == "withdrawn":
            continue
        eid = p["event_id"]
        ev = events_table.get_item(Key={"event_id": eid}).get("Item")
        if not ev:
            continue
        asg = assignments_table.get_item(
            Key={"event_id": eid, "santa_user_id": current_user["user_id"]}
        ).get("Item")
        statuses.append({
            "event_id": eid,
            "event_name": ev.get("event_name"),
            "has_assignment": bool(asg and asg.get("assignment_status") != AssignmentStatus.WITHDRAWN.value),
            "event_status": ev.get("event_status", EventStatus.DRAFT.value),
            "is_revealed": bool(ev.get("is_revealed", False)),
        })

    return json_response(
        200,
        {
            "message": "Assignment status retrieved successfully",
            "assignments": statuses,
            "total_events": len(statuses),
        },
    )


def _handle_my_assignment(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    """
    Retrieve ONLY the authenticated user's own assigned recipient for a specific event.
    """
    params = get_query_params(event)
    event_id = str(params.get("event_id", "")).strip()
    if not event_id:
        raise ValidationError("event_id query parameter is required")

    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    participants_table = get_table("table_event_participants")
    assignments_table = get_table("table_assignments")
    preferences_table = get_table("table_preferences")
    users_table = get_table("table_users")

    event_item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not event_item:
        raise EventNotFoundError()

    require_event_participant(participants_table, memberships_table, event_item, current_user["user_id"])

    if event_item.get("event_status") not in {
        EventStatus.ASSIGNMENTS_GENERATED.value,
        EventStatus.COMPLETED.value,
    }:
        raise AssignmentNotFoundError("Assignments have not been generated yet for this event")

    asg = assignments_table.get_item(
        Key={"event_id": event_id, "santa_user_id": current_user["user_id"]}
    ).get("Item")
    if not asg or asg.get("assignment_status") == AssignmentStatus.WITHDRAWN.value:
        raise AssignmentNotFoundError()

    recipient_id = asg["recipient_user_id"]
    recipient_user = users_table.get_item(Key={"user_id": recipient_id}).get("Item") or {}
    recipient_pref = preferences_table.get_item(
        Key={"event_id": event_id, "user_id": recipient_id}
    ).get("Item") or {}

    return json_response(
        200,
        {
            "message": "Assignment retrieved successfully",
            "assignment": {
                "assignment_id": asg["assignment_id"],
                "event_id": event_id,
                "santa_user_id": current_user["user_id"],
                "recipient_user_id": recipient_id,
                "recipient_name": recipient_user.get("name"),
                "recipient_preferences": from_dynamodb_compatible(
                    recipient_pref.get("preference_profile", {})
                ),
                "recipient_wishlist": from_dynamodb_compatible(recipient_pref.get("wishlist", [])),
                "budget_range": {
                    "minimum": float(event_item.get("minimum_budget", 300.0)),
                    "maximum": float(event_item.get("maximum_budget", 10000.0)),
                    "currency": event_item.get("currency", "INR"),
                },
                "assigned_at": asg.get("assigned_at"),
                "assignment_status": asg.get("assignment_status"),
            },
        },
    )


def _handle_generate_assignments(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    """
    Generate Secret Santa assignments.

    CRITICAL PRIVACY RULE: NEVER returns the mapping of who got whom!
    Even group organizers must NOT receive everyone's assignments in the response.
    """
    body = parse_json_body(event)
    req = AssignmentGenerateRequest(**body)

    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")

    event_item = events_table.get_item(Key={"event_id": req.event_id}).get("Item")
    if not event_item:
        raise EventNotFoundError()

    require_event_organizer_or_group_admin(
        memberships_table, event_item, current_user["user_id"], current_user.get("role", "participant")
    )

    engine = AssignmentEngine()
    result = engine.generate_assignments(
        event_id=req.event_id,
        actor_user_id=current_user["user_id"],
        inline_restrictions=[r.model_dump() for r in req.restricted_pairs],
        ignore_historical=req.ignore_historical,
    )

    return json_response(
        200,
        {
            "message": result.message,
            "event_id": req.event_id,
            "total_assignments": len(result.assignments),
            "audit_log_id": result.audit_log_id,
            "privacy_notice": "Assignments are strictly private. Each participant can view only their own recipient via GET /v1/assignments/me.",
        },
    )


def _handle_dropout(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    """
    Handle a late participant withdrawal and perform minimal-disruption reassignment.
    A participant may withdraw themselves; an organizer/group admin may also withdraw a participant.
    """
    body = parse_json_body(event)
    req = AssignmentDropoutRequest(**body)

    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")

    event_item = events_table.get_item(Key={"event_id": req.event_id}).get("Item")
    if not event_item:
        raise EventNotFoundError()

    target_user_id = req.withdrawn_user_id or current_user["user_id"]
    if target_user_id != current_user["user_id"]:
        require_event_organizer_or_group_admin(
            memberships_table, event_item, current_user["user_id"], current_user.get("role", "participant")
        )
    else:
        require_group_membership(memberships_table, event_item["group_id"], current_user["user_id"])

    engine = AssignmentEngine()
    summary = engine.handle_participant_dropout(
        event_id=req.event_id,
        withdrawn_user_id=target_user_id,
        actor_user_id=current_user["user_id"],
        reason=req.reason or "",
    )
    return json_response(200, summary)


def _handle_history(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    """
    Get historical pairings for a group — strictly ONLY for events that are already revealed/completed
    to prevent leaking active unrevealed assignments!
    """
    params = get_query_params(event)
    group_id = str(params.get("group_id", "")).strip()
    year_filter = params.get("year")
    if not group_id:
        raise ValidationError("group_id query parameter is required")

    memberships_table = get_table("table_memberships")
    events_table = get_table("table_events")
    history_table = get_table("table_assignment_history")
    users_table = get_table("table_users")

    require_group_membership(memberships_table, group_id, current_user["user_id"])

    rows = query_all(history_table, KeyConditionExpression=Key("group_id").eq(group_id))
    revealed_events_cache: Dict[str, bool] = {}
    user_names: Dict[str, str] = {}

    def _is_revealed(eid: str) -> bool:
        if eid not in revealed_events_cache:
            ev = events_table.get_item(Key={"event_id": eid}).get("Item") or {}
            revealed_events_cache[eid] = bool(ev.get("is_revealed", False))
        return revealed_events_cache[eid]

    def _name(uid: str) -> str:
        if uid not in user_names:
            u = users_table.get_item(Key={"user_id": uid}).get("Item") or {}
            user_names[uid] = u.get("name") or "Unknown"
        return user_names[uid]

    filtered: List[Dict[str, Any]] = []
    for row in rows:
        if not _is_revealed(row.get("previous_event_id", "")):
            continue
        if year_filter and str(row.get("previous_year")) != str(year_filter):
            continue
        filtered.append({
            "previous_event_id": row["previous_event_id"],
            "previous_year": int(row["previous_year"]),
            "santa_user_id": row["santa_user_id"],
            "santa_name": _name(row["santa_user_id"]),
            "recipient_user_id": row["recipient_user_id"],
            "recipient_name": _name(row["recipient_user_id"]),
        })

    return json_response(
        200,
        {
            "group_id": group_id,
            "total_pairs": len(filtered),
            "history": filtered,
        },
    )


def _handle_audit_logs(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    """Return privacy-safe audit logs for an event (organizer/admin only)."""
    params = get_query_params(event)
    event_id = str(params.get("event_id", "")).strip()
    if not event_id:
        raise ValidationError("event_id query parameter is required")

    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    audit_table = get_table("table_audit_logs")

    event_item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not event_item:
        raise EventNotFoundError()

    require_event_organizer_or_group_admin(
        memberships_table, event_item, current_user["user_id"], current_user.get("role", "participant")
    )

    logs = query_all(audit_table, KeyConditionExpression=Key("event_id").eq(event_id))
    return json_response(200, {"event_id": event_id, "audit_logs": [from_dynamodb_compatible(l) for l in logs]})
