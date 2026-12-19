"""
Additional tests covering historical exclusions across events, WebSocket chat,
group/event management, SES notifications, and optimistic locking conflicts.
"""

import json
import unittest
from datetime import datetime, timedelta, timezone

from amplify.functions.app import lambda_handler
from app.core.database import set_dynamodb_resource
from app.core.exceptions import ConflictError
from app.core.security import SecurityUtils, otp_manager
from app.services.assignment_engine import AssignmentEngine
from app.services.notification_service import NotificationService
from tests.in_memory_dynamodb import InMemoryDynamoDBResource


def _api(method, path, body=None, token="", query=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return {
        "httpMethod": method,
        "rawPath": f"/v1{path}",
        "headers": headers,
        "queryStringParameters": query or {},
        "body": json.dumps(body) if body is not None else "",
        "requestContext": {},
    }


def _parse(resp):
    return resp["statusCode"], json.loads(resp["body"])


class TestAdditionalFeatures(unittest.TestCase):
    def setUp(self) -> None:
        self.ddb = InMemoryDynamoDBResource()
        set_dynamodb_resource(self.ddb)

    def _create_user(self, phone: str, name: str, email: str):
        _, r = _parse(lambda_handler(_api("POST", "/auth/register", {"phone_number": phone, "name": name, "email": email})))
        otp, _ = otp_manager.generate(r["phone_number"], otp_table=self.ddb.Table("OTPChallenges"))
        _, v = _parse(lambda_handler(_api("POST", "/auth/verify-otp", {"phone_number": phone, "otp": otp})))
        return r["user_id"], v["access_token"]

    def test_historical_exclusions_enforced_across_events(self) -> None:
        u1, t1 = self._create_user("9111111111", "U1", "u1@example.com")
        u2, t2 = self._create_user("9111111112", "U2", "u2@example.com")
        u3, t3 = self._create_user("9111111113", "U3", "u3@example.com")

        _, g = _parse(lambda_handler(_api("POST", "/groups", {"group_name": "Yearly Crew"}, token=t1)))
        gid = g["group"]["group_id"]
        code = g["group"]["invitation_code"]
        lambda_handler(_api("POST", "/groups/join", {"invitation_code": code}, token=t2))
        lambda_handler(_api("POST", "/groups/join", {"invitation_code": code}, token=t3))

        now = datetime.now(timezone.utc)
        ev_payload = {
            "group_id": gid,
            "event_name": "Year 1",
            "start_date": now.isoformat(),
            "end_date": (now + timedelta(days=5)).isoformat(),
            "participation_deadline": (now + timedelta(days=1)).isoformat(),
        }
        _, e1 = _parse(lambda_handler(_api("POST", "/events", ev_payload, token=t1)))
        eid1 = e1["event"]["event_id"]
        lambda_handler(_api("POST", f"/events/{eid1}/finalize-participants", {"participant_ids": [u1, u2, u3]}, token=t1))
        lambda_handler(_api("POST", "/assignments/generate", {"event_id": eid1}, token=t1))

        year1_pairs = {}
        for uid, tok in ((u1, t1), (u2, t2), (u3, t3)):
            _, res = _parse(lambda_handler(_api("GET", "/assignments/me", token=tok, query={"event_id": eid1})))
            year1_pairs[uid] = res["assignment"]["recipient_user_id"]

        # Event 2 in same group must NOT repeat any Year 1 pairing
        ev_payload["event_name"] = "Year 2"
        _, e2 = _parse(lambda_handler(_api("POST", "/events", ev_payload, token=t1)))
        eid2 = e2["event"]["event_id"]
        lambda_handler(_api("POST", f"/events/{eid2}/finalize-participants", {"participant_ids": [u1, u2, u3]}, token=t1))
        c, _ = _parse(lambda_handler(_api("POST", "/assignments/generate", {"event_id": eid2}, token=t1)))
        self.assertEqual(c, 200)

        for uid, tok in ((u1, t1), (u2, t2), (u3, t3)):
            _, res = _parse(lambda_handler(_api("GET", "/assignments/me", token=tok, query={"event_id": eid2})))
            self.assertNotEqual(res["assignment"]["recipient_user_id"], year1_pairs[uid])

        # Event 3 with 3 people: every Santa has already gifted BOTH other people -> impossible!
        ev_payload["event_name"] = "Year 3"
        _, e3 = _parse(lambda_handler(_api("POST", "/events", ev_payload, token=t1)))
        eid3 = e3["event"]["event_id"]
        lambda_handler(_api("POST", f"/events/{eid3}/finalize-participants", {"participant_ids": [u1, u2, u3]}, token=t1))
        c3, err3 = _parse(lambda_handler(_api("POST", "/assignments/generate", {"event_id": eid3}, token=t1)))
        self.assertEqual(c3, 400, err3)

    def test_websocket_chat_and_group_management(self) -> None:
        u1, t1 = self._create_user("9222222221", "Admin", "adm@example.com")
        u2, t2 = self._create_user("9222222222", "Member", "mem@example.com")

        _, g = _parse(lambda_handler(_api("POST", "/groups", {"group_name": "Office"}, token=t1)))
        gid = g["group"]["group_id"]
        inv = g["group"]["invitation_code"]
        lambda_handler(_api("POST", "/groups/join", {"invitation_code": inv}, token=t2))

        # Update group & list members
        c, _ = _parse(lambda_handler(_api("PATCH", f"/groups/{gid}", {"group_name": "Office 2026"}, token=t1)))
        self.assertEqual(c, 200)
        c, mems = _parse(lambda_handler(_api("GET", f"/groups/{gid}/members", token=t2)))
        self.assertEqual(c, 200)
        self.assertEqual(mems["total_members"], 2)

        # WebSocket connect, send message, disconnect on default group room
        room_id = f"room_{gid}"
        c, conn_resp = _parse(
            lambda_handler({
                "requestContext": {"eventType": "CONNECT", "connectionId": "conn_1"},
                "queryStringParameters": {"chat_room_id": room_id, "token": t1},
            })
        )
        self.assertEqual(c, 200, conn_resp)

        c, msg_resp = _parse(
            lambda_handler({
                "requestContext": {"eventType": "MESSAGE", "connectionId": "conn_1"},
                "body": json.dumps({"chat_room_id": room_id, "content": "Welcome everyone!"}),
            })
        )
        self.assertEqual(c, 200, msg_resp)
        msg_id = msg_resp["data"]["message_id"]

        # Admin pins message, then member leaves group
        c, _ = _parse(lambda_handler(_api("PATCH", f"/chat/messages/{msg_id}/pin", {"chat_room_id": room_id, "is_pinned": True}, token=t1)))
        self.assertEqual(c, 200)

        c, _ = _parse(
            lambda_handler({
                "requestContext": {"eventType": "DISCONNECT", "connectionId": "conn_1"},
            })
        )
        self.assertEqual(c, 200)

        c, _ = _parse(lambda_handler(_api("POST", f"/groups/{gid}/leave", token=t2)))
        self.assertEqual(c, 200)

    def test_ses_notification_and_optimistic_lock_conflict(self) -> None:
        u1, _ = self._create_user("9333333331", "One", "one@example.com")
        sent_emails = []

        class MockSES:
            def send_email(self, **kwargs):
                sent_emails.append(kwargs)
                return {"MessageId": "ses-123"}

        svc = NotificationService(ses_client=MockSES())
        svc.settings.ses_sender_email = "noreply@secretsanta.example.com"
        notif = svc.send_notification(
            user_id=u1,
            notification_type="announcement",
            title="Test Email",
            message="Hello Santa!",
            send_email=True,
        )
        self.assertEqual(notif["method"], "email")
        self.assertEqual(len(sent_emails), 1)
        self.assertEqual(sent_emails[0]["Destination"]["ToAddresses"], ["one@example.com"])

        # Optimistic lock conflict check on event version mismatch
        self.ddb.Table("Events").put_item(Item={
            "event_id": "evt_lock",
            "group_id": "grp_lock",
            "event_name": "Lock Test",
            "event_status": "assignments_generated",
            "is_revealed": False,
            "version": 2,
            "created_by": u1,
        })
        self.ddb.Table("Assignments").put_item(Item={"event_id": "evt_lock", "santa_user_id": "a", "recipient_user_id": "b", "assignment_status": "confirmed", "version": 1})
        self.ddb.Table("Assignments").put_item(Item={"event_id": "evt_lock", "santa_user_id": "b", "recipient_user_id": "c", "assignment_status": "confirmed", "version": 1})
        self.ddb.Table("Assignments").put_item(Item={"event_id": "evt_lock", "santa_user_id": "c", "recipient_user_id": "a", "assignment_status": "confirmed", "version": 1})

        engine = AssignmentEngine()
        # Simulate concurrent writer incrementing version mid-flight by wrapping update_item
        orig_update = self.ddb.Table("Events").update_item

        def racing_update(**kwargs):
            # Bump version before conditional check executes
            self.ddb.Table("Events")._items[("evt_lock",)]["version"] = 99
            return orig_update(**kwargs)

        self.ddb.Table("Events").update_item = racing_update
        with self.assertRaises(ConflictError):
            engine.handle_participant_dropout("evt_lock", "c", actor_user_id="c")


if __name__ == "__main__":
    unittest.main()
