import { Router } from "express";
import {
  createCustomer,
  ensureCustomer,
  getBalance,
} from "../lib/ledger.js";
import {
  createSetupCheckoutSession,
} from "../lib/checkout.js";
import { stripe, isNoSuchCustomerError } from "../lib/stripe.js";
import { metronomeFetch } from "../lib/metronome.js";
import { onCustomerEvent, type CustomerBusEvent } from "../lib/events.js";
import { LOW_THRESHOLD_CREDITS } from "../config/pricing.js";

const router = Router();

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

/** Best-effort Metronome customer with ingest alias = Stripe customer id. */
async function tryCreateMetronomeCustomer(
  stripeCustomerId: string,
  name: string,
): Promise<void> {
  try {
    const listRes = await metronomeFetch(
      `/v1/customers?ingest_alias=${encodeURIComponent(stripeCustomerId)}&limit=1`,
    );
    if (listRes.ok) {
      const listed = (await listRes.json()) as { data?: { id: string }[] };
      if (listed.data && listed.data.length > 0) return;
    }
    const createRes = await metronomeFetch("/v1/customers", {
      method: "POST",
      body: JSON.stringify({
        name,
        ingest_aliases: [stripeCustomerId],
      }),
    });
    if (!createRes.ok) {
      const text = await createRes.text().catch(() => "");
      console.error(
        "Metronome create customer failed:",
        `status ${createRes.status}${text ? `: ${text.slice(0, 200)}` : ""}`,
      );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("Metronome create customer failed:", msg);
  }
}

/** POST /customers — real Stripe customer + starter credits */
router.post("/", async (req, res) => {
  const email =
    typeof req.body?.email === "string" ? req.body.email : "demo@talkmeter.dev";
  const name =
    typeof req.body?.name === "string" ? req.body.name : "Demo User";

  try {
    // Address required for Stripe India export PaymentIntents (sandbox).
    const stripeCustomer = await stripe.customers.create({
      email,
      name,
      address: {
        line1: "123 Talkmeter St",
        city: "San Francisco",
        state: "CA",
        postal_code: "94105",
        country: "US",
      },
      metadata: { talkmeter: "true" },
    });

    const customer = await createCustomer(stripeCustomer.id, email, name);

    // Fire-and-forget Metronome customer
    void tryCreateMetronomeCustomer(stripeCustomer.id, name);

    res.status(201).json({
      customerId: customer.customerId,
      balance: customer.balance,
      hasPaymentMethod: customer.hasPaymentMethod,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("POST /customers failed:", msg);
    res.status(500).json(errorBody("stripe_error", "Could not create customer"));
  }
});

/** POST /customers/:customerId/setup-session — Stripe Checkout setup mode */
router.post("/:customerId/setup-session", async (req, res) => {
  const { customerId } = req.params;
  await ensureCustomer(customerId);

  try {
    const { url } = await createSetupCheckoutSession(customerId);
    res.json({ url });
  } catch (err) {
    if (isNoSuchCustomerError(err)) {
      res.status(400).json(
        errorBody(
          "no_stripe_customer",
          `No Stripe customer for id ${customerId}`,
        ),
      );
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.error("setup-session failed:", msg);
    res.status(500).json(errorBody("stripe_error", "Could not create setup session"));
  }
});

/** GET /customers/:customerId/balance */
router.get("/:customerId/balance", async (req, res) => {
  const { customerId } = req.params;
  res.json(await getBalance(customerId));
});

/**
 * GET /customers/:customerId/events — SSE stream driven by the ledger event bus.
 */
router.get("/:customerId/events", async (req, res) => {
  const { customerId } = req.params;
  const customer = await ensureCustomer(customerId);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const writeEvent = (type: string, data: unknown) => {
    res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // Immediate balance snapshot
  writeEvent("balance", {
    balance: customer.balance,
    isLow: customer.balance < LOW_THRESHOLD_CREDITS,
  });

  const unsubscribe = onCustomerEvent(
    customerId,
    (event: CustomerBusEvent) => {
      writeEvent(event.type, event.data);
    },
  );

  const ping = setInterval(() => {
    res.write(": ping\n\n");
  }, 15_000);

  const cleanup = () => {
    clearInterval(ping);
    unsubscribe();
  };

  req.on("close", cleanup);
});

export default router;
