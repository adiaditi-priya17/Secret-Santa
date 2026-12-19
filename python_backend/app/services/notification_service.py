"""
Notification & Scheduled Reminder Service (DynamoDB + Amazon SES + Amazon EventBridge).
"""

from datetime import datetime, timedelta, timezone
import logging
from typing import Any, Dict, List, Optional
import uuid

from app.core.config import get_settings
from app.core.database import (
    Key,
    from_dynamodb_compatible,
    get_table,
    query_all,
    to_dynamodb_compatible,
)
from app.core.exceptions import AuthorizationError, ValidationError
from app.models.notification import Notification, NotificationType

logger = logging.getLogger(__name__)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class NotificationService:
    """Handles in-app notifications, optional SES emails, and EventBridge deadline reminders."""

    def __init__(self, ses_client: Optional[Any] = None) -> None:
        self.settings = get_settings()
        self._ses_client = ses_client
        self.table_notifications = get_table("table_notifications")
        self.table_users = get_table("table_users")
        self.table_events = get_table("table_events")
        self.table_participants = get_table("table_event_participants")

    def _get_ses_client(self) -> Optional[Any]:
        if self._ses_client is not None:
            return self._ses_client
        if not self.settings.ses_sender_email:
            return None
        try:
            import boto3
            self._ses_client = boto3.client("ses", region_name=self.settings.aws_region)
            return self._ses_client
        except Exception as exc:
            logger.warning("SES client unavailable: %s", exc)
            return None

    def send_notification(
        self,
        user_id: str,
        notification_type: str,
        title: str,
        message: str,
        event_id: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
        send_email: bool = False,
    ) -> Dict[str, Any]:
        """Persist an in-app notification and optionally send an email via Amazon SES."""
        now = _utc_iso()
        notif_id = f"notif_{uuid.uuid4().hex[:12]}"
        method = "in_app"
        channel_confirmed = "confirmed"

        if send_email and self.settings.ses_sender_email:
            user_item = self.table_users.get_item(Key={"user_id": user_id}).get("Item") or {}
            recipient_email = user_item.get("email")
            ses = self._get_ses_client()
            if recipient_email and ses is not None:
                try:
                    ses.send_email(
                        Source=self.settings.ses_sender_email,
                        Destination={"ToAddresses": [recipient_email]},
                        Message={
                            "Subject": {"Data": title, "Charset": "UTF-8"},
                            "Body": {"Text": {"Data": message, "Charset": "UTF-8"}},
                        },
                    )
                    method = "email"
                    channel_confirmed = "confirmed"
                except Exception as exc:
                    logger.warning("SES send_email failed for user %s: %s", user_id, exc)
                    channel_confirmed = "failed"

        notif = Notification(
            notification_id=notif_id,
            user_id=user_id,
            created_at_id=f"{now}#{notif_id}",
            notification_type=notification_type,
            title=title,
            message=message,
            event_id=event_id,
            metadata=metadata or {},
            method=method,
            channel_confirmed=channel_confirmed,
            is_read=False,
            created_at=now,
        )
        item = to_dynamodb_compatible(notif.to_dynamodb())
        self.table_notifications.put_item(Item=item)
        return from_dynamodb_compatible(item)

    def list_user_notifications(
        self,
        user_id: str,
        unread_only: bool = False,
        limit: int = 50,
    ) -> List[Dict[str, Any]]:
        """Query notifications for a user sorted newest first."""
        resp = self.table_notifications.query(
            KeyConditionExpression=Key("user_id").eq(user_id),
            ScanIndexForward=False,
            Limit=limit,
        )
        items = [from_dynamodb_compatible(i) for i in resp.get("Items", [])]
        if unread_only:
            items = [i for i in items if not i.get("is_read", False)]
        return items

    def mark_as_read(self, user_id: str, notification_id: str) -> Dict[str, Any]:
        """Mark a single notification as read after verifying ownership."""
        resp = self.table_notifications.query(
            IndexName="NotificationIdIndex",
            KeyConditionExpression=Key("notification_id").eq(notification_id),
        )
        items = resp.get("Items", [])
        if not items:
            raise ValidationError("Notification not found")
        notif = items[0]
        if notif.get("user_id") != user_id:
            raise AuthorizationError("You may only update your own notifications")

        now = _utc_iso()
        updated = self.table_notifications.update_item(
            Key={"user_id": user_id, "created_at_id": notif["created_at_id"]},
            UpdateExpression="SET is_read = :r, read_at = :now",
            ExpressionAttributeValues={":r": True, ":now": now},
            ReturnValues="ALL_NEW",
        )
        return from_dynamodb_compatible(updated.get("Attributes") or {**notif, "is_read": True, "read_at": now})

    def mark_all_as_read(self, user_id: str) -> int:
        """Mark all unread notifications for user_id as read."""
        unread = self.list_user_notifications(user_id, unread_only=True, limit=200)
        now = _utc_iso()
        for item in unread:
            self.table_notifications.update_item(
                Key={"user_id": user_id, "created_at_id": item["created_at_id"]},
                UpdateExpression="SET is_read = :r, read_at = :now",
                ExpressionAttributeValues={":r": True, ":now": now},
            )
        return len(unread)

    def process_scheduled_reminders(self, event_ids: Optional[List[str]] = None) -> Dict[str, Any]:
        """
        Process deadline reminders triggered by Amazon EventBridge Scheduler.

        Checks upcoming participation deadlines, gift delivery deadlines, and reveal dates
        within the next 24 hours for supplied events (or active events).
        """
        now = datetime.now(timezone.utc)
        horizon = now + timedelta(hours=24)
        reminders_sent = 0

        events_to_check: List[Dict[str, Any]] = []
        if event_ids:
            for eid in event_ids:
                item = self.table_events.get_item(Key={"event_id": eid}).get("Item")
                if item:
                    events_to_check.append(item)
        else:
            # Scan is only used here in background EventBridge cron if no event_ids filter provided
            scan_resp = self.table_events.scan()
            events_to_check = scan_resp.get("Items", [])

        for ev in events_to_check:
            status = ev.get("event_status", "")
            if status in {"completed", "cancelled"}:
                continue

            checks = [
                ("participation_deadline", "Participation deadline approaching"),
                ("gift_delivery_deadline", "Gift delivery deadline approaching"),
                ("reveal_date", "Secret Santa reveal is coming up"),
            ]
            for field_name, title in checks:
                dt_raw = ev.get(field_name)
                if not dt_raw:
                    continue
                try:
                    dt = datetime.fromisoformat(str(dt_raw).replace("Z", "+00:00"))
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                except ValueError:
                    continue
                if now <= dt <= horizon:
                    participants = query_all(
                        self.table_participants,
                        KeyConditionExpression=Key("event_id").eq(ev["event_id"]),
                    )
                    for part in participants:
                        if part.get("status", "active") != "active":
                            continue
                        self.send_notification(
                            user_id=part["user_id"],
                            notification_type=NotificationType.DEADLINE_REMINDER.value,
                            title=f"{title}: {ev.get('event_name', 'Secret Santa')}",
                            message=f"Reminder: {field_name.replace('_', ' ')} is on {dt.isoformat()}.",
                            event_id=ev["event_id"],
                            send_email=True,
                        )
                        reminders_sent += 1

        return {"events_checked": len(events_to_check), "reminders_sent": reminders_sent}
