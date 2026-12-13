import { Router, type Request, type Response } from "express";
import { addCredits, ensureCustomer } from "../lib/ledger.js";
import { AUTO_TOPUP_CREDITS } from "../config/pricing.js";

const router = Router();

/**
 * POST /webhooks/stripe
 * Expects raw body (mounted with express.raw in index.ts).
 * Mock: treats any valid JSON payload as payment success and grants credits.
 */
router.post("/stripe", (req: Request, res: Response) => {
  try {
    const raw = req.body;
    const payload =
      Buffer.isBuffer(raw) || typeof raw === "string"
        ? JSON.parse(raw.toString())
        : raw;

    // Prefer customer id from Stripe-like shapes; fall back to mock demo customer
    const customerId =
      payload?.data?.object?.customer ??
      payload?.customerId ??
      "cus_test";

    ensureCustomer(String(customerId));
    const credits =
      typeof payload?.credits === "number" ? payload.credits : AUTO_TOPUP_CREDITS;
    addCredits(String(customerId), credits);

    // Real implementation would push topup_succeeded on the SSE bus.
    res.json({ received: true });
  } catch {
    res.status(400).json({
      error: { code: "invalid_payload", message: "Could not parse webhook body" },
    });
  }
});

export default router;
