import { Router } from "express";
import { getProfitability } from "../lib/ledger.js";

const router = Router();

/** GET /dashboard/profitability?customerId=cus_... */
router.get("/profitability", async (req, res) => {
  const customerId =
    typeof req.query.customerId === "string" ? req.query.customerId : "";

  if (!customerId) {
    res.status(400).json({
      error: { code: "bad_request", message: "customerId query param is required" },
    });
    return;
  }

  res.json(await getProfitability(customerId));
});

export default router;
