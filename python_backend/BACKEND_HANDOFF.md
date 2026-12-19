# Backend handoff — Secret Santa, Sorted

## Changes made in this handoff build

1. **Assignment-generation recovery**
   - Inline restrictions are persisted only after a valid draw is found.
   - Assignment, gift, history, and inline-restriction writes are tracked with prior item snapshots.
   - If a write fails, the backend attempts to restore prior records and conditionally restore the event status/version.
   - Audit logging and in-app notifications are treated as post-commit side effects; their failure is logged and does not report a successful draw as failed.

2. **Dropout recovery**
   - Participant status, assignment records, gift records, history records, and event version are included in compensating rollback.
   - Event version restoration is conditional, so the rollback does not blindly overwrite a later event version.
   - Audit logging and notifications are best-effort post-commit side effects.

3. **Authentication alignment**
   - The REST API no longer applies a Cognito-only API Gateway authorizer to routes that issue application HS256 OTP tokens.
   - Protected handlers validate bearer tokens in application code.
   - Refresh tokens are rejected by protected routes; access tokens are required.
   - Cognito RS256 access-token validation checks issuer, token use, and configured app-client ID.

4. **WebSocket deployment and connection identity**
   - Added API Gateway WebSocket API, `$connect`, `$disconnect`, and `$default` routes, Lambda integration/permission, and a `WebSocketUrl` stack output.
   - WebSocket connect resolves the supplied access token to the internal user record instead of treating the token `sub` as an internal user ID.
   - The WebSocket connect token is passed as a query parameter for the handshake. Treat the URL as sensitive and do not log it.

5. **Regression tests**
   - Added failure-injection tests for assignment-generation rollback and dropout rollback.
   - Added a test proving refresh tokens cannot be used on protected routes.

## Local verification

- `python -m compileall -q app amplify tests`
- `pytest -q` — **25 tests passed**
- `template.yaml` parsed as YAML and contains 31 CloudFormation/SAM resources.

## Important limitations / teammate actions

- The rollback strategy is **compensating rollback**, not a single DynamoDB transaction across all tables. It restores recorded prior values on a best-effort basis. If a compensation itself fails, the Lambda logs an error and the affected event may require manual DynamoDB reconciliation. For a stronger guarantee, consider a durable workflow or a transaction-based design with a bounded participant count and a transaction-size check.
- The AWS stack has not been deployed from this environment. Teammates must run `sam validate` / `sam build` / `sam deploy` with the project's AWS account and verify the resulting stack outputs.
- Configure a strong, random `JWT_SECRET_KEY` through a secret store/environment variable for production. Never commit real credentials or `.env` files.
- Verify Cognito user-pool sync, DynamoDB permissions/indexes, KMS, Bedrock model access, SNS SMS delivery, SES sender verification, EventBridge schedules, and API Gateway WebSocket `$connect`/message/disconnect behavior in the target AWS account.
- Because REST API Gateway authentication is delegated to Lambda, every new protected route must call `resolve_authenticated_user` (or an equivalent verified authorization helper) before accessing user-specific data.
- WebSocket tokens are supplied in the handshake query string. Use short-lived access tokens and ensure API Gateway/Lambda/access logs do not record full query strings.
