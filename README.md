# Secret Santa, Sorted

A festive, privacy-first Secret Santa web application where friends and families across cities can organize anonymous gift exchanges, vote on a secret budget, discover real gifts and books, track live deliveries with interactive pop-up cards, and celebrate results — all while keeping sender–receiver pairings strictly confidential.

---

## Features

- **Privacy-First Exchange Engine**
  - Bijection / derangement matching guarantees zero self-draws and prevents repeat pairings across years and groups.
  - Supports bidirectional private phone exclusions and minimal dropout repair without altering already-sent gifts.
  - Anonymous median budget voting so no single member sets the price.
  - Strict server-side projection layer ensures real names, phone numbers, initials, and sender–receiver pairings stay hidden across Deliveries and Finale.
- **Hardened Passwordless Phone OTP**
  - Works with any valid phone number using cryptographically random 6-digit codes (`crypto.randomInt`), salted `scrypt` hashing, single-use `challengeId` replay protection, 5-minute TTL, max-attempt lockouts, constant-time comparisons, HMAC-SHA256 keyed phone hashing, masked phone display (`Ending in XXXX`), and per-phone + global rate limiting.
  - Supports optional real SMS delivery via **Twilio** (or **AWS Cognito + SNS** triggers), plus a dedicated server-configured demo login (`DEMO_PHONE` / `DEMO_OTP`).
- **Live Wishlist & Gift Discovery**
  - Built-in **Discover gifts & books** browser inside the **Add custom wish** modal and **My Santa** workshop.
  - Topic-aware routing queries **DummyJSON Products API** for products and **Open Library API** for English books, with budget-faithful filtering, external shopping/library links, a **Surprise me!** spotlight picker, and curated fallbacks.
  - Optional AI gift curation via **Google Gemini (`@google/genai`)** or **AWS Bedrock**.
- **Interactive Gift Workshop (`My Santa`)**
  - Pull a 3D animated Christmas cracker to reveal your assigned winter alias and wishlist.
  - Customize wrapping paper, ribbon, anonymous card note, and up to 3 guessing-game clues.
  - Theme-matched **Payment options** card (demo checkout, no real charge) supporting UPI, Card, Net Banking, Wallets, Pay Later, Express Pay, and Gift Card. Only the non-sensitive method label is saved.
- **Flipkart / Amazon-Style Live Delivery Tracker**
  - Tracks every parcel through **Order Placed → Wrapped → On the Sleigh → Delivered → Received** with opaque `NPX-XXXXXX` tracking IDs, animated progress rail, and expandable tracking history.
  - Four interactive milestone pop-up cards:
    1. **Order Placed → Wrapped:** Expected Delivery Date ticket card.
    2. **Wrapped → On the Sleigh:** *"What Gift Are You Expecting?"* prediction card.
    3. **On the Sleigh → Delivered:** *"Guess Who Is Your Santa?"* detective card.
    4. **Delivered → Received:** Unwrap animation + verdict-only result (`Correct` / `Not Correct`) without revealing who the Santa is.
- **3-Card Celebration Finale**
  - Equal-height interactive finale cards showing:
    1. Group correct-guess scoreboard with mood emojis, live emoji cheer bar, and fireworks.
    2. Personal detective appreciation / encouragement card (all identities kept secret).
    3. Secret Recipient's scorecard (whether they guessed you, delivery date, and gift expectation match) + interactive snow globe.
- **Atmosphere & Accessibility**
  - Snowfall & fireworks canvas animations, Web Audio API festive soundscapes/chimes, mute/volume controls, and calm/reduced-motion toggle.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Motion (`motion/react`), Lucide React, HTML5 Canvas, Web Audio API
- **Backend:** Node.js 22+, Express 4, `tsx`, Zod 4, `dotenv`
- **External APIs:** DummyJSON Products API, Open Library API, Google GenAI SDK (optional), Twilio SMS REST API (optional)
- **AWS & Deployment:** EC2, PM2, Lambda, API Gateway (HTTP API v2), DynamoDB, Cognito, SNS, Bedrock, Amplify, SAM / CloudFormation, Docker
- **Testing & Quality:** Node.js Test Runner (`node --test`), TypeScript Compiler (`tsc --noEmit`)

---

## Project Structure

```text
secret-santa-combined/
├── src/                        # React frontend
│   ├── components/             # Reusable UI, GiftBox, Cracker, DeliveryStagePopup, PaymentOptionsCard
│   ├── lib/                    # API client & Web Audio atmosphere controller
│   └── pages/                  # Login, Home, Profile, Wishlist, Groups, My Santa, Deliveries, Finale
├── shared/                     # Shared TypeScript contracts (types.ts)
├── server/                     # Express API backend (compatible with the React UI)
│   ├── ai/giftIdeas.ts         # Live external catalog + optional Gemini/Bedrock suggestions
│   ├── engine/draw.ts          # Fair bijection draw, exclusions, dropout repair, median budget
│   ├── storage/                # StateStore interface & atomic local JSON store
│   ├── auth.ts                 # Hardened OTP challenge, scrypt, HMAC phone hash, sessions
│   ├── projections.ts          # Privacy-safe view projections & opaque NPX tracking codes
│   ├── seed.ts                 # Preloaded demo users, groups, orders & finale states
│   └── app.ts                  # Express route definitions
├── aws/                        # AWS deployment assets (SAM template, Lambda, DynamoDB store, Cognito triggers, Amplify)
├── python_backend/             # Separate AWS serverless /v1/* Python reference backend (see INTEGRATION.md)
├── tests/                      # Draw engine unit tests
├── Dockerfile                  # Production multi-stage Node 22 Alpine container
├── server.ts                   # Same-origin Express + Vite dev / static dist server
├── INTEGRATION.md              # Boundary notes between Express /api/* and Python /v1/* backends
└── .env.example                # Environment variable template
```

---

## Local Setup (Windows / macOS / Linux)

### Prerequisites
- **Node.js 22+** and **npm**

### Install & Run

```powershell
# 1. Copy environment variables
Copy-Item ".env.example" ".env"   # macOS/Linux: cp .env.example .env

# 2. Install dependencies
npm install --legacy-peer-deps

# 3. Run typecheck, unit tests, and build
npm run lint
npm test
npm run build

# 4. Start development server
npm run dev
```

Open **`http://localhost:3000`**.

### Demo Sign-In
Set `DEMO_PHONE` and `DEMO_OTP` in `.env` (for example `+447700900101` / `123456`), or enter **any valid phone number** to receive a single-use local verification code.

---

## Environment Variables

See `.env.example` for the full template:

| Variable | Description | Default |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` or `production` | `development` |
| `PORT` | Server port | `3000` |
| `DEMO_PHONE` / `DEMO_OTP` | Optional preconfigured demo credentials | *(empty)* |
| `SESSION_SECRET` | Secret for HMAC phone hashing & opaque IDs | random per boot |
| `ALLOW_LOCAL_OTP_PREVIEW` | Return single-use OTP in response when no SMS provider is set (`false` in prod with Twilio) | `true` in dev |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM_NUMBER` | Optional Twilio credentials for real SMS OTP | *(empty)* |
| `GEMINI_API_KEY` | Optional Gemini API key for AI gift ideas | *(empty)* |
| `STORAGE_BACKEND` | `local` or `dynamodb` (Lambda) | `local` |
| `AI_BACKEND` | `gemini` or `bedrock` | `gemini` |
| `AWS_REGION` / `DYNAMODB_TABLE` / `BEDROCK_MODEL_ID` | AWS configuration | see `.env.example` |

---

## Scripts

| Command | Action |
| :--- | :--- |
| `npm run dev` | Start Express + Vite dev middleware on port `3000` |
| `npm run build` | Build production frontend into `dist/` |
| `npm start` | Start production Express server (`tsx server.ts`) serving `dist/` and `/api/*` |
| `npm run lint` | Run TypeScript type check (`tsc --noEmit`) |
| `npm test` | Run draw engine unit tests (`11` tests) |

---

## Deployment Options

### 1. AWS EC2 (Fastest Full-Stack Deployment)
Launch an **Ubuntu 24.04** EC2 instance with inbound ports **22** (SSH) and **3000** (Custom TCP) open, connect via **EC2 Instance Connect**, and run:

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && \
sudo apt-get install -y nodejs git && \
git clone https://github.com/YOUR_USERNAME/secret-santa.git && \
cd secret-santa && \
npm install --legacy-peer-deps && \
npm run build && \
printf "NODE_ENV=production\nPORT=3000\nDEMO_PHONE=+447700900101\nDEMO_OTP=123456\nSESSION_SECRET=%s\nALLOW_LOCAL_OTP_PREVIEW=true\n" "$(openssl rand -hex 32)" > .env && \
sudo npm install -g pm2 && \
pm2 start "npm start" --name secret-santa && \
pm2 save
```

Access your app at `http://<EC2-PUBLIC-IP>:3000`.

### 2. AWS Serverless (`Lambda` + `API Gateway` + `DynamoDB` + `Cognito` + `Amplify`)
Install `aws/` dependencies and deploy with AWS SAM (see `aws/DEPLOY.md` and `aws/template.yaml`):

```bash
cd aws && npm install && cd ..
sam build -t aws/template.yaml
sam deploy --guided -t aws/template.yaml
```

`aws/lambda.ts` automatically connects to `DynamoStateStore` (`aws/dynamodb-store.ts`) when `STORAGE_BACKEND=dynamodb` and `DYNAMODB_TABLE` are set.

### 3. Docker (`ECS · Fargate` / `Lightsail Containers`)

```bash
docker build -t secret-santa-sorted .
docker run -p 3000:3000 --env-file .env secret-santa-sorted
```

---

## Notes & Security

- **Never commit `.env` or `.data/`** — both are excluded by `.gitignore` and `.dockerignore`.
- **Simulated Payments:** The Payment Options card is a demo checkout UI; no real money is charged and no card numbers, CVVs, or UPI IDs are transmitted to or stored by the server.
- **Separate Python Backend:** `python_backend/` exposes a `/v1/*` contract intended for separate AWS deployment and is not directly wired to the React `/api/*` client (see `INTEGRATION.md`).
