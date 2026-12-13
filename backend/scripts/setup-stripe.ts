/**
 * Idempotent Stripe sandbox setup for Talkmeter metering.
 * Creates billing meters, credit product/price, a demo Stripe customer,
 * and a matching Metronome customer (ingest alias = Stripe customer id).
 * Safe to re-run — existing resources are reused.
 */
import "dotenv/config";
import Stripe from "stripe";
import { metronomeFetch } from "../src/lib/metronome.js";
import { setupMetronome } from "./setup-metronome.js";

const METER_SPECS = [
  { event_name: "stt_seconds", display_name: "STT Seconds" },
  { event_name: "llm_tokens", display_name: "LLM Tokens" },
  { event_name: "tts_chars", display_name: "TTS Chars" },
] as const;

const PRODUCT_NAME = "Talkmeter Credits";
const PRODUCT_METADATA = { talkmeter: "credits" } as const;
const PRICE_LOOKUP_KEY = "talkmeter_credit_usd";
const DEMO_EMAIL = "demo@talkmeter.dev";
const DEMO_NAME = "Talkmeter Demo";

function abort(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main() {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!key.startsWith("sk_test_")) {
    abort(
      "STRIPE_SECRET_KEY must be a Stripe sandbox key (sk_test_...). Aborting — refusing live keys.",
    );
  }

  const stripe = new Stripe(key);

  // --- Meters ---
  const existingMeters = await stripe.billing.meters.list({ limit: 100 });
  const byEvent = new Map(existingMeters.data.map((m) => [m.event_name, m]));

  const meterResults: { event_name: string; id: string; status: string }[] = [];

  for (const spec of METER_SPECS) {
    const found = byEvent.get(spec.event_name);
    if (found) {
      meterResults.push({
        event_name: spec.event_name,
        id: found.id,
        status: "already existed",
      });
      continue;
    }

    const created = await stripe.billing.meters.create({
      display_name: spec.display_name,
      event_name: spec.event_name,
      default_aggregation: { formula: "sum" },
      customer_mapping: {
        type: "by_id",
        event_payload_key: "stripe_customer_id",
      },
      value_settings: { event_payload_key: "value" },
    });
    meterResults.push({
      event_name: spec.event_name,
      id: created.id,
      status: "created",
    });
  }

  // --- Product ---
  let product: Stripe.Product;
  let productStatus: string;

  const products = await stripe.products.list({ limit: 100, active: true });
  const existingProduct = products.data.find(
    (p) =>
      p.name === PRODUCT_NAME || p.metadata?.talkmeter === PRODUCT_METADATA.talkmeter,
  );

  if (existingProduct) {
    product = existingProduct;
    productStatus = "already existed";
  } else {
    product = await stripe.products.create({
      name: PRODUCT_NAME,
      metadata: { ...PRODUCT_METADATA },
    });
    productStatus = "created";
  }

  // --- Price (1 cent = 1 credit) ---
  let price: Stripe.Price;
  let priceStatus: string;

  const byLookup = await stripe.prices.list({
    lookup_keys: [PRICE_LOOKUP_KEY],
    limit: 1,
  });

  if (byLookup.data.length > 0) {
    price = byLookup.data[0]!;
    priceStatus = "already existed";
  } else {
    price = await stripe.prices.create({
      product: product.id,
      unit_amount: 1,
      currency: "usd",
      lookup_key: PRICE_LOOKUP_KEY,
    });
    priceStatus = "created";
  }

  // --- Demo customer ---
  let customer: Stripe.Customer;
  let customerStatus: string;

  const customers = await stripe.customers.list({ email: DEMO_EMAIL, limit: 1 });
  if (customers.data.length > 0) {
    customer = customers.data[0]!;
    customerStatus = "already existed";
  } else {
    customer = await stripe.customers.create({
      name: DEMO_NAME,
      email: DEMO_EMAIL,
      metadata: { talkmeter: "demo" },
    });
    customerStatus = "created";
  }

  // --- Metronome customer (ingest alias = Stripe demo customer id) ---
  let metronomeCustomerId: string;
  let metronomeStatus: string;

  const listRes = await metronomeFetch(
    `/v1/customers?ingest_alias=${encodeURIComponent(customer.id)}&limit=1`,
  );
  const listText = await listRes.text();
  if (!listRes.ok) {
    abort(
      `Metronome list customers failed: status ${listRes.status}${listText ? `: ${listText.slice(0, 400)}` : ""}`,
    );
  }

  let listed: { data?: { id: string }[] } = {};
  try {
    listed = JSON.parse(listText) as { data?: { id: string }[] };
  } catch {
    abort(`Metronome list customers: could not parse body: ${listText.slice(0, 400)}`);
  }

  if (listed.data && listed.data.length > 0) {
    metronomeCustomerId = listed.data[0]!.id;
    metronomeStatus = "already existed";
  } else {
    // Metronome rejects specifying both external_id and ingest_aliases.
    const createBody = {
      name: DEMO_NAME,
      ingest_aliases: [customer.id],
    };
    const createRes = await metronomeFetch("/v1/customers", {
      method: "POST",
      body: JSON.stringify(createBody),
    });
    const createText = await createRes.text();
    if (!createRes.ok) {
      abort(
        `Metronome create customer failed: status ${createRes.status}${createText ? `: ${createText.slice(0, 400)}` : ""}`,
      );
    }
    let created: { data?: { id: string }; id?: string } = {};
    try {
      created = JSON.parse(createText) as { data?: { id: string }; id?: string };
    } catch {
      abort(`Metronome create customer: could not parse body: ${createText.slice(0, 400)}`);
    }
    metronomeCustomerId = created.data?.id ?? created.id ?? "";
    if (!metronomeCustomerId) {
      abort(`Metronome create customer: no id in response: ${createText.slice(0, 400)}`);
    }
    metronomeStatus = "created";
  }

  // --- Summary (IDs only — never the API key) ---
  console.log("\n=== Talkmeter Stripe setup summary ===\n");
  for (const m of meterResults) {
    console.log(`meter ${m.event_name}: ${m.id} (${m.status})`);
  }
  console.log(`product: ${product.id} (${productStatus})`);
  console.log(`price:   ${price.id} (${priceStatus})  lookup_key=${PRICE_LOOKUP_KEY}`);
  console.log(`demo customer: ${customer.id} (${customerStatus})  email=${DEMO_EMAIL}`);
  console.log(
    `metronome customer: ${metronomeCustomerId} (${metronomeStatus})  ingest_alias=${customer.id}`,
  );

  // --- Metronome metrics / products / rate card ---
  await setupMetronome({ demoMetronomeCustomerId: metronomeCustomerId });

  console.log("\nDone.");
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error("setup-stripe failed:", msg);
  process.exit(1);
});
