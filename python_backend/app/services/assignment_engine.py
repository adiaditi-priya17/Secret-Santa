"""
Constraint-aware Secret Santa assignment and late-dropout engine backed by DynamoDB.

Guarantees:
1. No self-assignment (santa != recipient).
2. Every active participant gives exactly one gift and receives exactly one gift.
3. No duplicate recipients.
4. Participant/organizer-defined restricted pairs (one-way or mutual) are strictly respected.
5. Historical assignment exclusions are strictly respected.
6. Late participant dropout repairs affected assignments with minimum disruption while
   preserving unaffected assignments and never exposing other participants' pairings.
"""

from collections import deque
from datetime import datetime, timezone
import logging
import random
import logging
import secrets
from typing import Any, Dict, List, Optional, Set, Tuple
import uuid

from app.core.config import get_settings
from app.core.database import (
    Key,
    get_dynamodb_client,
    get_table,
    query_all,
    to_dynamodb_compatible,
)
from app.core.exceptions import (
    AssignmentAlreadyExistsError,
    ConflictError,
    EventNotActiveError,
    EventNotFoundError,
    NoValidAssignmentPossibleError,
    ValidationError,
)
from app.models.assignment import Assignment, AssignmentHistory, AssignmentStatus, AuditLog
from app.models.delivery import DeliveryStatus, Gift
from app.models.event import EventStatus
from app.models.notification import NotificationType

logger = logging.getLogger(__name__)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _hopcroft_karp_perfect_matching(
    nodes: List[str], adj: Dict[str, List[str]]
) -> Optional[Dict[str, str]]:
    """
    Find a maximum bipartite matching using Hopcroft-Karp in O(E * sqrt(V)).

    Returns a complete bijection {u: v} if a perfect matching exists, else None.
    """
    pair_u: Dict[str, Optional[str]] = {u: None for u in nodes}
    pair_v: Dict[str, Optional[str]] = {v: None for v in nodes}
    dist: Dict[str, float] = {}
    inf = float("inf")

    def bfs() -> bool:
        queue: deque[str] = deque()
        for u in nodes:
            if pair_u[u] is None:
                dist[u] = 0
                queue.append(u)
            else:
                dist[u] = inf
        found_augmenting = False
        while queue:
            u = queue.popleft()
            for v in adj[u]:
                matched_u = pair_v[v]
                if matched_u is None:
                    found_augmenting = True
                elif dist[matched_u] == inf:
                    dist[matched_u] = dist[u] + 1
                    queue.append(matched_u)
        return found_augmenting

    def dfs(u: str) -> bool:
        for v in adj[u]:
            matched_u = pair_v[v]
            if matched_u is None or (dist[matched_u] == dist[u] + 1 and dfs(matched_u)):
                pair_u[u] = v
                pair_v[v] = u
                return True
        dist[u] = inf
        return False

    matching_size = 0
    while bfs():
        for u in nodes:
            if pair_u[u] is None and dfs(u):
                matching_size += 1

    if matching_size != len(nodes):
        return None
    return {u: v for u, v in pair_u.items() if v is not None}


def _build_forbidden_map(
    participants: List[str],
    restricted_pairs: Optional[Dict[str, Set[str]]] = None,
    historical_exclusions: Optional[Dict[str, Set[str]]] = None,
) -> Dict[str, Set[str]]:
    restricted = restricted_pairs or {}
    historical = historical_exclusions or {}
    forbidden: Dict[str, Set[str]] = {}
    for u in participants:
        forbidden[u] = {u} | set(restricted.get(u, set())) | set(historical.get(u, set()))
    return forbidden


def validate_assignments(
    assignments: List[Tuple[str, str]],
    participants: List[str],
    forbidden: Dict[str, Set[str]],
) -> None:
    """Assert every invariant on a Secret Santa assignment list."""
    expected = set(participants)
    if len(assignments) != len(participants):
        raise NoValidAssignmentPossibleError("Assignment count does not match participant count")
    givers = [g for g, _ in assignments]
    recipients = [r for _, r in assignments]
    if set(givers) != expected or len(givers) != len(expected):
        raise NoValidAssignmentPossibleError("Each participant must give exactly once")
    if set(recipients) != expected or len(recipients) != len(expected):
        raise NoValidAssignmentPossibleError("Each participant must receive exactly once")
    for giver, recipient in assignments:
        if giver == recipient:
            raise NoValidAssignmentPossibleError(f"Self-assignment detected for {giver}")
        if recipient in forbidden.get(giver, set()):
            raise NoValidAssignmentPossibleError(
                f"Forbidden pairing violated: {giver} -> {recipient}"
            )


def solve_secret_santa_matching(
    participants: List[str],
    restricted_pairs: Optional[Dict[str, Set[str]]] = None,
    historical_exclusions: Optional[Dict[str, Set[str]]] = None,
    rng: Optional[random.Random] = None,
) -> List[Tuple[str, str]]:
    """
    Generate a randomized valid Secret Santa matching using Hopcroft-Karp feasibility
    checking + MRV randomized backtracking with forward checking.
    """
    if len(participants) != len(set(participants)):
        raise ValidationError("Duplicate participant IDs provided")
    n = len(participants)
    if n < 2:
        raise NoValidAssignmentPossibleError(
            "At least 2 participants are required to generate assignments"
        )

    rand = rng or random.Random(secrets.randbits(64))
    forbidden = _build_forbidden_map(participants, restricted_pairs, historical_exclusions)

    allowed: Dict[str, List[str]] = {}
    in_degree: Dict[str, int] = {u: 0 for u in participants}
    for u in participants:
        candidates = [v for v in participants if v not in forbidden[u]]
        rand.shuffle(candidates)
        if not candidates:
            raise NoValidAssignmentPossibleError(
                f"Participant '{u}' has no eligible recipients under current restrictions and history"
            )
        allowed[u] = candidates
        for v in candidates:
            in_degree[v] += 1

    for v, deg in in_degree.items():
        if deg == 0:
            raise NoValidAssignmentPossibleError(
                f"Participant '{v}' cannot receive a gift from any eligible Santa under current constraints"
            )

    # Exact polynomial-time feasibility check
    hk_solution = _hopcroft_karp_perfect_matching(participants, allowed)
    if hk_solution is None:
        raise NoValidAssignmentPossibleError(
            "No valid Secret Santa assignment exists without violating restricted pairs or historical exclusions"
        )

    # Randomized MRV backtracking with forward checking for unbiased random draws
    unassigned_santas = set(participants)
    used_recipients: Set[str] = set()
    chosen: Dict[str, str] = {}
    steps = 0
    max_steps = max(5000, n * n * 25)

    def backtrack() -> bool:
        nonlocal steps
        if not unassigned_santas:
            return True
        steps += 1
        if steps > max_steps:
            return False

        # Pick unassigned Santa with Minimum Remaining Values (MRV); tie-break randomly
        best_santa: Optional[str] = None
        best_candidates: List[str] = []
        best_count = n + 1

        shuffled_santas = list(unassigned_santas)
        rand.shuffle(shuffled_santas)
        for s in shuffled_santas:
            avail = [r for r in allowed[s] if r not in used_recipients]
            if not avail:
                return False  # Forward check pruning
            if len(avail) < best_count:
                best_count = len(avail)
                best_santa = s
                best_candidates = avail
                if best_count == 1:
                    break

        assert best_santa is not None
        unassigned_santas.remove(best_santa)
        for recipient in best_candidates:
            used_recipients.add(recipient)
            chosen[best_santa] = recipient
            if backtrack():
                return True
            del chosen[best_santa]
            used_recipients.remove(recipient)
        unassigned_santas.add(best_santa)
        return False

    if backtrack():
        result = [(u, chosen[u]) for u in participants]
    else:
        # Fallback to randomized Hopcroft-Karp solution if step budget exceeded
        result = [(u, hk_solution[u]) for u in participants]

    validate_assignments(result, participants, forbidden)
    return result


def solve_dropout_reassignment(
    current_assignments: Dict[str, str],
    withdrawn_user_id: str,
    restricted_pairs: Optional[Dict[str, Set[str]]] = None,
    historical_exclusions: Optional[Dict[str, Set[str]]] = None,
    rng: Optional[random.Random] = None,
) -> Tuple[Dict[str, str], List[str], int]:
    """
    Repair assignments after a participant drops out while preserving as many
    unaffected assignments as possible.

    Returns:
        (new_assignments_map, changed_santa_ids, preserved_count)
    """
    if withdrawn_user_id not in current_assignments:
        raise ValidationError(f"Participant '{withdrawn_user_id}' does not have an active assignment")

    remaining = [u for u in current_assignments.keys() if u != withdrawn_user_id]
    if len(remaining) < 2:
        raise NoValidAssignmentPossibleError(
            "Cannot reassign after dropout: fewer than 2 active participants remain"
        )

    rand = rng or random.Random(secrets.randbits(64))
    forbidden = _build_forbidden_map(remaining, restricted_pairs, historical_exclusions)

    # Identify who gave to withdrawn user, and who withdrawn user gave to
    old_santa = next(
        (santa for santa, rec in current_assignments.items() if rec == withdrawn_user_id),
        None,
    )
    old_recipient = current_assignments[withdrawn_user_id]

    if old_santa is None or old_recipient not in remaining:
        raise ValidationError("Existing assignment graph is inconsistent for dropout repair")

    # Fast path: 0 unaffected assignments disrupted (only old_santa changes to old_recipient)
    if old_santa != old_recipient and old_recipient not in forbidden[old_santa]:
        new_map = {u: current_assignments[u] for u in remaining}
        new_map[old_santa] = old_recipient
        validate_assignments([(u, new_map[u]) for u in remaining], remaining, forbidden)
        return new_map, [old_santa], len(remaining) - 1

    # General optimal minimum-disruption path: Min-Cost Perfect Bipartite Matching
    # Cost = 0 to keep an existing assignment (for u != old_santa), 1 to change an assignment.
    # Graph indexing:
    # 0 = SOURCE, 1..m = left (santas), m+1..2m = right (recipients), 2m+1 = SINK
    m = len(remaining)
    idx_to_user = list(remaining)
    user_to_idx = {u: i for i, u in enumerate(idx_to_user)}

    source = 0
    sink = 2 * m + 1
    total_nodes = 2 * m + 2

    # Adjacency list: [to, cap, cost, rev]
    graph: List[List[List[int]]] = [[] for _ in range(total_nodes)]

    def add_edge(u_node: int, v_node: int, cap: int, cost: int) -> None:
        graph[u_node].append([v_node, cap, cost, len(graph[v_node])])
        graph[v_node].append([u_node, 0, -cost, len(graph[u_node]) - 1])

    for i in range(m):
        add_edge(source, 1 + i, 1, 0)
        add_edge(1 + m + i, sink, 1, 0)

    for i, santa in enumerate(idx_to_user):
        candidates = [r for r in remaining if r not in forbidden[santa]]
        rand.shuffle(candidates)
        # Try cost-0 edge first when present
        current_rec = current_assignments[santa]
        if santa != old_santa and current_rec in candidates:
            candidates.remove(current_rec)
            candidates.insert(0, current_rec)

        for rec in candidates:
            j = user_to_idx[rec]
            edge_cost = 0 if (santa != old_santa and current_rec == rec) else 1
            add_edge(1 + i, 1 + m + j, 1, edge_cost)

    # Successive shortest augmenting path (SPFA)
    flow = 0
    inf = 10**9
    while flow < m:
        dist = [inf] * total_nodes
        parent_node = [-1] * total_nodes
        parent_edge = [-1] * total_nodes
        in_queue = [False] * total_nodes
        dist[source] = 0
        q: deque[int] = deque([source])
        in_queue[source] = True

        while q:
            u = q.popleft()
            in_queue[u] = False
            for e_idx, (v, cap, cost, _) in enumerate(graph[u]):
                if cap > 0 and dist[u] + cost < dist[v]:
                    dist[v] = dist[u] + cost
                    parent_node[v] = u
                    parent_edge[v] = e_idx
                    if not in_queue[v]:
                        q.append(v)
                        in_queue[v] = True

        if dist[sink] == inf:
            raise NoValidAssignmentPossibleError(
                "No valid reassignment is possible after dropout under current restrictions and history"
            )

        # Augment 1 unit of flow along shortest path
        curr = sink
        while curr != source:
            p = parent_node[curr]
            e_idx = parent_edge[curr]
            rev_idx = graph[p][e_idx][3]
            graph[p][e_idx][1] -= 1
            graph[curr][rev_idx][1] += 1
            curr = p
        flow += 1

    new_map: Dict[str, str] = {}
    for i, santa in enumerate(idx_to_user):
        for v, cap, _, _ in graph[1 + i]:
            if 1 + m <= v < 1 + 2 * m and cap == 0:
                new_map[santa] = idx_to_user[v - (1 + m)]
                break

    validate_assignments([(u, new_map[u]) for u in remaining], remaining, forbidden)

    changed_santas = [u for u in remaining if new_map[u] != current_assignments[u]]
    preserved_count = len(remaining) - len(changed_santas)
    return new_map, changed_santas, preserved_count


class AssignmentResult:
    """Result structure for assignment generation (never serializes full mapping directly to non-authorized callers)."""

    def __init__(
        self,
        success: bool,
        assignments: List[Tuple[str, str]],
        message: str = "",
        audit_log_id: Optional[str] = None,
    ) -> None:
        self.success = success
        self.assignments = assignments
        self.message = message
        self.audit_log_id = audit_log_id


class AssignmentEngine:
    """DynamoDB-backed Secret Santa assignment and dropout engine."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self.table_events = get_table("table_events")
        self.table_participants = get_table("table_event_participants")
        self.table_restrictions = get_table("table_event_restrictions")
        self.table_assignments = get_table("table_assignments")
        self.table_history = get_table("table_assignment_history")
        self.table_users = get_table("table_users")
        self.table_gifts = get_table("table_gifts")
        self.table_audit_logs = get_table("table_audit_logs")
        self.table_notifications = get_table("table_notifications")

    def _get_event(self, event_id: str) -> Dict[str, Any]:
        resp = self.table_events.get_item(Key={"event_id": event_id})
        item = resp.get("Item")
        if not item:
            raise EventNotFoundError()
        return item

    def _get_active_participants(self, event_id: str) -> List[str]:
        rows = query_all(
            self.table_participants,
            KeyConditionExpression=Key("event_id").eq(event_id),
        )
        participants: List[str] = []
        for row in rows:
            if row.get("status", "active") != "active":
                continue
            uid = row["user_id"]
            user_resp = self.table_users.get_item(Key={"user_id": uid})
            user_item = user_resp.get("Item")
            if user_item and user_item.get("is_active", True) and user_item.get("phone_verified", False):
                participants.append(uid)
        return participants

    def _get_restricted_pairs(
        self,
        event_id: str,
        inline_restrictions: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Set[str]]:
        restricted: Dict[str, Set[str]] = {}

        def _add(giver: str, excluded: str, mutual: bool) -> None:
            if giver and excluded and giver != excluded:
                restricted.setdefault(giver, set()).add(excluded)
                if mutual:
                    restricted.setdefault(excluded, set()).add(giver)

        rows = query_all(
            self.table_restrictions,
            KeyConditionExpression=Key("event_id").eq(event_id),
        )
        for r in rows:
            _add(
                r.get("giver_user_id", ""),
                r.get("excluded_recipient_user_id", ""),
                bool(r.get("mutual", False)),
            )

        for r in inline_restrictions or []:
            _add(
                r.get("giver_user_id", ""),
                r.get("excluded_recipient_user_id", ""),
                bool(r.get("mutual", False)),
            )

        return restricted

    def _get_historical_exclusions(self, group_id: str, current_event_id: str) -> Dict[str, Set[str]]:
        cutoff_year = datetime.now(timezone.utc).year - int(self.settings.historical_events_ethically_years)
        rows = query_all(
            self.table_history,
            KeyConditionExpression=Key("group_id").eq(group_id),
        )
        exclusions: Dict[str, Set[str]] = {}
        for row in rows:
            if row.get("previous_event_id") == current_event_id:
                continue
            prev_year = int(row.get("previous_year", 0))
            if prev_year and prev_year < cutoff_year:
                continue
            santa_id = row.get("santa_user_id", "")
            rec_id = row.get("recipient_user_id", "")
            if santa_id and rec_id:
                exclusions.setdefault(santa_id, set()).add(rec_id)
        return exclusions

    def _write_audit_log(
        self,
        event_id: str,
        action: str,
        actor_user_id: str,
        details: Dict[str, Any],
    ) -> str:
        now = _utc_iso()
        log_id = f"{now}#{uuid.uuid4().hex[:8]}"
        audit = AuditLog(
            log_id=log_id,
            event_id=event_id,
            action=action,
            actor_user_id=actor_user_id,
            details=details,
            created_at=now,
        )
        self.table_audit_logs.put_item(Item=to_dynamodb_compatible(audit.to_dynamodb()))
        return log_id

    def _emit_notification(
        self,
        user_id: str,
        event_id: str,
        notification_type: str,
        title: str,
        message: str,
    ) -> None:
        now = _utc_iso()
        notif_id = f"notif_{uuid.uuid4().hex[:12]}"
        item = {
            "notification_id": notif_id,
            "user_id": user_id,
            "created_at_id": f"{now}#{notif_id}",
            "event_id": event_id,
            "notification_type": notification_type,
            "title": title,
            "message": message,
            "metadata": {"event_id": event_id},
            "method": "in_app",
            "channel_confirmed": "confirmed",
            "is_read": False,
            "created_at": now,
        }
        self.table_notifications.put_item(Item=item)

    @staticmethod
    def _snapshot_before_write(table: Any, key: Dict[str, Any], ledger: List[Any]) -> None:
        """Record the current item so a multi-table workflow can be compensated on failure."""
        current = table.get_item(Key=key).get("Item")
        ledger.append((table, dict(key), dict(current) if current else None))

    @staticmethod
    def _rollback_writes(ledger: List[Any]) -> None:
        """Best-effort reverse-order compensation for writes already performed."""
        failures = []
        for table, key, previous in reversed(ledger):
            try:
                if previous is None:
                    table.delete_item(Key=key)
                else:
                    table.put_item(Item=previous)
            except Exception as exc:  # Keep attempting the remaining compensations.
                failures.append(exc)
        if failures:
            logging.getLogger(__name__).error(
                "One or more DynamoDB compensation operations failed (%d failure(s)); manual reconciliation may be required",
                len(failures),
                exc_info=(type(failures[0]), failures[0], failures[0].__traceback__),
            )

    def generate_assignments(
        self,
        event_id: str,
        actor_user_id: str = "system",
        inline_restrictions: Optional[List[Dict[str, Any]]] = None,
        ignore_historical: bool = False,
    ) -> AssignmentResult:
        """
        Generate and persist assignments with optimistic locking and compensating rollback.
        """
        event_item = self._get_event(event_id)
        if event_item.get("event_status") != EventStatus.FINALIZED.value:
            raise EventNotActiveError(
                f"Event must be finalized before generating assignments (current status: {event_item.get('event_status')})"
            )

        existing = query_all(
            self.table_assignments,
            KeyConditionExpression=Key("event_id").eq(event_id),
        )
        if existing:
            raise AssignmentAlreadyExistsError()

        participants = self._get_active_participants(event_id)
        if len(participants) < 2:
            raise NoValidAssignmentPossibleError(
                f"Event must have at least 2 verified active participants (found {len(participants)})"
            )

        restricted_pairs = self._get_restricted_pairs(event_id, inline_restrictions)
        historical_exclusions = (
            {}
            if ignore_historical
            else self._get_historical_exclusions(event_item["group_id"], event_id)
        )

        # Do not persist inline restrictions until a valid draw has been solved.
        now = _utc_iso()
        assignments = solve_secret_santa_matching(
            participants=participants,
            restricted_pairs=restricted_pairs,
            historical_exclusions=historical_exclusions,
        )

        expected_version = int(event_item.get("version", 1))
        current_year = datetime.now(timezone.utc).year
        delivery_deadline = event_item.get("gift_delivery_deadline")

        # Update event status with optimistic locking first
        try:
            self.table_events.update_item(
                Key={"event_id": event_id},
                UpdateExpression="SET event_status = :new_st, #ver = :next_ver, updated_at = :now",
                ConditionExpression="event_status = :expected_st AND #ver = :expected_ver",
                ExpressionAttributeNames={"#ver": "version"},
                ExpressionAttributeValues={
                    ":new_st": EventStatus.ASSIGNMENTS_GENERATED.value,
                    ":expected_st": EventStatus.FINALIZED.value,
                    ":expected_ver": expected_version,
                    ":next_ver": expected_version + 1,
                    ":now": now,
                },
            )
        except Exception as exc:
            if "ConditionalCheckFailed" in type(exc).__name__ or "ConditionalCheckFailed" in str(exc):
                raise ConflictError("Event was modified concurrently; please retry") from exc
            raise

        # Persist all related records with compensating rollback. DynamoDB transactions
        # cannot cover an unbounded event size; this ledger restores prior records if any
        # individual write fails. The event version/status acts as the draw lock.
        write_ledger: List[Any] = []
        try:
            for r in inline_restrictions or []:
                giver = r.get("giver_user_id", "")
                excluded = r.get("excluded_recipient_user_id", "")
                if giver and excluded and giver != excluded:
                    restriction_key = {"event_id": event_id, "restriction_id": f"{giver}#{excluded}"}
                    self._snapshot_before_write(self.table_restrictions, restriction_key, write_ledger)
                    self.table_restrictions.put_item(
                        Item={
                            **restriction_key,
                            "giver_user_id": giver,
                            "excluded_recipient_user_id": excluded,
                            "mutual": bool(r.get("mutual", False)),
                            "reason": r.get("reason", "inline"),
                            "created_by": actor_user_id,
                            "created_at": now,
                        }
                    )

            for santa_id, recipient_id in assignments:
                assignment_key = {"event_id": event_id, "santa_user_id": santa_id}
                self._snapshot_before_write(self.table_assignments, assignment_key, write_ledger)
                assignment_obj = Assignment(
                    assignment_id=f"asg_{uuid.uuid4().hex[:12]}",
                    event_id=event_id,
                    santa_user_id=santa_id,
                    recipient_user_id=recipient_id,
                    assignment_status=AssignmentStatus.CONFIRMED.value,
                    version=1,
                    assigned_at=now,
                    confirmed_at=now,
                    updated_at=now,
                )
                self.table_assignments.put_item(
                    Item=to_dynamodb_compatible(assignment_obj.to_dynamodb()),
                    ConditionExpression="attribute_not_exists(santa_user_id)",
                )

                gift_key = {"gift_id": f"gift_{event_id}_{santa_id}"}
                self._snapshot_before_write(self.table_gifts, gift_key, write_ledger)
                gift_obj = Gift(
                    gift_id=gift_key["gift_id"],
                    event_id=event_id,
                    santa_user_id=santa_id,
                    recipient_user_id=recipient_id,
                    gift_description="Secret Santa Gift",
                    dispatch_status=DeliveryStatus.NOT_DISPATCHED.value,
                    delivery_deadline=delivery_deadline,
                    created_at=now,
                    updated_at=now,
                )
                self.table_gifts.put_item(Item=to_dynamodb_compatible(gift_obj.to_dynamodb()))

                history_key = {
                    "group_id": event_item["group_id"],
                    "history_id": f"{event_id}#{santa_id}#{recipient_id}",
                }
                self._snapshot_before_write(self.table_history, history_key, write_ledger)
                history_obj = AssignmentHistory(
                    history_id=history_key["history_id"],
                    group_id=event_item["group_id"],
                    santa_user_id=santa_id,
                    recipient_user_id=recipient_id,
                    previous_event_id=event_id,
                    previous_year=current_year,
                    recorded_at=now,
                )
                self.table_history.put_item(Item=to_dynamodb_compatible(history_obj.to_dynamodb()))
        except Exception:
            self._rollback_writes(write_ledger)
            try:
                self.table_events.update_item(
                    Key={"event_id": event_id},
                    UpdateExpression="SET event_status = :orig, #ver = :orig_ver, updated_at = :now",
                    ConditionExpression="event_status = :generated AND #ver = :generated_ver",
                    ExpressionAttributeNames={"#ver": "version"},
                    ExpressionAttributeValues={
                        ":orig": EventStatus.FINALIZED.value,
                        ":orig_ver": expected_version,
                        ":generated": EventStatus.ASSIGNMENTS_GENERATED.value,
                        ":generated_ver": expected_version + 1,
                        ":now": _utc_iso(),
                    },
                )
            except Exception:
                logging.getLogger(__name__).exception(
                    "Failed to restore event state after assignment generation failure"
                )
            raise

        audit_id = None
        try:
            audit_id = self._write_audit_log(
                event_id=event_id,
                action="assignments_generated",
                actor_user_id=actor_user_id,
                details={
                    "participant_count": len(assignments),
                    "restrictions_count": sum(len(v) for v in restricted_pairs.values()),
                    "historical_exclusions_applied": not ignore_historical,
                },
            )
        except Exception:
            logging.getLogger(__name__).exception("Assignment draw succeeded but audit logging failed")

        # Notifications are side effects; a delivery/storage failure must not turn a
        # successfully persisted draw into an apparent failed request.
        event_name = event_item.get("event_name", "Secret Santa")
        for santa_id, _ in assignments:
            try:
                self._emit_notification(
                    user_id=santa_id,
                    event_id=event_id,
                    notification_type=NotificationType.ASSIGNMENT_GENERATED.value,
                    title=f"Secret Santa draw complete for {event_name}",
                    message="Your private Secret Santa assignment is ready. Check 'My Assignment' to view your recipient.",
                )
            except Exception:
                logging.getLogger(__name__).exception("Assignment notification failed for user %s", santa_id)

        return AssignmentResult(
            success=True,
            assignments=assignments,
            message=f"Successfully generated {len(assignments)} private assignments",
            audit_log_id=audit_id,
        )

    def handle_participant_dropout(
        self,
        event_id: str,
        withdrawn_user_id: str,
        actor_user_id: str,
        reason: str = "",
    ) -> Dict[str, Any]:
        """
        Handle a late participant withdrawal after assignments were generated.

        Preserves unaffected assignments, prevents self-assignment / duplicate recipients,
        respects restricted pairs and historical exclusions, uses optimistic locking,
        and logs changes to AuditLogs without exposing any other assignments.
        """
        event_item = self._get_event(event_id)
        if event_item.get("event_status") != EventStatus.ASSIGNMENTS_GENERATED.value:
            raise EventNotActiveError(
                "Dropout reassignment is only applicable when assignments have been generated and event is not yet revealed"
            )
        if event_item.get("is_revealed", False):
            raise ValidationError("Cannot withdraw after the event has been revealed")

        # Load active assignments
        raw_assignments = query_all(
            self.table_assignments,
            KeyConditionExpression=Key("event_id").eq(event_id),
        )
        active_items = {
            a["santa_user_id"]: a
            for a in raw_assignments
            if a.get("assignment_status") != AssignmentStatus.WITHDRAWN.value
        }

        if withdrawn_user_id not in active_items:
            raise ValidationError(f"User '{withdrawn_user_id}' is not an active assigned participant in this event")

        current_map = {santa: item["recipient_user_id"] for santa, item in active_items.items()}

        restricted_pairs = self._get_restricted_pairs(event_id)
        historical_exclusions = self._get_historical_exclusions(event_item["group_id"], event_id)

        new_map, changed_santas, preserved_count = solve_dropout_reassignment(
            current_assignments=current_map,
            withdrawn_user_id=withdrawn_user_id,
            restricted_pairs=restricted_pairs,
            historical_exclusions=historical_exclusions,
        )

        now = _utc_iso()
        expected_version = int(event_item.get("version", 1))
        current_year = datetime.now(timezone.utc).year

        # Optimistic lock on event version so concurrent dropouts serialize cleanly
        try:
            self.table_events.update_item(
                Key={"event_id": event_id},
                UpdateExpression="SET #ver = :next_ver, updated_at = :now",
                ConditionExpression="event_status = :st AND #ver = :expected_ver",
                ExpressionAttributeNames={"#ver": "version"},
                ExpressionAttributeValues={
                    ":st": EventStatus.ASSIGNMENTS_GENERATED.value,
                    ":expected_ver": expected_version,
                    ":next_ver": expected_version + 1,
                    ":now": now,
                },
            )
        except Exception as exc:
            if "ConditionalCheckFailed" in type(exc).__name__ or "ConditionalCheckFailed" in str(exc):
                raise ConflictError("Concurrent dropout or event update detected; please retry") from exc
            raise

        # Prepare keys for a compensating rollback. Actual snapshots are captured
        # immediately before each write inside the guarded workflow below.
        write_ledger: List[Any] = []
        participant_key = {"event_id": event_id, "user_id": withdrawn_user_id}
        assignment_keys = [
            {"event_id": event_id, "santa_user_id": santa_id}
            for santa_id in [withdrawn_user_id, *changed_santas]
        ]
        gift_keys = [
            {"gift_id": f"gift_{event_id}_{santa_id}"}
            for santa_id in [withdrawn_user_id, *changed_santas]
        ]

        try:
            # 1. Mark withdrawn user's participant & assignment record as withdrawn
            self._snapshot_before_write(self.table_participants, participant_key, write_ledger)
            self.table_participants.update_item(
                Key=participant_key,
                UpdateExpression="SET #st = :w, withdrawn_at = :now",
                ExpressionAttributeNames={"#st": "status"},
                ExpressionAttributeValues={":w": "withdrawn", ":now": now},
            )

            self._snapshot_before_write(self.table_assignments, assignment_keys[0], write_ledger)
            self.table_assignments.update_item(
                Key=assignment_keys[0],
                UpdateExpression="SET assignment_status = :w, superseded_at = :now, updated_at = :now, #ver = #ver + :inc",
                ExpressionAttributeNames={"#ver": "version"},
                ExpressionAttributeValues={":w": AssignmentStatus.WITHDRAWN.value, ":now": now, ":inc": 1},
            )

            # Remove withdrawn user's old history pair from this event and old un-dispatched gift
            withdrawn_history_key = {
                "group_id": event_item["group_id"],
                "history_id": f"{event_id}#{withdrawn_user_id}#{current_map[withdrawn_user_id]}",
            }
            self._snapshot_before_write(self.table_history, withdrawn_history_key, write_ledger)
            self.table_history.delete_item(Key=withdrawn_history_key)
            self._snapshot_before_write(self.table_gifts, gift_keys[0], write_ledger)
            self.table_gifts.update_item(
                Key=gift_keys[0],
                UpdateExpression="SET dispatch_status = :ret, updated_at = :now",
                ExpressionAttributeValues={":ret": DeliveryStatus.RETURNED.value, ":now": now},
            )

            # 2. Update ONLY affected Santas' assignments, gifts, and history
            for santa_id in changed_santas:
                old_recipient = current_map[santa_id]
                new_recipient = new_map[santa_id]

                self._snapshot_before_write(self.table_assignments, {"event_id": event_id, "santa_user_id": santa_id}, write_ledger)
                self.table_assignments.update_item(
                    Key={"event_id": event_id, "santa_user_id": santa_id},
                    UpdateExpression=(
                        "SET recipient_user_id = :nr, assignment_status = :st, "
                        "updated_at = :now, #ver = #ver + :inc"
                    ),
                    ExpressionAttributeNames={"#ver": "version"},
                    ExpressionAttributeValues={
                        ":nr": new_recipient,
                        ":st": AssignmentStatus.REASSIGNED.value,
                        ":now": now,
                        ":inc": 1,
                    },
                )

                # Update gift record to point to new recipient
                self._snapshot_before_write(self.table_gifts, {"gift_id": f"gift_{event_id}_{santa_id}"}, write_ledger)
                self.table_gifts.update_item(
                    Key={"gift_id": f"gift_{event_id}_{santa_id}"},
                    UpdateExpression="SET recipient_user_id = :nr, updated_at = :now",
                    ExpressionAttributeValues={":nr": new_recipient, ":now": now},
                )

                # Update AssignmentHistory for this event
                old_history_key = {"group_id": event_item["group_id"], "history_id": f"{event_id}#{santa_id}#{old_recipient}"}
                new_history_key = {"group_id": event_item["group_id"], "history_id": f"{event_id}#{santa_id}#{new_recipient}"}
                self._snapshot_before_write(self.table_history, old_history_key, write_ledger)
                self.table_history.delete_item(Key=old_history_key)
                self._snapshot_before_write(self.table_history, new_history_key, write_ledger)
                self.table_history.put_item(
                    Item=to_dynamodb_compatible(
                        AssignmentHistory(
                            history_id=f"{event_id}#{santa_id}#{new_recipient}",
                            group_id=event_item["group_id"],
                            santa_user_id=santa_id,
                            recipient_user_id=new_recipient,
                            previous_event_id=event_id,
                            previous_year=current_year,
                            recorded_at=now,
                        ).to_dynamodb()
                    )
                )
        except Exception:
            self._rollback_writes(write_ledger)
            try:
                self.table_events.update_item(
                    Key={"event_id": event_id},
                    UpdateExpression="SET #ver = :orig_ver, updated_at = :now",
                    ConditionExpression="#ver = :next_ver AND event_status = :st",
                    ExpressionAttributeNames={"#ver": "version"},
                    ExpressionAttributeValues={
                        ":orig_ver": expected_version,
                        ":next_ver": expected_version + 1,
                        ":st": EventStatus.ASSIGNMENTS_GENERATED.value,
                        ":now": _utc_iso(),
                    },
                )
            except Exception:
                logging.getLogger(__name__).exception(
                    "Failed to restore event version after dropout failure"
                )
            raise

        audit_id = None
        try:
            audit_id = self._write_audit_log(
                event_id=event_id,
                action="participant_dropout_reassigned",
                actor_user_id=actor_user_id,
                details={
                    "withdrawn_user_id": withdrawn_user_id,
                    "reason": reason,
                    "reassigned_count": len(changed_santas),
                    "preserved_count": preserved_count,
                    "remaining_participants": len(new_map),
                },
            )
        except Exception:
            logging.getLogger(__name__).exception("Dropout succeeded but audit logging failed")

        # Privately notify ONLY the affected Santas (never reveal other assignments).
        event_name = event_item.get("event_name", "Secret Santa")
        for santa_id in changed_santas:
            try:
                self._emit_notification(
                    user_id=santa_id,
                    event_id=event_id,
                    notification_type=NotificationType.ASSIGNMENT_REASSIGNED.value,
                    title=f"Assignment updated for {event_name}",
                    message=(
                        "A participant withdrew from the exchange and your Secret Santa recipient has been updated. "
                        "Please check 'My Assignment' before purchasing your gift."
                    ),
                )
            except Exception:
                logging.getLogger(__name__).exception("Dropout notification failed for user %s", santa_id)

        return {
            "event_id": event_id,
            "withdrawn_user_id": withdrawn_user_id,
            "reassigned_count": len(changed_santas),
            "preserved_count": preserved_count,
            "remaining_participants": len(new_map),
            "audit_log_id": audit_id,
            "message": (
                f"Participant withdrawal processed. {len(changed_santas)} assignment(s) updated; "
                f"{preserved_count} unaffected assignment(s) preserved."
            ),
        }
