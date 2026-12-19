"""
AWS Lambda handler for Secret Santa Chat module (Group Chat + Anonymous Santa-Recipient Chat).

Supports:
1. API Gateway WebSocket events ($connect, $disconnect, $default / send_message)
2. HTTP REST endpoints:
   - GET /chat/rooms?group_id=...
   - POST /chat/rooms (create group or anonymous Santa<->Recipient chat room)
   - GET /chat/messages?chat_room_id=...
   - POST /chat/messages (send group or anonymous message)
   - PATCH /chat/messages/{message_id}/pin
   - DELETE /chat/messages/{message_id}
"""

from datetime import datetime, timezone
import hashlib
import json
import logging
import time
from typing import Any, Dict, List, Optional
import uuid

from app.core.database import (
    Key,
    from_dynamodb_compatible,
    get_table,
    query_all,
    to_dynamodb_compatible,
)
from app.core.exceptions import AuthorizationError, EventNotFoundError, ValidationError
from app.core.http import (
    error_response,
    get_http_method,
    get_query_params,
    get_request_path,
    handle_exception,
    json_response,
    parse_json_body,
)
from app.core.permissions import require_group_admin, require_group_membership
from app.core.security import SecurityUtils, resolve_authenticated_user
from app.models.assignment import AssignmentStatus
from app.models.chat import ChatRoom, Message
from app.schemas.chat import MessageCreate

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _anon_room_id(event_id: str, santa_id: str, recipient_id: str) -> str:
    digest = hashlib.sha256(f"{event_id}:{santa_id}:{recipient_id}".encode("utf-8")).hexdigest()[:12]
    return f"anon_{event_id}_{digest}"


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Unified WebSocket + HTTP Chat Lambda handler."""
    try:
        request_context = event.get("requestContext") or {}
        event_type = request_context.get("eventType")
        if event_type == "CONNECT":
            return _handle_ws_connect(event, request_context)
        if event_type == "DISCONNECT":
            return _handle_ws_disconnect(request_context)
        if event_type == "MESSAGE":
            return _handle_ws_message(event, request_context)

        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "OK"})

        users_table = get_table("table_users")
        current_user = resolve_authenticated_user(event, users_table)

        path = get_request_path(event)
        subpath = path[len("/chat"):] if path.startswith("/chat") else path
        subpath = subpath or "/"
        parts = [p for p in subpath.split("/") if p]

        if subpath == "/rooms":
            if method == "GET":
                return _handle_list_rooms(event, current_user)
            if method == "POST":
                return _handle_create_room(event, current_user)
            return error_response(405, "Method not allowed")

        if subpath in {"/", "/messages"}:
            if method == "GET":
                return _handle_list_messages(event, current_user)
            if method == "POST":
                return _handle_send_http_message(event, current_user)
            return error_response(405, "Method not allowed")

        if len(parts) == 3 and parts[0] == "messages" and parts[2] == "pin" and method == "PATCH":
            return _handle_pin_message(parts[1], event, current_user)

        if len(parts) == 2 and parts[0] == "messages" and method == "DELETE":
            return _handle_delete_message(parts[1], event, current_user)

        return error_response(404, f"Chat endpoint {subpath} not found")

    except ValueError as exc:
        return error_response(400, str(exc))
    except Exception as exc:
        return handle_exception(exc)


def _handle_ws_connect(event: Dict[str, Any], request_context: Dict[str, Any]) -> Dict[str, Any]:
    connection_id = request_context.get("connectionId", "")
    params = get_query_params(event)
    chat_room_id = params.get("chat_room_id") or params.get("group_id", "")
    token = params.get("token", "")

    user_id = ""
    if token:
        # WebSocket $connect sends the bearer token as a query parameter because
        # API Gateway's WebSocket handshake does not expose the normal Authorization
        # header consistently. Resolve it through the same verifier/user lookup used
        # by REST routes; never trust an unverified sub as an application user ID.
        current_user = resolve_authenticated_user(
            {"headers": {"Authorization": f"Bearer {token}"}},
            get_table("table_users"),
        )
        user_id = current_user["user_id"]
    elif (request_context.get("authorizer") or {}).get("claims"):
        current_user = resolve_authenticated_user(event, get_table("table_users"))
        user_id = current_user["user_id"]

    if not user_id or not chat_room_id:
        return error_response(401, "Valid token and chat_room_id are required to connect")

    # Verify access to room
    _verify_room_access(chat_room_id, user_id)

    ws_table = get_table("table_websocket_connections")
    ws_table.put_item(
        Item={
            "connection_id": connection_id,
            "chat_room_id": chat_room_id,
            "user_id": user_id,
            "connected_at": _utc_iso(),
            "ttl": int(time.time()) + 86400,
        }
    )
    return json_response(200, {"message": "WebSocket connected", "connection_id": connection_id, "chat_room_id": chat_room_id})


def _handle_ws_disconnect(request_context: Dict[str, Any]) -> Dict[str, Any]:
    connection_id = request_context.get("connectionId", "")
    if connection_id:
        get_table("table_websocket_connections").delete_item(Key={"connection_id": connection_id})
    return json_response(200, {"message": "Disconnected"})


def _handle_ws_message(event: Dict[str, Any], request_context: Dict[str, Any]) -> Dict[str, Any]:
    connection_id = request_context.get("connectionId", "")
    ws_table = get_table("table_websocket_connections")
    conn = ws_table.get_item(Key={"connection_id": connection_id}).get("Item")
    if not conn:
        return error_response(401, "Unknown or expired WebSocket connection")

    body = parse_json_body(event)
    chat_room_id = body.get("chat_room_id") or conn["chat_room_id"]
    content = str(body.get("content") or body.get("message_content") or "").strip()
    if not content:
        raise ValidationError("Message content is required")

    user_item = get_table("table_users").get_item(Key={"user_id": conn["user_id"]}).get("Item")
    if not user_item:
        raise AuthorizationError("Sender user not found")

    saved = _save_message(
        chat_room_id=chat_room_id,
        sender=user_item,
        message_content=content,
        message_type=body.get("message_type", "text"),
        event_id=body.get("event_id"),
        is_anonymous=bool(body.get("is_anonymous", False)),
    )
    _broadcast_ws(chat_room_id, saved, request_context, exclude_connection=connection_id)
    return json_response(200, {"message": "Message sent", "data": saved})


def _broadcast_ws(
    chat_room_id: str,
    message_payload: Dict[str, Any],
    request_context: Dict[str, Any],
    exclude_connection: str = "",
) -> None:
    domain = request_context.get("domainName")
    stage = request_context.get("stage")
    if not domain or not stage:
        return
    try:
        import boto3
        apigw = boto3.client("apigatewaymanagementapi", endpoint_url=f"https://{domain}/{stage}")
        ws_table = get_table("table_websocket_connections")
        conns = query_all(
            ws_table,
            IndexName="RoomConnectionsIndex",
            KeyConditionExpression=Key("chat_room_id").eq(chat_room_id),
        )
        encoded = json.dumps({"type": "chat_message", "data": message_payload}).encode("utf-8")
        for c in conns:
            cid = c["connection_id"]
            if cid == exclude_connection:
                continue
            try:
                apigw.post_to_connection(ConnectionId=cid, Data=encoded)
            except Exception:
                ws_table.delete_item(Key={"connection_id": cid})
    except Exception as exc:
        logger.debug("WebSocket broadcast skipped: %s", exc)


def _verify_room_access(chat_room_id: str, user_id: str) -> Dict[str, Any]:
    rooms_table = get_table("table_chat_rooms")
    memberships_table = get_table("table_memberships")
    assignments_table = get_table("table_assignments")

    room = rooms_table.get_item(Key={"chat_room_id": chat_room_id}).get("Item")
    if not room or not room.get("is_active", True):
        raise ValidationError("Chat room not found or inactive")

    require_group_membership(memberships_table, room["group_id"], user_id)

    if room.get("room_type") == "anonymous_santa":
        event_id = room.get("event_id", "")
        # Only the Santa and Recipient of that specific pairing may access this anonymous room
        santa_match = room.get("santa_user_id") == user_id
        rec_match = room.get("recipient_user_id") == user_id
        if not santa_match and not rec_match:
            # Verify against live assignments in case room metadata lacked IDs
            asg = assignments_table.get_item(Key={"event_id": event_id, "santa_user_id": user_id}).get("Item")
            if not asg or _anon_room_id(event_id, user_id, asg["recipient_user_id"]) != chat_room_id:
                raise AuthorizationError("You do not have access to this anonymous chat channel")

    return room


def _handle_create_room(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    body = parse_json_body(event)
    room_type = body.get("room_type", "group")
    rooms_table = get_table("table_chat_rooms")
    memberships_table = get_table("table_memberships")
    events_table = get_table("table_events")
    assignments_table = get_table("table_assignments")

    if room_type == "anonymous_santa":
        event_id = str(body.get("event_id", "")).strip()
        role_in_pair = str(body.get("role", "santa")).lower()  # "santa" or "recipient"
        if not event_id:
            raise ValidationError("event_id is required for anonymous_santa chat room")
        ev = events_table.get_item(Key={"event_id": event_id}).get("Item")
        if not ev:
            raise EventNotFoundError()
        require_group_membership(memberships_table, ev["group_id"], current_user["user_id"])

        if role_in_pair == "santa":
            asg = assignments_table.get_item(
                Key={"event_id": event_id, "santa_user_id": current_user["user_id"]}
            ).get("Item")
            if not asg or asg.get("assignment_status") == AssignmentStatus.WITHDRAWN.value:
                raise AuthorizationError("No active Santa assignment found")
            santa_id, recipient_id = current_user["user_id"], asg["recipient_user_id"]
        else:
            rec_asgs = query_all(
                assignments_table,
                IndexName="RecipientIndex",
                KeyConditionExpression=Key("event_id").eq(event_id) & Key("recipient_user_id").eq(current_user["user_id"]),
            )
            active = [a for a in rec_asgs if a.get("assignment_status") != AssignmentStatus.WITHDRAWN.value]
            if not active:
                raise AuthorizationError("No active recipient assignment found")
            santa_id, recipient_id = active[0]["santa_user_id"], current_user["user_id"]

        room_id = _anon_room_id(event_id, santa_id, recipient_id)
        existing = rooms_table.get_item(Key={"chat_room_id": room_id}).get("Item")
        if existing:
            return json_response(200, {"message": "Anonymous chat room ready", "room": _sanitize_room(existing, current_user["user_id"])})

        now = _utc_iso()
        room_item = {
            "chat_room_id": room_id,
            "group_id": ev["group_id"],
            "event_id": event_id,
            "room_name": f"Secret Santa Private Chat ({ev.get('event_name', 'Event')})",
            "room_type": "anonymous_santa",
            "santa_user_id": santa_id,
            "recipient_user_id": recipient_id,
            "is_active": True,
            "created_at": now,
        }
        rooms_table.put_item(Item=room_item)
        return json_response(201, {"message": "Anonymous chat room created", "room": _sanitize_room(room_item, current_user["user_id"])})

    group_id = str(body.get("group_id", "")).strip()
    room_name = str(body.get("room_name", "")).strip()
    if not group_id or not room_name:
        raise ValidationError("group_id and room_name are required")

    require_group_admin(memberships_table, group_id, current_user["user_id"])
    room_id = f"room_{uuid.uuid4().hex[:12]}"
    room = ChatRoom(
        chat_room_id=room_id,
        group_id=group_id,
        room_name=room_name,
        room_type="group",
        description=body.get("description"),
        is_active=True,
        created_at=_utc_iso(),
    )
    item = to_dynamodb_compatible(room.to_dynamodb())
    rooms_table.put_item(Item=item)
    return json_response(201, {"message": "Chat room created", "room": from_dynamodb_compatible(item)})


def _sanitize_room(room: Dict[str, Any], viewer_user_id: str) -> Dict[str, Any]:
    """Never expose Santa's identity inside an anonymous_santa room response."""
    clean = from_dynamodb_compatible(dict(room))
    if clean.get("room_type") == "anonymous_santa":
        clean.pop("santa_user_id", None)
        clean.pop("recipient_user_id", None)
    return clean


def _handle_list_rooms(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    params = get_query_params(event)
    group_id = str(params.get("group_id", "")).strip()
    if not group_id:
        raise ValidationError("group_id query parameter is required")

    memberships_table = get_table("table_memberships")
    rooms_table = get_table("table_chat_rooms")
    require_group_membership(memberships_table, group_id, current_user["user_id"])

    all_rooms = query_all(
        rooms_table,
        IndexName="GroupRoomsIndex",
        KeyConditionExpression=Key("group_id").eq(group_id),
    )
    visible: List[Dict[str, Any]] = []
    for r in all_rooms:
        if not r.get("is_active", True):
            continue
        if r.get("room_type") == "anonymous_santa":
            if current_user["user_id"] not in {r.get("santa_user_id"), r.get("recipient_user_id")}:
                continue
        visible.append(_sanitize_room(r, current_user["user_id"]))

    return json_response(200, {"group_id": group_id, "rooms": visible, "total": len(visible)})


def _save_message(
    chat_room_id: str,
    sender: Dict[str, Any],
    message_content: str,
    message_type: str = "text",
    event_id: Optional[str] = None,
    is_anonymous: bool = False,
) -> Dict[str, Any]:
    room = _verify_room_access(chat_room_id, sender["user_id"])

    # Determine anonymous alias in anonymous_santa rooms or when is_anonymous=True
    sender_alias: Optional[str] = None
    effective_anon = is_anonymous or room.get("room_type") == "anonymous_santa"
    if effective_anon:
        if room.get("room_type") == "anonymous_santa":
            sender_alias = "Your Secret Santa" if sender["user_id"] == room.get("santa_user_id") else "Your Giftee"
        else:
            sender_alias = "Anonymous Elf"

    now = _utc_iso()
    msg_id = f"msg_{uuid.uuid4().hex[:12]}"
    msg = Message(
        message_id=msg_id,
        chat_room_id=chat_room_id,
        created_at_id=f"{now}#{msg_id}",
        sender_user_id=sender["user_id"],
        message_content=message_content,
        event_id=event_id or room.get("event_id"),
        sender_alias=sender_alias,
        is_anonymous=effective_anon,
        message_type=message_type,
        is_pinned=False,
        is_deleted=False,
        created_at=now,
    )
    item = to_dynamodb_compatible(msg.to_dynamodb())
    get_table("table_messages").put_item(Item=item)
    return _format_message_for_viewer(item, sender)


def _format_message_for_viewer(msg_item: Dict[str, Any], sender_user: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    is_anon = bool(msg_item.get("is_anonymous", False))
    if msg_item.get("is_deleted", False):
        content = "[Message deleted]"
    else:
        content = msg_item.get("message_content", "")

    if is_anon:
        sender_name = msg_item.get("sender_alias") or "Secret Santa"
        sender_id_out = None
    else:
        if sender_user is None:
            sender_user = get_table("table_users").get_item(Key={"user_id": msg_item["sender_user_id"]}).get("Item") or {}
        sender_name = sender_user.get("name") or "Participant"
        sender_id_out = msg_item["sender_user_id"]

    return {
        "message_id": msg_item["message_id"],
        "chat_room_id": msg_item["chat_room_id"],
        "created_at_id": msg_item["created_at_id"],
        "event_id": msg_item.get("event_id"),
        "sender_user_id": sender_id_out,
        "sender_name": sender_name,
        "message_content": content,
        "message_type": msg_item.get("message_type", "text"),
        "is_anonymous": is_anon,
        "is_pinned": bool(msg_item.get("is_pinned", False)),
        "is_deleted": bool(msg_item.get("is_deleted", False)),
        "created_at": msg_item.get("created_at"),
    }


def _handle_send_http_message(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    body = parse_json_body(event)
    # Normalize alias field 'content' -> 'message_content'
    if "content" in body and "message_content" not in body:
        body["message_content"] = body["content"]
    req = MessageCreate(**body)
    saved = _save_message(
        chat_room_id=req.chat_room_id,
        sender=current_user,
        message_content=req.message_content,
        message_type=req.message_type,
        event_id=req.event_id,
        is_anonymous=req.is_anonymous,
    )
    return json_response(201, {"message": "Message sent successfully", "data": saved})


def _handle_list_messages(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    params = get_query_params(event)
    chat_room_id = str(params.get("chat_room_id", "")).strip()
    if not chat_room_id:
        raise ValidationError("chat_room_id query parameter is required")

    limit = max(1, min(200, int(params.get("limit", 50))))
    _verify_room_access(chat_room_id, current_user["user_id"])

    resp = get_table("table_messages").query(
        KeyConditionExpression=Key("chat_room_id").eq(chat_room_id),
        ScanIndexForward=True,
        Limit=limit,
    )
    items = resp.get("Items", [])
    formatted = [_format_message_for_viewer(m) for m in items]
    return json_response(200, {"chat_room_id": chat_room_id, "messages": formatted, "total": len(formatted)})


def _handle_pin_message(message_id: str, event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    body = parse_json_body(event)
    params = get_query_params(event)
    chat_room_id = str(body.get("chat_room_id") or params.get("chat_room_id") or "").strip()
    if not chat_room_id:
        raise ValidationError("chat_room_id is required")

    room = _verify_room_access(chat_room_id, current_user["user_id"])
    require_group_admin(get_table("table_memberships"), room["group_id"], current_user["user_id"])

    msgs = query_all(get_table("table_messages"), KeyConditionExpression=Key("chat_room_id").eq(chat_room_id))
    target = next((m for m in msgs if m.get("message_id") == message_id), None)
    if not target:
        raise ValidationError("Message not found")

    is_pinned = bool(body.get("is_pinned", True))
    now = _utc_iso()
    get_table("table_messages").update_item(
        Key={"chat_room_id": chat_room_id, "created_at_id": target["created_at_id"]},
        UpdateExpression="SET is_pinned = :p, pinned_at = :pa",
        ExpressionAttributeValues={":p": is_pinned, ":pa": now if is_pinned else None},
    )
    return json_response(200, {"message": "Message pin status updated", "message_id": message_id, "is_pinned": is_pinned})


def _handle_delete_message(message_id: str, event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    params = get_query_params(event)
    chat_room_id = str(params.get("chat_room_id") or "").strip()
    if not chat_room_id:
        raise ValidationError("chat_room_id query parameter is required")

    room = _verify_room_access(chat_room_id, current_user["user_id"])
    msgs = query_all(get_table("table_messages"), KeyConditionExpression=Key("chat_room_id").eq(chat_room_id))
    target = next((m for m in msgs if m.get("message_id") == message_id), None)
    if not target:
        raise ValidationError("Message not found")

    if target.get("sender_user_id") != current_user["user_id"]:
        require_group_admin(get_table("table_memberships"), room["group_id"], current_user["user_id"])

    now = _utc_iso()
    get_table("table_messages").update_item(
        Key={"chat_room_id": chat_room_id, "created_at_id": target["created_at_id"]},
        UpdateExpression="SET is_deleted = :d, deleted_by = :db, deleted_at = :da",
        ExpressionAttributeValues={":d": True, ":db": current_user["user_id"], ":da": now},
    )
    return json_response(200, {"message": "Message deleted", "message_id": message_id})
