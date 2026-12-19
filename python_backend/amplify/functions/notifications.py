"""
AWS Lambda handler for Secret Santa Notifications & EventBridge Reminders module.

Handles:
- GET /notifications (list user's notifications)
- PATCH /notifications/{notification_id}/read (mark single notification read)
- POST /notifications/read-all (mark all notifications read)
- POST /notifications/reminders/process (manual or Amazon EventBridge scheduled deadline reminders)
"""

import logging
from typing import Any, Dict

from app.core.database import get_table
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
from app.services.notification_service import NotificationService

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Notifications & EventBridge Reminder Lambda handler."""
    try:
        # Handle direct Amazon EventBridge scheduled invocation
        if event.get("source") == "aws.events" or event.get("detail-type") == "Scheduled Event":
            detail = event.get("detail") or {}
            summary = NotificationService().process_scheduled_reminders(event_ids=detail.get("event_ids"))
            return json_response(200, {"message": "Scheduled reminders processed", **summary})

        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "OK"})

        users_table = get_table("table_users")
        current_user = resolve_authenticated_user(event, users_table)

        path = get_request_path(event)
        subpath = path[len("/notifications"):] if path.startswith("/notifications") else path
        subpath = subpath or "/"
        params = get_query_params(event)
        parts = [p for p in subpath.split("/") if p]

        service = NotificationService()

        if subpath == "/" and method == "GET":
            unread_only = str(params.get("unread_only", "false")).lower() in {"1", "true", "yes"}
            limit = max(1, min(100, int(params.get("limit", 50))))
            items = service.list_user_notifications(
                user_id=current_user["user_id"],
                unread_only=unread_only,
                limit=limit,
            )
            unread_count = sum(1 for i in items if not i.get("is_read", False))
            return json_response(
                200,
                {
                    "notifications": items,
                    "total": len(items),
                    "unread_count": unread_count,
                },
            )

        if subpath == "/read-all" and method == "POST":
            count = service.mark_all_as_read(current_user["user_id"])
            return json_response(200, {"message": "All notifications marked as read", "updated_count": count})

        if subpath == "/reminders/process" and method == "POST":
            body = parse_json_body(event)
            summary = service.process_scheduled_reminders(event_ids=body.get("event_ids"))
            return json_response(200, {"message": "Reminders processed", **summary})

        if len(parts) == 2 and parts[1] == "read" and method in {"PATCH", "POST"}:
            updated = service.mark_as_read(current_user["user_id"], parts[0])
            return json_response(200, {"message": "Notification marked as read", "notification": updated})

        return error_response(404, f"Notifications endpoint {subpath} not found")

    except ValueError as exc:
        return error_response(400, str(exc))
    except Exception as exc:
        return handle_exception(exc)
