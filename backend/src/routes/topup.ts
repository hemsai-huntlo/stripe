import { Router } from "express";
import { ensureCustomer } from "../lib/ledger.js";

const router = Router();

/** POST /topup/link — mock Payment Link */
router.post("/link", (req, res) => {
  const customerId = typeof req.body?.customerId === "string" ? req.body.customerId : "";
  const credits = typeof req.body?.credits === "number" ? req.body.credits : 1000;

  if (!customerId) {
    res.status(400).json({
      error: { code: "bad_request", message: "customerId is required" },
    });
    return;
  }

  ensureCustomer(customerId);
  res.json({
    url: `https://buy.stripe.com/test_mock_${customerId}_${credits}`,
  });
});

export default router;
