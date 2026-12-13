import { stripe, isNoSuchCustomerError } from "./stripe.js";

const PRICE_LOOKUP_KEY = "talkmeter_credit_usd";

function frontendUrl(): string {
  return process.env.FRONTEND_URL || "http://localhost:3000";
}

/**
 * Create a Checkout Session (mode payment) for manual top-up.
 * 1 credit = 1 cent via talkmeter_credit_usd price. Minimum 50 credits ($0.50).
 */
export async function createTopupCheckoutSession(
  customerId: string,
  credits: number,
): Promise<{ url: string }> {
  const prices = await stripe.prices.list({
    lookup_keys: [PRICE_LOOKUP_KEY],
    limit: 1,
  });
  const price = prices.data[0];
  if (!price) {
    throw new Error(`Stripe price lookup_key=${PRICE_LOOKUP_KEY} not found`);
  }

  const metadata = {
    customerId,
    credits: String(credits),
    type: "manual_topup",
  };

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer: customerId,
    line_items: [{ price: price.id, quantity: credits }],
    metadata,
    payment_intent_data: { metadata },
    success_url: frontendUrl(),
    cancel_url: frontendUrl(),
  });

  if (!session.url) {
    throw new Error("Checkout session created without a url");
  }
  return { url: session.url };
}

/** Best-effort top-up link; returns null if Stripe customer is missing / other error. */
export async function tryCreateTopupLink(
  customerId: string,
  credits: number,
): Promise<string | null> {
  try {
    const { url } = await createTopupCheckoutSession(customerId, credits);
    return url;
  } catch (err) {
    if (isNoSuchCustomerError(err)) return null;
    const msg = err instanceof Error ? err.message : String(err);
    console.error("createTopupCheckoutSession failed:", msg);
    return null;
  }
}

export async function createSetupCheckoutSession(
  customerId: string,
): Promise<{ url: string }> {
  // Stripe Node SDK v23 types use allowed_payment_method_types (was payment_method_types).
  const session = await stripe.checkout.sessions.create({
    mode: "setup",
    customer: customerId,
    currency: "usd",
    allowed_payment_method_types: ["card"],
    metadata: { customerId },
    success_url: frontendUrl(),
    cancel_url: frontendUrl(),
  });
  if (!session.url) {
    throw new Error("Setup Checkout session created without a url");
  }
  return { url: session.url };
}
