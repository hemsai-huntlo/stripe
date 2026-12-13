import {
  AUTO_TOPUP_CREDITS,
  CREDITS,
  LOW_THRESHOLD_CREDITS,
  STARTER_CREDITS,
  VENDOR_COST_USD,
} from "../config/pricing.js";
import { pool } from "./db.js";
import { emitBalance } from "./events.js";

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
  sttCostUsd: number;
  llmCostUsd: number;
  ttsCostUsd: number;
};

export type CallRecord = {
  callId: string;
  customerId: string;
  startedAt: string;
  endedAt: string | null;
  turns: TurnRecord[];
};

function id(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 12)}`;
}

function num(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value);
  if (value == null) return 0;
  return Number(value);
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return new Date(String(value)).toISOString();
}

function mapCustomer(row: {
  customer_id: string;
  email: string | null;
  name: string | null;
  balance: number | string;
  has_payment_method: boolean;
}): CustomerRecord {
  return {
    customerId: row.customer_id,
    email: row.email ?? "",
    name: row.name ?? "",
    balance: num(row.balance),
    hasPaymentMethod: Boolean(row.has_payment_method),
  };
}

function mapTurn(row: {
  turn_id: string;
  stt_seconds: unknown;
  llm_input_tokens: unknown;
  llm_output_tokens: unknown;
  tts_chars: unknown;
  credits_charged: unknown;
  vendor_cost_usd: unknown;
  stt_cost_usd?: unknown;
  llm_cost_usd?: unknown;
  tts_cost_usd?: unknown;
}): TurnRecord {
  const sttSeconds = num(row.stt_seconds);
  const llmInputTokens = num(row.llm_input_tokens);
  const llmOutputTokens = num(row.llm_output_tokens);
  const ttsChars = num(row.tts_chars);
  const sttCostUsd =
    row.stt_cost_usd != null
      ? num(row.stt_cost_usd)
      : sttSeconds * VENDOR_COST_USD.perSttSecond;
  const llmCostUsd =
    row.llm_cost_usd != null
      ? num(row.llm_cost_usd)
      : ((llmInputTokens + llmOutputTokens) / 1000) * VENDOR_COST_USD.per1kLlmTokens;
  const ttsCostUsd =
    row.tts_cost_usd != null
      ? num(row.tts_cost_usd)
      : (ttsChars / 1000) * VENDOR_COST_USD.per1kTtsChars;
  return {
    turnId: row.turn_id,
    sttSeconds,
    llmInputTokens,
    llmOutputTokens,
    ttsChars,
    creditsCharged: num(row.credits_charged),
    vendorCostUsd: num(row.vendor_cost_usd),
    sttCostUsd,
    llmCostUsd,
    ttsCostUsd,
  };
}

async function loadTurns(callId: string): Promise<TurnRecord[]> {
  const { rows } = await pool.query(
    `SELECT turn_id, stt_seconds, llm_input_tokens, llm_output_tokens,
            tts_chars, credits_charged, vendor_cost_usd,
            stt_cost_usd, llm_cost_usd, tts_cost_usd
     FROM talkmeter_turns
     WHERE call_id = $1
     ORDER BY id ASC`,
    [callId],
  );
  return rows.map(mapTurn);
}

/** Ensure a demo customer exists (lazy seed for mock-style ids). */
export async function ensureCustomer(customerId: string): Promise<CustomerRecord> {
  await pool.query(
    `INSERT INTO talkmeter_customers (customer_id, email, name, balance, has_payment_method)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (customer_id) DO NOTHING`,
    [customerId, "demo@talkmeter.dev", "Demo User", STARTER_CREDITS, true],
  );
  const { rows } = await pool.query(
    `SELECT customer_id, email, name, balance, has_payment_method
     FROM talkmeter_customers WHERE customer_id = $1`,
    [customerId],
  );
  return mapCustomer(rows[0]!);
}

/** Insert a customer row using a real Stripe customer id. */
export async function createCustomer(
  customerId: string,
  email: string,
  name: string,
): Promise<CustomerRecord> {
  await pool.query(
    `INSERT INTO talkmeter_customers (customer_id, email, name, balance, has_payment_method)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (customer_id) DO NOTHING`,
    [customerId, email, name, STARTER_CREDITS, false],
  );
  const { rows } = await pool.query(
    `SELECT customer_id, email, name, balance, has_payment_method
     FROM talkmeter_customers WHERE customer_id = $1`,
    [customerId],
  );
  return mapCustomer(rows[0]!);
}

export async function getBalance(customerId: string) {
  const c = await ensureCustomer(customerId);
  return {
    balance: c.balance,
    lowThreshold: LOW_THRESHOLD_CREDITS,
    isLow: c.balance < LOW_THRESHOLD_CREDITS,
    hasPaymentMethod: c.hasPaymentMethod,
  };
}

export async function setHasPaymentMethod(
  customerId: string,
  value: boolean,
): Promise<void> {
  await ensureCustomer(customerId);
  await pool.query(
    `UPDATE talkmeter_customers SET has_payment_method = $2 WHERE customer_id = $1`,
    [customerId, value],
  );
}

export async function addCredits(
  customerId: string,
  credits: number,
): Promise<number> {
  await ensureCustomer(customerId);
  const { rows } = await pool.query(
    `UPDATE talkmeter_customers
     SET balance = balance + $2
     WHERE customer_id = $1
     RETURNING balance`,
    [customerId, credits],
  );
  const balance = num(rows[0]!.balance);
  emitBalance(customerId, balance);
  return balance;
}

/**
 * Idempotent credit grant keyed by stripe_ref (Checkout session id or PaymentIntent id).
 * Inserts talkmeter_topups + bumps balance in one transaction; only grants if inserted.
 */
export async function grantTopupCredits(
  stripeRef: string,
  customerId: string,
  credits: number,
): Promise<{ granted: boolean; balance: number }> {
  await ensureCustomer(customerId);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const ins = await client.query(
      `INSERT INTO talkmeter_topups (stripe_ref, customer_id, credits)
       VALUES ($1, $2, $3)
       ON CONFLICT (stripe_ref) DO NOTHING
       RETURNING stripe_ref`,
      [stripeRef, customerId, credits],
    );
    if (ins.rows.length === 0) {
      const bal = await client.query(
        `SELECT balance FROM talkmeter_customers WHERE customer_id = $1`,
        [customerId],
      );
      await client.query("COMMIT");
      return { granted: false, balance: num(bal.rows[0]?.balance ?? 0) };
    }
    const balRes = await client.query(
      `UPDATE talkmeter_customers
       SET balance = balance + $2,
           topup_pending_at = NULL
       WHERE customer_id = $1
       RETURNING balance`,
      [customerId, credits],
    );
    await client.query("COMMIT");
    return { granted: true, balance: num(balRes.rows[0]!.balance) };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function clearTopupPending(customerId: string): Promise<void> {
  await pool.query(
    `UPDATE talkmeter_customers SET topup_pending_at = NULL WHERE customer_id = $1`,
    [customerId],
  );
}

/**
 * Atomically claim an auto top-up slot. Returns pendingAt when claimed;
 * claimed=false when already pending / not eligible.
 */
export async function claimAutoTopup(
  customerId: string,
): Promise<{ claimed: boolean; pendingAt: Date | null; alreadyPending: boolean }> {
  const claim = await pool.query(
    `UPDATE talkmeter_customers
     SET topup_pending_at = now()
     WHERE customer_id = $1
       AND balance < $2
       AND has_payment_method
       AND (
         topup_pending_at IS NULL
         OR topup_pending_at < now() - interval '2 minutes'
       )
     RETURNING customer_id, topup_pending_at`,
    [customerId, LOW_THRESHOLD_CREDITS],
  );
  if (claim.rows.length > 0) {
    const pendingAt = claim.rows[0]!.topup_pending_at as Date;
    return { claimed: true, pendingAt, alreadyPending: false };
  }

  const check = await pool.query(
    `SELECT topup_pending_at, has_payment_method, balance
     FROM talkmeter_customers WHERE customer_id = $1`,
    [customerId],
  );
  const row = check.rows[0];
  const alreadyPending =
    Boolean(row?.has_payment_method) &&
    num(row?.balance) < LOW_THRESHOLD_CREDITS &&
    row?.topup_pending_at != null;
  return {
    claimed: false,
    pendingAt: row?.topup_pending_at ?? null,
    alreadyPending,
  };
}

export async function createCall(
  customerId: string,
): Promise<CallRecord | { error: "insufficient_funds" }> {
  const c = await ensureCustomer(customerId);
  if (c.balance <= 0 && !c.hasPaymentMethod) {
    return { error: "insufficient_funds" };
  }
  const callId = id("call");
  const { rows } = await pool.query(
    `INSERT INTO talkmeter_calls (call_id, customer_id)
     VALUES ($1, $2)
     RETURNING call_id, customer_id, started_at, ended_at`,
    [callId, customerId],
  );
  const row = rows[0]!;
  return {
    callId: row.call_id,
    customerId: row.customer_id,
    startedAt: toIso(row.started_at),
    endedAt: row.ended_at ? toIso(row.ended_at) : null,
    turns: [],
  };
}

export async function getCall(callId: string): Promise<CallRecord | undefined> {
  const { rows } = await pool.query(
    `SELECT call_id, customer_id, started_at, ended_at
     FROM talkmeter_calls WHERE call_id = $1`,
    [callId],
  );
  if (rows.length === 0) return undefined;
  const row = rows[0]!;
  return {
    callId: row.call_id,
    customerId: row.customer_id,
    startedAt: toIso(row.started_at),
    endedAt: row.ended_at ? toIso(row.ended_at) : null,
    turns: await loadTurns(callId),
  };
}

export function priceUsage(input: {
  sttSeconds: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  ttsChars: number;
}): {
  creditsCharged: number;
  vendorCostUsd: number;
  sttCostUsd: number;
  llmCostUsd: number;
  ttsCostUsd: number;
} {
  const tokens = input.llmInputTokens + input.llmOutputTokens;
  const creditsCharged = Math.max(
    1,
    Math.ceil(
      input.sttSeconds * CREDITS.perSttSecond +
        (tokens / 1000) * CREDITS.per1kLlmTokens +
        (input.ttsChars / 1000) * CREDITS.per1kTtsChars,
    ),
  );
  const sttCostUsd = input.sttSeconds * VENDOR_COST_USD.perSttSecond;
  const llmCostUsd = (tokens / 1000) * VENDOR_COST_USD.per1kLlmTokens;
  const ttsCostUsd = (input.ttsChars / 1000) * VENDOR_COST_USD.per1kTtsChars;
  const vendorCostUsd = sttCostUsd + llmCostUsd + ttsCostUsd;
  return { creditsCharged, vendorCostUsd, sttCostUsd, llmCostUsd, ttsCostUsd };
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
  customerId: string;
  hasPaymentMethod: boolean;
};

export async function recordUsage(
  callId: string,
  input: {
    turnId: string;
    sttSeconds: number;
    llmInputTokens: number;
    llmOutputTokens: number;
    ttsChars: number;
  },
): Promise<UsageResult | { error: "not_found" }> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const callRes = await client.query(
      `SELECT call_id, customer_id FROM talkmeter_calls WHERE call_id = $1 FOR UPDATE`,
      [callId],
    );
    if (callRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return { error: "not_found" };
    }
    const customerId: string = callRes.rows[0]!.customer_id;

    await client.query(
      `SELECT customer_id FROM talkmeter_customers WHERE customer_id = $1 FOR UPDATE`,
      [customerId],
    );

    const { creditsCharged, vendorCostUsd, sttCostUsd, llmCostUsd, ttsCostUsd } =
      priceUsage(input);

    const insertRes = await client.query(
      `INSERT INTO talkmeter_turns (
         call_id, turn_id, stt_seconds, llm_input_tokens, llm_output_tokens,
         tts_chars, credits_charged, vendor_cost_usd,
         stt_cost_usd, llm_cost_usd, tts_cost_usd
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (call_id, turn_id) DO NOTHING
       RETURNING credits_charged`,
      [
        callId,
        input.turnId,
        input.sttSeconds,
        input.llmInputTokens,
        input.llmOutputTokens,
        input.ttsChars,
        creditsCharged,
        vendorCostUsd,
        sttCostUsd,
        llmCostUsd,
        ttsCostUsd,
      ],
    );

    if (insertRes.rows.length === 0) {
      const existing = await client.query(
        `SELECT t.credits_charged, c.balance, c.has_payment_method
         FROM talkmeter_turns t
         JOIN talkmeter_calls ca ON ca.call_id = t.call_id
         JOIN talkmeter_customers c ON c.customer_id = ca.customer_id
         WHERE t.call_id = $1 AND t.turn_id = $2`,
        [callId, input.turnId],
      );
      const row = existing.rows[0]!;
      const balance = num(row.balance);
      await client.query("COMMIT");
      return {
        creditsCharged: num(row.credits_charged),
        balance,
        isLow: balance < LOW_THRESHOLD_CREDITS,
        topUp: { status: "none", topUpLink: null },
        duplicate: true,
        customerId,
        hasPaymentMethod: Boolean(row.has_payment_method),
      };
    }

    const balRes = await client.query(
      `UPDATE talkmeter_customers
       SET balance = GREATEST(0, balance - $2)
       WHERE customer_id = $1
       RETURNING balance, has_payment_method`,
      [customerId, creditsCharged],
    );
    const balance = num(balRes.rows[0]!.balance);
    const hasPaymentMethod = Boolean(balRes.rows[0]!.has_payment_method);
    await client.query("COMMIT");

    emitBalance(customerId, balance);

    const isLow = balance < LOW_THRESHOLD_CREDITS;
    // Placeholder topUp — calls route fills in auto-topup / checkout link.
    const topUp: UsageResult["topUp"] = isLow
      ? hasPaymentMethod
        ? { status: "started", topUpLink: null }
        : { status: "failed", topUpLink: null }
      : { status: "none", topUpLink: null };

    return {
      creditsCharged,
      balance,
      isLow,
      topUp,
      duplicate: false,
      customerId,
      hasPaymentMethod,
    };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    client.release();
  }
}

function summarizeCall(call: CallRecord, endMs: number) {
  const durationSec = Math.max(
    0,
    Math.round((endMs - Date.parse(call.startedAt)) / 1000),
  );
  const creditsCharged = call.turns.reduce((s, t) => s + t.creditsCharged, 0);
  const vendorCostUsd = call.turns.reduce((s, t) => s + t.vendorCostUsd, 0);
  const billedUsd = creditsCharged * 0.01;
  const marginUsd = billedUsd - vendorCostUsd;
  const marginPct =
    billedUsd > 0 ? Math.round((marginUsd / billedUsd) * 1000) / 10 : 0;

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

export async function endCall(callId: string) {
  const call = await getCall(callId);
  if (!call) return null;
  const endedAt = new Date().toISOString();
  await pool.query(
    `UPDATE talkmeter_calls SET ended_at = $2 WHERE call_id = $1`,
    [callId, endedAt],
  );
  call.endedAt = endedAt;
  return summarizeCall(call, Date.parse(endedAt));
}

export async function getCallDetail(callId: string) {
  const call = await getCall(callId);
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

export async function getProfitability(customerId: string) {
  await ensureCustomer(customerId);

  const { rows: callRowsRaw } = await pool.query(
    `SELECT call_id, started_at FROM talkmeter_calls WHERE customer_id = $1 ORDER BY started_at ASC`,
    [customerId],
  );

  let billedUsd = 0;
  let vendorCostUsd = 0;
  let stt = 0;
  let llm = 0;
  let tts = 0;

  const callRows = [];
  for (const crow of callRowsRaw) {
    const turns = await loadTurns(crow.call_id);
    const credits = turns.reduce((s, t) => s + t.creditsCharged, 0);
    const vendor = turns.reduce((s, t) => s + t.vendorCostUsd, 0);
    const billed = credits * 0.01;
    billedUsd += billed;
    vendorCostUsd += vendor;

    for (const t of turns) {
      stt += t.sttCostUsd;
      llm += t.llmCostUsd;
      tts += t.ttsCostUsd;
    }

    const marginPct =
      billed > 0 ? Math.round(((billed - vendor) / billed) * 1000) / 10 : 0;
    callRows.push({
      callId: crow.call_id as string,
      startedAt: toIso(crow.started_at),
      billedUsd: Math.round(billed * 100) / 100,
      vendorCostUsd: Math.round(vendor * 100) / 100,
      marginPct,
    });
  }

  if (callRows.length === 0) {
    return {
      totals: {
        calls: 0,
        billedUsd: 0,
        vendorCostUsd: 0,
        marginUsd: 0,
        marginPct: 0,
      },
      byVendor: [
        { vendor: "stt", costUsd: 0 },
        { vendor: "llm", costUsd: 0 },
        { vendor: "tts", costUsd: 0 },
      ],
      calls: [],
    };
  }

  const marginUsd = billedUsd - vendorCostUsd;
  return {
    totals: {
      calls: callRows.length,
      billedUsd: Math.round(billedUsd * 100) / 100,
      vendorCostUsd: Math.round(vendorCostUsd * 100) / 100,
      marginUsd: Math.round(marginUsd * 100) / 100,
      marginPct:
        billedUsd > 0 ? Math.round((marginUsd / billedUsd) * 1000) / 10 : 0,
    },
    byVendor: [
      { vendor: "stt", costUsd: Math.round(stt * 100) / 100 },
      { vendor: "llm", costUsd: Math.round(llm * 100) / 100 },
      { vendor: "tts", costUsd: Math.round(tts * 100) / 100 },
    ],
    calls: callRows,
  };
}

// Re-export for callers that need the constant via ledger
export { AUTO_TOPUP_CREDITS, LOW_THRESHOLD_CREDITS };
