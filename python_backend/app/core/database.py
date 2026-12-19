"""
Amazon DynamoDB client, resource, and table management.

Replaces the obsolete SQLAlchemy/PostgreSQL layer with DynamoDB-only persistence.
Supports custom resources/clients for unit testing and DynamoDB Local.
"""

from decimal import Decimal
from typing import Any, Dict, List, Optional

from app.core.config import get_settings

try:
    from boto3.dynamodb.conditions import Attr, Key  # type: ignore
except ImportError:  # pragma: no cover - local minimal environment without boto3
    class _ConditionExpr:
        def __init__(self, op: str, attr: str, value: Any = None, other: Any = None) -> None:
            self.op = op
            self.attr = attr
            self.value = value
            self.other = other

        def __and__(self, other: "_ConditionExpr") -> "_ConditionExpr":
            return _ConditionExpr("AND", "", other=(self, other))

        def __or__(self, other: "_ConditionExpr") -> "_ConditionExpr":
            return _ConditionExpr("OR", "", other=(self, other))

    class Key:  # type: ignore
        def __init__(self, name: str) -> None:
            self.name = name

        def eq(self, value: Any) -> _ConditionExpr:
            return _ConditionExpr("eq", self.name, value)

        def begins_with(self, value: str) -> _ConditionExpr:
            return _ConditionExpr("begins_with", self.name, value)

        def gte(self, value: Any) -> _ConditionExpr:
            return _ConditionExpr("gte", self.name, value)

        def lte(self, value: Any) -> _ConditionExpr:
            return _ConditionExpr("lte", self.name, value)

    class Attr(Key):  # type: ignore
        def ne(self, value: Any) -> _ConditionExpr:
            return _ConditionExpr("ne", self.name, value)

        def exists(self) -> _ConditionExpr:
            return _ConditionExpr("exists", self.name)

        def not_exists(self) -> _ConditionExpr:
            return _ConditionExpr("not_exists", self.name)

_dynamodb_resource: Optional[Any] = None
_dynamodb_client: Optional[Any] = None


def set_dynamodb_resource(resource: Any, client: Optional[Any] = None) -> None:
    """Inject a custom DynamoDB resource/client (used for unit tests or local mocks)."""
    global _dynamodb_resource, _dynamodb_client
    _dynamodb_resource = resource
    _dynamodb_client = client or getattr(resource, "meta", None) and getattr(resource.meta, "client", None)


def reset_dynamodb_clients() -> None:
    """Reset cached DynamoDB resource and client."""
    global _dynamodb_resource, _dynamodb_client
    _dynamodb_resource = None
    _dynamodb_client = None


def get_dynamodb_resource() -> Any:
    """Get or lazily initialize the boto3 DynamoDB resource."""
    global _dynamodb_resource
    if _dynamodb_resource is None:
        import boto3

        settings = get_settings()
        kwargs: Dict[str, Any] = {"region_name": settings.aws_region}
        if settings.dynamodb_endpoint_url:
            kwargs["endpoint_url"] = settings.dynamodb_endpoint_url
        _dynamodb_resource = boto3.resource("dynamodb", **kwargs)
    return _dynamodb_resource


def get_dynamodb_client() -> Any:
    """Get or lazily initialize the boto3 DynamoDB low-level client."""
    global _dynamodb_client
    if _dynamodb_client is None:
        resource = get_dynamodb_resource()
        meta = getattr(resource, "meta", None)
        if meta is not None and getattr(meta, "client", None) is not None:
            _dynamodb_client = meta.client
        else:
            import boto3

            settings = get_settings()
            kwargs: Dict[str, Any] = {"region_name": settings.aws_region}
            if settings.dynamodb_endpoint_url:
                kwargs["endpoint_url"] = settings.dynamodb_endpoint_url
            _dynamodb_client = boto3.client("dynamodb", **kwargs)
    return _dynamodb_client


def get_table(table_attr_or_name: str) -> Any:
    """
    Get a DynamoDB Table handle using Settings mapping and optional TABLE_PREFIX.

    Args:
        table_attr_or_name: Either a Settings attribute like 'table_users' or a
            logical table name like 'Users'.
    """
    settings = get_settings()
    base_name = getattr(settings, table_attr_or_name, table_attr_or_name)
    full_name = settings.full_table_name(base_name)
    return get_dynamodb_resource().Table(full_name)


def to_dynamodb_compatible(value: Any) -> Any:
    """Recursively convert floats into Decimal for DynamoDB serialization."""
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, dict):
        return {k: to_dynamodb_compatible(v) for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [to_dynamodb_compatible(v) for v in value]
    return value


def from_dynamodb_compatible(value: Any) -> Any:
    """Recursively convert DynamoDB Decimals back to int/float for JSON serialization."""
    if isinstance(value, Decimal):
        if value % 1 == 0:
            return int(value)
        return float(value)
    if isinstance(value, dict):
        return {k: from_dynamodb_compatible(v) for k, v in value.items()}
    if isinstance(value, list):
        return [from_dynamodb_compatible(v) for v in value]
    return value


def query_all(table: Any, **query_kwargs: Any) -> List[Dict[str, Any]]:
    """Execute a DynamoDB query handling LastEvaluatedKey pagination automatically."""
    items: List[Dict[str, Any]] = []
    kwargs = dict(query_kwargs)
    while True:
        resp = table.query(**kwargs)
        items.extend(resp.get("Items", []))
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs["ExclusiveStartKey"] = last_key
    return items


# Canonical DynamoDB table specifications matching amplify/dynamodb.json & template.yaml
DYNAMODB_TABLE_DEFINITIONS: List[Dict[str, Any]] = [
    {
        "TableName": "Users",
        "KeySchema": [{"AttributeName": "user_id", "KeyType": "HASH"}],
        "AttributeDefinitions": [
            {"AttributeName": "user_id", "AttributeType": "S"},
            {"AttributeName": "phone_number", "AttributeType": "S"},
            {"AttributeName": "email", "AttributeType": "S"},
            {"AttributeName": "cognito_sub", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "PhoneIndex",
                "KeySchema": [{"AttributeName": "phone_number", "KeyType": "HASH"}],
                "Projection": {"ProjectionType": "ALL"},
            },
            {
                "IndexName": "EmailIndex",
                "KeySchema": [{"AttributeName": "email", "KeyType": "HASH"}],
                "Projection": {"ProjectionType": "ALL"},
            },
            {
                "IndexName": "CognitoSubIndex",
                "KeySchema": [{"AttributeName": "cognito_sub", "KeyType": "HASH"}],
                "Projection": {"ProjectionType": "ALL"},
            },
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "OTPChallenges",
        "KeySchema": [{"AttributeName": "phone_number", "KeyType": "HASH"}],
        "AttributeDefinitions": [{"AttributeName": "phone_number", "AttributeType": "S"}],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "Groups",
        "KeySchema": [{"AttributeName": "group_id", "KeyType": "HASH"}],
        "AttributeDefinitions": [
            {"AttributeName": "group_id", "AttributeType": "S"},
            {"AttributeName": "invitation_code", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "InvitationCodeIndex",
                "KeySchema": [{"AttributeName": "invitation_code", "KeyType": "HASH"}],
                "Projection": {"ProjectionType": "ALL"},
            }
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "GroupMemberships",
        "KeySchema": [
            {"AttributeName": "group_id", "KeyType": "HASH"},
            {"AttributeName": "user_id", "KeyType": "RANGE"},
        ],
        "AttributeDefinitions": [
            {"AttributeName": "group_id", "AttributeType": "S"},
            {"AttributeName": "user_id", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "UserGroupsIndex",
                "KeySchema": [
                    {"AttributeName": "user_id", "KeyType": "HASH"},
                    {"AttributeName": "group_id", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            }
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "Events",
        "KeySchema": [{"AttributeName": "event_id", "KeyType": "HASH"}],
        "AttributeDefinitions": [
            {"AttributeName": "event_id", "AttributeType": "S"},
            {"AttributeName": "group_id", "AttributeType": "S"},
            {"AttributeName": "created_at", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "GroupEventsIndex",
                "KeySchema": [
                    {"AttributeName": "group_id", "KeyType": "HASH"},
                    {"AttributeName": "created_at", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            }
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "EventParticipants",
        "KeySchema": [
            {"AttributeName": "event_id", "KeyType": "HASH"},
            {"AttributeName": "user_id", "KeyType": "RANGE"},
        ],
        "AttributeDefinitions": [
            {"AttributeName": "event_id", "AttributeType": "S"},
            {"AttributeName": "user_id", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "UserEventsIndex",
                "KeySchema": [
                    {"AttributeName": "user_id", "KeyType": "HASH"},
                    {"AttributeName": "event_id", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            }
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "EventRestrictions",
        "KeySchema": [
            {"AttributeName": "event_id", "KeyType": "HASH"},
            {"AttributeName": "restriction_id", "KeyType": "RANGE"},
        ],
        "AttributeDefinitions": [
            {"AttributeName": "event_id", "AttributeType": "S"},
            {"AttributeName": "restriction_id", "AttributeType": "S"},
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "Preferences",
        "KeySchema": [
            {"AttributeName": "event_id", "KeyType": "HASH"},
            {"AttributeName": "user_id", "KeyType": "RANGE"},
        ],
        "AttributeDefinitions": [
            {"AttributeName": "event_id", "AttributeType": "S"},
            {"AttributeName": "user_id", "AttributeType": "S"},
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "Assignments",
        "KeySchema": [
            {"AttributeName": "event_id", "KeyType": "HASH"},
            {"AttributeName": "santa_user_id", "KeyType": "RANGE"},
        ],
        "AttributeDefinitions": [
            {"AttributeName": "event_id", "AttributeType": "S"},
            {"AttributeName": "santa_user_id", "AttributeType": "S"},
            {"AttributeName": "recipient_user_id", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "RecipientIndex",
                "KeySchema": [
                    {"AttributeName": "event_id", "KeyType": "HASH"},
                    {"AttributeName": "recipient_user_id", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            }
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "AssignmentHistory",
        "KeySchema": [
            {"AttributeName": "group_id", "KeyType": "HASH"},
            {"AttributeName": "history_id", "KeyType": "RANGE"},
        ],
        "AttributeDefinitions": [
            {"AttributeName": "group_id", "AttributeType": "S"},
            {"AttributeName": "history_id", "AttributeType": "S"},
            {"AttributeName": "santa_user_id", "AttributeType": "S"},
            {"AttributeName": "recorded_at", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "SantaHistoryIndex",
                "KeySchema": [
                    {"AttributeName": "santa_user_id", "KeyType": "HASH"},
                    {"AttributeName": "recorded_at", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            }
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "AuditLogs",
        "KeySchema": [
            {"AttributeName": "event_id", "KeyType": "HASH"},
            {"AttributeName": "log_id", "KeyType": "RANGE"},
        ],
        "AttributeDefinitions": [
            {"AttributeName": "event_id", "AttributeType": "S"},
            {"AttributeName": "log_id", "AttributeType": "S"},
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "DeliveryAddresses",
        "KeySchema": [
            {"AttributeName": "event_id", "KeyType": "HASH"},
            {"AttributeName": "recipient_user_id", "KeyType": "RANGE"},
        ],
        "AttributeDefinitions": [
            {"AttributeName": "event_id", "AttributeType": "S"},
            {"AttributeName": "recipient_user_id", "AttributeType": "S"},
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "Gifts",
        "KeySchema": [{"AttributeName": "gift_id", "KeyType": "HASH"}],
        "AttributeDefinitions": [
            {"AttributeName": "gift_id", "AttributeType": "S"},
            {"AttributeName": "event_id", "AttributeType": "S"},
            {"AttributeName": "santa_user_id", "AttributeType": "S"},
            {"AttributeName": "recipient_user_id", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "EventGiftsIndex",
                "KeySchema": [
                    {"AttributeName": "event_id", "KeyType": "HASH"},
                    {"AttributeName": "santa_user_id", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            },
            {
                "IndexName": "RecipientGiftsIndex",
                "KeySchema": [
                    {"AttributeName": "event_id", "KeyType": "HASH"},
                    {"AttributeName": "recipient_user_id", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            },
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "SantaGuesses",
        "KeySchema": [
            {"AttributeName": "event_id", "KeyType": "HASH"},
            {"AttributeName": "guess_id", "KeyType": "RANGE"},
        ],
        "AttributeDefinitions": [
            {"AttributeName": "event_id", "AttributeType": "S"},
            {"AttributeName": "guess_id", "AttributeType": "S"},
            {"AttributeName": "recipient_user_id", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "RecipientGuessesIndex",
                "KeySchema": [
                    {"AttributeName": "event_id", "KeyType": "HASH"},
                    {"AttributeName": "recipient_user_id", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            }
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "ChatRooms",
        "KeySchema": [{"AttributeName": "chat_room_id", "KeyType": "HASH"}],
        "AttributeDefinitions": [
            {"AttributeName": "chat_room_id", "AttributeType": "S"},
            {"AttributeName": "group_id", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "GroupRoomsIndex",
                "KeySchema": [
                    {"AttributeName": "group_id", "KeyType": "HASH"},
                    {"AttributeName": "chat_room_id", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            }
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "Messages",
        "KeySchema": [
            {"AttributeName": "chat_room_id", "KeyType": "HASH"},
            {"AttributeName": "created_at_id", "KeyType": "RANGE"},
        ],
        "AttributeDefinitions": [
            {"AttributeName": "chat_room_id", "AttributeType": "S"},
            {"AttributeName": "created_at_id", "AttributeType": "S"},
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "WebSocketConnections",
        "KeySchema": [{"AttributeName": "connection_id", "KeyType": "HASH"}],
        "AttributeDefinitions": [
            {"AttributeName": "connection_id", "AttributeType": "S"},
            {"AttributeName": "chat_room_id", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "RoomConnectionsIndex",
                "KeySchema": [
                    {"AttributeName": "chat_room_id", "KeyType": "HASH"},
                    {"AttributeName": "connection_id", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            }
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
    {
        "TableName": "Notifications",
        "KeySchema": [
            {"AttributeName": "user_id", "KeyType": "HASH"},
            {"AttributeName": "created_at_id", "KeyType": "RANGE"},
        ],
        "AttributeDefinitions": [
            {"AttributeName": "user_id", "AttributeType": "S"},
            {"AttributeName": "created_at_id", "AttributeType": "S"},
            {"AttributeName": "notification_id", "AttributeType": "S"},
        ],
        "GlobalSecondaryIndexes": [
            {
                "IndexName": "NotificationIdIndex",
                "KeySchema": [{"AttributeName": "notification_id", "KeyType": "HASH"}],
                "Projection": {"ProjectionType": "ALL"},
            }
        ],
        "BillingMode": "PAY_PER_REQUEST",
    },
]
