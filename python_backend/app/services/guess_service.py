"""
Guess Your Secret Santa Game Service backed by DynamoDB.
"""

from datetime import datetime, timezone
import logging
from typing import Any, Dict, List, Optional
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
    EventNotFoundError,
    GameNotAvailableError,
    InvalidGuessError,
    RevealNotYetAllowedError,
)
from app.models.delivery import DeliveryStatus
from app.models.event import EventStatus
from app.models.guess import SantaGuess

logger = logging.getLogger(__name__)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class GuessService:
    """Service managing the Guess Your Santa game."""

    def __init__(self) -> None:
        self.table_events = get_table("table_events")
        self.table_guesses = get_table("table_guesses")
        self.table_assignments = get_table("table_assignments")
        self.table_gifts = get_table("table_gifts")
        self.table_users = get_table("table_users")
        self.table_participants = get_table("table_event_participants")

    def check_guess_availability(self, event_id: str, user_id: str) -> Dict[str, Any]:
        """Check whether the guessing game is unlocked and available for this recipient."""
        event_item = self.table_events.get_item(Key={"event_id": event_id}).get("Item")
        if not event_item:
            raise EventNotFoundError()
        event_item = from_dynamodb_compatible(event_item)

        is_revealed = bool(event_item.get("is_revealed", False))
        event_status = event_item.get("event_status", EventStatus.DRAFT.value)
        max_guesses = int(event_item.get("max_guesses", 5))

        # Verify user is an active recipient in this event
        recipient_assignments = query_all(
            self.table_assignments,
            IndexName="RecipientIndex",
            KeyConditionExpression=Key("event_id").eq(event_id) & Key("recipient_user_id").eq(user_id),
        )
        is_recipient = any(a.get("assignment_status") != "withdrawn" for a in recipient_assignments)

        # Check gift delivery confirmation
        delivery_confirmed = False
        if is_recipient:
            gifts = query_all(
                self.table_gifts,
                IndexName="RecipientGiftsIndex",
                KeyConditionExpression=Key("event_id").eq(event_id) & Key("recipient_user_id").eq(user_id),
            )
            delivery_confirmed = any(
                g.get("dispatch_status") == DeliveryStatus.DELIVERED.value
                or bool(g.get("delivery_confirmed_by_recipient", False))
                for g in gifts
            )

        existing_guesses = query_all(
            self.table_guesses,
            IndexName="RecipientGuessesIndex",
            KeyConditionExpression=Key("event_id").eq(event_id) & Key("recipient_user_id").eq(user_id),
        )
        guess_count = len(existing_guesses)

        is_available = (
            event_status == EventStatus.ASSIGNMENTS_GENERATED.value
            and not is_revealed
            and is_recipient
            and delivery_confirmed
        )

        return {
            "event_id": event_id,
            "is_available": is_available,
            "can_submit_guess": is_available and guess_count < max_guesses,
            "max_guesses": max_guesses,
            "current_guess_count": guess_count,
            "delivery_confirmed": delivery_confirmed,
            "event_status": event_status,
            "is_revealed": is_revealed,
        }

    def submit_guess(
        self,
        event_id: str,
        recipient_user_id: str,
        guessed_santa_user_id: str,
        guess_note: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Submit a guess for who the recipient's Secret Santa is."""
        if guessed_santa_user_id == recipient_user_id:
            raise InvalidGuessError("You cannot guess yourself as your Secret Santa")

        availability = self.check_guess_availability(event_id, recipient_user_id)
        if not availability["is_available"]:
            raise GameNotAvailableError(
                "Guessing game is not available until your gift is marked delivered and before the final reveal"
            )
        if not availability["can_submit_guess"]:
            raise InvalidGuessError(
                f"Maximum number of guesses ({availability['max_guesses']}) reached"
            )

        # Verify guessed Santa is an active participant in the event
        part_resp = self.table_participants.get_item(
            Key={"event_id": event_id, "user_id": guessed_santa_user_id}
        )
        part_item = part_resp.get("Item")
        if not part_item or part_item.get("status") != "active":
            raise InvalidGuessError("Guessed user is not an active participant in this event")

        now = _utc_iso()
        guess_count = availability["current_guess_count"] + 1
        guess_id = f"{recipient_user_id}#{now}#{uuid.uuid4().hex[:6]}"
        guess = SantaGuess(
            guess_id=guess_id,
            event_id=event_id,
            recipient_user_id=recipient_user_id,
            guessed_santa_user_id=guessed_santa_user_id,
            guess_note=guess_note,
            max_guesses=availability["max_guesses"],
            guess_count=guess_count,
            is_revealed=False,
            submitted_at=now,
            updated_at=now,
        )
        self.table_guesses.put_item(Item=to_dynamodb_compatible(guess.to_dynamodb()))
        return from_dynamodb_compatible(guess.to_dynamodb())

    def get_my_guesses(self, event_id: str, recipient_user_id: str) -> List[Dict[str, Any]]:
        """Get all guesses submitted by the authenticated recipient for this event."""
        items = query_all(
            self.table_guesses,
            IndexName="RecipientGuessesIndex",
            KeyConditionExpression=Key("event_id").eq(event_id) & Key("recipient_user_id").eq(recipient_user_id),
        )
        items.sort(key=lambda g: g.get("submitted_at", ""), reverse=True)
        result: List[Dict[str, Any]] = []
        for g in items:
            user_item = self.table_users.get_item(Key={"user_id": g["guessed_santa_user_id"]}).get("Item") or {}
            entry = from_dynamodb_compatible(g)
            entry["guessed_santa_name"] = user_item.get("name", "Participant")
            result.append(entry)
        return result

    def compare_guesses_with_actual(self, event_id: str) -> Dict[str, Any]:
        """
        Compare all guesses with actual assignments AFTER reveal.
        Enforces strict privacy: refuses to return actual Santas before is_revealed=True.
        """
        event_item = self.table_events.get_item(Key={"event_id": event_id}).get("Item")
        if not event_item:
            raise EventNotFoundError()
        if not event_item.get("is_revealed", False):
            raise RevealNotYetAllowedError(
                "Actual Secret Santa identities cannot be compared until the event reveal has been triggered"
            )

        all_guesses = query_all(
            self.table_guesses,
            KeyConditionExpression=Key("event_id").eq(event_id),
        )
        all_assignments = query_all(
            self.table_assignments,
            KeyConditionExpression=Key("event_id").eq(event_id),
        )
        actual_by_recipient: Dict[str, str] = {
            a["recipient_user_id"]: a["santa_user_id"]
            for a in all_assignments
            if a.get("assignment_status") != "withdrawn"
        }

        user_cache: Dict[str, str] = {}

        def _user_name(uid: Optional[str]) -> str:
            if not uid:
                return "Unknown"
            if uid not in user_cache:
                u = self.table_users.get_item(Key={"user_id": uid}).get("Item") or {}
                user_cache[uid] = u.get("name") or "Unknown"
            return user_cache[uid]

        # Evaluate latest guess per recipient for leaderboard accuracy
        latest_by_recipient: Dict[str, Dict[str, Any]] = {}
        for g in sorted(all_guesses, key=lambda x: x.get("submitted_at", "")):
            latest_by_recipient[g["recipient_user_id"]] = g

        comparison_results: List[Dict[str, Any]] = []
        correct_guesses = 0
        for g in latest_by_recipient.values():
            rec_id = g["recipient_user_id"]
            actual_santa = actual_by_recipient.get(rec_id)
            was_correct = bool(actual_santa and g["guessed_santa_user_id"] == actual_santa)
            if was_correct:
                correct_guesses += 1
            comparison_results.append({
                "recipient_user_id": rec_id,
                "recipient_name": _user_name(rec_id),
                "guessed_santa_user_id": g["guessed_santa_user_id"],
                "guessed_santa_name": _user_name(g["guessed_santa_user_id"]),
                "actual_santa_user_id": actual_santa,
                "actual_santa_name": _user_name(actual_santa),
                "guess_note": g.get("guess_note", ""),
                "submitted_at": g.get("submitted_at"),
                "was_correct": was_correct,
            })

        total = len(comparison_results)
        return {
            "event_id": event_id,
            "total_guesses": total,
            "correct_guesses": correct_guesses,
            "incorrect_guesses": total - correct_guesses,
            "comparison_results": comparison_results,
            "reveal_performed": True,
        }
