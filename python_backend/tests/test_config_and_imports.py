"""
Verification tests for JSON configurations, DynamoDB schema consistency,
Python compilation, and Lambda module imports.
"""

import compileall
import importlib
import json
from pathlib import Path
import unittest

from app.core.database import DYNAMODB_TABLE_DEFINITIONS
from app.core.exceptions import AuthenticationError
from app.core.security import SecurityUtils, extract_claims_from_event
from app.core.config import get_settings

ROOT = Path(__file__).resolve().parent.parent


class TestConfigAndImports(unittest.TestCase):
    def test_all_python_files_compile(self) -> None:
        for folder in ("app", "amplify", "tests"):
            ok = compileall.compile_dir(str(ROOT / folder), quiet=1)
            self.assertTrue(ok, f"Compilation failed inside {folder}")

    def test_all_amplify_json_files_valid(self) -> None:
        for rel_path in (
            "amplify/init.json",
            "amplify/auth.json",
            "amplify/api.json",
            "amplify/dynamodb.json",
        ):
            content = (ROOT / rel_path).read_text(encoding="utf-8")
            parsed = json.loads(content)
            self.assertIsInstance(parsed, dict, f"{rel_path} did not parse to a JSON object")

    def test_dynamodb_json_matches_code_definitions(self) -> None:
        ddb_json = json.loads((ROOT / "amplify/dynamodb.json").read_text(encoding="utf-8"))
        json_tables = {t["name"]: t for t in ddb_json["tables"]}
        code_tables = {t["TableName"]: t for t in DYNAMODB_TABLE_DEFINITIONS}

        self.assertEqual(set(json_tables.keys()), set(code_tables.keys()))

        for name, code_def in code_tables.items():
            j_def = json_tables[name]
            code_pk = next(k["AttributeName"] for k in code_def["KeySchema"] if k["KeyType"] == "HASH")
            self.assertEqual(j_def["partitionKey"]["name"], code_pk)

            code_sk = next((k["AttributeName"] for k in code_def["KeySchema"] if k["KeyType"] == "RANGE"), None)
            j_sk = j_def.get("sortKey", {}).get("name")
            self.assertEqual(j_sk, code_sk)

            code_gsis = {g["IndexName"] for g in code_def.get("GlobalSecondaryIndexes", [])}
            j_gsis = {g["indexName"] for g in j_def.get("globalSecondaryIndexes", [])}
            self.assertEqual(j_gsis, code_gsis, f"GSI mismatch on table {name}")

    def test_refresh_tokens_are_rejected_by_protected_route_authentication(self) -> None:
        tokens = SecurityUtils.generate_tokens(
            user_id="user_1",
            phone_number="+919900000001",
            cognito_sub="cognito_sub_1",
            jwt_secret=(get_settings().jwt_secret_key or "dev-only-ephemeral-secret-configure-JWT_SECRET_KEY"),
        )
        access_claims = extract_claims_from_event({
            "headers": {"Authorization": f"Bearer {tokens['access_token']}"}
        })
        self.assertEqual(access_claims["user_id"], "user_1")
        with self.assertRaises(AuthenticationError):
            extract_claims_from_event({
                "headers": {"Authorization": f"Bearer {tokens['refresh_token']}"}
            })

    def test_all_lambda_handlers_importable(self) -> None:
        modules = [
            "amplify.functions.app",
            "amplify.functions.auth",
            "amplify.functions.groups",
            "amplify.functions.events",
            "amplify.functions.preferences",
            "amplify.functions.assignments",
            "amplify.functions.recommendations",
            "amplify.functions.delivery",
            "amplify.functions.guesses",
            "amplify.functions.reveal",
            "amplify.functions.chat",
            "amplify.functions.notifications",
        ]
        for mod_name in modules:
            mod = importlib.import_module(mod_name)
            self.assertTrue(callable(getattr(mod, "lambda_handler", None)), f"{mod_name}.lambda_handler missing")


if __name__ == "__main__":
    unittest.main()
