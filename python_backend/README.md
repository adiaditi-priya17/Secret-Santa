# Secret Santa, Sorted — AWS Serverless Backend

An AWS-native serverless backend for **Secret Santa, Sorted**, built with **AWS Lambda (Python 3.12)**, **Amazon API Gateway**, **Amazon Cognito**, **Amazon DynamoDB**, **Amazon Bedrock**, **AWS KMS**, **Amazon SNS**, **Amazon SES**, **Amazon EventBridge**, and **Amazon CloudWatch**.

---

## 1. Final AWS Architecture

- **Amazon API Gateway** (`REST API`): Exposes `/v1/*` routes with CORS. Authentication is enforced inside the Lambda handlers because OTP login issues application HS256 access tokens; handlers validate those tokens and Cognito RS256 access tokens when configured. A Cognito API Gateway authorizer is intentionally not applied to the REST API because it would reject the application's HS256 tokens. A separate API Gateway WebSocket API is provisioned for real-time chat; its URL is exported as the `WebSocketUrl` stack output. The `$connect` handler validates the access token supplied as the `token` query parameter and resolves it to the internal user record. Because query parameters can appear in URL logs, do not log full WebSocket request URLs and use short-lived access tokens.
- **AWS Lambda (`amplify/functions/`)**:
  - `app.py` — Unified API Gateway & EventBridge router
  - `auth.py` — Phone registration, SNS OTP verification, Cognito sync, JWT issuance/refresh, user profile (`/auth/me`)
  - `groups.py` — Group CRUD, 6-char invitation codes, join/leave, admin member management
  - `events.py` — Event lifecycle, budgets, deadlines, participant finalization, pairing restrictions
  - `preferences.py` — Preference analysis, gift wishlists, likes/dislikes, Santa recipient-preference view
  - `assignments.py` — Constraint-aware draw (`Hopcroft-Karp` + randomized `MRV` backtracking), strict privacy (`/assignments/me`), late dropout min-disruption reassignment (`/assignments/dropout`), revealed history, audit logs
  - `recommendations.py` — Personalized gift suggestions via **Amazon Bedrock** (with deterministic preference/wishlist/dislike fallback)
  - `delivery.py` — **AWS KMS** (with Fernet fallback) encrypted recipient addresses, non-sensitive Santa delivery readiness, gift dispatch tracking
  - `guesses.py` — Guess Your Secret Santa game (unlocked on delivery, confidential until reveal)
  - `reveal.py` — Organizer-controlled Final Reveal + guess accuracy leaderboard
  - `chat.py` — Group chat & Anonymous Santa-to-Recipient chat (HTTP REST + API Gateway WebSocket)
  - `notifications.py` — In-app DynamoDB inbox, **Amazon SES** emails, and **Amazon EventBridge** scheduled deadline reminders
- **Amazon DynamoDB**: Single persistent NoSQL database with pay-per-request billing and Purpose-built GSIs (no table scans on request paths).
- **AWS KMS**: Envelope/field encryption for recipient street addresses, phone numbers, PIN codes, and delivery instructions.
- **Amazon CloudWatch**: Structured Lambda execution logs (`/aws/lambda/secret-santa-api-<stage>`) and X-Ray active tracing.

---

## 2. Environment Variables

See [`.env.example`](.env.example) for the full list:

| Variable | Description |
|----------|-------------|
| `APP_ENV` | `development`, `staging`, or `prod` |
| `AWS_REGION` | AWS deployment region (default `ap-south-1`) |
| `TABLE_PREFIX` | Optional DynamoDB table name prefix |
| `DYNAMODB_ENDPOINT_URL` | Optional local DynamoDB / LocalStack endpoint |
| `COGNITO_USER_POOL_ID` | Cognito User Pool ID |
| `COGNITO_CLIENT_ID` | Cognito App Client ID |
| `COGNITO_REGION` | Cognito AWS region |
| `JWT_SECRET_KEY` | Signing secret for OTP-issued HS256 JWTs (store in Secrets Manager/SSM in prod) |
| `KMS_KEY_ID` | AWS KMS Key ID/ARN for delivery address encryption |
| `DATA_ENCRYPTION_KEY` | Local/fallback key when KMS is not configured |
| `AI_PROVIDER` | `bedrock` (default) or `fallback` |
| `BEDROCK_MODEL_ID` | Bedrock foundation model ID (default `anthropic.claude-3-haiku-20240307-v1:0`) |
| `BEDROCK_REGION` | Bedrock AWS region |
| `SES_SENDER_EMAIL` | Verified Amazon SES sender address (optional) |
| `SNS_SENDER_ID` | SMS Sender ID for OTP delivery (default `SecretSanta`) |
| `MAX_ASSIGNMENT_RETRIES` | Retry bound for solver (default `25`) |
| `HISTORICAL_EVENTS_ETHICALLY_YEARS` | Years window for non-repeating history (default `2`) |

---

## 3. DynamoDB Data Model (Tables & Indexes)

Defined identically in [`amplify/dynamodb.json`](amplify/dynamodb.json), [`template.yaml`](template.yaml), and [`app/core/database.py`](app/core/database.py):

| Table | Partition Key | Sort Key | GSIs |
|-------|--------------|----------|------|
| `Users` | `user_id` (S) | — | `PhoneIndex` (`phone_number`), `EmailIndex` (`email`), `CognitoSubIndex` (`cognito_sub`) |
| `OTPChallenges` | `phone_number` (S) | — | TTL on `expires_at` |
| `Groups` | `group_id` (S) | — | `InvitationCodeIndex` (`invitation_code`) |
| `GroupMemberships` | `group_id` (S) | `user_id` (S) | `UserGroupsIndex` (`user_id`, `group_id`) |
| `Events` | `event_id` (S) | — | `GroupEventsIndex` (`group_id`, `created_at`) |
| `EventParticipants` | `event_id` (S) | `user_id` (S) | `UserEventsIndex` (`user_id`, `event_id`) |
| `EventRestrictions` | `event_id` (S) | `restriction_id` (S) | — |
| `Preferences` | `event_id` (S) | `user_id` (S) | — |
| `Assignments` | `event_id` (S) | `santa_user_id` (S) | `RecipientIndex` (`event_id`, `recipient_user_id`) |
| `AssignmentHistory` | `group_id` (S) | `history_id` (S) | `SantaHistoryIndex` (`santa_user_id`, `recorded_at`) |
| `AuditLogs` | `event_id` (S) | `log_id` (S) | — |
| `DeliveryAddresses` | `event_id` (S) | `recipient_user_id` (S) | — |
| `Gifts` | `gift_id` (S) | — | `EventGiftsIndex` (`event_id`, `santa_user_id`), `RecipientGiftsIndex` (`event_id`, `recipient_user_id`) |
| `SantaGuesses` | `event_id` (S) | `guess_id` (S) | `RecipientGuessesIndex` (`event_id`, `recipient_user_id`) |
| `ChatRooms` | `chat_room_id` (S) | — | `GroupRoomsIndex` (`group_id`, `chat_room_id`) |
| `Messages` | `chat_room_id` (S) | `created_at_id` (S) | — |
| `WebSocketConnections` | `connection_id` (S) | — | TTL on `ttl`; `RoomConnectionsIndex` (`chat_room_id`, `connection_id`) |
| `Notifications` | `user_id` (S) | `created_at_id` (S) | `NotificationIdIndex` (`notification_id`) |

---

## 4. API Endpoints & Authentication

All REST routes are under `/v1`. Unless marked **Public**, every endpoint requires `Authorization: Bearer <access_token>`. OTP-issued HS256 access tokens are verified by the application using `JWT_SECRET_KEY`; refresh tokens are rejected by protected endpoints. Cognito RS256 access tokens are also supported when the configured User Pool and app client match. API Gateway's REST authorizer is set to `NONE`, so every protected Lambda handler must continue to call `resolve_authenticated_user` (or an equivalent verified authorization helper). Do not expose a new protected route without this check.

### Health & Auth
- `GET /v1/health` (**Public**) — Service health check
- `POST /v1/auth/register` (**Public**) — Register phone number & send SNS OTP
- `POST /v1/auth/send-otp` (**Public**) — Resend OTP
- `POST /v1/auth/verify-otp` (**Public**) — Verify OTP & issue tokens
- `POST /v1/auth/login` (**Public**) — Login via OTP challenge/verification
- `POST /v1/auth/refresh` (**Public**) — Refresh access token
- `POST /v1/auth/logout` (**Protected**) — Logout
- `GET /v1/auth/me`, `PATCH /v1/auth/me` (**Protected**) — View/update authenticated user's profile

### Groups
- `POST /v1/groups` (**Protected**) — Create group + auto-create group chat room
- `GET /v1/groups` (**Protected**) — List caller's groups (pagination + search)
- `GET /v1/groups/{group_id}` (**Protected, Member**) — Group details
- `PATCH /v1/groups/{group_id}` (**Protected, Group Admin**) — Update group
- `GET /v1/groups/{group_id}/invitation` (**Protected, Member**) — Get invitation code & deep link
- `GET /v1/groups/{group_id}/members` (**Protected, Member**) — List group members
- `POST /v1/groups/join`, `POST /v1/groups/{group_id}/join` (**Protected**) — Join group
- `POST /v1/groups/{group_id}/leave`, `DELETE /v1/groups/{group_id}` (**Protected, Non-admin Member**) — Leave group
- `DELETE /v1/groups/{group_id}/members/{user_id}` (**Protected, Group Admin**) — Remove member

### Events & Restrictions
- `POST /v1/events` (**Protected, Group Admin**) — Create event with budget & deadlines
- `GET /v1/events` (**Protected**) — List events in caller's groups
- `GET /v1/events/{event_id}` (**Protected, Group Member**) — Event details
- `PATCH /v1/events/{event_id}` (**Protected, Organizer/Admin**) — Update event
- `DELETE /v1/events/{event_id}` (**Protected, Organizer/Admin**) — Cancel event
- `POST /v1/events/{event_id}/finalize-participants` (**Protected, Organizer/Admin**) — Lock verified participants
- `GET /v1/events/{event_id}/participants` (**Protected, Group Member**) — List event participants
- `GET /v1/events/{event_id}/status` (**Protected, Group Member**) — Workflow capability flags
- `POST /v1/events/{event_id}/restrictions`, `GET /v1/events/{event_id}/restrictions`, `DELETE /v1/events/{event_id}/restrictions/{restriction_id}` (**Protected**) — Manage one-way or mutual pairing exclusions

### Preferences & Wishlists
- `GET /v1/events/{event_id}/preferences/me` (**Protected, Participant**) — Get own preferences & wishlist
- `POST /v1/events/{event_id}/preferences/me` (**Protected, Participant**) — Save preferences, likes, dislikes, and wishlist
- `GET /v1/events/{event_id}/preferences` (**Protected, Group Member**) — Completion summary
- `POST /v1/events/{event_id}/preference-analysis` (**Protected, Group Member**) — Validate all preferences completed
- `GET /v1/events/{event_id}/preferences/recipient` (**Protected, Assigned Santa**) — View ONLY assigned recipient's preferences & wishlist

### Assignments & Late Dropout
- `GET /v1/assignments/status` (**Protected**) — Assignment status summary
- `POST /v1/assignments/generate` (**Protected, Organizer/Admin**) — Generate draw (never returns pairing list)
- `GET /v1/assignments/me?event_id=...` (**Protected, Participant**) — Retrieve ONLY caller's own recipient
- `POST /v1/assignments/dropout` (**Protected, Participant or Organizer**) — Handle late dropout with minimum-disruption reassignment & audit logging
- `GET /v1/assignments/history?group_id=...` (**Protected, Group Member**) — Revealed historical pairs only
- `GET /v1/assignments/audit-logs?event_id=...` (**Protected, Organizer/Admin**) — Privacy-safe event audit logs

### AI Gift Recommendations
- `POST /v1/recommendations/generate` (**Protected, Assigned Santa**) — Generate Bedrock/fallback gift ideas for caller's recipient
- `GET /v1/recommendations/my-recommendations?event_id=...` (**Protected, Assigned Santa**) — Get recommendations for caller's recipient

### Delivery & Address Privacy
- `POST /v1/delivery/address` (**Protected, Recipient**) — Store KMS/Fernet encrypted delivery address
- `GET /v1/delivery/my-address?event_id=...` (**Protected, Recipient Only**) — Decrypt caller's own address
- `GET /v1/delivery/recipient-readiness?event_id=...` (**Protected, Assigned Santa**) — Non-sensitive city/state readiness only (never street/phone/PIN)
- `GET /v1/delivery/status?event_id=...` (**Protected, Participant**) — Track outgoing & incoming gifts
- `POST /v1/delivery/dispatch/{gift_id}` (**Protected, Santa or Recipient**) — Update dispatch/delivery status

### Guess Your Santa & Final Reveal
- `GET /v1/guesses/status?event_id=...` (**Protected, Participant**) — Check guessing game availability
- `POST /v1/guesses/submit` (**Protected, Recipient**) — Submit Secret Santa guess (unlocked after delivery)
- `GET /v1/guesses/my-guess?event_id=...` (**Protected, Recipient**) — View own guesses
- `POST /v1/guesses/reveal-comparison` (**Protected, Group Member**) — Compare guesses with actual Santas (only after reveal)
- `POST /v1/reveal/trigger` (**Protected, Organizer/Admin**) — Trigger Final Reveal
- `GET /v1/reveal/{event_id}` (**Protected, Group Member**) — View reveal pairings & guess leaderboard (guarded until `is_revealed=true`)

### Anonymous & Group Chat
- `GET /v1/chat/rooms?group_id=...`, `POST /v1/chat/rooms` (**Protected, Group Member**) — List/create group or `anonymous_santa` chat rooms
- `GET /v1/chat/messages?chat_room_id=...`, `POST /v1/chat/messages` (**Protected, Room Member**) — Read/send messages (anonymous rooms mask `sender_user_id`)
- `PATCH /v1/chat/messages/{message_id}/pin` (**Protected, Group Admin**) — Pin/unpin message
- `DELETE /v1/chat/messages/{message_id}` (**Protected, Sender or Group Admin**) — Soft-delete message
- WebSocket `$connect`, `$disconnect`, `$default` — Real-time room messaging via `WebSocketConnections` (connect with `?chat_room_id=<id>&token=<access_token>`; treat the URL as sensitive and never log it)

### Notifications & EventBridge Reminders
- `GET /v1/notifications` (**Protected**) — List user notifications
- `PATCH /v1/notifications/{notification_id}/read`, `POST /v1/notifications/read-all` (**Protected**) — Mark read
- `POST /v1/notifications/reminders/process` (**Protected**) / EventBridge `Scheduled Event` — Process 24h deadline & reveal reminders

---

## 5. Required IAM Permissions (Least Privilege)

See [`template.yaml`](template.yaml) for the exact policy statements:
- `dynamodb:GetItem`, `PutItem`, `UpdateItem`, `DeleteItem`, `Query`, `Scan` scoped strictly to the 18 Secret Santa DynamoDB tables and their indexes.
- `cognito-idp:AdminCreateUser`, `cognito-idp:AdminGetUser` scoped to the Cognito User Pool ARN.
- `kms:Encrypt`, `kms:Decrypt` scoped to `DeliveryEncryptionKey`.
- `bedrock:InvokeModel` scoped to the configured Bedrock foundation model ARN.
- `ses:SendEmail`, `ses:SendRawEmail` and `sns:Publish` for transactional notifications and OTP SMS.
- `logs:CreateLogGroup`, `logs:CreateLogStream`, `logs:PutLogEvents` (via `AWSLambdaBasicExecutionRole`).

---

## 6. Local Testing & AWS Deployment

### Run Automated Tests Locally
```bash
python -m unittest discover -s tests -t . -v
```
Or with `pytest` (when test dependencies from `requirements.txt` are installed):
```bash
pytest -v
```

### Deploy to AWS with SAM CLI
```bash
pip install -r requirements.txt
sam build
sam deploy --guided
```
During `sam deploy --guided`, supply `StageName`, optional `TablePrefix`, `BedrockModelId`, and optional verified `SesSenderEmail`. Enable your chosen Bedrock foundation model access in the AWS Bedrock console for the deployment region.
