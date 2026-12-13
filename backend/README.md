# backend

Node server for Stripe billing. Deployed separately from Vercel.

## Database

Postgres is the ledger (customers, balances, calls, turns, top-ups). Set `DATABASE_URL` in `.env`, then:

```bash
npm run migrate
```

Tables are prefixed `talkmeter_` (`talkmeter_customers`, `talkmeter_calls`, `talkmeter_turns`, `talkmeter_topups`) because the database is shared. The migrate script is idempotent (`CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS`). Turn idempotency uses `UNIQUE (call_id, turn_id)`; top-up grants use `talkmeter_topups.stripe_ref` as the idempotency key.

## Env

Copy `.env.example` → `.env`. Required:

- `STRIPE_SECRET_KEY` — sandbox only (`sk_test_...`)
- `DATABASE_URL`
- `FRONTEND_URL` — Checkout success/cancel redirect (default `http://localhost:3000`)
- `STRIPE_WEBHOOK_SECRET` — required for `POST /webhooks/stripe` (leave blank in `.env.example`; set locally)

## Metering / Metronome

One-time (re-runnable) setup creates Stripe Billing Meters, a "Talkmeter Credits" product/price, a demo Stripe + Metronome customer, **and** Metronome billable metrics / USAGE products / "Talkmeter Rate Card":

```bash
npm run setup:stripe
# or Metronome catalog only:
npm run setup:metronome
```

Requires `STRIPE_SECRET_KEY` (`sk_test_...` only). Idempotent — re-running reuses existing meters, product, price, demo customer, metrics, products, and rate card.

Use the printed demo customer id as `customerId` in `POST /calls`. Usage from `POST /calls/:callId/usage` is metered to Stripe and Metronome in the background; the Postgres ledger remains the source of truth for live balance and `creditsCharged`.

To check whether ingested events matched a Metronome customer and billable metrics (prefix is usually `<callId>:<turnId>`):

```bash
npm run verify:metronome -- call_abc:t_1
```

## Webhooks (local)

Stripe cannot reach `localhost` without the [Stripe CLI](https://stripe.com/docs/stripe-cli) or another tunnel:

```bash
stripe listen --forward-to localhost:4000/webhooks/stripe
```

Use the CLI-printed signing secret as `STRIPE_WEBHOOK_SECRET`. Without it, `POST /webhooks/stripe` returns `webhook_not_configured`. Manual top-ups and auto top-ups only credit the ledger after a signed `checkout.session.completed` / `payment_intent.succeeded` webhook.

## Dev

```bash
npm run migrate
npm run setup:stripe
npm run dev
```
