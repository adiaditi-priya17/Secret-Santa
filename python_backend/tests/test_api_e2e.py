"""
End-to-end AWS Lambda + API Gateway integration tests using InMemoryDynamoDBResource
and mocked Amazon Bedrock / EventBridge events.
"""

import json
import unittest
from datetime import datetime, timedelta, timezone

from amplify.functions.app import lambda_handler
from app.core.database import set_dynamodb_resource
from app.core.security import SecurityUtils
from app.services.ai_recommendation import GiftRecommendationEngine, reset_recommendation_engine
import app.services.ai_recommendation as ai_rec_mod
from tests.in_memory_dynamodb import InMemoryDynamoDBResource


def _api_event(
    method: str,
    path: str,
    body=None,
    token: str = "",
    cognito_claims=None,
    query=None,
):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    event = {
        "httpMethod": method,
        "rawPath": f"/v1{path}" if not path.startswith("/v1") else path,
        "headers": headers,
        "queryStringParameters": query or {},
        "body": json.dumps(body) if body is not None else "",
        "requestContext": {},
    }
    if cognito_claims:
        event["requestContext"]["authorizer"] = {"claims": cognito_claims}
    return event


def _parse_resp(resp):
    return resp["statusCode"], json.loads(resp["body"])


class TestEndToEndAWSBackend(unittest.TestCase):
    def setUp(self) -> None:
        self.ddb = InMemoryDynamoDBResource()
        set_dynamodb_resource(self.ddb)
        reset_recommendation_engine()

    def _register_and_verify(self, phone: str, name: str, email: str):
        # 1. Register
        code, data = _parse_resp(
            lambda_handler(_api_event("POST", "/auth/register", {"phone_number": phone, "name": name, "email": email}))
        )
        self.assertEqual(code, 201, data)
        user_id = data["user_id"]

        # 2. Generate known OTP into OTPChallenges table via otp_manager to simulate SMS receipt
        from app.core.security import otp_manager
        otp_code, _ = otp_manager.generate(
            data["phone_number"], code_length=6, otp_table=self.ddb.Table("OTPChallenges")
        )

        # 3. Verify OTP -> receive signed JWT
        code, vdata = _parse_resp(
            lambda_handler(_api_event("POST", "/auth/verify-otp", {"phone_number": phone, "otp": otp_code}))
        )
        self.assertEqual(code, 200, vdata)
        return user_id, vdata["access_token"]

    def test_full_secret_santa_lifecycle_and_privacy(self) -> None:
        # Unauthenticated request must fail with 401
        code, _ = _parse_resp(lambda_handler(_api_event("GET", "/groups")))
        self.assertEqual(code, 401)

        # Register 4 participants
        u1, t1 = self._register_and_verify("9876543210", "Alice", "alice@example.com")
        u2, t2 = self._register_and_verify("9876543211", "Bob", "bob@example.com")
        u3, t3 = self._register_and_verify("9876543212", "Charlie", "charlie@example.com")
        u4, t4 = self._register_and_verify("9876543213", "Diana", "diana@example.com")
        tokens = {u1: t1, u2: t2, u3: t3, u4: t4}

        # Verify Cognito-style claims auth works too (profile GET/PATCH)
        code, me_data = _parse_resp(
            lambda_handler(
                _api_event("GET", "/auth/me", cognito_claims={"sub": u1, "phone_number": "+919876543210"})
            )
        )
        self.assertEqual(code, 200)
        self.assertEqual(me_data["user"]["user_id"], u1)

        code, _ = _parse_resp(
            lambda_handler(_api_event("PATCH", "/auth/me", {"name": "Alice Cooper"}, token=t1))
        )
        self.assertEqual(code, 200)

        # Group creation & joining
        code, gdata = _parse_resp(
            lambda_handler(_api_event("POST", "/groups", {"group_name": "Friends 2026", "description": "Holiday"}, token=t1))
        )
        self.assertEqual(code, 201, gdata)
        group_id = gdata["group"]["group_id"]
        inv_code = gdata["group"]["invitation_code"]

        for uid, tok in ((u2, t2), (u3, t3), (u4, t4)):
            c, jdata = _parse_resp(
                lambda_handler(_api_event("POST", "/groups/join", {"invitation_code": inv_code}, token=tok))
            )
            self.assertEqual(c, 200, jdata)

        # Non-member check on group
        u_outsider, t_outsider = self._register_and_verify("9876543299", "Eve", "eve@example.com")
        code, _ = _parse_resp(lambda_handler(_api_event("GET", f"/groups/{group_id}", token=t_outsider)))
        self.assertEqual(code, 403)

        # Create event with deadline within 24h to test EventBridge reminders later
        now = datetime.now(timezone.utc)
        code, edata = _parse_resp(
            lambda_handler(
                _api_event(
                    "POST",
                    "/events",
                    {
                        "group_id": group_id,
                        "event_name": "Winter Gift Swap",
                        "minimum_budget": 400,
                        "maximum_budget": 1200,
                        "start_date": now.isoformat(),
                        "end_date": (now + timedelta(days=10)).isoformat(),
                        "participation_deadline": (now + timedelta(hours=6)).isoformat(),
                        "gift_delivery_deadline": (now + timedelta(days=7)).isoformat(),
                        "reveal_date": (now + timedelta(days=9)).isoformat(),
                    },
                    token=t1,
                )
            )
        )
        self.assertEqual(code, 201, edata)
        event_id = edata["event"]["event_id"]

        # Add mutual restriction between Alice (u1) and Bob (u2)
        code, _ = _parse_resp(
            lambda_handler(
                _api_event(
                    "POST",
                    f"/events/{event_id}/restrictions",
                    {"giver_user_id": u1, "excluded_recipient_user_id": u2, "mutual": True, "reason": "Spouses"},
                    token=t1,
                )
            )
        )
        self.assertEqual(code, 201)

        # Submit preferences + wishlist + dislikes for each participant
        for uid, tok in tokens.items():
            c, pdata = _parse_resp(
                lambda_handler(
                    _api_event(
                        "POST",
                        f"/events/{event_id}/preferences/me",
                        {
                            "answers": {"favorite_hobby": "reading books"},
                            "interests": ["Reading", "Coffee"],
                            "wishlist": ["Kindle Case", "Pour-over Dripper"],
                            "likes": ["Dark Chocolate"],
                            "dislikes": ["Perfume"],
                        },
                        token=tok,
                    )
                )
            )
            self.assertEqual(c, 200, pdata)

        # Check preference summary & analysis
        code, psum = _parse_resp(lambda_handler(_api_event("GET", f"/events/{event_id}/preferences", token=t1)))
        self.assertEqual(code, 200)
        self.assertEqual(psum["completed_preferences"], 4)
        self.assertTrue(psum["is_all_completed"])

        # Finalize participants (non-admin u2 must be rejected)
        code, _ = _parse_resp(
            lambda_handler(
                _api_event("POST", f"/events/{event_id}/finalize-participants", {"participant_ids": [u1, u2, u3, u4]}, token=t2)
            )
        )
        self.assertEqual(code, 403)

        code, fdata = _parse_resp(
            lambda_handler(
                _api_event("POST", f"/events/{event_id}/finalize-participants", {"participant_ids": [u1, u2, u3, u4]}, token=t1)
            )
        )
        self.assertEqual(code, 200, fdata)

        # Generate assignments -> MUST NOT expose full assignments list even to organizer!
        code, adata = _parse_resp(
            lambda_handler(_api_event("POST", "/assignments/generate", {"event_id": event_id}, token=t1))
        )
        self.assertEqual(code, 200, adata)
        self.assertEqual(adata["total_assignments"], 4)
        self.assertNotIn("assignments", adata)

        # Each user retrieves ONLY their own recipient
        pairings = {}
        for uid, tok in tokens.items():
            # Even if a malicious user passes user_id in query, it MUST be ignored
            c, my_asg = _parse_resp(
                lambda_handler(_api_event("GET", "/assignments/me", token=tok, query={"event_id": event_id, "user_id": u1}))
            )
            self.assertEqual(c, 200, my_asg)
            asg = my_asg["assignment"]
            self.assertEqual(asg["santa_user_id"], uid)
            pairings[uid] = asg["recipient_user_id"]

        # Verify restrictions respected (u1 != u2 and u2 != u1)
        self.assertNotEqual(pairings[u1], u2)
        self.assertNotEqual(pairings[u2], u1)
        self.assertEqual(len(set(pairings.values())), 4)
        for g, r in pairings.items():
            self.assertNotEqual(g, r)

        # Outsider cannot view assignments
        code, _ = _parse_resp(
            lambda_handler(_api_event("GET", "/assignments/me", token=t_outsider, query={"event_id": event_id}))
        )
        self.assertEqual(code, 403)

        # Test AI Recommendations with mocked Amazon Bedrock client AND fallback
        class MockBedrockClient:
            def converse(self, **kwargs):
                return {
                    "output": {
                        "message": {
                            "content": [{
                                "text": json.dumps([
                                    {
                                        "gift_name": "Custom Kindle Sleeve",
                                        "gift_category": "Technology",
                                        "estimated_price": 750,
                                        "why_the_recipient_will_like_it": "Matches Kindle Case on wishlist",
                                        "personalization_ideas": ["Monogram initials"],
                                        "budget_friendly": True,
                                        "product_links": [],
                                    }
                                ])
                            }]
                        }
                    }
                }

        ai_rec_mod._recommendation_engine = GiftRecommendationEngine(bedrock_client=MockBedrockClient())
        code, rec_data = _parse_resp(
            lambda_handler(_api_event("POST", "/recommendations/generate", {"event_id": event_id}, token=t1))
        )
        self.assertEqual(code, 200, rec_data)
        self.assertEqual(rec_data["source"], "bedrock")
        self.assertEqual(rec_data["recipient_user_id"], pairings[u1])

        # Fallback recommendations when Bedrock is unavailable
        ai_rec_mod._recommendation_engine = GiftRecommendationEngine(bedrock_client=None)
        ai_rec_mod._recommendation_engine.settings.ai_provider = "fallback"
        code, fb_data = _parse_resp(
            lambda_handler(_api_event("GET", "/recommendations/my-recommendations", token=t1, query={"event_id": event_id}))
        )
        self.assertEqual(code, 200, fb_data)
        self.assertEqual(fb_data["source"], "fallback")
        self.assertEqual(len(fb_data["suggestions"]), 5)
        for s in fb_data["suggestions"]:
            self.assertNotIn("perfume", s["gift_name"].lower())

        # Delivery address privacy: Alice sets her address, decrypts her own, Bob (or her Santa) CANNOT see street address!
        code, addr_resp = _parse_resp(
            lambda_handler(
                _api_event(
                    "POST",
                    "/delivery/address",
                    {
                        "event_id": event_id,
                        "recipient_name": "Alice Cooper",
                        "address": "221B Baker Street, Apt 4",
                        "city": "Bengaluru",
                        "state": "KA",
                        "pin_code": "560001",
                        "phone_number": "+919876543210",
                        "delivery_instructions": "Ring doorbell twice",
                    },
                    token=t1,
                )
            )
        )
        self.assertEqual(code, 200, addr_resp)
        self.assertNotEqual(addr_resp["address"], "221B Baker Street, Apt 4")

        # Alice decrypts her own address
        code, dec_resp = _parse_resp(
            lambda_handler(_api_event("GET", "/delivery/my-address", token=t1, query={"event_id": event_id}))
        )
        self.assertEqual(code, 200, dec_resp)
        self.assertEqual(dec_resp["address"], "221B Baker Street, Apt 4")
        self.assertEqual(dec_resp["pin_code"], "560001")

        # Alice's Santa checks readiness -> sees ONLY city/state, NEVER street address/PIN/phone!
        alice_santa = next(g for g, r in pairings.items() if r == u1)
        code, ready_resp = _parse_resp(
            lambda_handler(
                _api_event("GET", "/delivery/recipient-readiness", token=tokens[alice_santa], query={"event_id": event_id})
            )
        )
        self.assertEqual(code, 200, ready_resp)
        self.assertEqual(ready_resp["city"], "Bengaluru")
        self.assertNotIn("221B Baker Street", json.dumps(ready_resp))
        self.assertNotIn("560001", json.dumps(ready_resp))

        # Guess Your Santa locked before delivery
        code, gstat = _parse_resp(
            lambda_handler(_api_event("GET", "/guesses/status", token=t1, query={"event_id": event_id}))
        )
        self.assertEqual(code, 200)
        self.assertFalse(gstat["availability"]["is_available"])

        # Alice's Santa dispatches & marks gift delivered
        gift_id = f"gift_{event_id}_{alice_santa}"
        code, dresp = _parse_resp(
            lambda_handler(
                _api_event(
                    "POST",
                    f"/delivery/dispatch/{gift_id}",
                    {"dispatch_status": "delivered", "tracking_reference": "TRK-999"},
                    token=tokens[alice_santa],
                )
            )
        )
        self.assertEqual(code, 200, dresp)

        # Now Guess Your Santa is unlocked for Alice!
        code, gstat2 = _parse_resp(
            lambda_handler(_api_event("GET", "/guesses/status", token=t1, query={"event_id": event_id}))
        )
        self.assertTrue(gstat2["availability"]["is_available"])

        code, gsub = _parse_resp(
            lambda_handler(
                _api_event(
                    "POST",
                    "/guesses/submit",
                    {"event_id": event_id, "guessed_santa_user_id": alice_santa, "guess_note": "Recognized your wrapping!"},
                    token=t1,
                )
            )
        )
        self.assertEqual(code, 200, gsub)

        # Reveal comparison MUST fail before reveal is triggered!
        code, _ = _parse_resp(
            lambda_handler(_api_event("POST", "/guesses/reveal-comparison", {"event_id": event_id}, token=t1))
        )
        self.assertEqual(code, 400)

        # Anonymous Santa <-> Recipient chat
        code, aroom = _parse_resp(
            lambda_handler(
                _api_event("POST", "/chat/rooms", {"room_type": "anonymous_santa", "event_id": event_id, "role": "santa"}, token=tokens[alice_santa])
            )
        )
        self.assertEqual(code, 201, aroom)
        anon_room_id = aroom["room"]["chat_room_id"]
        self.assertNotIn("santa_user_id", aroom["room"])

        code, smsg = _parse_resp(
            lambda_handler(
                _api_event("POST", "/chat/messages", {"chat_room_id": anon_room_id, "message_content": "Ho ho ho!"}, token=tokens[alice_santa])
            )
        )
        self.assertEqual(code, 201, smsg)
        self.assertIsNone(smsg["data"]["sender_user_id"])
        self.assertEqual(smsg["data"]["sender_name"], "Your Secret Santa")

        # Alice reads message without seeing Santa's user_id, while outsider Charlie cannot read it!
        code, lmsg = _parse_resp(
            lambda_handler(_api_event("GET", "/chat/messages", token=t1, query={"chat_room_id": anon_room_id}))
        )
        self.assertEqual(code, 200, lmsg)
        self.assertEqual(lmsg["messages"][0]["sender_name"], "Your Secret Santa")
        self.assertIsNone(lmsg["messages"][0]["sender_user_id"])

        other_user = next(u for u in (u2, u3, u4) if u != alice_santa)
        code, _ = _parse_resp(
            lambda_handler(_api_event("GET", "/chat/messages", token=tokens[other_user], query={"chat_room_id": anon_room_id}))
        )
        self.assertEqual(code, 403)

        # Late dropout:
        # 1) Dropping Charlie (u3) leaves {u1, u2, u4} where u1 <-> u2 are mutually restricted -> mathematically impossible!
        code, impossible_drop = _parse_resp(
            lambda_handler(
                _api_event("POST", "/assignments/dropout", {"event_id": event_id, "reason": "Test impossible"}, token=t3)
            )
        )
        self.assertEqual(code, 400, impossible_drop)

        # 2) Dropping Bob (u2) leaves {u1, u3, u4} with no conflicts -> succeeds cleanly!
        code, drop_resp = _parse_resp(
            lambda_handler(
                _api_event("POST", "/assignments/dropout", {"event_id": event_id, "reason": "Fell ill"}, token=t2)
            )
        )
        self.assertEqual(code, 200, drop_resp)
        self.assertEqual(drop_resp["remaining_participants"], 3)

        # Non-organizer cannot trigger reveal
        code, _ = _parse_resp(
            lambda_handler(_api_event("POST", "/reveal/trigger", {"event_id": event_id, "force": True}, token=t3))
        )
        self.assertEqual(code, 403)

        # Organizer triggers reveal
        code, rev_resp = _parse_resp(
            lambda_handler(_api_event("POST", "/reveal/trigger", {"event_id": event_id, "force": True}, token=t1))
        )
        self.assertEqual(code, 200, rev_resp)
        self.assertTrue(rev_resp["is_revealed"])
        self.assertEqual(len(rev_resp["pairings"]), 3)
        post_dropout_alice_santa = next(p["santa_user_id"] for p in rev_resp["pairings"] if p["recipient_user_id"] == u1)
        expected_correct = 1 if post_dropout_alice_santa == alice_santa else 0
        self.assertEqual(rev_resp["guess_summary"]["correct_guesses"], expected_correct)

        # Notifications & EventBridge scheduled reminder check
        code, nlist = _parse_resp(lambda_handler(_api_event("GET", "/notifications", token=t1)))
        self.assertEqual(code, 200, nlist)
        self.assertGreater(nlist["total"], 0)
        first_nid = nlist["notifications"][0]["notification_id"]
        code, _ = _parse_resp(lambda_handler(_api_event("PATCH", f"/notifications/{first_nid}/read", token=t1)))
        self.assertEqual(code, 200)

        # Simulate EventBridge Scheduled Event invocation
        code, eb_resp = _parse_resp(
            lambda_handler({"source": "aws.events", "detail-type": "Scheduled Event", "detail": {}})
        )
        self.assertEqual(code, 200, eb_resp)


if __name__ == "__main__":
    unittest.main()
