"""
Pydantic schemas for validation and serialization.
"""

from app.schemas.assignment import (
    AssignmentDropoutRequest,
    AssignmentGenerateRequest,
    AssignmentStatusInfo,
    AssignmentStatusResponse,
    HistoricalPairResponse,
    RestrictedPairInput,
    UserAssignmentResponse,
)
from app.schemas.chat import ChatRoomResponse, MessageCreate, MessageResponse
from app.schemas.delivery import (
    DeliveryAddressCreate,
    DeliveryAddressResponse,
    DeliveryStatusUpdate,
    GiftDispatchResponse,
)
from app.schemas.event import (
    EventCreate,
    EventParticipantList,
    EventParticipantUpdate,
    EventResponse,
    EventRestrictionCreate,
    EventStatusResponse,
    EventUpdate,
)
from app.schemas.group import (
    GroupCreate,
    GroupListResponse,
    GroupMembersResponse,
    GroupParticipantResponse,
    GroupResponse,
    GroupUpdate,
    InvitationCode,
)
from app.schemas.guess import (
    GuessesListResponse,
    GuessingStatusResponse,
    SantaGuessResponse,
    SantaGuessSubmitRequest,
)
from app.schemas.preference import (
    PreferenceAnswersRequest,
    PreferenceProfileReconstructed,
    PreferenceProfileResponse,
    PreferenceResponse,
    PreferenceStatusResponse,
)
from app.schemas.recommendation import (
    GiftRecommendationRequest,
    GiftRecommendationResponse,
    GiftSuggestion,
)
from app.schemas.user import (
    OTPVerifyRequest,
    TokenResponse,
    UserLoginRequest,
    UserProfileResponse,
    UserProfileUpdate,
    UserRegisterRequest,
)

__all__ = [
    "UserLoginRequest",
    "UserRegisterRequest",
    "OTPVerifyRequest",
    "UserProfileUpdate",
    "UserProfileResponse",
    "TokenResponse",
    "GroupCreate",
    "GroupUpdate",
    "GroupResponse",
    "GroupListResponse",
    "GroupMembersResponse",
    "GroupParticipantResponse",
    "InvitationCode",
    "EventCreate",
    "EventUpdate",
    "EventResponse",
    "EventRestrictionCreate",
    "EventParticipantUpdate",
    "EventParticipantList",
    "EventStatusResponse",
    "PreferenceAnswersRequest",
    "PreferenceProfileReconstructed",
    "PreferenceProfileResponse",
    "PreferenceResponse",
    "PreferenceStatusResponse",
    "RestrictedPairInput",
    "AssignmentGenerateRequest",
    "AssignmentDropoutRequest",
    "UserAssignmentResponse",
    "AssignmentStatusResponse",
    "AssignmentStatusInfo",
    "HistoricalPairResponse",
    "GiftRecommendationRequest",
    "GiftRecommendationResponse",
    "GiftSuggestion",
    "DeliveryAddressCreate",
    "DeliveryAddressResponse",
    "DeliveryStatusUpdate",
    "GiftDispatchResponse",
    "SantaGuessSubmitRequest",
    "SantaGuessResponse",
    "GuessesListResponse",
    "GuessingStatusResponse",
    "ChatRoomResponse",
    "MessageCreate",
    "MessageResponse",
]
