"""
Custom exceptions for the Secret Santa Platform.
"""


class SecretSantaError(Exception):
    """Base exception for all application errors."""

    def __init__(self, message: str, status_code: int = 500):
        self.message = message
        self.status_code = status_code
        super().__init__(self.message)


class ValidationError(SecretSantaError):
    """Request validation error."""

    def __init__(self, message: str = "Invalid request data"):
        super().__init__(message, status_code=400)


class AuthenticationError(SecretSantaError):
    """Authentication-related errors."""

    def __init__(self, message: str = "Authentication failed"):
        super().__init__(message, status_code=401)


class AuthorizationError(SecretSantaError):
    """Authorization-related errors."""

    def __init__(self, message: str = "You do not have permission to perform this action"):
        super().__init__(message, status_code=403)


class UserNotFoundError(SecretSantaError):
    """User not found error."""

    def __init__(self, message: str = "User not found"):
        super().__init__(message, status_code=404)


class UserAlreadyExistsError(SecretSantaError):
    """User already exists error."""

    def __init__(self, message: str = "User already exists"):
        super().__init__(message, status_code=409)


class InvalidCredentialsError(SecretSantaError):
    """Invalid credentials error."""

    def __init__(self, message: str = "Invalid credentials"):
        super().__init__(message, status_code=401)


class GroupNotFoundError(SecretSantaError):
    """Group not found error."""

    def __init__(self, message: str = "Group not found"):
        super().__init__(message, status_code=404)


class UserNotGroupMemberError(SecretSantaError):
    """User is not a member of the group error."""

    def __init__(self, message: str = "You are not a member of this group"):
        super().__init__(message, status_code=403)


class UserNotGroupAdminError(SecretSantaError):
    """User is not the group administrator error."""

    def __init__(self, message: str = "You are not the group administrator"):
        super().__init__(message, status_code=403)


class EventNotFoundError(SecretSantaError):
    """Event not found error."""

    def __init__(self, message: str = "Event not found"):
        super().__init__(message, status_code=404)


class EventNotActiveError(SecretSantaError):
    """Event is not active error."""

    def __init__(self, message: str = "Event is not currently active"):
        super().__init__(message, status_code=400)


class EventNotFinalizedError(SecretSantaError):
    """Event is not finalized error."""

    def __init__(self, message: str = "Event participants have not been finalized yet"):
        super().__init__(message, status_code=400)


class EventFinalizedError(SecretSantaError):
    """Event is already finalized error."""

    def __init__(self, message: str = "Event is already finalized and cannot be modified in this state"):
        super().__init__(message, status_code=400)


class EventAlreadyStartedError(SecretSantaError):
    """Event has already started error."""

    def __init__(self, message: str = "Event has already started"):
        super().__init__(message, status_code=400)


class AssignmentNotFoundError(SecretSantaError):
    """Assignment not found error."""

    def __init__(self, message: str = "Assignment not found"):
        super().__init__(message, status_code=404)


class AssignmentAlreadyExistsError(SecretSantaError):
    """Assignment already exists error."""

    def __init__(self, message: str = "Assignment already exists for this event"):
        super().__init__(message, status_code=409)


class InvalidAssignmentError(SecretSantaError):
    """Invalid assignment error."""

    def __init__(self, message: str = "Invalid assignment"):
        super().__init__(message, status_code=400)


class NoValidAssignmentPossibleError(SecretSantaError):
    """No valid assignment is possible error."""

    def __init__(self, message: str = "No valid assignment is possible under current constraints"):
        super().__init__(message, status_code=400)


class ConflictError(SecretSantaError):
    """Optimistic locking or state conflict error."""

    def __init__(self, message: str = "Concurrent modification detected, please retry"):
        super().__init__(message, status_code=409)


class AddressNotFoundError(SecretSantaError):
    """Address not found error."""

    def __init__(self, message: str = "Delivery address not found"):
        super().__init__(message, status_code=404)


class InvalidDeliveryStatusError(SecretSantaError):
    """Invalid delivery status error."""

    def __init__(self, message: str = "Invalid delivery status"):
        super().__init__(message, status_code=400)


class GameNotAvailableError(SecretSantaError):
    """Game is not available error."""

    def __init__(self, message: str = "This game is not available yet"):
        super().__init__(message, status_code=400)


class InvalidGuessError(SecretSantaError):
    """Invalid guess error."""

    def __init__(self, message: str = "Invalid guess"):
        super().__init__(message, status_code=400)


class RevealNotYetAllowedError(SecretSantaError):
    """Reveal is not yet allowed error."""

    def __init__(self, message: str = "Reveal is not yet allowed"):
        super().__init__(message, status_code=400)


class PhoneNumberAlreadyRegisteredError(SecretSantaError):
    """Phone number already registered error."""

    def __init__(self, message: str = "Phone number is already registered"):
        super().__init__(message, status_code=409)


class InvalidOTPError(SecretSantaError):
    """Invalid OTP error."""

    def __init__(self, message: str = "Invalid or expired OTP"):
        super().__init__(message, status_code=400)


class RateLimitExceededError(SecretSantaError):
    """Rate limit exceeded error."""

    def __init__(self, message: str = "Too many requests, please try again later"):
        super().__init__(message, status_code=429)


class NotificationAlreadySentError(SecretSantaError):
    """Notification already sent error."""

    def __init__(self, message: str = "Notification has already been sent"):
        super().__init__(message, status_code=400)
