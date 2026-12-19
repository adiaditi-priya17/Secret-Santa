"""
Role-based access control and DynamoDB authorization checks.
"""

from enum import Enum
from typing import Any, Dict, Optional

from app.core.exceptions import (
    AuthorizationError,
    UserNotGroupAdminError,
    UserNotGroupMemberError,
)


class UserRole(str, Enum):
    """System-wide user roles."""

    PARTICIPANT = "participant"
    ADMIN = "admin"
    SUPER_ADMIN = "super_admin"


class Permission:
    """Permission mapping for system roles."""

    all_roles = {
        "view_own_profile",
        "update_own_profile",
        "view_own_groups",
        "join_group",
        "leave_group",
        "submit_preferences",
        "generate_gift_recommendations",
        "manage_own_delivery_address",
        "view_own_delivery_status",
        "submit_guess",
        "view_reveal",
        "create_group",
        "invite_participants",
        "configure_event",
        "set_budget",
        "set_dates",
        "finalize_participants",
        "start_assignment",
        "manage_delivery_status",
        "trigger_reveal",
    }

    admin = {
        "view_all_groups",
        "manage_all_users",
        "view_all_activities",
        "manage_security",
        "configure_system",
        "view_audit_logs",
    }

    super_admin = {
        "delete_user",
        "delete_group",
        "delete_event",
    }

    @classmethod
    def has_permission(cls, user_role: str, permission: str) -> bool:
        try:
            role = UserRole(user_role.lower())
        except ValueError:
            role = UserRole.PARTICIPANT

        if permission in cls.all_roles:
            return True
        if role == UserRole.ADMIN and permission in cls.admin:
            return True
        if role == UserRole.SUPER_ADMIN and permission in cls.admin.union(cls.super_admin):
            return True
        return False


def require_group_membership(
    memberships_table: Any,
    group_id: str,
    user_id: str,
) -> Dict[str, Any]:
    """Verify the user is an active member of the group."""
    resp = memberships_table.get_item(Key={"group_id": group_id, "user_id": user_id})
    membership = resp.get("Item")
    if not membership or membership.get("participation_status") != "active":
        raise UserNotGroupMemberError()
    return membership


def require_group_admin(
    memberships_table: Any,
    group_id: str,
    user_id: str,
) -> Dict[str, Any]:
    """Verify the user is an active admin of the group."""
    membership = require_group_membership(memberships_table, group_id, user_id)
    if membership.get("role") != "admin":
        raise UserNotGroupAdminError("Only group administrators can perform this action")
    return membership


def require_event_organizer_or_group_admin(
    memberships_table: Any,
    event_item: Dict[str, Any],
    user_id: str,
    user_role: str = "participant",
) -> None:
    """
    Verify the user is either the event creator, a group admin, or a system super_admin.
    """
    if user_role == UserRole.SUPER_ADMIN.value:
        return
    group_id = event_item.get("group_id", "")
    membership = require_group_membership(memberships_table, group_id, user_id)
    if event_item.get("created_by") == user_id or membership.get("role") == "admin":
        return
    raise AuthorizationError("Only the event organizer or group administrator can perform this action")


def require_event_participant(
    participants_table: Any,
    memberships_table: Any,
    event_item: Dict[str, Any],
    user_id: str,
) -> Dict[str, Any]:
    """
    Verify user belongs to the event's group and is an active event participant
    (or active group member when event is still in draft).
    """
    group_id = event_item.get("group_id", "")
    membership = require_group_membership(memberships_table, group_id, user_id)

    event_id = event_item["event_id"]
    part_resp = participants_table.get_item(Key={"event_id": event_id, "user_id": user_id})
    participant = part_resp.get("Item")

    if participant:
        if participant.get("status") == "withdrawn":
            raise AuthorizationError("You have withdrawn from this event")
        return participant

    if event_item.get("event_status") == "draft":
        return {"event_id": event_id, "user_id": user_id, "group_membership_id": membership.get("membership_id", ""), "status": "active"}

    raise AuthorizationError("You are not a participant in this event")
