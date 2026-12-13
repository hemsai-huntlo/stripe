/**
 * Idempotent Metronome catalog setup for Talkmeter.
 * Creates billable metrics, USAGE products, and a USD rate card with FLAT rates
 * derived from src/config/pricing.ts. Safe to re-run.
 */
import "dotenv/config";
import { CREDITS } from "../src/config/pricing.js";
import { metronomeFetch } from "../src/lib/metronome.js";

const EVENT_TYPES = ["stt_seconds", "llm_tokens", "tts_chars"] as const;

const PRODUCT_SPECS = [
  {
    eventType: "stt_seconds" as const,
    name: "Talkmeter STT seconds",
    // 1 credit = 1 cent; CREDITS.perSttSecond credits per second → cents per second
    priceCents: CREDITS.perSttSecond,
  },
  {
    eventType: "llm_tokens" as const,
    name: "Talkmeter LLM tokens",
    // CREDITS.per1kLlmTokens credits per 1k tokens → cents per token
    priceCents: CREDITS.per1kLlmTokens / 1000,
  },
  {
    eventType: "tts_chars" as const,
    name: "Talkmeter TTS chars",
    // CREDITS.per1kTtsChars credits per 1k chars → cents per char
    priceCents: CREDITS.per1kTtsChars / 1000,
  },
] as const;

const RATE_CARD_NAME = "Talkmeter Rate Card";

function abort(message: string): never {
  console.error(message);
  process.exit(1);
}

async function parseJson<T>(res: Response, label: string): Promise<T> {
  const text = await res.text();
  if (!res.ok) {
    abort(
      `${label} failed: status ${res.status}${text ? `: ${text.slice(0, 500)}` : ""}`,
    );
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    abort(`${label}: could not parse body: ${text.slice(0, 500)}`);
  }
}

type MetricRow = {
  id?: string;
  name?: string;
  archived_at?: string | null;
  event_type_filter?: { in_values?: string[] };
  property_filters?: unknown;
  aggregation_key?: string;
  aggregation_type?: string;
};

/**
 * Ensure three SUM(properties.value) metrics exist (one per event_type).
 * Diagnosis note: event search returns matching metrics under `billable_metrics`
 * (not `matched_billable_metrics`). Existing metrics with property_filters on
 * `value` do match; we keep that shape and reuse by name.
 */
async function ensureMetrics(): Promise<Map<string, { id: string; status: string }>> {
  const listed = await parseJson<{ data?: MetricRow[] }>(
    await metronomeFetch("/v1/billable-metrics?limit=100"),
    "List billable metrics",
  );

  const byEvent = new Map<string, MetricRow>();
  for (const m of listed.data ?? []) {
    if (m.archived_at) continue;
    const values = m.event_type_filter?.in_values ?? [];
    for (const v of values) {
      if (!byEvent.has(v)) byEvent.set(v, m);
    }
    if (m.name && EVENT_TYPES.includes(m.name as (typeof EVENT_TYPES)[number])) {
      if (!byEvent.has(m.name)) byEvent.set(m.name, m);
    }
  }

  const results = new Map<string, { id: string; status: string }>();

  for (const eventType of EVENT_TYPES) {
    const existing = byEvent.get(eventType);
    if (existing?.id) {
      results.set(eventType, { id: existing.id, status: "already existed" });
      console.log(`metric ${eventType}: ${existing.id} (already existed)`);
      continue;
    }

    // No property_filters beyond aggregation_key — event_type_filter is enough.
    // (exists:true on "value" also works; omit to avoid over-filtering.)
    const body = {
      name: eventType,
      aggregation_type: "SUM",
      aggregation_key: "value",
      event_type_filter: { in_values: [eventType] },
    };

    const created = await parseJson<{ data?: { id?: string }; id?: string }>(
      await metronomeFetch("/v1/billable-metrics/create", {
        method: "POST",
        body: JSON.stringify(body),
      }),
      `Create billable metric ${eventType}`,
    );
    const id = created.data?.id ?? created.id ?? "";
    if (!id) abort(`Create billable metric ${eventType}: no id in response`);
    results.set(eventType, { id, status: "created" });
    console.log(`metric ${eventType}: ${id} (created)`);
  }

  return results;
}

type ProductRow = {
  id?: string;
  name?: string;
  type?: string;
  archived_at?: string | null;
  billable_metric_id?: string;
  billable_metric?: { id?: string };
  current?: { name?: string; billable_metric_id?: string };
  initial?: { name?: string; billable_metric_id?: string };
};

function productName(p: ProductRow): string | undefined {
  return p.current?.name ?? p.initial?.name ?? p.name;
}

async function ensureProducts(
  metrics: Map<string, { id: string; status: string }>,
): Promise<Map<string, { id: string; status: string }>> {
  const listed = await parseJson<{ data?: ProductRow[] }>(
    await metronomeFetch("/v1/contract-pricing/products/list", {
      method: "POST",
      body: JSON.stringify({}),
    }),
    "List products",
  );

  // Prefer the earliest product per name (first created) so re-runs stay stable.
  const byName = new Map<string, ProductRow>();
  for (const p of listed.data ?? []) {
    if (p.archived_at) continue;
    const name = productName(p);
    if (!name || !p.id) continue;
    if (!byName.has(name)) byName.set(name, p);
  }

  const results = new Map<string, { id: string; status: string }>();

  for (const spec of PRODUCT_SPECS) {
    const metric = metrics.get(spec.eventType);
    if (!metric) abort(`Missing metric for ${spec.eventType}`);

    const existing = byName.get(spec.name);
    if (existing?.id) {
      results.set(spec.eventType, { id: existing.id, status: "already existed" });
      console.log(`product ${spec.name}: ${existing.id} (already existed)`);
      continue;
    }

    const created = await parseJson<{ data?: { id?: string }; id?: string }>(
      await metronomeFetch("/v1/contract-pricing/products/create", {
        method: "POST",
        body: JSON.stringify({
          name: spec.name,
          type: "USAGE",
          billable_metric_id: metric.id,
        }),
      }),
      `Create product ${spec.name}`,
    );
    const id = created.data?.id ?? created.id ?? "";
    if (!id) abort(`Create product ${spec.name}: no id in response`);
    results.set(spec.eventType, { id, status: "created" });
    console.log(`product ${spec.name}: ${id} (created)`);
  }

  return results;
}

type RateCardRow = {
  id?: string;
  name?: string;
};

async function ensureRateCard(
  products: Map<string, { id: string; status: string }>,
): Promise<{ id: string; status: string }> {
  const listed = await parseJson<{ data?: RateCardRow[] }>(
    await metronomeFetch("/v1/contract-pricing/rate-cards/list", {
      method: "POST",
      body: JSON.stringify({}),
    }),
    "List rate cards",
  );

  const existing = (listed.data ?? []).find((r) => r.name === RATE_CARD_NAME);
  let rateCardId: string;
  let status: string;

  if (existing?.id) {
    rateCardId = existing.id;
    status = "already existed";
    console.log(`rate card ${RATE_CARD_NAME}: ${rateCardId} (already existed)`);
  } else {
    // fiat_credit_type_id omitted → Metronome defaults to USD (cents)
    const created = await parseJson<{ data?: { id?: string }; id?: string }>(
      await metronomeFetch("/v1/contract-pricing/rate-cards/create", {
        method: "POST",
        body: JSON.stringify({ name: RATE_CARD_NAME }),
      }),
      "Create rate card",
    );
    rateCardId = created.data?.id ?? created.id ?? "";
    if (!rateCardId) abort("Create rate card: no id in response");
    status = "created";
    console.log(`rate card ${RATE_CARD_NAME}: ${rateCardId} (created)`);
  }

  // Prices are fractional cents (e.g. 0.002 for LLM tokens). Metronome accepts
  // decimal cents; if a future API rejects them, multiply into a smaller unit.
  // Only add rates when the card was just created; otherwise skip to stay
  // idempotent without needing a getRates round-trip on every re-run.
  if (status === "created") {
    const startingAt = "2020-01-01T00:00:00.000Z";
    const rates = PRODUCT_SPECS.map((spec) => {
      const product = products.get(spec.eventType);
      if (!product) abort(`Missing product for ${spec.eventType}`);
      return {
        product_id: product.id,
        rate_type: "FLAT",
        // Fractional cents (CREDITS map 1:1 to cents; per-token/char is << 1)
        price: spec.priceCents,
        starting_at: startingAt,
        entitled: true,
      };
    });

    const addRes = await metronomeFetch(
      "/v1/contract-pricing/rate-cards/addRates",
      {
        method: "POST",
        body: JSON.stringify({ rate_card_id: rateCardId, rates }),
      },
    );
    const addText = await addRes.text();
    if (!addRes.ok) {
      console.error(
        `addRates failed: status ${addRes.status}${addText ? `: ${addText.slice(0, 500)}` : ""}`,
      );
    } else {
      console.log("rate card rates: added FLAT rates for STT / LLM / TTS");
    }
  } else {
    console.log("rate card rates: skipped (card already existed)");
  }

  return { id: rateCardId, status };
}

/**
 * Best-effort: put the demo Metronome customer on the rate card.
 * Skips quietly if listing/creating contracts is awkward.
 */
async function tryDemoContract(
  rateCardId: string,
  metronomeCustomerId: string | undefined,
): Promise<void> {
  if (!metronomeCustomerId) {
    console.log(
      "demo contract: skipped (no Metronome customer id passed; create via setup-stripe)",
    );
    return;
  }

  try {
    // v1 /contracts/list is disabled — use v2
    const listRes = await metronomeFetch("/v2/contracts/list", {
      method: "POST",
      body: JSON.stringify({ customer_id: metronomeCustomerId }),
    });
    const listText = await listRes.text();
    if (listRes.ok) {
      let listed: { data?: { id?: string; rate_card_id?: string }[] } = {};
      try {
        listed = JSON.parse(listText) as typeof listed;
      } catch {
        /* ignore */
      }
      const existing = (listed.data ?? []).find(
        (c) => c.rate_card_id === rateCardId,
      );
      if (existing?.id) {
        console.log(
          `demo contract: ${existing.id} (already existed) rate_card=${rateCardId}`,
        );
        return;
      }
    }

    const createRes = await metronomeFetch("/v1/contracts/create", {
      method: "POST",
      body: JSON.stringify({
        customer_id: metronomeCustomerId,
        rate_card_id: rateCardId,
        starting_at: "2020-01-01T00:00:00.000Z",
        usage_statement_schedule: { frequency: "MONTHLY" },
      }),
    });
    const createText = await createRes.text();
    if (!createRes.ok) {
      console.log(
        `demo contract: skipped (create failed status ${createRes.status}: ${createText.slice(0, 300)})`,
      );
      return;
    }
    let created: { data?: { id?: string }; id?: string } = {};
    try {
      created = JSON.parse(createText) as typeof created;
    } catch {
      console.log("demo contract: created (unparseable id)");
      return;
    }
    const id = created.data?.id ?? created.id ?? "(unknown)";
    console.log(`demo contract: ${id} (created) rate_card=${rateCardId}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`demo contract: skipped (${msg})`);
  }
}

async function findDemoMetronomeCustomerId(): Promise<string | undefined> {
  // Demo Stripe customer id used by setup-stripe (stable ingest alias).
  const alias = "cus_Vni0YiMfFDio17";
  try {
    const listRes = await metronomeFetch(
      `/v1/customers?ingest_alias=${encodeURIComponent(alias)}&limit=1`,
    );
    if (!listRes.ok) return undefined;
    const listed = (await listRes.json()) as { data?: { id: string }[] };
    return listed.data?.[0]?.id;
  } catch {
    return undefined;
  }
}

export async function setupMetronome(opts?: {
  demoMetronomeCustomerId?: string;
}): Promise<void> {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!key.startsWith("sk_test_")) {
    abort(
      "STRIPE_SECRET_KEY must be a Stripe sandbox key (sk_test_...). Aborting — refusing live keys.",
    );
  }

  console.log("\n=== Metronome metrics ===\n");
  const metrics = await ensureMetrics();

  console.log("\n=== Metronome products ===\n");
  const products = await ensureProducts(metrics);

  console.log("\n=== Metronome rate card ===\n");
  const rateCard = await ensureRateCard(products);

  console.log("\n=== Metronome demo contract (best-effort) ===\n");
  const demoId =
    opts?.demoMetronomeCustomerId ?? (await findDemoMetronomeCustomerId());
  await tryDemoContract(rateCard.id, demoId);

  console.log("\n=== Metronome setup summary ===\n");
  for (const [eventType, m] of metrics) {
    console.log(`metric ${eventType}: ${m.id} (${m.status})`);
  }
  for (const spec of PRODUCT_SPECS) {
    const p = products.get(spec.eventType)!;
    console.log(`product ${spec.name}: ${p.id} (${p.status})`);
  }
  console.log(`rate card: ${rateCard.id} (${rateCard.status})`);
}

async function main() {
  await setupMetronome();
  console.log("\nDone.");
}

// Only auto-run when invoked as a script (tsx scripts/setup-metronome.ts)
if (process.argv[1] && /setup-metronome\.(ts|js)$/.test(process.argv[1])) {
  main().catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("setup-metronome failed:", msg);
    process.exit(1);
  });
}
