"""
Main AWS Lambda entry point for the Secret Santa API.

Routes incoming API Gateway (REST v1 / HTTP v2 / WebSocket) and EventBridge events
to the appropriate AWS Lambda module handler.
"""

import logging
from typing import Any, Dict

from amplify.functions.assignments import lambda_handler as assignments_handler
from amplify.functions.auth import lambda_handler as auth_handler
from amplify.functions.chat import lambda_handler as chat_handler
from amplify.functions.delivery import lambda_handler as delivery_handler
from amplify.functions.events import lambda_handler as events_handler
from amplify.functions.groups import lambda_handler as groups_handler
from amplify.functions.guesses import lambda_handler as guesses_handler
from amplify.functions.notifications import lambda_handler as notifications_handler
from amplify.functions.preferences import lambda_handler as preferences_handler
from amplify.functions.recommendations import lambda_handler as recommendations_handler
from amplify.functions.reveal import lambda_handler as reveal_handler
from app.core.http import (
    error_response,
    get_http_method,
    get_request_path,
    handle_exception,
    json_response,
)

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Unified AWS Lambda router for Secret Santa backend."""
    try:
        # 1. Amazon EventBridge scheduled event
        if event.get("source") == "aws.events" or event.get("detail-type") == "Scheduled Event":
            return notifications_handler(event, context)

        # 2. API Gateway WebSocket event
        request_context = event.get("requestContext") or {}
        if request_context.get("eventType") in {"CONNECT", "DISCONNECT", "MESSAGE"}:
            return chat_handler(event, context)

        # 3. CORS preflight
        method = get_http_method(event)
        if method == "OPTIONS":
            return json_response(200, {"message": "CORS preflight approved"})

        path = get_request_path(event)
        logger.info("API request: method=%s, path=%s", method, path)

        if path == "/health":
            return json_response(200, {"status": "healthy", "architecture": "aws-serverless"})

        if path == "/auth" or path.startswith("/auth/"):
            return auth_handler(event, context)

        if path == "/groups" or path.startswith("/groups/"):
            return groups_handler(event, context)

        # Preferences nested under /events/{event_id}/preferences or /events/{event_id}/preference-analysis
        if path.startswith("/events/"):
            parts = [p for p in path.split("/") if p]
            if len(parts) >= 3 and parts[2] in {"preferences", "preference-analysis"}:
                return preferences_handler(event, context)
            if len(parts) >= 3 and parts[2] == "reveal":
                # Rewrite to /reveal/{event_id}/trigger for reveal handler
                forwarded = dict(event)
                forwarded["rawPath"] = f"/v1/reveal/{parts[1]}/trigger"
                return reveal_handler(forwarded, context)

        if path == "/events" or path.startswith("/events/"):
            return events_handler(event, context)

        if path == "/preferences" or path.startswith("/preferences/"):
            return preferences_handler(event, context)

        if path == "/assignments" or path.startswith("/assignments/"):
            return assignments_handler(event, context)

        if path == "/recommendations" or path.startswith("/recommendations/"):
            return recommendations_handler(event, context)

        if path == "/delivery" or path.startswith("/delivery/"):
            return delivery_handler(event, context)

        if path == "/guesses" or path.startswith("/guesses/"):
            return guesses_handler(event, context)

        if path == "/reveal" or path.startswith("/reveal/"):
            return reveal_handler(event, context)

        if path == "/chat" or path.startswith("/chat/"):
            return chat_handler(event, context)

        if path == "/notifications" or path.startswith("/notifications/"):
            return notifications_handler(event, context)

        return error_response(404, f"Endpoint {path} not found")

    except Exception as exc:
        return handle_exception(exc)
