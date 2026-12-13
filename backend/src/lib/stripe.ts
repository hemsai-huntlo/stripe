import Stripe from "stripe";

const secretKey = process.env.STRIPE_SECRET_KEY ?? "";

if (secretKey && !secretKey.startsWith("sk_test_")) {
  throw new Error(
    "STRIPE_SECRET_KEY must be a Stripe sandbox key (sk_test_...). Refusing live keys.",
  );
}

/** Stripe client. Uses STRIPE_SECRET_KEY from env (test mode only). */
export const stripe = new Stripe(secretKey || "sk_test_placeholder");

export function isNoSuchCustomerError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string; type?: string };
  if (e.code === "resource_missing") return true;
  if (typeof e.message === "string" && /No such customer/i.test(e.message)) {
    return true;
  }
  return false;
}
