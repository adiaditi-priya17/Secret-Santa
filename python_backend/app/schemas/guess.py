"""
Guess-related Pydantic schemas.
"""

from typing import List, Optional

from pydantic import BaseModel, Field


class SantaGuessSubmitRequest(BaseModel):
    """Request schema for submitting a guess."""

    event_id: str = Field(..., min_length=1)
    guessed_santa_user_id: str = Field(..., min_length=1)
    guess_note: Optional[str] = Field(None, max_length=500)


class SantaGuessResponse(BaseModel):
    """Response schema for a single guess."""

    guess_id: str
    event_id: str
    recipient_user_id: str
    guessed_santa_user_id: str
    guessed_santa_name: Optional[str] = None
    guess_note: Optional[str] = None
    guess_count: int
    is_revealed: bool
    submitted_at: Optional[str] = None


class GuessesListResponse(BaseModel):
    """Response schema for list of guesses."""

    total_guesses: int
    guesses: List[SantaGuessResponse]


class GuessingStatusResponse(BaseModel):
    """Response schema for guessing game status."""

    is_available: bool
    can_submit_guess: bool
    max_guesses: int
    current_guess_count: int
    delivery_confirmed: bool
    event_status: str
    is_revealed: bool
