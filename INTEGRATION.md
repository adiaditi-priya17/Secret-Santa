# Secret Santa, Sorted — Combined project

This repository contains the React frontend and both supplied server implementations.

## Important integration boundary

The React app currently calls the `/api/*` contract implemented by the TypeScript Express server in `server/app.ts`. That server uses `TransactionalStore` (local JSON persistence) and is the compatible backend for the supplied UI today.

The supplied Python project is a separate AWS serverless API. It exposes `/v1/*` resources (groups, events, preferences, assignments, delivery, etc.) backed by DynamoDB/Cognito and has different request/response schemas. It is **not** a drop-in replacement for the Express API. Pointing `src/lib/api.ts` at the Python API without a contract adapter would break login and most screens. Both codebases are retained intact; the TypeScript API remains the default local runtime so the frontend continues to work.

## Run the complete UI + compatible local API

Requirements: Node.js 22+ and npm.

```bash
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:3000. The `dev` script starts Express and mounts Vite middleware in the same process; `/api/*` is handled by Express and frontend routes are served by Vite.

Production build and run:

```bash
npm run build
NODE_ENV=production npm start
```

The Express server serves `dist/` and its API from the same origin, avoiding CORS configuration for the local app.

## Run the Python AWS backend tests

Requirements: Python 3.12 recommended.

```bash
cd python_backend
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python -m compileall -q app amplify tests
pytest -q
```

The Python backend is deployed separately with AWS SAM. See `python_backend/README.md`, `python_backend/BACKEND_HANDOFF.md`, and `python_backend/template.yaml`. A real AWS deployment requires AWS credentials and configuration of Cognito, DynamoDB, KMS, Bedrock, SNS, SES and API Gateway.

## What remains for a true Python-backend cutover

A deliberate API compatibility layer is still required. It must translate every UI operation in `src/lib/api.ts` (`/api/auth/*`, `/api/me`, `/api/groups/*`, `/api/santa`, `/api/deliveries`, `/api/finale`, etc.) into the Python `/v1/*` model (including mapping frontend group workflows to backend groups + events), and normalize responses into `shared/types.ts`. Authentication/session handling also needs a single agreed token format. This is a product-level API migration, not a safe URL rewrite, so this combined package does not pretend it is already complete.

## Project layout

- `src/`, `shared/`: React UI and shared TypeScript contracts.
- `server/`, `server.ts`: current compatible Express API and local persistence.
- `python_backend/`: supplied AWS Lambda/DynamoDB backend.
- `aws/`: frontend project's AWS deployment assets.
