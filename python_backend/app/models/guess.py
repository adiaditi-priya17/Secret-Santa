"""
Guess domain model for the "Guess Your Secret Santa" game.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, Optional


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class SantaGuess:
    """SantaGuess stored in SantaGuesses (PK: event_id, SK: guess_id)."""

    guess_id: str
    event_id: str
    recipient_user_id: str
    guessed_santa_user_id: str
    guess_note: Optional[str] = None
    max_guesses: int = 5
    guess_count: int = 1
    is_revealed: bool = False
    submitted_at: str = field(default_factory=_utc_iso)
    updated_at: str = field(default_factory=_utc_iso)

    def to_dynamodb(self) -> Dict[str, Any]:
        item: Dict[str, Any] = {
            "guess_id": self.guess_id,
            "event_id": self.event_id,
            "recipient_user_id": self.recipient_user_id,
            "guessed_santa_user_id": self.guessed_santa_user_id,
            "max_guesses": int(self.max_guesses),
            "guess_count": int(self.guess_count),
            "is_revealed": self.is_revealed,
            "submitted_at": self.submitted_at,
            "updated_at": self.updated_at,
        }
        if self.guess_note is not None:
            item["guess_note"] = self.guess_note
        return item
