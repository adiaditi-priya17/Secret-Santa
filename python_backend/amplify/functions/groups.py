"""
AWS Lambda handler for Secret Santa Groups module.

Handles group creation, listing, details, updating, invitation codes,
joining by code or ID, leaving, and admin member removal.
"""

from datetime import datetime, timezone
import logging
import secrets
import string
from typing import Any, Dict, List
import uuid

from app.core.config import get_settings
from app.core.database import (
    Key,
    from_dynamodb_compatible,
    get_table,
    query_all,
    to_dynamodb_compatible,
)
from app.core.exceptions import (
    AuthorizationError,
    GroupNotFoundError,
    UserNotGroupMemberError,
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
from app.core.permissions import require_group_admin, require_group_membership
from app.core.security import resolve_authenticated_user
from app.models.chat import ChatRoom
from app.models.group import Group
from app.models.membership import GroupMembership, MembershipRole
from app.schemas.group import GroupCreate, GroupUpdate

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _generate_invitation_code(groups_table: Any) -> str:
    alphabet = string.ascii_uppercase + string.digits
    for _ in range(15):
        code = "".join(secrets.choice(alphabet) for _ in range(6))
        existing = groups_table.query(
            IndexName="InvitationCodeIndex",
            KeyConditionExpression=Key("invitation_code").eq(code),
        )
        if not existing.get("Items"):
            return code
    raise RuntimeError("Could not generate unique invitation code")


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Groups Lambda handler."""
    try:
        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "OK"})

        users_table = get_table("table_users")
        current_user = resolve_authenticated_user(event, users_table)

        path = get_request_path(event)
        subpath = path[len("/groups"):] if path.startswith("/groups") else path
        subpath = subpath or "/"

        if subpath == "/":
            if method == "POST":
                return _handle_create_group(event, current_user)
            if method == "GET":
                return _handle_list_groups(event, current_user)
            return error_response(405, "Method not allowed")

        if subpath in {"/join", "/join-with-code"}:
            if method == "POST":
                return _handle_join_by_code(event, current_user)
            return error_response(405, "Method not allowed")

        parts = [p for p in subpath.split("/") if p]
        group_id = parts[0]

        if len(parts) == 1:
            if method == "GET":
                return _handle_get_group(group_id, current_user)
            if method == "PATCH":
                return _handle_update_group(group_id, event, current_user)
            if method == "DELETE":
                return _handle_leave_group(group_id, current_user)
            return error_response(405, "Method not allowed")

        action = parts[1]
        if action == "invitation" and method == "GET":
            return _handle_get_invitation(group_id, current_user)
        if action == "members" and len(parts) == 2 and method == "GET":
            return _handle_list_members(group_id, current_user)
        if action == "members" and len(parts) == 3 and method == "DELETE":
            return _handle_remove_member(group_id, parts[2], current_user)
        if action == "join" and method == "POST":
            return _handle_join_by_id(group_id, current_user)
        if action == "leave" and method in {"POST", "DELETE"}:
            return _handle_leave_group(group_id, current_user)

        return error_response(404, f"Groups endpoint {subpath} not found")

    except ValueError as exc:
        return error_response(400, str(exc))
    except Exception as exc:
        return handle_exception(exc)


def _handle_create_group(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    body = parse_json_body(event)
    req = GroupCreate(**body)

    groups_table = get_table("table_groups")
    memberships_table = get_table("table_memberships")
    chat_rooms_table = get_table("table_chat_rooms")

    invitation_code = _generate_invitation_code(groups_table)
    group_id = f"grp_{uuid.uuid4().hex[:12]}"
    now = _utc_iso()

    group = Group(
        group_id=group_id,
        group_name=req.group_name,
        description=req.description,
        created_by=current_user["user_id"],
        invitation_code=invitation_code,
        is_active=True,
        created_at=now,
    )
    groups_table.put_item(
        Item=to_dynamodb_compatible(group.to_dynamodb()),
        ConditionExpression="attribute_not_exists(group_id)",
    )

    membership = GroupMembership(
        membership_id=f"mem_{uuid.uuid4().hex[:12]}",
        group_id=group_id,
        user_id=current_user["user_id"],
        role=MembershipRole.ADMIN.value,
        participation_status="active",
        joined_at=now,
        invite_accepted_at=now,
    )
    memberships_table.put_item(Item=to_dynamodb_compatible(membership.to_dynamodb()))

    # Automatically provision default group chat room
    room = ChatRoom(
        chat_room_id=f"room_{group_id}",
        group_id=group_id,
        room_name=f"{req.group_name} Chat",
        room_type="group",
        description="Main Secret Santa group chat",
        is_active=True,
        created_at=now,
    )
    chat_rooms_table.put_item(Item=to_dynamodb_compatible(room.to_dynamodb()))

    return json_response(
        201,
        {
            "message": "Group created successfully",
            "group": {
                "group_id": group_id,
                "group_name": req.group_name,
                "description": req.description,
                "invitation_code": invitation_code,
                "created_by": current_user["user_id"],
                "created_by_name": current_user.get("name"),
                "is_active": True,
                "member_count": 1,
                "created_at": now,
            },
        },
    )


def _handle_list_groups(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    params = get_query_params(event)
    search = (params.get("search") or "").strip().lower()
    page = max(1, int(params.get("page", 1)))
    page_size = max(1, min(100, int(params.get("page_size", 20))))

    memberships_table = get_table("table_memberships")
    groups_table = get_table("table_groups")

    user_memberships = query_all(
        memberships_table,
        IndexName="UserGroupsIndex",
        KeyConditionExpression=Key("user_id").eq(current_user["user_id"]),
    )
    active_group_ids = [
        m["group_id"]
        for m in user_memberships
        if m.get("participation_status", "active") == "active"
    ]

    groups: List[Dict[str, Any]] = []
    for gid in active_group_ids:
        group_item = groups_table.get_item(Key={"group_id": gid}).get("Item")
        if not group_item or not group_item.get("is_active", True):
            continue
        if search and search not in group_item.get("group_name", "").lower():
            continue

        group_members = query_all(
            memberships_table,
            KeyConditionExpression=Key("group_id").eq(gid),
        )
        active_count = sum(1 for m in group_members if m.get("participation_status") == "active")
        g_dict = from_dynamodb_compatible(group_item)
        g_dict["member_count"] = active_count
        groups.append(g_dict)

    groups.sort(key=lambda g: g.get("created_at", ""), reverse=True)
    total = len(groups)
    start = (page - 1) * page_size
    paged = groups[start : start + page_size]

    return json_response(
        200,
        {
            "message": "Groups retrieved successfully",
            "total": total,
            "page": page,
            "page_size": page_size,
            "groups": paged,
        },
    )


def _handle_get_group(group_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    groups_table = get_table("table_groups")
    memberships_table = get_table("table_memberships")
    users_table = get_table("table_users")

    group_item = groups_table.get_item(Key={"group_id": group_id}).get("Item")
    if not group_item:
        raise GroupNotFoundError()

    require_group_membership(memberships_table, group_id, current_user["user_id"])

    members = query_all(memberships_table, KeyConditionExpression=Key("group_id").eq(group_id))
    active_count = sum(1 for m in members if m.get("participation_status") == "active")
    creator = users_table.get_item(Key={"user_id": group_item["created_by"]}).get("Item") or {}

    result = from_dynamodb_compatible(group_item)
    result["member_count"] = active_count
    result["created_by_name"] = creator.get("name")
    return json_response(200, {"message": "Group details retrieved", "group": result})


def _handle_update_group(group_id: str, event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    groups_table = get_table("table_groups")
    memberships_table = get_table("table_memberships")

    group_item = groups_table.get_item(Key={"group_id": group_id}).get("Item")
    if not group_item:
        raise GroupNotFoundError()

    require_group_admin(memberships_table, group_id, current_user["user_id"])
    req = GroupUpdate(**parse_json_body(event))

    updates = []
    values: Dict[str, Any] = {":now": _utc_iso()}
    if req.group_name is not None:
        updates.append("group_name = :gn")
        values[":gn"] = req.group_name
    if req.description is not None:
        updates.append("description = :desc")
        values[":desc"] = req.description
    if req.is_active is not None:
        updates.append("is_active = :ia")
        values[":ia"] = req.is_active

    if not updates:
        raise ValidationError("No valid fields to update")

    updates.append("updated_at = :now")
    resp = groups_table.update_item(
        Key={"group_id": group_id},
        UpdateExpression="SET " + ", ".join(updates),
        ExpressionAttributeValues=values,
        ReturnValues="ALL_NEW",
    )
    return json_response(
        200,
        {"message": "Group updated successfully", "group": from_dynamodb_compatible(resp.get("Attributes") or group_item)},
    )


def _handle_get_invitation(group_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    groups_table = get_table("table_groups")
    memberships_table = get_table("table_memberships")

    group_item = groups_table.get_item(Key={"group_id": group_id}).get("Item")
    if not group_item:
        raise GroupNotFoundError()

    require_group_membership(memberships_table, group_id, current_user["user_id"])
    code = group_item["invitation_code"]
    app_slug = get_settings().app_name.lower().replace(" ", "-")
    return json_response(
        200,
        {
            "group_id": group_id,
            "invitation_code": code,
            "invitation_link": f"{app_slug}://join-group?code={code}",
        },
    )


def _handle_list_members(group_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    groups_table = get_table("table_groups")
    memberships_table = get_table("table_memberships")
    users_table = get_table("table_users")

    group_item = groups_table.get_item(Key={"group_id": group_id}).get("Item")
    if not group_item:
        raise GroupNotFoundError()

    require_group_membership(memberships_table, group_id, current_user["user_id"])

    memberships = query_all(memberships_table, KeyConditionExpression=Key("group_id").eq(group_id))
    members_list: List[Dict[str, Any]] = []
    for m in memberships:
        if m.get("participation_status") != "active":
            continue
        user_item = users_table.get_item(Key={"user_id": m["user_id"]}).get("Item") or {}
        members_list.append(
            {
                "membership_id": m["membership_id"],
                "user_id": m["user_id"],
                "name": user_item.get("name"),
                "email": user_item.get("email"),
                "phone_number": user_item.get("phone_number"),
                "role": m.get("role", "participant"),
                "participation_status": m.get("participation_status", "active"),
                "joined_at": m.get("joined_at"),
            }
        )

    return json_response(
        200,
        {
            "message": "Group members retrieved successfully",
            "group_id": group_id,
            "total_members": len(members_list),
            "members": members_list,
        },
    )


def _join_group_record(group_item: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    if not group_item.get("is_active", True):
        raise ValidationError("Group is not accepting new members")

    memberships_table = get_table("table_memberships")
    group_id = group_item["group_id"]
    user_id = current_user["user_id"]

    existing = memberships_table.get_item(Key={"group_id": group_id, "user_id": user_id}).get("Item")
    now = _utc_iso()
    if existing and existing.get("participation_status") == "active":
        raise ValidationError("You are already a member of this group")

    if existing:
        memberships_table.update_item(
            Key={"group_id": group_id, "user_id": user_id},
            UpdateExpression="SET participation_status = :act, joined_at = :now REMOVE left_at",
            ExpressionAttributeValues={":act": "active", ":now": now},
        )
    else:
        membership = GroupMembership(
            membership_id=f"mem_{uuid.uuid4().hex[:12]}",
            group_id=group_id,
            user_id=user_id,
            role=MembershipRole.PARTICIPANT.value,
            participation_status="active",
            joined_at=now,
            invite_accepted_at=now,
        )
        memberships_table.put_item(Item=to_dynamodb_compatible(membership.to_dynamodb()))

    return json_response(
        200,
        {
            "message": "Successfully joined the group",
            "group_id": group_id,
            "group_name": group_item.get("group_name"),
        },
    )


def _handle_join_by_code(event: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    body = parse_json_body(event)
    code = str(body.get("invitation_code", "")).strip().upper()
    if not code:
        raise ValidationError("Invitation code is required")

    groups_table = get_table("table_groups")
    resp = groups_table.query(
        IndexName="InvitationCodeIndex",
        KeyConditionExpression=Key("invitation_code").eq(code),
    )
    items = resp.get("Items", [])
    if not items:
        raise GroupNotFoundError("Invalid or inactive invitation code")
    return _join_group_record(items[0], current_user)


def _handle_join_by_id(group_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    groups_table = get_table("table_groups")
    group_item = groups_table.get_item(Key={"group_id": group_id}).get("Item")
    if not group_item:
        raise GroupNotFoundError()
    return _join_group_record(group_item, current_user)


def _handle_leave_group(group_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    memberships_table = get_table("table_memberships")
    membership = require_group_membership(memberships_table, group_id, current_user["user_id"])

    if membership.get("role") == MembershipRole.ADMIN.value:
        raise AuthorizationError("Group administrators cannot leave the group. Transfer admin role first.")

    memberships_table.update_item(
        Key={"group_id": group_id, "user_id": current_user["user_id"]},
        UpdateExpression="SET participation_status = :sv, left_at = :la",
        ExpressionAttributeValues={":sv": "left", ":la": _utc_iso()},
    )
    return json_response(200, {"message": "Successfully left the group", "group_id": group_id})


def _handle_remove_member(group_id: str, target_user_id: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    memberships_table = get_table("table_memberships")
    require_group_admin(memberships_table, group_id, current_user["user_id"])

    if target_user_id == current_user["user_id"]:
        raise ValidationError("Administrators cannot remove themselves")

    target_mem = memberships_table.get_item(Key={"group_id": group_id, "user_id": target_user_id}).get("Item")
    if not target_mem or target_mem.get("participation_status") != "active":
        raise UserNotGroupMemberError("Target user is not an active member of this group")

    memberships_table.update_item(
        Key={"group_id": group_id, "user_id": target_user_id},
        UpdateExpression="SET participation_status = :sv, left_at = :la",
        ExpressionAttributeValues={":sv": "left", ":la": _utc_iso()},
    )
    return json_response(
        200,
        {"message": "Member removed from group", "group_id": group_id, "user_id": target_user_id},
    )
