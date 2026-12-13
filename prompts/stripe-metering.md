Read first:
- API.md (repo root) — contract; esp. POST /calls/:callId/usage and the "who owns the price math" note
- backend/src/routes/calls.ts, backend/src/lib/ledger.ts, backend/src/lib/stripe.ts, backend/src/lib/metronome.ts, backend/src/config/pricing.ts
- backend/package.json, backend/.env.example (backend/.env exists — NEVER print, log or commit secret values)

Goal:
Wire real usage metering into the existing backend. A one-time (re-runnable) setup script creates the Stripe Billing Meters, product and price in the Stripe SANDBOX. Then POST /calls/:callId/usage sends real meter events to Stripe and real usage events to Metronome, while the in-memory ledger stays the source of truth for the live balance and the response shape in API.md does not change.

Task:
1. Create backend/scripts/setup-stripe.ts (add npm script "setup:stripe": "tsx scripts/setup-stripe.ts"; load dotenv). It must be IDEMPOTENT — running it twice creates no duplicates:
   - 3 Billing Meters with event_name stt_seconds, llm_tokens, tts_chars; default_aggregation sum; customer_mapping by stripe_customer_id; value_settings.event_payload_key "value". Find existing ones first by listing meters and matching event_name; only create the missing ones.
   - Product "Talkmeter Credits" (find by name/metadata before creating) and one USD price on it: unit_amount 1 (cent) = 1 credit, currency usd, lookup_key "talkmeter_credit_usd" (look up by lookup_key first).
   - A demo Stripe customer "Talkmeter Demo" (email demo@talkmeter.dev), found by email before creating, so there is a real cus_ id to meter against.
   - Print a summary: meter ids, product id, price id, demo customer id (IDs are fine to print; the API key is not). Print "created" vs "already existed" for each.
2. Create backend/src/lib/metering.ts exporting `emitUsage({ customerId, callId, turnId, sttSeconds, llmInputTokens, llmOutputTokens, ttsChars })`:
   - Stripe: one meter event per non-zero meter via stripe.billing.meterEvents.create — stt_seconds = Math.ceil(sttSeconds), llm_tokens = input+output, tts_chars = ttsChars. payload { stripe_customer_id: customerId, value: String(n) }, identifier `${callId}:${turnId}:${eventName}` (Stripe dedupes on it). If the installed stripe SDK lacks billing.meterEvents, upgrade the stripe package.
   - Metronome: POST /v1/ingest via metronomeFetch with a JSON array of events, one per meter: { transaction_id: `${callId}:${turnId}:${eventName}`, customer_id: customerId, event_type: eventName, timestamp: ISO now, properties: { value: n, call_id: callId, turn_id: turnId } }.
   - Never throw: wrap each call in try/catch, console.error a short message with the error message only (never the key or request headers). Return { stripe: "ok"|"error", metronome: "ok"|"error" }.
3. In routes/calls.ts, after recordUsage succeeds and `duplicate` is false, call emitUsage WITHOUT awaiting it for the HTTP response (fire-and-forget with .catch). Duplicate turnIds must NOT emit anything. Look up the customerId from the call (use getCall from ledger). Response body is unchanged.
4. Add a short "Metering" section to backend/README.md: how to run `npm run setup:stripe`, and that the demo customer id can be used as customerId in POST /calls.

Constraints:
- Only touch backend/ (plus nothing else). Do not edit API.md, CLAUDE.md, prompts/ or frontend/.
- Stripe SANDBOX only (sk_test_). Abort the script with a clear message if STRIPE_SECRET_KEY does not start with sk_test_.
- Never print, log or commit secrets. Do not write the key anywhere. Do not touch backend/.env.
- Keep the in-memory ledger and balance logic as-is. No database.
- Do not rate/price in Metronome or Stripe — the ledger still computes creditsCharged.

Verify (every command must exit; dev servers run in the background with &, curls use --max-time, kill the server at the end with `fuser -k 4000/tcp`; never run a foreground dev server or `curl -N`):
1. `cd backend && npx tsc --noEmit` and `npm run build` pass.
2. `npm run setup:stripe` twice — second run must report everything "already existed". Note the demo customer id (CUS) and the 3 meter ids.
3. `(npm run dev > /tmp/dev.log 2>&1 &)`, `sleep 6`. Then with curl --max-time 10:
   - POST /calls {"customerId": CUS} -> callId
   - POST /calls/CALLID/usage {"turnId":"t_1","sttSeconds":6.4,"llmInputTokens":820,"llmOutputTokens":140,"ttsChars":410} -> response keeps the API.md shape
   - repeat the exact same request -> same turnId must not charge again (balance unchanged)
4. `sleep 5`, then confirm the meter events reached Stripe: for each meter call GET https://api.stripe.com/v1/billing/meters/MTR/event_summaries?customer=CUS&start_time=<now-1h rounded to minute>&end_time=<now+1min rounded to minute> using the key from backend/.env via `set -a; . ./.env; set +a` and `curl -u "$STRIPE_SECRET_KEY:"` (do not echo the key). Expected aggregated values: stt_seconds 7, llm_tokens 960, tts_chars 410 — and NOT doubled by the replay. If summaries are still empty, wait 10s and retry once; report honestly if they stay empty.
5. Check /tmp/dev.log for Stripe/Metronome errors (the key must not appear) and report the Metronome ingest outcome.
6. `fuser -k 4000/tcp`; `git status --short` — confirm backend/.env is NOT listed.
Report the diff summary, the build result, and the result of each check above.
