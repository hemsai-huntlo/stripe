import { Router, type Request, type Response } from "express";
import type Stripe from "stripe";
import {
  grantTopupCredits,
  setHasPaymentMethod,
} from "../lib/ledger.js";
import { emitTopupSucceeded } from "../lib/events.js";
import { stripe } from "../lib/stripe.js";

const router = Router();

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

async function handleSetupCompleted(session: Stripe.Checkout.Session) {
  const customerId =
    typeof session.customer === "string"
      ? session.customer
      : session.customer?.id;
  if (!customerId) return;

  const setupIntentId =
    typeof session.setup_intent === "string"
      ? session.setup_intent
      : session.setup_intent?.id;
  if (!setupIntentId) return;

  const setupIntent = await stripe.setupIntents.retrieve(setupIntentId);
  const paymentMethodId =
    typeof setupIntent.payment_method === "string"
      ? setupIntent.payment_method
      : setupIntent.payment_method?.id;
  if (!paymentMethodId) return;

  await stripe.customers.update(customerId, {
    invoice_settings: { default_payment_method: paymentMethodId },
  });
  await setHasPaymentMethod(customerId, true);
}

async function grantFromMetadata(
  stripeRef: string,
  customerId: string | undefined | null,
  creditsRaw: string | undefined,
) {
  if (!customerId || !creditsRaw) return;
  const credits = Number.parseInt(creditsRaw, 10);
  if (!Number.isFinite(credits) || credits <= 0) return;

  const { granted, balance } = await grantTopupCredits(
    stripeRef,
    customerId,
    credits,
  );
  if (granted) {
    emitTopupSucceeded(customerId, credits, balance);
  }
}

/**
 * POST /webhooks/stripe
 * Verifies Stripe signature; grants credits / saves payment methods.
 */
router.post("/stripe", async (req: Request, res: Response) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    res.status(500).json(
      errorBody(
        "webhook_not_configured",
        "STRIPE_WEBHOOK_SECRET is not set",
      ),
    );
    return;
  }

  const signature = req.headers["stripe-signature"];
  if (!signature || typeof signature !== "string") {
    res.status(400).json(
      errorBody("invalid_signature", "Missing stripe-signature header"),
    );
    return;
  }

  const rawBody: Buffer | string = Buffer.isBuffer(req.body)
    ? req.body
    : typeof req.body === "string"
      ? req.body
      : Buffer.from("");

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch {
    res.status(400).json(
      errorBody("invalid_signature", "Webhook signature verification failed"),
    );
    return;
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode === "setup") {
        await handleSetupCompleted(session);
      } else if (
        session.mode === "payment" &&
        session.metadata?.type === "manual_topup"
      ) {
        const customerId =
          session.metadata.customerId ||
          (typeof session.customer === "string"
            ? session.customer
            : session.customer?.id);
        await grantFromMetadata(
          session.id,
          customerId,
          session.metadata.credits,
        );
      }
    } else if (event.type === "payment_intent.succeeded") {
      const pi = event.data.object as Stripe.PaymentIntent;
      if (pi.metadata?.type === "auto_topup") {
        const customerId =
          pi.metadata.customerId ||
          (typeof pi.customer === "string" ? pi.customer : pi.customer?.id);
        await grantFromMetadata(pi.id, customerId, pi.metadata.credits);
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("webhook handler error:", msg);
    // Still acknowledge — Stripe will retry on non-2xx; we prefer not to loop
    // on app bugs after a valid signature. Log and return received.
  }

  res.json({ received: true });
});

export default router;
