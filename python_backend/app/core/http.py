"""
Shared HTTP request parsing and response formatting helpers for AWS Lambda / API Gateway.
"""

import json
import logging
from typing import Any, Dict, Optional

from app.core.config import get_settings
from app.core.database import from_dynamodb_compatible
from app.core.exceptions import SecretSantaError

logger = logging.getLogger(__name__)

CORS_HEADERS: Dict[str, str] = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,X-Amz-Date,Authorization,X-Api-Key",
}


def json_response(status_code: int, payload: Dict[str, Any], headers: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    """Build a standard API Gateway Lambda proxy response."""
    merged_headers = dict(CORS_HEADERS)
    if headers:
        merged_headers.update(headers)
    safe_payload = from_dynamodb_compatible(payload)
    return {
        "statusCode": status_code,
        "headers": merged_headers,
        "body": json.dumps(safe_payload, default=str),
    }


def error_response(status_code: int, message: str, detail: Optional[str] = None) -> Dict[str, Any]:
    """Build a standard JSON error response."""
    body: Dict[str, Any] = {"message": message}
    if detail:
        body["detail"] = detail
    return json_response(status_code, body)


def handle_exception(exc: Exception) -> Dict[str, Any]:
    """Convert application or unexpected exceptions into HTTP responses without leaking internals."""
    if isinstance(exc, SecretSantaError):
        return error_response(exc.status_code, exc.message)

    settings = get_settings()
    logger.error("Unhandled Lambda exception: %s", type(exc).__name__, exc_info=True)
    return error_response(
        500,
        "Internal server error",
        detail=str(exc) if settings.debug else None,
    )


def parse_json_body(event: Dict[str, Any]) -> Dict[str, Any]:
    """Parse JSON body from an API Gateway event safely."""
    raw_body = event.get("body")
    if raw_body is None or raw_body == "":
        return {}
    if isinstance(raw_body, dict):
        return raw_body
    if event.get("isBase64Encoded"):
        import base64
        raw_body = base64.b64decode(raw_body).decode("utf-8")
    parsed = json.loads(raw_body)
    if not isinstance(parsed, dict):
        raise ValueError("Request body must be a JSON object")
    return parsed


def get_http_method(event: Dict[str, Any]) -> str:
    """Extract uppercase HTTP method from API Gateway REST (v1) or HTTP (v2) event."""
    method = event.get("httpMethod")
    if not method:
        method = (event.get("requestContext") or {}).get("http", {}).get("method")
    if not method:
        method = event.get("method", "GET")
    return str(method).upper()


def get_request_path(event: Dict[str, Any], strip_prefix: str = "/v1") -> str:
    """Extract normalized request path from API Gateway REST (v1) or HTTP (v2) event."""
    raw_path = event.get("rawPath") or event.get("path")
    if not raw_path:
        raw_path = (event.get("requestContext") or {}).get("http", {}).get("path", "/")
    path = str(raw_path)
    # Strip stage prefix if present (e.g. /prod/v1/... or /dev/v1/...)
    if not path.startswith(strip_prefix) and f"{strip_prefix}/" in path:
        idx = path.index(strip_prefix)
        path = path[idx:]
    if strip_prefix and path.startswith(strip_prefix):
        path = path[len(strip_prefix):] or "/"
    if len(path) > 1 and path.endswith("/"):
        path = path.rstrip("/")
    return path or "/"


def get_query_params(event: Dict[str, Any]) -> Dict[str, str]:
    """Extract query string parameters safely."""
    params = event.get("queryStringParameters")
    return dict(params) if isinstance(params, dict) else {}
