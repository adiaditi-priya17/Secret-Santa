"""
Application configuration settings for the AWS Secret Santa backend.
"""

from functools import lru_cache
import os
from pathlib import Path
from typing import List

from pydantic import BaseModel, Field


def _load_dotenv_if_present() -> None:
    """Load key=value pairs from .env if present and not already set."""
    env_path = Path(".env")
    if not env_path.exists():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            os.environ.setdefault(key, value)
    except OSError:
        pass


class Settings(BaseModel):
    """Application settings loaded from AWS Lambda environment variables."""

    # Application
    app_name: str = "Secret Santa Platform"
    app_env: str = "development"
    debug: bool = False
    api_v1_prefix: str = "/v1"

    # AWS Region & Endpoint (for DynamoDB Local / LocalStack testing)
    aws_region: str = "ap-south-1"
    dynamodb_endpoint_url: str = ""
    table_prefix: str = ""

    # DynamoDB Table Names
    table_users: str = "Users"
    table_otp_challenges: str = "OTPChallenges"
    table_groups: str = "Groups"
    table_memberships: str = "GroupMemberships"
    table_events: str = "Events"
    table_event_participants: str = "EventParticipants"
    table_event_restrictions: str = "EventRestrictions"
    table_preferences: str = "Preferences"
    table_assignments: str = "Assignments"
    table_assignment_history: str = "AssignmentHistory"
    table_audit_logs: str = "AuditLogs"
    table_delivery_addresses: str = "DeliveryAddresses"
    table_gifts: str = "Gifts"
    table_guesses: str = "SantaGuesses"
    table_chat_rooms: str = "ChatRooms"
    table_messages: str = "Messages"
    table_websocket_connections: str = "WebSocketConnections"
    table_notifications: str = "Notifications"

    # AWS Cognito
    cognito_client_id: str = ""
    cognito_client_secret: str = ""
    cognito_user_pool_id: str = ""
    cognito_region: str = "ap-south-1"

    # JWT / Token fallback (used for OTP auth flow or local verification when Cognito is mocked)
    jwt_secret_key: str = ""
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 1440
    allow_insecure_local_tokens: bool = False

    # Encryption (AWS KMS preferred; Fernet derived from DATA_ENCRYPTION_KEY for local/dev)
    kms_key_id: str = ""
    data_encryption_key: str = ""

    # Amazon Bedrock AI Recommendations
    ai_provider: str = "bedrock"
    bedrock_model_id: str = "anthropic.claude-3-haiku-20240307-v1:0"
    bedrock_region: str = "ap-south-1"
    ai_max_tokens: int = 800
    ai_temperature: float = 0.7

    # Amazon SES / SNS
    ses_sender_email: str = ""
    sns_sender_id: str = "SecretSanta"
    sns_otp_topic_arn: str = ""

    # Assignment Engine
    max_assignment_retries: int = 25
    historical_events_ethically_years: int = 2

    # CORS
    cors_origins: List[str] = Field(default_factory=lambda: ["*"])

    @classmethod
    def from_env(cls) -> "Settings":
        """Build settings from environment variables."""
        _load_dotenv_if_present()

        def _bool(name: str, default: bool) -> bool:
            val = os.environ.get(name)
            if val is None:
                return default
            return val.strip().lower() in {"1", "true", "yes", "on"}

        def _int(name: str, default: int) -> int:
            val = os.environ.get(name)
            if val is None or not val.strip():
                return default
            return int(val)

        def _float(name: str, default: float) -> float:
            val = os.environ.get(name)
            if val is None or not val.strip():
                return default
            return float(val)

        raw_cors = os.environ.get("CORS_ORIGINS", "*")
        if raw_cors.startswith("["):
            import json
            try:
                cors_list = json.loads(raw_cors)
            except Exception:
                cors_list = ["*"]
        else:
            cors_list = [o.strip() for o in raw_cors.split(",") if o.strip()] or ["*"]

        region = os.environ.get("AWS_REGION", os.environ.get("AWS_DEFAULT_REGION", "ap-south-1"))

        return cls(
            app_name=os.environ.get("APP_NAME", "Secret Santa Platform"),
            app_env=os.environ.get("APP_ENV", os.environ.get("AWS_STAGE", "development")),
            debug=_bool("DEBUG", False),
            api_v1_prefix=os.environ.get("API_V1_PREFIX", "/v1"),
            aws_region=region,
            dynamodb_endpoint_url=os.environ.get("DYNAMODB_ENDPOINT_URL", ""),
            table_prefix=os.environ.get("TABLE_PREFIX", ""),
            table_users=os.environ.get("TABLE_USERS", "Users"),
            table_otp_challenges=os.environ.get("TABLE_OTP_CHALLENGES", "OTPChallenges"),
            table_groups=os.environ.get("TABLE_GROUPS", "Groups"),
            table_memberships=os.environ.get("TABLE_MEMBERShips", os.environ.get("TABLE_MEMBERSHIPS", "GroupMemberships")),
            table_events=os.environ.get("TABLE_EVENTS", "Events"),
            table_event_participants=os.environ.get("TABLE_EVENT_PARTICIPANTS", "EventParticipants"),
            table_event_restrictions=os.environ.get("TABLE_EVENT_RESTRICTIONS", "EventRestrictions"),
            table_preferences=os.environ.get("TABLE_PREFERENCES", "Preferences"),
            table_assignments=os.environ.get("TABLE_ASSIGNMENTS", "Assignments"),
            table_assignment_history=os.environ.get("TABLE_ASSIGNMENT_HISTORY", "AssignmentHistory"),
            table_audit_logs=os.environ.get("TABLE_AUDIT_LOGS", "AuditLogs"),
            table_delivery_addresses=os.environ.get("TABLE_DELIVERY_ADDRESSES", "DeliveryAddresses"),
            table_gifts=os.environ.get("TABLE_GIFTS", "Gifts"),
            table_guesses=os.environ.get("TABLE_GUESSES", "SantaGuesses"),
            table_chat_rooms=os.environ.get("TABLE_CHAT_ROOMS", "ChatRooms"),
            table_messages=os.environ.get("TABLE_MESSAGES", "Messages"),
            table_websocket_connections=os.environ.get("TABLE_WEBSOCKET_CONNECTIONS", "WebSocketConnections"),
            table_notifications=os.environ.get("TABLE_NOTIFICATIONS", "Notifications"),
            cognito_client_id=os.environ.get("COGNITO_CLIENT_ID", ""),
            cognito_client_secret=os.environ.get("COGNITO_CLIENT_SECRET", ""),
            cognito_user_pool_id=os.environ.get("COGNITO_USER_POOL_ID", ""),
            cognito_region=os.environ.get("COGNITO_REGION", region),
            jwt_secret_key=os.environ.get("JWT_SECRET_KEY", ""),
            jwt_algorithm=os.environ.get("JWT_ALGORITHM", "HS256"),
            access_token_expire_minutes=_int("ACCESS_TOKEN_EXPIRE_MINUTES", 1440),
            allow_insecure_local_tokens=_bool("ALLOW_INSECURE_LOCAL_TOKENS", False),
            kms_key_id=os.environ.get("KMS_KEY_ID", ""),
            data_encryption_key=os.environ.get("DATA_ENCRYPTION_KEY", ""),
            ai_provider=os.environ.get("AI_PROVIDER", "bedrock"),
            bedrock_model_id=os.environ.get("BEDROCK_MODEL_ID", "anthropic.claude-3-haiku-20240307-v1:0"),
            bedrock_region=os.environ.get("BEDROCK_REGION", region),
            ai_max_tokens=_int("AI_MAX_TOKENS", 800),
            ai_temperature=_float("AI_TEMPERATURE", 0.7),
            ses_sender_email=os.environ.get("SES_SENDER_EMAIL", ""),
            sns_sender_id=os.environ.get("SNS_SENDER_ID", "SecretSanta"),
            sns_otp_topic_arn=os.environ.get("SNS_OTP_TOPIC_ARN", ""),
            max_assignment_retries=_int("MAX_ASSIGNMENT_RETRIES", 25),
            historical_events_ethically_years=_int("HISTORICAL_EVENTS_ETHICALLY_YEARS", 2),
            cors_origins=cors_list,
        )

    @property
    def cors_origins_list(self) -> List[str]:
        """Return configured CORS origins."""
        return self.cors_origins

    @property
    def is_production(self) -> bool:
        """Check if running in production mode."""
        return self.app_env.lower() in {"production", "prod"}

    def full_table_name(self, base_name: str) -> str:
        """Apply optional TABLE_PREFIX to a DynamoDB table name."""
        return f"{self.table_prefix}{base_name}" if self.table_prefix else base_name


@lru_cache
def get_settings() -> Settings:
    """Cached settings instance."""
    return Settings.from_env()


settings = get_settings()
