import { Router } from "express";
import {
  AUTO_TOPUP_CREDITS,
  claimAutoTopup,
  clearTopupPending,
  createCall,
  endCall,
  ensureCustomer,
  getCall,
  getCallDetail,
  recordUsage,
} from "../lib/ledger.js";
import { emitUsage } from "../lib/metering.js";
import { tryCreateTopupLink } from "../lib/checkout.js";
import { stripe } from "../lib/stripe.js";
import {
  emitTopupFailed,
  emitTopupStarted,
} from "../lib/events.js";

const router = Router();

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

/** Fire-and-forget off-session auto top-up PaymentIntent. */
async function runAutoTopupPaymentIntent(
  customerId: string,
  pendingAt: Date,
): Promise<void> {
  try {
    const customer = await stripe.customers.retrieve(customerId);
    if (customer.deleted) {
      await clearTopupPending(customerId);
      const topUpLink = await tryCreateTopupLink(customerId, AUTO_TOPUP_CREDITS);
      emitTopupFailed(customerId, "customer_deleted", topUpLink);
      return;
    }

    const defaultPm =
      typeof customer.invoice_settings?.default_payment_method === "string"
        ? customer.invoice_settings.default_payment_method
        : customer.invoice_settings?.default_payment_method?.id;

    if (!defaultPm) {
      await clearTopupPending(customerId);
      const topUpLink = await tryCreateTopupLink(customerId, AUTO_TOPUP_CREDITS);
      emitTopupFailed(customerId, "no_default_payment_method", topUpLink);
      return;
    }

    const pendingEpoch = Math.floor(new Date(pendingAt).getTime() / 1000);
    await stripe.paymentIntents.create(
      {
        amount: AUTO_TOPUP_CREDITS,
        currency: "usd",
        customer: customerId,
        payment_method: defaultPm,
        off_session: true,
        confirm: true,
        // Required for Stripe India export transactions (sandbox accounts).
        description: `Talkmeter auto top-up ${AUTO_TOPUP_CREDITS} credits`,
        metadata: {
          customerId,
          credits: String(AUTO_TOPUP_CREDITS),
          type: "auto_topup",
        },
      },
      { idempotencyKey: `autotopup:${customerId}:${pendingEpoch}` },
    );
    // Credits are granted by the payment_intent.succeeded webhook — not here.
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err
        ? String((err as { code?: string }).code ?? "card_error")
        : "card_error";
    const msg = err instanceof Error ? err.message : String(err);
    console.error("auto top-up PaymentIntent failed:", msg);
    await clearTopupPending(customerId);
    const topUpLink = await tryCreateTopupLink(customerId, AUTO_TOPUP_CREDITS);
    emitTopupFailed(customerId, code, topUpLink);
  }
}

/** After usage: claim auto top-up or build a manual Checkout fallback link. */
async function resolveTopUp(result: {
  isLow: boolean;
  hasPaymentMethod: boolean;
  customerId: string;
  topUp: { status: "started" | "none" | "failed"; topUpLink: string | null };
}): Promise<{ status: "started" | "none" | "failed"; topUpLink: string | null }> {
  if (!result.isLow) {
    return { status: "none", topUpLink: null };
  }

  if (result.hasPaymentMethod) {
    const claim = await claimAutoTopup(result.customerId);
    if (claim.claimed && claim.pendingAt) {
      emitTopupStarted(result.customerId, AUTO_TOPUP_CREDITS);
      void runAutoTopupPaymentIntent(result.customerId, claim.pendingAt);
    }
    // started whether newly claimed or already pending
    return { status: "started", topUpLink: null };
  }

  const topUpLink = await tryCreateTopupLink(
    result.customerId,
    AUTO_TOPUP_CREDITS,
  );
  return { status: "failed", topUpLink };
}

/** POST /calls */
router.post("/", async (req, res) => {
  const customerId =
    typeof req.body?.customerId === "string" ? req.body.customerId : "";
  if (!customerId) {
    res.status(400).json(errorBody("bad_request", "customerId is required"));
    return;
  }

  const result = await createCall(customerId);
  if ("error" in result) {
    res.status(402).json(
      errorBody(
        "insufficient_funds",
        "Balance is 0 and no payment method on file",
      ),
    );
    return;
  }

  const customer = await ensureCustomer(customerId);
  res.status(201).json({
    callId: result.callId,
    balance: customer.balance,
  });
});

/** POST /calls/:callId/usage — idempotent on turnId */
router.post("/:callId/usage", async (req, res) => {
  const { callId } = req.params;
  const {
    turnId,
    sttSeconds = 0,
    llmInputTokens = 0,
    llmOutputTokens = 0,
    ttsChars = 0,
  } = req.body ?? {};

  if (typeof turnId !== "string" || !turnId) {
    res.status(400).json(errorBody("bad_request", "turnId is required"));
    return;
  }

  const usageInput = {
    turnId,
    sttSeconds: Number(sttSeconds) || 0,
    llmInputTokens: Number(llmInputTokens) || 0,
    llmOutputTokens: Number(llmOutputTokens) || 0,
    ttsChars: Number(ttsChars) || 0,
  };

  const result = await recordUsage(callId, usageInput);

  if ("error" in result) {
    res.status(404).json(errorBody("not_found", `Call ${callId} not found`));
    return;
  }

  let topUp = result.topUp;
  if (!result.duplicate) {
    topUp = await resolveTopUp(result);

    const call = await getCall(callId);
    if (call) {
      emitUsage({
        customerId: call.customerId,
        callId,
        turnId: usageInput.turnId,
        sttSeconds: usageInput.sttSeconds,
        llmInputTokens: usageInput.llmInputTokens,
        llmOutputTokens: usageInput.llmOutputTokens,
        ttsChars: usageInput.ttsChars,
      }).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("emitUsage unexpected error:", msg);
      });
    }
  }

  res.json({
    creditsCharged: result.creditsCharged,
    balance: result.balance,
    isLow: result.isLow,
    topUp,
  });
});

/** POST /calls/:callId/end */
router.post("/:callId/end", async (req, res) => {
  const summary = await endCall(req.params.callId);
  if (!summary) {
    res
      .status(404)
      .json(errorBody("not_found", `Call ${req.params.callId} not found`));
    return;
  }
  res.json(summary);
});

/** GET /calls/:callId */
router.get("/:callId", async (req, res) => {
  const detail = await getCallDetail(req.params.callId);
  if (!detail) {
    res
      .status(404)
      .json(errorBody("not_found", `Call ${req.params.callId} not found`));
    return;
  }
  res.json(detail);
});

export default router;
