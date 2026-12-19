"""
AWS Lambda handler for Secret Santa Events module.

Handles event creation, listing, details, updating, deletion, participant finalization,
event workflow status, and participant pairing restrictions.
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
    AuthorizationError,
    EventAlreadyStartedError,
    EventFinalizedError,
    EventNotFoundError,
    GroupNotFoundError,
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
    require_group_admin,
    require_group_membership,
)
from app.core.security import resolve_authenticated_user
from app.models.event import Event, EventParticipant, EventRestriction, EventStatus
from app.models.notification import NotificationType
from app.schemas.event import EventCreate, EventParticipantUpdate, EventRestrictionCreate, EventUpdate
from app.services.notification_service import NotificationService

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Events Lambda handler."""
    try:
        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "OK"})

        users_table = get_table("table_users")
        current_user = resolve_authenticated_user(event, users_table)

        path = get_request_path(event)
        subpath = path[len("/events"):] if path.startswith("/events") else path
        subpath = subpath or "/"

        if subpath in {"/", "/my-events"}:
            if method == "POST" and subpath == "/":
                return _handle_create_event(event, current_user)
            if method == "GET":
                return _handle_list_events(event, current_user)
            return error_response(405, "Method not allowed")

        if subpath == "/finalize" and method == "POST":
            body = parse_json_body(event)
            event_id = str(body.get("event_id", "")).strip()
            if not event_id:
                raise ValidationError("event_id is required")
            return _handle_finalize_participants(event_id, body, current_user)

        parts = [p for p in subpath.split("/") if p]
        event_id = parts[0]

        if len(parts) == 1:
            if method == "GET":
                return _handle_get_event(event_id, current_user)
            if method == "PATCH":
                return _handle_update_event(event_id, event, current_user)
            if method == "DELETE":
                return _handle_delete_event(event_id, current_user)
            return error_response(405, "Method not allowed")

        action = parts[1]
        if action == "finalize-participants" and method == "POST":
            return _handle_finalize_participants(event_id, parse_json_body(event), current_user)
        if action == "participants" and method == "GET":
            return _handle_get_participants(event_id, current_user)
        if action == "status" and method == "GET":
            return _handle_event_status(event_id, current_user)
        if action == "restrictions":
            if len(parts) == 2:
                if method == "POST":
                    return _handle_add_restriction(event_id, event, current_user)
                if method == "GET":
                    return _handle_list_restrictions(event_id, current_user)
                return error_response(405, "Method not allowed")
            if len(parts) == 3 and method == "DELETE":
                return _handle_delete_restriction(event_id, parts[2], current_user)

        return error_response(404, f"Events endpoint {subpath} not found")

    except ValueError as exc:
        return error_response(400, str(exc))
    except Exception as exc:
        return handle_exception(exc)


def _handle_create_event(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    body = parse_json_body(event)
    req = EventCreate(**body)

    groups_table = get_table("table_groups")
    memberships_table = get_table("table_memberships")
    events_table = get_table("table_events")
    participants_table = get_table("table_event_participants")

    group_item = groups_table.get_item(Key={"group_id": req.group_id}).get("Item")
    if not group_item or not group_item.get("is_active", True):
        raise GroupNotFoundError()

    membership = require_group_admin(memberships_table, req.group_id, current_user["user_id"])

    event_id = f"evt_{uuid.uuid4().hex[:12]}"
    now = _utc_iso()
    ev = Event(
        event_id=event_id,
        group_id=req.group_id,
        event_name=req.event_name,
        description=req.description,
        minimum_budget=req.minimum_budget,
        maximum_budget=req.maximum_budget,
        currency=req.currency,
        start_date=req.start_date,
        end_date=req.end_date,
        participation_deadline=req.participation_deadline,
        gift_delivery_deadline=req.gift_delivery_deadline,
        reveal_date=req.reveal_date,
        event_status=EventStatus.DRAFT.value,
        is_revealed=False,
        max_guesses=req.max_guesses,
        version=1,
        created_by=current_user["user_id"],
        created_at=now,
        updated_at=now,
    )
    events_table.put_item(Item=to_dynamodb_compatible(ev.to_dynamodb()))

    # Automatically add organizer as event participant
    part = EventParticipant(
        event_participant_id=f"ep_{uuid.uuid4().hex[:12]}",
        event_id=event_id,
        user_id=current_user["user_id"],
        group_id=req.group_id,
        group_membership_id=membership["membership_id"],
        status="active",
        joined_at=now,
    )
    participants_table.put_item(Item=to_dynamodb_compatible(part.to_dynamodb()))

    # Notify active group members
    notifier = NotificationService()
    members = query_all(memberships_table, KeyConditionExpression=Key("group_id").eq(req.group_id))
    for m in members:
        if m.get("participation_status") == "active" and m["user_id"] != current_user["user_id"]:
            notifier.send_notification(
                user_id=m["user_id"],
                notification_type=NotificationType.EVENT_CREATED.value,
                title=f"New Secret Santa event: {req.event_name}",
                message=f"Budget: {req.minimum_budget:.0f}-{req.maximum_budget:.0f} {req.currency}. Submit your preferences!",
                event_id=event_id,
            )

    ev_dict = from_dynamodb_compatible(ev.to_dynamodb())
    ev_dict["group_name"] = group_item.get("group_name")
    ev_dict["participant_count"] = 1
    ev_dict["completed_preferences_count"] = 0
    ev_dict["is_reveal_ready"] = ev.is_reveal_ready
    ev_dict["is_assignment_ready"] = ev.assignments_ready
    return json_response(201, {"message": "Event created successfully", "event": ev_dict})


def _handle_list_events(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    params = get_query_params(event)
    filter_group_id = params.get("group_id")
    page = max(1, int(params.get("page", 1)))
    page_size = max(1, min(100, int(params.get("page_size", 20))))

    memberships_table = get_table("table_memberships")
    events_table = get_table("table_events")
    groups_table = get_table("table_groups")
    participants_table = get_table("table_event_participants")

    user_memberships = query_all(
        memberships_table,
        IndexName="UserGroupsIndex",
        KeyConditionExpression=Key("user_id").eq(current_user["user_id"]),
    )
    active_group_ids = [
        m["group_id"] for m in user_memberships if m.get("participation_status") == "active"
    ]
    if filter_group_id:
        if filter_group_id not in active_group_ids:
            raise AuthorizationError("You are not a member of the requested group")
        target_groups = [filter_group_id]
    else:
        target_groups = active_group_ids

    events: List[Dict[str, Any]] = []
    for gid in target_groups:
        group_item = groups_table.get_item(Key={"group_id": gid}).get("Item") or {}
        group_events = query_all(
            events_table,
            IndexName="GroupEventsIndex",
            KeyConditionExpression=Key("group_id").eq(gid),
        )
        for item in group_events:
            if item.get("event_status") == EventStatus.CANCELLED.value:
                continue
            parts = query_all(
                participants_table,
                KeyConditionExpression=Key("event_id").eq(item["event_id"]),
            )
            active_parts = sum(1 for p in parts if p.get("status", "active") == "active")
            ev_obj = Event.from_dynamodb(from_dynamodb_compatible(item))
            ev_dict = from_dynamodb_compatible(item)
            ev_dict["group_name"] = group_item.get("group_name")
            ev_dict["participant_count"] = active_parts
            ev_dict["is_reveal_ready"] = ev_obj.is_reveal_ready
            ev_dict["is_assignment_ready"] = ev_obj.assignments_ready
            events.append(ev_dict)

    events.sort(key=lambda e: e.get("created_at", ""), reverse=True)
    total = len(events)
    start = (page - 1) * page_size
    paged = events[start : start + page_size]

    return json_response(
        200,
        {
            "message": "Events retrieved successfully",
            "total": total,
            "page": page,
            "page_size": page_size,
            "events": paged,
        },
    )


def _handle_get_event(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    groups_table = get_table("table_groups")
    memberships_table = get_table("table_memberships")
    participants_table = get_table("table_event_participants")
    preferences_table = get_table("table_preferences")
    users_table = get_table("table_users")

    item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not item:
        raise EventNotFoundError()

    require_group_membership(memberships_table, item["group_id"], current_user["user_id"])

    group_item = groups_table.get_item(Key={"group_id": item["group_id"]}).get("Item") or {}
    organizer = users_table.get_item(Key={"user_id": item["created_by"]}).get("Item") or {}
    parts = query_all(participants_table, KeyConditionExpression=Key("event_id").eq(event_id))
    active_parts = sum(1 for p in parts if p.get("status", "active") == "active")
    prefs = query_all(preferences_table, KeyConditionExpression=Key("event_id").eq(event_id))
    completed_prefs = sum(1 for p in prefs if p.get("is_completed", False))

    ev_obj = Event.from_dynamodb(from_dynamodb_compatible(item))
    ev_dict = from_dynamodb_compatible(item)
    ev_dict.update({
        "group_name": group_item.get("group_name"),
        "participant_count": active_parts,
        "completed_preferences_count": completed_prefs,
        "is_reveal_ready": ev_obj.is_reveal_ready,
        "is_assignment_ready": ev_obj.assignments_ready,
        "group": {
            "group_id": group_item.get("group_id"),
            "group_name": group_item.get("group_name"),
            "description": group_item.get("description"),
        } if group_item else None,
        "organizer": {
            "user_id": organizer.get("user_id"),
            "name": organizer.get("name"),
        } if organizer else None,
    })
    return json_response(200, {"message": "Event details retrieved successfully", "event": ev_dict})


def _handle_update_event(event_id: str, event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")

    item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not item:
        raise EventNotFoundError()

    require_event_organizer_or_group_admin(
        memberships_table, item, current_user["user_id"], current_user.get("role", "participant")
    )

    req = EventUpdate(**parse_json_body(event))
    update_data = req.model_dump(exclude_unset=True)
    if not update_data:
        raise ValidationError("No valid fields to update")

    new_min = float(update_data.get("minimum_budget", item.get("minimum_budget", 300.0)))
    new_max = float(update_data.get("maximum_budget", item.get("maximum_budget", 10000.0)))
    if new_min > new_max:
        raise ValidationError("minimum_budget cannot exceed maximum_budget")

    updates = []
    expr_vals: Dict[str, Any] = {":now": _utc_iso()}
    expr_names: Dict[str, str] = {}
    for field_name, val in update_data.items():
        updates.append(f"#{field_name} = :{field_name}")
        expr_names[f"#{field_name}"] = field_name
        expr_vals[f":{field_name}"] = to_dynamodb_compatible(val)

    updates.append("updated_at = :now")
    resp = events_table.update_item(
        Key={"event_id": event_id},
        UpdateExpression="SET " + ", ".join(updates),
        ExpressionAttributeNames=expr_names,
        ExpressionAttributeValues=expr_vals,
        ReturnValues="ALL_NEW",
    )
    updated = from_dynamodb_compatible(resp.get("Attributes") or item)
    return json_response(200, {"message": "Event updated successfully", "event": updated})


def _handle_delete_event(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")

    item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not item:
        raise EventNotFoundError()

    require_event_organizer_or_group_admin(
        memberships_table, item, current_user["user_id"], current_user.get("role", "participant")
    )

    events_table.update_item(
        Key={"event_id": event_id},
        UpdateExpression="SET event_status = :st, updated_at = :now",
        ExpressionAttributeValues={":st": EventStatus.CANCELLED.value, ":now": _utc_iso()},
    )
    return json_response(200, {"message": "Event cancelled successfully", "event_id": event_id})


def _handle_finalize_participants(
    event_id: str, body: Dict[str, Any], current_user: Dict[str, Any]
) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    participants_table = get_table("table_event_participants")
    users_table = get_table("table_users")

    item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not item:
        raise EventNotFoundError()

    require_event_organizer_or_group_admin(
        memberships_table, item, current_user["user_id"], current_user.get("role", "participant")
    )

    status = item.get("event_status")
    if status == EventStatus.FINALIZED.value:
        raise EventFinalizedError("Event participants are already finalized")
    if status != EventStatus.DRAFT.value:
        raise EventAlreadyStartedError("Event has already started; cannot finalize participants")

    req = EventParticipantUpdate(**body)
    unique_ids = list(dict.fromkeys(req.participant_ids))
    if len(unique_ids) < 2:
        raise ValidationError("At least 2 unique participants are required")

    group_id = item["group_id"]
    validated_memberships: Dict[str, str] = {}
    for pid in unique_ids:
        mem = memberships_table.get_item(Key={"group_id": group_id, "user_id": pid}).get("Item")
        if not mem or mem.get("participation_status") != "active":
            raise ValidationError(f"User {pid} is not an active member of group {group_id}")
        user_item = users_table.get_item(Key={"user_id": pid}).get("Item")
        if not user_item or not user_item.get("phone_verified", False):
            raise ValidationError(f"User {pid} has not verified their phone number")
        validated_memberships[pid] = mem["membership_id"]

    # Clear existing participants and insert finalized set
    existing_parts = query_all(participants_table, KeyConditionExpression=Key("event_id").eq(event_id))
    for ep in existing_parts:
        participants_table.delete_item(Key={"event_id": event_id, "user_id": ep["user_id"]})

    now = _utc_iso()
    for pid in unique_ids:
        ep_obj = EventParticipant(
            event_participant_id=f"ep_{uuid.uuid4().hex[:12]}",
            event_id=event_id,
            user_id=pid,
            group_id=group_id,
            group_membership_id=validated_memberships[pid],
            status="active",
            joined_at=now,
        )
        participants_table.put_item(Item=to_dynamodb_compatible(ep_obj.to_dynamodb()))

    events_table.update_item(
        Key={"event_id": event_id},
        UpdateExpression="SET event_status = :st, updated_at = :now",
        ExpressionAttributeValues={":st": EventStatus.FINALIZED.value, ":now": now},
    )

    notifier = NotificationService()
    for pid in unique_ids:
        notifier.send_notification(
            user_id=pid,
            notification_type=NotificationType.EVENT_FINALIZED.value,
            title=f"Participants finalized for {item.get('event_name', 'Secret Santa')}",
            message="The participant list is locked. Secret Santa draw can now begin!",
            event_id=event_id,
        )

    return json_response(
        200,
        {
            "message": "Participants finalized successfully",
            "event_id": event_id,
            "participant_count": len(unique_ids),
        },
    )


def _handle_get_participants(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    participants_table = get_table("table_event_participants")
    users_table = get_table("table_users")

    item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not item:
        raise EventNotFoundError()

    require_group_membership(memberships_table, item["group_id"], current_user["user_id"])

    parts = query_all(participants_table, KeyConditionExpression=Key("event_id").eq(event_id))
    result: List[Dict[str, Any]] = []
    for p in parts:
        user_item = users_table.get_item(Key={"user_id": p["user_id"]}).get("Item") or {}
        result.append({
            "event_participant_id": p.get("event_participant_id"),
            "user_id": p["user_id"],
            "name": user_item.get("name"),
            "status": p.get("status", "active"),
            "joined_at": p.get("joined_at"),
            "withdrawn_at": p.get("withdrawn_at"),
        })

    return json_response(200, {"event_id": event_id, "total_participants": len(result), "participants": result})


def _handle_event_status(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    participants_table = get_table("table_event_participants")

    item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not item:
        raise EventNotFoundError()

    require_group_membership(memberships_table, item["group_id"], current_user["user_id"])
    part = participants_table.get_item(Key={"event_id": event_id, "user_id": current_user["user_id"]}).get("Item")
    is_active_participant = bool(part and part.get("status", "active") == "active")

    ev = Event.from_dynamodb(from_dynamodb_compatible(item))
    status = ev.event_status
    assignments_done = status == EventStatus.ASSIGNMENTS_GENERATED.value

    return json_response(
        200,
        {
            "message": "Event status retrieved successfully",
            "status": {
                "event_status": status,
                "is_revealed": ev.is_revealed,
                "can_generate_assignments": is_active_participant and status == EventStatus.FINALIZED.value,
                "can_submit_preferences": is_active_participant and status == EventStatus.DRAFT.value,
                "can_view_recipient": is_active_participant and assignments_done,
                "can_request_recommendations": is_active_participant and assignments_done,
                "can_manage_delivery": is_active_participant and assignments_done,
                "can_submit_guesses": is_active_participant and assignments_done and not ev.is_revealed,
                "can_view_reveal": ev.is_reveal_ready,
            },
        },
    )


def _handle_add_restriction(event_id: str, event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    restrictions_table = get_table("table_event_restrictions")

    item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not item:
        raise EventNotFoundError()

    if item.get("event_status") not in {EventStatus.DRAFT.value, EventStatus.FINALIZED.value}:
        raise EventAlreadyStartedError("Restrictions cannot be added after assignments are generated")

    req = EventRestrictionCreate(**parse_json_body(event))
    if req.giver_user_id == req.excluded_recipient_user_id:
        raise ValidationError("Cannot create a restriction between a user and themselves")

    # Allow organizer/admin to add any restriction, or a participant to restrict their own pairing
    if req.giver_user_id != current_user["user_id"]:
        require_event_organizer_or_group_admin(
            memberships_table, item, current_user["user_id"], current_user.get("role", "participant")
        )
    else:
        require_group_membership(memberships_table, item["group_id"], current_user["user_id"])

    restriction_id = f"{req.giver_user_id}#{req.excluded_recipient_user_id}"
    restriction = EventRestriction(
        restriction_id=restriction_id,
        event_id=event_id,
        giver_user_id=req.giver_user_id,
        excluded_recipient_user_id=req.excluded_recipient_user_id,
        mutual=req.mutual,
        reason=req.reason,
        created_by=current_user["user_id"],
        created_at=_utc_iso(),
    )
    restrictions_table.put_item(Item=to_dynamodb_compatible(restriction.to_dynamodb()))
    return json_response(
        201,
        {"message": "Pairing restriction added", "restriction": restriction.to_dynamodb()},
    )


def _handle_list_restrictions(event_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    restrictions_table = get_table("table_event_restrictions")

    item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not item:
        raise EventNotFoundError()

    require_group_membership(memberships_table, item["group_id"], current_user["user_id"])
    rows = query_all(restrictions_table, KeyConditionExpression=Key("event_id").eq(event_id))
    return json_response(200, {"event_id": event_id, "restrictions": [from_dynamodb_compatible(r) for r in rows]})


def _handle_delete_restriction(event_id: str, restriction_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    events_table = get_table("table_events")
    memberships_table = get_table("table_memberships")
    restrictions_table = get_table("table_event_restrictions")

    item = events_table.get_item(Key={"event_id": event_id}).get("Item")
    if not item:
        raise EventNotFoundError()

    require_event_organizer_or_group_admin(
        memberships_table, item, current_user["user_id"], current_user.get("role", "participant")
    )
    restrictions_table.delete_item(Key={"event_id": event_id, "restriction_id": restriction_id})
    return json_response(200, {"message": "Restriction removed", "restriction_id": restriction_id})
