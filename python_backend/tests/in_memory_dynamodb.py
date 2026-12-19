"""
Lightweight in-memory Amazon DynamoDB emulator for local unit and integration testing.

Implements Table get_item, put_item, update_item, delete_item, query (PK/SK + GSIs),
scan, ConditionExpression checks, and atomic UpdateExpression operations matching
DYNAMODB_TABLE_DEFINITIONS.
"""

from copy import deepcopy
import re
from typing import Any, Dict, List, Optional, Tuple

from app.core.database import DYNAMODB_TABLE_DEFINITIONS


class ConditionalCheckFailedException(Exception):
    """Mimics botocore ConditionalCheckFailedException."""


class InMemoryTable:
    def __init__(self, schema: Dict[str, Any]) -> None:
        self.schema = schema
        self.name = schema["TableName"]
        self.key_schema = schema["KeySchema"]
        self.pk_name = next(k["AttributeName"] for k in self.key_schema if k["KeyType"] == "HASH")
        self.sk_name = next((k["AttributeName"] for k in self.key_schema if k["KeyType"] == "RANGE"), None)
        self.gsis = {g["IndexName"]: g for g in schema.get("GlobalSecondaryIndexes", [])}
        self._items: Dict[Tuple[Any, ...], Dict[str, Any]] = {}

    def _primary_key_tuple(self, item: Dict[str, Any]) -> Tuple[Any, ...]:
        if self.sk_name is not None:
            return (item[self.pk_name], item[self.sk_name])
        return (item[self.pk_name],)

    def _check_condition(
        self,
        expr: Optional[str],
        existing: Optional[Dict[str, Any]],
        names: Optional[Dict[str, str]],
        values: Optional[Dict[str, Any]],
    ) -> None:
        if not expr:
            return
        names = names or {}
        values = values or {}
        clauses = [c.strip() for c in expr.split(" AND ")]
        for clause in clauses:
            if clause.startswith("attribute_not_exists(") and clause.endswith(")"):
                attr = clause[len("attribute_not_exists("):-1].strip()
                attr = names.get(attr, attr)
                if existing is not None and attr in existing:
                    raise ConditionalCheckFailedException(f"ConditionalCheckFailed: {attr} already exists")
            elif "=" in clause:
                lhs, rhs = [x.strip() for x in clause.split("=", 1)]
                lhs = names.get(lhs, lhs)
                expected = values[rhs]
                actual = existing.get(lhs) if existing else None
                if actual != expected:
                    raise ConditionalCheckFailedException(
                        f"ConditionalCheckFailed: {lhs}={actual!r} != {expected!r}"
                    )

    def get_item(self, Key: Dict[str, Any]) -> Dict[str, Any]:
        pk_tuple = self._primary_key_tuple(Key)
        item = self._items.get(pk_tuple)
        return {"Item": deepcopy(item)} if item is not None else {}

    def put_item(
        self,
        Item: Dict[str, Any],
        ConditionExpression: Optional[str] = None,
        ExpressionAttributeNames: Optional[Dict[str, str]] = None,
        ExpressionAttributeValues: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        pk_tuple = self._primary_key_tuple(Item)
        existing = self._items.get(pk_tuple)
        self._check_condition(ConditionExpression, existing, ExpressionAttributeNames, ExpressionAttributeValues)
        self._items[pk_tuple] = deepcopy(Item)
        return {}

    def delete_item(self, Key: Dict[str, Any]) -> Dict[str, Any]:
        pk_tuple = self._primary_key_tuple(Key)
        self._items.pop(pk_tuple, None)
        return {}

    def update_item(
        self,
        Key: Dict[str, Any],
        UpdateExpression: str,
        ConditionExpression: Optional[str] = None,
        ExpressionAttributeNames: Optional[Dict[str, str]] = None,
        ExpressionAttributeValues: Optional[Dict[str, Any]] = None,
        ReturnValues: str = "NONE",
    ) -> Dict[str, Any]:
        pk_tuple = self._primary_key_tuple(Key)
        existing = self._items.get(pk_tuple)
        self._check_condition(ConditionExpression, existing, ExpressionAttributeNames, ExpressionAttributeValues)
        item = deepcopy(existing) if existing is not None else deepcopy(Key)
        names = ExpressionAttributeNames or {}
        values = ExpressionAttributeValues or {}

        # Parse optional SET and REMOVE clauses
        set_part = ""
        remove_part = ""
        if " REMOVE " in UpdateExpression:
            before_rem, remove_part = UpdateExpression.split(" REMOVE ", 1)
            set_part = before_rem
        else:
            set_part = UpdateExpression

        if set_part.strip().startswith("SET "):
            assignments = [a.strip() for a in set_part.strip()[4:].split(",") if a.strip()]
            for assign in assignments:
                lhs, rhs = [x.strip() for x in assign.split("=", 1)]
                attr = names.get(lhs, lhs)
                # Handle if_not_exists(a, :zero) + :inc
                m_ine = re.match(r"^if_not_exists\(([^,]+),\s*([^)]+)\)\s*\+\s*(\S+)$", rhs)
                m_inc = re.match(r"^(\S+)\s*\+\s*(\S+)$", rhs)
                if m_ine:
                    target_attr = names.get(m_ine.group(1).strip(), m_ine.group(1).strip())
                    default_val = values[m_ine.group(2).strip()]
                    inc_val = values[m_ine.group(3).strip()]
                    item[attr] = item.get(target_attr, default_val) + inc_val
                elif m_inc:
                    target_attr = names.get(m_inc.group(1).strip(), m_inc.group(1).strip())
                    inc_val = values[m_inc.group(2).strip()]
                    item[attr] = item.get(target_attr, 0) + inc_val
                else:
                    item[attr] = deepcopy(values[rhs])

        if remove_part.strip():
            for raw_attr in remove_part.split(","):
                attr = names.get(raw_attr.strip(), raw_attr.strip())
                item.pop(attr, None)

        self._items[pk_tuple] = item
        if ReturnValues == "ALL_NEW":
            return {"Attributes": deepcopy(item)}
        return {}

    def _matches_condition(self, item: Dict[str, Any], cond: Any) -> bool:
        op = getattr(cond, "op", None)
        if op == "AND":
            return self._matches_condition(item, cond.other[0]) and self._matches_condition(item, cond.other[1])
        if op == "OR":
            return self._matches_condition(item, cond.other[0]) or self._matches_condition(item, cond.other[1])
        if op == "eq":
            return item.get(cond.attr) == cond.value
        if op == "begins_with":
            val = item.get(cond.attr)
            return isinstance(val, str) and val.startswith(cond.value)
        if op == "gte":
            return item.get(cond.attr) >= cond.value
        if op == "lte":
            return item.get(cond.attr) <= cond.value
        # Real boto3 ConditionBase fallback using get_expression()
        if hasattr(cond, "get_expression"):
            expr = cond.get_expression()
            operator = expr.get("operator")
            vals = expr.get("values", ())
            if operator == "AND":
                return self._matches_condition(item, vals[0]) and self._matches_condition(item, vals[1])
            if operator == "OR":
                return self._matches_condition(item, vals[0]) or self._matches_condition(item, vals[1])
            if operator == "=":
                return item.get(vals[0].name) == vals[1]
            if operator == "begins_with":
                v = item.get(vals[0].name)
                return isinstance(v, str) and v.startswith(vals[1])
        raise ValueError(f"Unsupported KeyConditionExpression: {cond!r}")

    def _extract_key_attrs(self, cond: Any) -> set:
        op = getattr(cond, "op", None)
        if op in {"AND", "OR"}:
            return self._extract_key_attrs(cond.other[0]) | self._extract_key_attrs(cond.other[1])
        if hasattr(cond, "attr") and cond.attr:
            return {cond.attr}
        if hasattr(cond, "get_expression"):
            expr = cond.get_expression()
            vals = expr.get("values", ())
            if expr.get("operator") in {"AND", "OR"}:
                return self._extract_key_attrs(vals[0]) | self._extract_key_attrs(vals[1])
            return {vals[0].name}
        return set()

    def query(
        self,
        KeyConditionExpression: Any,
        IndexName: Optional[str] = None,
        ScanIndexForward: bool = True,
        Limit: Optional[int] = None,
    ) -> Dict[str, Any]:
        # Validate that the queried key / GSI actually exists!
        if IndexName:
            if IndexName not in self.gsis:
                raise ValueError(f"ValidationException: Table {self.name} has no GSI named {IndexName}")
            ks = self.gsis[IndexName]["KeySchema"]
        else:
            ks = self.key_schema

        hash_attr = next(k["AttributeName"] for k in ks if k["KeyType"] == "HASH")
        range_attr = next((k["AttributeName"] for k in ks if k["KeyType"] == "RANGE"), None)
        queried_attrs = self._extract_key_attrs(KeyConditionExpression)
        if hash_attr not in queried_attrs:
            raise ValueError(f"ValidationException: Query missing HASH key {hash_attr} on {self.name}/{IndexName}")
        allowed_attrs = {hash_attr} | ({range_attr} if range_attr else set())
        if not queried_attrs.issubset(allowed_attrs):
            raise ValueError(
                f"ValidationException: Queried attributes {queried_attrs} not in key schema {allowed_attrs}"
            )

        matched = [
            deepcopy(item)
            for item in self._items.values()
            if hash_attr in item and self._matches_condition(item, KeyConditionExpression)
        ]
        if range_attr:
            matched.sort(key=lambda x: x.get(range_attr, ""), reverse=not ScanIndexForward)
        if Limit is not None:
            matched = matched[:Limit]
        return {"Items": matched, "Count": len(matched)}

    def scan(self) -> Dict[str, Any]:
        items = [deepcopy(i) for i in self._items.values()]
        return {"Items": items, "Count": len(items)}


class InMemoryDynamoDBResource:
    """In-memory DynamoDB resource exposing .Table(name) for all defined tables."""

    def __init__(self, table_prefix: str = "") -> None:
        self.tables: Dict[str, InMemoryTable] = {}
        for schema in DYNAMODB_TABLE_DEFINITIONS:
            full_name = f"{table_prefix}{schema['TableName']}"
            self.tables[full_name] = InMemoryTable(schema)

    def Table(self, name: str) -> InMemoryTable:
        if name not in self.tables:
            raise ValueError(f"ResourceNotFoundException: Table {name} does not exist")
        return self.tables[name]
