Read first:
- API.md (repo root) — contract; API responses must NOT change
- backend/src/lib/ledger.ts, backend/src/routes/{calls,customers,topup,dashboard,webhooks}.ts, backend/src/index.ts
- backend/src/lib/metering.ts, backend/src/lib/metronome.ts, backend/scripts/setup-stripe.ts
- backend/package.json, backend/.env.example (backend/.env exists with DATABASE_URL and STRIPE_SECRET_KEY — NEVER print, log or commit secret values or the URL)

Goal:
Two things. (A) Make usage events attributable in Metronome: the setup script also creates a Metronome customer for the demo Stripe customer, with an ingest alias equal to the customer_id we send in usage events. (B) Replace the in-memory ledger (customers, balances, calls, turns) with Postgres via DATABASE_URL, keeping turnId idempotency as a unique constraint. API responses stay byte-for-byte the same shape.

Task A — Metronome customer:
1. Extend backend/scripts/setup-stripe.ts (or add scripts/setup-metronome.ts + npm script "setup:metronome" and call it from setup:stripe's flow — your choice, keep it simple). Using metronomeFetch, create a Metronome customer named "Talkmeter Demo" with ingest_aliases [<demo Stripe customer id>] (and external_id = the same id if allowed). Idempotent: first look the customer up by ingest alias (Metronome list-customers supports an ingest_alias filter); create only if missing. Print the Metronome customer id and "created"/"already existed". If the endpoint shapes differ from what you expect, check the real response bodies (print error bodies, never headers/keys) and adapt.
2. Add a verification helper (script `npm run verify:metronome -- <customerId>` or a flag on the script) that finds the usage events for a given transaction_id prefix and shows which Metronome customer they matched. Use Metronome's event search / usage endpoints; if events only show up via billable metrics, create the minimum billable metrics needed (stt_seconds, llm_tokens, tts_chars; SUM of properties.value) idempotently. Report honestly what Metronome returns.

Task B — Postgres ledger:
3. `npm install pg` and `npm install -D @types/pg` in backend/. Create src/lib/db.ts exporting a pg Pool from process.env.DATABASE_URL with ssl: { rejectUnauthorized: false }. IMPORTANT: remove any `sslmode` query param from the URL before passing it (it overrides the ssl option). dotenv must be loaded before the pool is created. Throw a clear error (no URL in the message) if DATABASE_URL is unset.
4. Create scripts/migrate.ts + npm script "migrate" (idempotent, CREATE TABLE IF NOT EXISTS, run in a transaction):
   - customers(customer_id text pk, email text, name text, balance integer not null default 0, has_payment_method boolean not null default false, created_at timestamptz default now())
   - calls(call_id text pk, customer_id text references customers, started_at timestamptz default now(), ended_at timestamptz)
   - turns(id bigserial pk, call_id text references calls, turn_id text not null, stt_seconds numeric, llm_input_tokens integer, llm_output_tokens integer, tts_chars integer, credits_charged integer, vendor_cost_usd numeric, created_at timestamptz default now(), UNIQUE (call_id, turn_id))
   Use table names prefixed `talkmeter_` (talkmeter_customers, talkmeter_calls, talkmeter_turns) because the database is shared.
5. Rewrite src/lib/ledger.ts to use the pool. Every exported function that touches data becomes async; update all callers (routes, SSE handler in customers.ts, anything else) to await. Keep pricing (priceUsage), response shapes, the lazy ensureCustomer seeding (INSERT ... ON CONFLICT DO NOTHING with the same starter balance/defaults), the 402 insufficient_funds rule, the dashboard mock-seed fallback, and the SSE demo behaviour exactly as they are today.
   - recordUsage must be atomic: in one transaction, INSERT the turn with ON CONFLICT (call_id, turn_id) DO NOTHING RETURNING; if no row came back it is a duplicate → return the existing turn's creditsCharged, current balance, duplicate: true, and change nothing. Otherwise UPDATE the customer balance with GREATEST(0, balance - credits) RETURNING balance. Use SELECT ... FOR UPDATE or the single UPDATE to avoid races.
   - Numeric columns come back from pg as strings — convert to numbers so JSON output is unchanged.
   - Remove the in-memory Maps entirely.
6. Update backend/.env.example with `DATABASE_URL=` (empty value, no real URL). Add a "Database" section to backend/README.md: `npm run migrate`, tables are prefixed talkmeter_.

Constraints:
- Only touch backend/ (and nothing else). Do not edit API.md, CLAUDE.md, other prompts/ or frontend/.
- Stripe SANDBOX only. Never print, log or commit secrets, the DATABASE_URL, or its password. Don't touch backend/.env.
- The DB is shared: ONLY create/modify tables prefixed talkmeter_. Never DROP or TRUNCATE anything. Test data must use customer ids starting with `cus_test_pg_` and be deleted at the end of verification (delete only rows for those ids).
- No ORM. Keep it simple.

Verify (every command must exit; dev servers run in the background with &, curls use --max-time, kill the server at the end with `fuser -k 4000/tcp`; never run a foreground dev server or `curl -N`):
1. `cd backend && npx tsc --noEmit` and `npm run build` pass.
2. `npm run migrate` twice — second run is a no-op with no errors.
3. Metronome: `npm run setup:stripe` (or setup:metronome) twice — second run reports "already existed" for the Metronome customer; note the Metronome customer id.
4. `(npm run dev > /tmp/dev.log 2>&1 &)`, `sleep 6`, then with curl --max-time 10, using customerId cus_test_pg_1:
   - GET /customers/cus_test_pg_1/balance -> {"balance":500,"lowThreshold":100,"isLow":false,"hasPaymentMethod":true}
   - POST /calls {"customerId":"cus_test_pg_1"} -> 201 with callId and balance 500
   - POST /calls/CALLID/usage {"turnId":"t_1","sttSeconds":6.4,"llmInputTokens":820,"llmOutputTokens":140,"ttsChars":410} -> creditsCharged 6, balance 494
   - the exact same request again -> balance still 494 (idempotent via the unique constraint)
   - POST /calls/CALLID/usage with an unknown call id -> 404 not_found shape; POST /calls/CALLID/end and GET /calls/CALLID -> same shapes as API.md
   - Restart the server (fuser -k 4000/tcp, start again, sleep 6) and GET /customers/cus_test_pg_1/balance again -> still 494 (proves persistence).
5. Metronome attribution: send one usage call for the REAL demo Stripe customer id (the one printed by setup-stripe, it must also exist as a Metronome ingest alias), wait ~10s, then run the verification helper and report whether the events show up under the Metronome customer. Report honestly if they do not.
6. Cleanup: delete only the rows for ids starting with cus_test_pg_ (turns, calls, then customer) using a small one-off node/tsx command; confirm 0 rows remain. `fuser -k 4000/tcp`. `git status --short` — confirm backend/.env is NOT listed.
Report the diff summary, the build result, and the result of each check above.
