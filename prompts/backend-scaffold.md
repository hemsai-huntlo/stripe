Read first:
- API.md (repo root) — the full API contract. Follow it exactly.
- backend/.env.example and backend/.env (do NOT print or log secret values)
- .gitignore

Goal:
Scaffold the Node backend for Talkmeter (usage-based billing for a voice AI agent) so the frontend can build against it today. All endpoints return MOCK data matching API.md shapes; real Stripe/Metronome logic comes later.

Task:
1. In backend/, init a Node project: Express, TypeScript (tsx for dev), dotenv, cors, stripe SDK. Scripts: "dev" (tsx watch src/index.ts), "build", "start".
2. src/index.ts: Express app on PORT from env (default 4000). CORS allowing FRONTEND_URL and http://localhost:3000. JSON body parsing, EXCEPT /webhooks/stripe which needs the raw body.
3. One route file per group in src/routes/: customers.ts, calls.ts, topup.ts, webhooks.ts, dashboard.ts. Implement every endpoint in API.md with mock responses in the exact JSON shapes, including the 402 and error shape.
4. GET /customers/:customerId/events as a working SSE stream: send a "balance" event every 2s with a mock balance that decreases, so the frontend can test live updates.
5. src/lib/ledger.ts: in-memory ledger (Map of customerId -> balance, and calls -> turns). POST /calls/:callId/usage must be idempotent on turnId. Price with placeholder rates in src/config/pricing.ts (credits per STT second, per 1k LLM tokens, per 1k TTS chars, and vendor cost per unit), clearly marked TODO.
6. src/lib/stripe.ts: Stripe client from STRIPE_SECRET_KEY.
7. src/lib/metronome.ts: fetch wrapper for METRONOME_BASE_URL (default https://api.metronome.com) with "Authorization: Bearer ${STRIPE_SECRET_KEY}" (Metronome accepts the Stripe sandbox key). Add GET /health/metronome that calls GET /v1/customers and returns { ok, status }.
8. Add METRONOME_BASE_URL=https://api.metronome.com to backend/.env.example.

Constraints:
- Only touch files inside backend/. Do not edit API.md, prompts/ or frontend/.
- Never commit or log secrets. .env stays gitignored.
- No real charges, no live keys. Mock data only, except the Metronome health check.
- Keep it simple: no database, no auth, no ORMs.

Verify (never run a command that doesn't exit on its own):
- Start the server in the background: `npm run dev > /tmp/backend.log 2>&1 &` then `sleep 5`.
- curl --max-time 5 localhost:4000/customers/cus_test/balance returns the API.md shape.
- curl -N --max-time 5 localhost:4000/customers/cus_test/events shows balance events.
- curl --max-time 10 localhost:4000/health/metronome — report the status code.
- Stop the server: `kill %1` (or pkill -f "tsx watch").
- git status: confirm backend/.env is NOT listed.
Report the diff summary and the result of each check.
