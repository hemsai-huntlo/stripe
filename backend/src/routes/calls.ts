import { Router } from "express";
import {
  createCall,
  endCall,
  ensureCustomer,
  getCall,
  getCallDetail,
  recordUsage,
} from "../lib/ledger.js";
import { emitUsage } from "../lib/metering.js";

const router = Router();

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

/** POST /calls */
router.post("/", (req, res) => {
  const customerId = typeof req.body?.customerId === "string" ? req.body.customerId : "";
  if (!customerId) {
    res.status(400).json(errorBody("bad_request", "customerId is required"));
    return;
  }

  const result = createCall(customerId);
  if ("error" in result) {
    res.status(402).json(
      errorBody("insufficient_funds", "Balance is 0 and no payment method on file"),
    );
    return;
  }

  const customer = ensureCustomer(customerId);
  res.status(201).json({
    callId: result.callId,
    balance: customer.balance,
  });
});

/** POST /calls/:callId/usage — idempotent on turnId */
router.post("/:callId/usage", (req, res) => {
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

  const result = recordUsage(callId, usageInput);

  if ("error" in result) {
    res.status(404).json(errorBody("not_found", `Call ${callId} not found`));
    return;
  }

  // Fire-and-forget metering; ledger is source of truth for the response.
  if (!result.duplicate) {
    const call = getCall(callId);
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
    topUp: result.topUp,
  });
});

/** POST /calls/:callId/end */
router.post("/:callId/end", (req, res) => {
  const summary = endCall(req.params.callId);
  if (!summary) {
    res.status(404).json(errorBody("not_found", `Call ${req.params.callId} not found`));
    return;
  }
  res.json(summary);
});

/** GET /calls/:callId */
router.get("/:callId", (req, res) => {
  const detail = getCallDetail(req.params.callId);
  if (!detail) {
    res.status(404).json(errorBody("not_found", `Call ${req.params.callId} not found`));
    return;
  }
  res.json(detail);
});

export default router;
