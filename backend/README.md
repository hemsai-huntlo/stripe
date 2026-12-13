# backend

Node server for Stripe billing. Deployed separately from Vercel.

## Metering

One-time (re-runnable) Stripe sandbox setup creates Billing Meters (`stt_seconds`, `llm_tokens`, `tts_chars`), a "Talkmeter Credits" product/price, and a demo customer:

```bash
npm run setup:stripe
```

Requires `STRIPE_SECRET_KEY` (`sk_test_...` only) in `.env`. The script is idempotent — re-running reuses existing meters, product, price, and demo customer.

Use the printed demo customer id as `customerId` in `POST /calls`. Usage from `POST /calls/:callId/usage` is metered to Stripe and Metronome in the background; the in-memory ledger remains the source of truth for live balance and `creditsCharged`.
