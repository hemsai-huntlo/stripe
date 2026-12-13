import { Router } from "express";
import {
  createCustomer,
  ensureCustomer,
  getBalance,
  bumpMockBalance,
} from "../lib/ledger.js";
import { LOW_THRESHOLD_CREDITS } from "../config/pricing.js";

const router = Router();

/** POST /customers — create demo user + starter credits */
router.post("/", (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email : "demo@talkmeter.dev";
  const name = typeof req.body?.name === "string" ? req.body.name : "Demo User";
  const customer = createCustomer(email, name);
  res.status(201).json({
    customerId: customer.customerId,
    balance: customer.balance,
    hasPaymentMethod: customer.hasPaymentMethod,
  });
});

/** POST /customers/:customerId/setup-session — mock Stripe Checkout setup URL */
router.post("/:customerId/setup-session", (req, res) => {
  const { customerId } = req.params;
  ensureCustomer(customerId);
  res.json({
    url: `https://checkout.stripe.com/c/pay/cs_test_mock_setup_${customerId}`,
  });
});

/** GET /customers/:customerId/balance */
router.get("/:customerId/balance", (req, res) => {
  const { customerId } = req.params;
  res.json(getBalance(customerId));
});

/**
 * GET /customers/:customerId/events — SSE stream.
 * Sends a "balance" event every 2s with a decreasing mock balance.
 */
router.get("/:customerId/events", (req, res) => {
  const { customerId } = req.params;
  ensureCustomer(customerId);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const sendBalance = () => {
    const balance = bumpMockBalance(customerId, -3);
    const isLow = balance < LOW_THRESHOLD_CREDITS;
    res.write(`event: balance\ndata: ${JSON.stringify({ balance, isLow })}\n\n`);
  };

  // Immediate first event so clients see data without waiting
  sendBalance();
  const interval = setInterval(sendBalance, 2000);

  req.on("close", () => {
    clearInterval(interval);
  });
});

export default router;
