"""
Domain models for the Secret Santa Platform (Amazon DynamoDB).
"""

from app.models.assignment import Assignment, AssignmentHistory, AssignmentStatus, AuditLog
from app.models.chat import ChatRoom, Message
from app.models.delivery import DeliveryAddress, DeliveryStatus, Gift
from app.models.event import Event, EventParticipant, EventRestriction, EventStatus
from app.models.group import Group
from app.models.guess import SantaGuess
from app.models.membership import GroupMembership, MembershipRole
from app.models.notification import Notification, NotificationType
from app.models.preference import Preference, PreferenceProfileReconstructed
from app.models.user import User, UserRole

__all__ = [
    "User",
    "UserRole",
    "Group",
    "GroupMembership",
    "MembershipRole",
    "Event",
    "EventParticipant",
    "EventRestriction",
    "EventStatus",
    "Preference",
    "PreferenceProfileReconstructed",
    "Assignment",
    "AssignmentStatus",
    "AssignmentHistory",
    "AuditLog",
    "DeliveryAddress",
    "DeliveryStatus",
    "Gift",
    "SantaGuess",
    "ChatRoom",
    "Message",
    "Notification",
    "NotificationType",
]
