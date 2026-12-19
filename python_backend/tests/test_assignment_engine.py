"""
Comprehensive tests for the constraint-aware Secret Santa assignment engine
and late participant dropout reassignment mechanism.
"""

import random
import unittest

from app.core.database import set_dynamodb_resource
from app.core.exceptions import ConflictError, NoValidAssignmentPossibleError
from app.services.assignment_engine import (
    AssignmentEngine,
    solve_dropout_reassignment,
    solve_secret_santa_matching,
    validate_assignments,
)
from tests.in_memory_dynamodb import InMemoryDynamoDBResource


class TestAssignmentMatchingAlgorithm(unittest.TestCase):
    def _assert_valid(self, pairs, participants, restricted=None, historical=None):
        restricted = restricted or {}
        historical = historical or {}
        forbidden = {
            u: {u} | set(restricted.get(u, set())) | set(historical.get(u, set()))
            for u in participants
        }
        validate_assignments(pairs, participants, forbidden)

    def test_two_participants_valid(self) -> None:
        participants = ["u1", "u2"]
        pairs = solve_secret_santa_matching(participants, rng=random.Random(1))
        self._assert_valid(pairs, participants)
        self.assertEqual(set(pairs), {("u1", "u2"), ("u2", "u1")})

    def test_two_participants_respects_restriction_never_bypasses(self) -> None:
        participants = ["u1", "u2"]
        with self.assertRaises(NoValidAssignmentPossibleError):
            solve_secret_santa_matching(participants, restricted_pairs={"u1": {"u2"}})

    def test_two_participants_respects_historical_exclusion_never_bypasses(self) -> None:
        participants = ["u1", "u2"]
        with self.assertRaises(NoValidAssignmentPossibleError):
            solve_secret_santa_matching(participants, historical_exclusions={"u2": {"u1"}})

    def test_three_participants_with_one_way_restriction(self) -> None:
        participants = ["A", "B", "C"]
        restricted = {"A": {"B"}}  # A must not draw B -> forced cycle A->C->B->A
        pairs = solve_secret_santa_matching(participants, restricted_pairs=restricted, rng=random.Random(42))
        self._assert_valid(pairs, participants, restricted=restricted)
        self.assertEqual(dict(pairs)["A"], "C")

    def test_three_participants_impossible_mutual_restriction(self) -> None:
        participants = ["A", "B", "C"]
        # A <-> B cannot draw each other -> A must draw C, B must draw C (conflict!)
        restricted = {"A": {"B"}, "B": {"A"}}
        with self.assertRaises(NoValidAssignmentPossibleError):
            solve_secret_santa_matching(participants, restricted_pairs=restricted)

    def test_multiple_restrictions_and_historical_exclusions(self) -> None:
        participants = ["A", "B", "C", "D", "E", "F"]
        restricted = {
            "A": {"B", "C"},
            "B": {"A", "C"},  # A & B mutual, plus both can't draw C
            "C": {"D"},
        }
        historical = {
            "D": {"E"},
            "E": {"F"},
            "F": {"A"},
        }
        for seed in range(20):
            pairs = solve_secret_santa_matching(
                participants,
                restricted_pairs=restricted,
                historical_exclusions=historical,
                rng=random.Random(seed),
            )
            self._assert_valid(pairs, participants, restricted=restricted, historical=historical)

    def test_larger_groups_up_to_50(self) -> None:
        for size in (10, 25, 50):
            participants = [f"u_{i}" for i in range(size)]
            # Couple pairs: (0,1), (2,3), (4,5) mutual restrictions + historical ring shift
            restricted = {
                "u_0": {"u_1"}, "u_1": {"u_0"},
                "u_2": {"u_3"}, "u_3": {"u_2"},
                "u_4": {"u_5"}, "u_5": {"u_4"},
            }
            historical = {f"u_{i}": {f"u_{(i + 1) % size}"} for i in range(size)}
            pairs = solve_secret_santa_matching(
                participants,
                restricted_pairs=restricted,
                historical_exclusions=historical,
                rng=random.Random(size),
            )
            self._assert_valid(pairs, participants, restricted=restricted, historical=historical)

    def test_halls_condition_impossible_scenario(self) -> None:
        # A, B, C can only give to D (3 Santas, 1 eligible recipient) -> impossible
        participants = ["A", "B", "C", "D", "E"]
        restricted = {
            "A": {"B", "C", "E"},
            "B": {"A", "C", "E"},
            "C": {"A", "B", "E"},
        }
        with self.assertRaises(NoValidAssignmentPossibleError):
            solve_secret_santa_matching(participants, restricted_pairs=restricted)

    def test_repeated_draw_generation_produces_varied_results(self) -> None:
        participants = ["u1", "u2", "u3", "u4", "u5", "u6"]
        draws = {
            tuple(sorted(solve_secret_santa_matching(participants, rng=random.Random(s))))
            for s in range(15)
        }
        self.assertGreater(len(draws), 3)


class TestDropoutReassignmentAlgorithm(unittest.TestCase):
    def test_simple_dropout_preserves_all_unaffected_assignments(self) -> None:
        # Cycle: A -> B -> C -> D -> A
        current = {"A": "B", "B": "C", "C": "D", "D": "A"}
        # B drops out; A (who had B) should now get C (B's old recipient). C and D stay unchanged!
        new_map, changed, preserved = solve_dropout_reassignment(current, "B")
        self.assertEqual(new_map, {"A": "C", "C": "D", "D": "A"})
        self.assertEqual(changed, ["A"])
        self.assertEqual(preserved, 2)

    def test_two_cycle_dropout_repairs_with_single_swap(self) -> None:
        # A <-> B (2-cycle), C <-> D (2-cycle)
        current = {"A": "B", "B": "A", "C": "D", "D": "C"}
        # B drops out: A cannot get A! Must minimally swap with one of C or D.
        new_map, changed, preserved = solve_dropout_reassignment(current, "B", rng=random.Random(1))
        self.assertEqual(set(new_map.keys()), {"A", "C", "D"})
        self.assertEqual(set(new_map.values()), {"A", "C", "D"})
        for g, r in new_map.items():
            self.assertNotEqual(g, r)
        # Only A and 1 other giver should change; 1 assignment preserved
        self.assertEqual(len(changed), 2)
        self.assertEqual(preserved, 1)

    def test_dropout_respects_restriction_between_old_santa_and_old_recipient(self) -> None:
        # A -> B -> C -> D -> E -> A
        current = {"A": "B", "B": "C", "C": "D", "D": "E", "E": "A"}
        # B drops out, and A is restricted from giving to C!
        restricted = {"A": {"C"}}
        new_map, changed, preserved = solve_dropout_reassignment(
            current, "B", restricted_pairs=restricted, rng=random.Random(7)
        )
        self.assertNotEqual(new_map["A"], "C")
        self.assertEqual(set(new_map.keys()), {"A", "C", "D", "E"})
        self.assertEqual(set(new_map.values()), {"A", "C", "D", "E"})
        for g, r in new_map.items():
            self.assertNotEqual(g, r)
        # Optimal repair swaps A with 1 unaffected participant -> 2 changed, 2 preserved
        self.assertEqual(len(changed), 2)
        self.assertEqual(preserved, 2)

    def test_dropout_with_only_two_participants_raises_impossible(self) -> None:
        current = {"A": "B", "B": "A"}
        with self.assertRaises(NoValidAssignmentPossibleError):
            solve_dropout_reassignment(current, "B")

    def test_generation_failure_restores_assignments_gifts_history_and_event(self) -> None:
        ddb = InMemoryDynamoDBResource()
        set_dynamodb_resource(ddb)
        users_t = ddb.Table("Users")
        parts_t = ddb.Table("EventParticipants")
        for uid in ("u1", "u2", "u3"):
            users_t.put_item(Item={"user_id": uid, "phone_number": f"+91990000000{uid[-1]}", "is_active": True, "phone_verified": True})
            parts_t.put_item(Item={
                "event_participant_id": f"ep_{uid}", "event_id": "evt_fail", "user_id": uid,
                "group_id": "grp_fail", "group_membership_id": f"mem_{uid}", "status": "active",
            })
        ddb.Table("Events").put_item(Item={
            "event_id": "evt_fail", "group_id": "grp_fail", "event_status": "finalized", "version": 1,
        })

        gifts_t = ddb.Table("Gifts")
        original_put = gifts_t.put_item
        failed = {"value": False}

        def fail_first_gift_write(*args, **kwargs):
            if not failed["value"]:
                failed["value"] = True
                raise RuntimeError("simulated gift write failure")
            return original_put(*args, **kwargs)

        gifts_t.put_item = fail_first_gift_write
        engine = AssignmentEngine()
        with self.assertRaisesRegex(RuntimeError, "simulated gift write failure"):
            engine.generate_assignments("evt_fail", actor_user_id="u1")

        self.assertEqual(ddb.Table("Assignments").scan()["Items"], [])
        self.assertEqual(ddb.Table("Gifts").scan()["Items"], [])
        self.assertEqual(ddb.Table("AssignmentHistory").scan()["Items"], [])
        event = ddb.Table("Events").get_item(Key={"event_id": "evt_fail"})["Item"]
        self.assertEqual(event["event_status"], "finalized")
        self.assertEqual(event["version"], 1)

    def test_dropout_failure_restores_participant_gift_history_assignments_and_version(self) -> None:
        ddb = InMemoryDynamoDBResource()
        set_dynamodb_resource(ddb)
        users_t = ddb.Table("Users")
        parts_t = ddb.Table("EventParticipants")
        for uid in ("u1", "u2", "u3", "u4"):
            users_t.put_item(Item={"user_id": uid, "phone_number": f"+91990000000{uid[-1]}", "is_active": True, "phone_verified": True})
            parts_t.put_item(Item={
                "event_participant_id": f"ep_{uid}", "event_id": "evt_drop_fail", "user_id": uid,
                "group_id": "grp_drop_fail", "group_membership_id": f"mem_{uid}", "status": "active",
            })
        ddb.Table("Events").put_item(Item={
            "event_id": "evt_drop_fail", "group_id": "grp_drop_fail", "event_status": "finalized",
            "is_revealed": False, "version": 1,
        })
        engine = AssignmentEngine()
        engine.generate_assignments("evt_drop_fail", actor_user_id="u1")

        def snapshot(table_name):
            return sorted(ddb.Table(table_name).scan()["Items"], key=lambda item: repr(item))

        before_assignments = snapshot("Assignments")
        before_gifts = snapshot("Gifts")
        before_history = snapshot("AssignmentHistory")
        before_participants = snapshot("EventParticipants")
        before_version = ddb.Table("Events").get_item(Key={"event_id": "evt_drop_fail"})["Item"]["version"]

        gifts_t = ddb.Table("Gifts")
        original_update = gifts_t.update_item
        failed = {"value": False}

        def fail_first_gift_update(*args, **kwargs):
            if not failed["value"]:
                failed["value"] = True
                raise RuntimeError("simulated dropout gift update failure")
            return original_update(*args, **kwargs)

        gifts_t.update_item = fail_first_gift_update
        with self.assertRaisesRegex(RuntimeError, "simulated dropout gift update failure"):
            engine.handle_participant_dropout("evt_drop_fail", "u4", actor_user_id="u4")

        self.assertEqual(snapshot("Assignments"), before_assignments)
        self.assertEqual(snapshot("Gifts"), before_gifts)
        self.assertEqual(snapshot("AssignmentHistory"), before_history)
        self.assertEqual(snapshot("EventParticipants"), before_participants)
        after_version = ddb.Table("Events").get_item(Key={"event_id": "evt_drop_fail"})["Item"]["version"]
        self.assertEqual(after_version, before_version)

    def test_dynamodb_dropout_and_optimistic_locking(self) -> None:
        ddb = InMemoryDynamoDBResource()
        set_dynamodb_resource(ddb)

        users_t = ddb.Table("Users")
        events_t = ddb.Table("Events")
        parts_t = ddb.Table("EventParticipants")
        for uid in ("u1", "u2", "u3", "u4"):
            users_t.put_item(Item={
                "user_id": uid,
                "phone_number": f"+91990000000{uid[-1]}",
                "name": f"User {uid}",
                "phone_verified": True,
                "is_active": True,
            })
            parts_t.put_item(Item={
                "event_participant_id": f"ep_{uid}",
                "event_id": "evt_1",
                "user_id": uid,
                "group_id": "grp_1",
                "group_membership_id": f"mem_{uid}",
                "status": "active",
            })

        events_t.put_item(Item={
            "event_id": "evt_1",
            "group_id": "grp_1",
            "event_name": "Holiday Exchange",
            "event_status": "finalized",
            "is_revealed": False,
            "version": 1,
            "created_by": "u1",
        })

        engine = AssignmentEngine()
        res = engine.generate_assignments("evt_1", actor_user_id="u1")
        self.assertTrue(res.success)
        self.assertEqual(len(res.assignments), 4)

        before_map = {
            a["santa_user_id"]: a["recipient_user_id"]
            for a in ddb.Table("Assignments").scan()["Items"]
        }

        summary = engine.handle_participant_dropout("evt_1", "u4", actor_user_id="u4", reason="Traveling")
        self.assertEqual(summary["remaining_participants"], 3)
        self.assertGreaterEqual(summary["preserved_count"], 1)

        after_items = ddb.Table("Assignments").scan()["Items"]
        after_active = {
            a["santa_user_id"]: a["recipient_user_id"]
            for a in after_items
            if a["assignment_status"] != "withdrawn"
        }
        self.assertEqual(set(after_active.keys()), {"u1", "u2", "u3"})
        self.assertEqual(set(after_active.values()), {"u1", "u2", "u3"})
        for s, r in after_active.items():
            self.assertNotEqual(s, r)

        # Verify withdrawn assignment marked withdrawn and audit log recorded
        withdrawn_rec = ddb.Table("Assignments").get_item(Key={"event_id": "evt_1", "santa_user_id": "u4"})["Item"]
        self.assertEqual(withdrawn_rec["assignment_status"], "withdrawn")
        logs = ddb.Table("AuditLogs").scan()["Items"]
        self.assertTrue(any(l["action"] == "participant_dropout_reassigned" for l in logs))

        # Verify notifications sent ONLY to affected Santas
        changed_santas = {s for s, r in after_active.items() if before_map[s] != r}
        notifs = [
            n for n in ddb.Table("Notifications").scan()["Items"]
            if n["notification_type"] == "assignment_reassigned"
        ]
        self.assertEqual({n["user_id"] for n in notifs}, changed_santas)


if __name__ == "__main__":
    unittest.main()
