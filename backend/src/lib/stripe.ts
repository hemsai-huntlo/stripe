import Stripe from "stripe";

const secretKey = process.env.STRIPE_SECRET_KEY ?? "";

/** Stripe client. Uses STRIPE_SECRET_KEY from env (test mode only for now). */
export const stripe = new Stripe(secretKey || "sk_test_placeholder");
