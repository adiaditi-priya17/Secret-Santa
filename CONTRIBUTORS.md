Backend Lead — API Engineering, Matching Algorithms \& Python AWS Serverless Backend



Key Deliverables:

\-TypeScript/Express API \& Privacy Projections (`server/`, `shared/`): Built the `/api/\*` REST backend (`server/app.ts`) backed by a transactional store (`server/storage/store.ts`), strict Zod request validation, and shared TypeScript contracts (`shared/types.ts`). Implemented privacy-enforcing projections (`server/projections.ts`) that mask each player's own winter alias, hide gift details until unwrapped, and restrict reveal pairings until the Finale unlocks.

\- Matching \& Dropout-Repair Engine (`server/engine/draw.ts`, `tests/draw.test.ts`):

\- Implemented exact bipartite matching (randomized Kuhn’s augmenting paths) to guarantee no self-draws, no repeated Santa→recipient pairs across prior years, and enforcement of mutual private phone blocks.

&#x20; - Built a minimum-cost maximum bipartite matching solver (SPFA successive shortest paths) to quietly rebalance assignments after a late dropout while leaving already-sent gifts untouched.

&#x20; - Implemented fair median-budget calculation, winter alias generation, invite/parcel code generators, and unit tests (`tests/draw.test.ts`).

\- Authentication \& Security (`server/auth.ts`):Built passwordless 6-digit phone OTP auth with hashed codes, per-phone and global rate limiting, constant-time comparisons, session token issuance/revocation, and masked phone display.

\- AI Gift Ideas \& Wishlist Discovery (`server/ai/giftIdeas.ts`): Integrated privacy-safe gift suggestions via Google Gemini (`gemini-4-hydrogen`) and optional Amazon Bedrock, sending only non-identifying wishlist hints and strict budget caps—plus live wishlist browsing via DummyJSON, Open Library, and topic-matched curated fallbacks.

\- Companion Python AWS Serverless Backend (`python\_backend/`):Architected and built a `/v1/\*` AWS SAM serverless backend in Python 3.12 with 18 DynamoDB tables (GSIs + TTL), Hopcroft-Karp + randomized MRV backtracking assignment engine, late-dropout reassignment \& audit logs, AWS KMS (with Fernet fallback) encrypted recipient addresses, Amazon Bedrock recommendations, API Gateway WebSocket real-time anonymous/group chat, Amazon SNS/SES notifications, Amazon EventBridge scheduled 24-hour reminders, CloudWatch/X-Ray tracing, and local `pytest` / in-memory DynamoDB tests. (Documented separately as a `/v1/\*` contract not yet wired to the React `/api/\*` client.)

