# Talkmeter API contract (v0, draft)

Frontend (Next.js, Hemsai) ↔ Backend (Node, Dhruval). Agree on this first, then build against mocks.

## Basics

- Base URL: `NEXT_PUBLIC_BACKEND_URL` (local: `http://localhost:4000`)
- JSON in/out. Errors: `{ "error": { "code": "string", "message": "string" } }`
- **1 credit = $0.01** (Stripe test mode, USD). All balances are integer credits.
- Demo has no auth: `customerId` is passed directly.
- **Source of truth for the live balance = backend ledger**, not Stripe (Stripe meter data lags). The backend syncs to Stripe in the background.

## Who does what in a call (turn-based)

1. Frontend records the user's turn → STT → Groq → TTS (in Next.js API routes; keys stay server-side).
2. After each turn, frontend sends **raw usage** to `POST /calls/:callId/usage`.
3. Backend prices it, writes the ledger, sends meter events to Stripe, returns the new balance.
4. If the balance is low → backend triggers auto top-up and returns `topUpLink` as a fallback.
5. Frontend never computes money. It only reports usage and displays what the backend returns.

---

## Customers

### `POST /customers`
Create the demo user + Stripe customer + starter credit grant.
```json
// req
{ "email": "demo@talkmeter.dev", "name": "Demo User" }
// res 201
{ "customerId": "cus_...", "balance": 500, "hasPaymentMethod": false }
```

### `POST /customers/:customerId/setup-session`
Stripe Checkout in **setup mode**, so a card is saved for auto top-up. Do this before the call.
```json
// res
{ "url": "https://checkout.stripe.com/..." }
```

### `GET /customers/:customerId/balance`
```json
{ "balance": 342, "lowThreshold": 100, "isLow": false, "hasPaymentMethod": true }
```

### `GET /customers/:customerId/events` (SSE)
Live stream for the balance UI. Event types:
```
event: balance        data: { "balance": 342, "isLow": false }
event: topup_started  data: { "credits": 1000 }
event: topup_succeeded data: { "credits": 1000, "balance": 1080 }
event: topup_failed   data: { "reason": "card_declined", "topUpLink": "https://buy.stripe.com/..." }
```
Fallback if SSE is a pain: poll `/balance` every 1s.

---

## Calls

### `POST /calls`
```json
// req
{ "customerId": "cus_..." }
// res 201
{ "callId": "call_...", "balance": 500 }
// 402 if balance is 0 and no payment method
```

### `POST /calls/:callId/usage`
Send once per turn (or every few seconds when streaming). Raw units only.
```json
// req
{
  "turnId": "t_3",               // idempotency: same turnId twice = charged once
  "sttSeconds": 6.4,
  "llmInputTokens": 820,
  "llmOutputTokens": 140,
  "ttsChars": 410
}
// res
{
  "creditsCharged": 7,
  "balance": 92,
  "isLow": true,
  "topUp": { "status": "started" | "none" | "failed", "topUpLink": "https://buy.stripe.com/..." | null }
}
```
When `isLow` is true and `topUpLink` is set, the agent says it out loud and the UI shows the link. **The call does not stop.**

### `POST /calls/:callId/end`
```json
// res
{
  "callId": "call_...",
  "durationSec": 184,
  "creditsCharged": 58,
  "billedUsd": 0.58,
  "vendorCostUsd": 0.21,
  "marginUsd": 0.37,
  "marginPct": 63.8
}
```

### `GET /calls/:callId`
Same shape as `/end`, plus `"turns": [ { turnId, sttSeconds, llmInputTokens, llmOutputTokens, ttsChars, creditsCharged, vendorCostUsd } ]`.

---

## Top-up

### `POST /topup/link`
Manual top-up via Payment Link.
```json
// req
{ "customerId": "cus_...", "credits": 1000 }
// res
{ "url": "https://buy.stripe.com/..." }
```

### `POST /webhooks/stripe` (Stripe → backend only)
Handles payment success → adds a credit grant → pushes `topup_succeeded` on SSE. Frontend never calls this.

---

## Dashboard

### `GET /dashboard/profitability?customerId=cus_...`
```json
{
  "totals": { "calls": 4, "billedUsd": 2.10, "vendorCostUsd": 0.80, "marginUsd": 1.30, "marginPct": 61.9 },
  "byVendor": [
    { "vendor": "stt",  "costUsd": 0.25 },
    { "vendor": "llm",  "costUsd": 0.30 },
    { "vendor": "tts",  "costUsd": 0.25 }
  ],
  "calls": [ { "callId": "call_...", "startedAt": "ISO", "billedUsd": 0.58, "vendorCostUsd": 0.21, "marginPct": 63.8 } ]
}
```

---

## Open questions (settle these with each other)

- [ ] Prices per unit (credits per STT second / 1k tokens / 1k TTS chars) and real vendor costs. They live in backend config.
- [ ] Which TTS vendor? (shortlist: Groq Orpheus or Deepgram Aura-2)
- [x] Turn-based: yes
- [x] Metronome: real sandbox
- [ ] Who owns the price math: Metronome rates usage; Stripe handles payments, credit grants, top-ups. Don't rate in both.
- [ ] Low threshold and auto top-up amount (draft: 100 and 1000 credits)
