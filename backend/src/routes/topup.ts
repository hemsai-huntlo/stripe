import { Router } from "express";
import { ensureCustomer } from "../lib/ledger.js";
import { createTopupCheckoutSession } from "../lib/checkout.js";
import { isNoSuchCustomerError } from "../lib/stripe.js";

const router = Router();

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

/** POST /topup/link — real Stripe Checkout payment session */
router.post("/link", async (req, res) => {
  const customerId =
    typeof req.body?.customerId === "string" ? req.body.customerId : "";
  const creditsRaw = req.body?.credits;
  const credits =
    typeof creditsRaw === "number" && Number.isFinite(creditsRaw)
      ? creditsRaw
      : 1000;

  if (!customerId) {
    res.status(400).json(errorBody("bad_request", "customerId is required"));
    return;
  }

  if (!Number.isInteger(credits) || credits < 50) {
    res.status(400).json(
      errorBody(
        "bad_request",
        "credits must be an integer >= 50 (Stripe minimum charge is $0.50)",
      ),
    );
    return;
  }

  await ensureCustomer(customerId);

  try {
    const { url } = await createTopupCheckoutSession(customerId, credits);
    res.json({ url });
  } catch (err) {
    if (isNoSuchCustomerError(err)) {
      res.status(400).json(
        errorBody(
          "no_stripe_customer",
          `No Stripe customer for id ${customerId}`,
        ),
      );
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.error("topup/link failed:", msg);
    res.status(500).json(errorBody("stripe_error", "Could not create top-up link"));
  }
});

export default router;
