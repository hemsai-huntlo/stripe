import {
  CREDITS,
  LOW_THRESHOLD_CREDITS,
  STARTER_CREDITS,
  VENDOR_COST_USD,
} from "../config/pricing.js";

export type CustomerRecord = {
  customerId: string;
  email: string;
  name: string;
  balance: number;
  hasPaymentMethod: boolean;
};

export type TurnRecord = {
  turnId: string;
  sttSeconds: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  ttsChars: number;
  creditsCharged: number;
  vendorCostUsd: number;
};

export type CallRecord = {
  callId: string;
  customerId: string;
  startedAt: string;
  endedAt: string | null;
  turns: TurnRecord[];
  /** turnIds already billed — for idempotency */
  billedTurnIds: Set<string>;
};

const customers = new Map<string, CustomerRecord>();
const calls = new Map<string, CallRecord>();

function id(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 12)}`;
}

/** Ensure a demo customer exists (lazy seed for mock endpoints). */
export function ensureCustomer(customerId: string): CustomerRecord {
  let c = customers.get(customerId);
  if (!c) {
    c = {
      customerId,
      email: "demo@talkmeter.dev",
      name: "Demo User",
      balance: STARTER_CREDITS,
      hasPaymentMethod: true,
    };
    customers.set(customerId, c);
  }
  return c;
}

export function createCustomer(email: string, name: string): CustomerRecord {
  const customerId = id("cus");
  const record: CustomerRecord = {
    customerId,
    email,
    name,
    balance: STARTER_CREDITS,
    hasPaymentMethod: false,
  };
  customers.set(customerId, record);
  return record;
}

export function getBalance(customerId: string) {
  const c = ensureCustomer(customerId);
  return {
    balance: c.balance,
    lowThreshold: LOW_THRESHOLD_CREDITS,
    isLow: c.balance < LOW_THRESHOLD_CREDITS,
    hasPaymentMethod: c.hasPaymentMethod,
  };
}

export function setHasPaymentMethod(customerId: string, value: boolean): void {
  const c = ensureCustomer(customerId);
  c.hasPaymentMethod = value;
}

export function addCredits(customerId: string, credits: number): number {
  const c = ensureCustomer(customerId);
  c.balance += credits;
  return c.balance;
}

export function createCall(customerId: string): CallRecord | { error: "insufficient_funds" } {
  const c = ensureCustomer(customerId);
  if (c.balance <= 0 && !c.hasPaymentMethod) {
    return { error: "insufficient_funds" };
  }
  const call: CallRecord = {
    callId: id("call"),
    customerId,
    startedAt: new Date().toISOString(),
    endedAt: null,
    turns: [],
    billedTurnIds: new Set(),
  };
  calls.set(call.callId, call);
  return call;
}

export function getCall(callId: string): CallRecord | undefined {
  return calls.get(callId);
}

export function priceUsage(input: {
  sttSeconds: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  ttsChars: number;
}): { creditsCharged: number; vendorCostUsd: number } {
  const tokens = input.llmInputTokens + input.llmOutputTokens;
  const creditsCharged = Math.max(
    1,
    Math.ceil(
      input.sttSeconds * CREDITS.perSttSecond +
        (tokens / 1000) * CREDITS.per1kLlmTokens +
        (input.ttsChars / 1000) * CREDITS.per1kTtsChars,
    ),
  );
  const vendorCostUsd =
    input.sttSeconds * VENDOR_COST_USD.perSttSecond +
    (tokens / 1000) * VENDOR_COST_USD.per1kLlmTokens +
    (input.ttsChars / 1000) * VENDOR_COST_USD.per1kTtsChars;
  return { creditsCharged, vendorCostUsd };
}

export type UsageResult = {
  creditsCharged: number;
  balance: number;
  isLow: boolean;
  topUp: {
    status: "started" | "none" | "failed";
    topUpLink: string | null;
  };
  /** True when this turnId was already billed (idempotent replay). */
  duplicate: boolean;
};

export function recordUsage(
  callId: string,
  input: {
    turnId: string;
    sttSeconds: number;
    llmInputTokens: number;
    llmOutputTokens: number;
    ttsChars: number;
  },
): UsageResult | { error: "not_found" } {
  const call = calls.get(callId);
  if (!call) return { error: "not_found" };

  const customer = ensureCustomer(call.customerId);

  // Idempotent: same turnId → return current balance, zero charge
  if (call.billedTurnIds.has(input.turnId)) {
    const existing = call.turns.find((t) => t.turnId === input.turnId);
    return {
      creditsCharged: existing?.creditsCharged ?? 0,
      balance: customer.balance,
      isLow: customer.balance < LOW_THRESHOLD_CREDITS,
      topUp: { status: "none", topUpLink: null },
      duplicate: true,
    };
  }

  const { creditsCharged, vendorCostUsd } = priceUsage(input);
  customer.balance = Math.max(0, customer.balance - creditsCharged);
  call.billedTurnIds.add(input.turnId);
  call.turns.push({
    turnId: input.turnId,
    sttSeconds: input.sttSeconds,
    llmInputTokens: input.llmInputTokens,
    llmOutputTokens: input.llmOutputTokens,
    ttsChars: input.ttsChars,
    creditsCharged,
    vendorCostUsd,
  });

  const isLow = customer.balance < LOW_THRESHOLD_CREDITS;
  let topUp: UsageResult["topUp"] = { status: "none", topUpLink: null };
  if (isLow) {
    if (customer.hasPaymentMethod) {
      topUp = { status: "started", topUpLink: null };
    } else {
      topUp = {
        status: "failed",
        topUpLink: `https://buy.stripe.com/test_mock_topup_${customer.customerId}`,
      };
    }
  }

  return {
    creditsCharged,
    balance: customer.balance,
    isLow,
    topUp,
    duplicate: false,
  };
}

function summarizeCall(call: CallRecord, endMs: number) {
  const durationSec = Math.max(0, Math.round((endMs - Date.parse(call.startedAt)) / 1000));
  const creditsCharged = call.turns.reduce((s, t) => s + t.creditsCharged, 0);
  const vendorCostUsd = call.turns.reduce((s, t) => s + t.vendorCostUsd, 0);
  const billedUsd = creditsCharged * 0.01;
  const marginUsd = billedUsd - vendorCostUsd;
  const marginPct = billedUsd > 0 ? Math.round((marginUsd / billedUsd) * 1000) / 10 : 0;

  return {
    callId: call.callId,
    durationSec,
    creditsCharged,
    billedUsd: Math.round(billedUsd * 100) / 100,
    vendorCostUsd: Math.round(vendorCostUsd * 100) / 100,
    marginUsd: Math.round(marginUsd * 100) / 100,
    marginPct,
  };
}

export function endCall(callId: string) {
  const call = calls.get(callId);
  if (!call) return null;
  call.endedAt = new Date().toISOString();
  return summarizeCall(call, Date.parse(call.endedAt));
}

export function getCallDetail(callId: string) {
  const call = calls.get(callId);
  if (!call) return null;
  const endMs = call.endedAt ? Date.parse(call.endedAt) : Date.now();
  const summary = summarizeCall(call, endMs);
  return {
    ...summary,
    turns: call.turns.map((t) => ({
      turnId: t.turnId,
      sttSeconds: t.sttSeconds,
      llmInputTokens: t.llmInputTokens,
      llmOutputTokens: t.llmOutputTokens,
      ttsChars: t.ttsChars,
      creditsCharged: t.creditsCharged,
      vendorCostUsd: Math.round(t.vendorCostUsd * 100) / 100,
    })),
  };
}

export function getProfitability(customerId: string) {
  ensureCustomer(customerId);
  const customerCalls = [...calls.values()].filter((c) => c.customerId === customerId);

  let billedUsd = 0;
  let vendorCostUsd = 0;
  let stt = 0;
  let llm = 0;
  let tts = 0;

  const callRows = customerCalls.map((call) => {
    const credits = call.turns.reduce((s, t) => s + t.creditsCharged, 0);
    const vendor = call.turns.reduce((s, t) => s + t.vendorCostUsd, 0);
    const billed = credits * 0.01;
    billedUsd += billed;
    vendorCostUsd += vendor;

    for (const t of call.turns) {
      stt += t.sttSeconds * VENDOR_COST_USD.perSttSecond;
      llm +=
        ((t.llmInputTokens + t.llmOutputTokens) / 1000) * VENDOR_COST_USD.per1kLlmTokens;
      tts += (t.ttsChars / 1000) * VENDOR_COST_USD.per1kTtsChars;
    }

    const marginPct = billed > 0 ? Math.round(((billed - vendor) / billed) * 1000) / 10 : 0;
    return {
      callId: call.callId,
      startedAt: call.startedAt,
      billedUsd: Math.round(billed * 100) / 100,
      vendorCostUsd: Math.round(vendor * 100) / 100,
      marginPct,
    };
  });

  // Mock seed data when no calls yet so the dashboard has something to show
  if (callRows.length === 0) {
    return {
      totals: {
        calls: 4,
        billedUsd: 2.1,
        vendorCostUsd: 0.8,
        marginUsd: 1.3,
        marginPct: 61.9,
      },
      byVendor: [
        { vendor: "stt", costUsd: 0.25 },
        { vendor: "llm", costUsd: 0.3 },
        { vendor: "tts", costUsd: 0.25 },
      ],
      calls: [
        {
          callId: "call_mock_1",
          startedAt: new Date(Date.now() - 3600_000).toISOString(),
          billedUsd: 0.58,
          vendorCostUsd: 0.21,
          marginPct: 63.8,
        },
      ],
    };
  }

  const marginUsd = billedUsd - vendorCostUsd;
  return {
    totals: {
      calls: callRows.length,
      billedUsd: Math.round(billedUsd * 100) / 100,
      vendorCostUsd: Math.round(vendorCostUsd * 100) / 100,
      marginUsd: Math.round(marginUsd * 100) / 100,
      marginPct: billedUsd > 0 ? Math.round((marginUsd / billedUsd) * 1000) / 10 : 0,
    },
    byVendor: [
      { vendor: "stt", costUsd: Math.round(stt * 100) / 100 },
      { vendor: "llm", costUsd: Math.round(llm * 100) / 100 },
      { vendor: "tts", costUsd: Math.round(tts * 100) / 100 },
    ],
    calls: callRows,
  };
}

/** Mutate balance for SSE demo (decreasing). */
export function bumpMockBalance(customerId: string, delta: number): number {
  const c = ensureCustomer(customerId);
  c.balance = Math.max(0, c.balance + delta);
  return c.balance;
}
