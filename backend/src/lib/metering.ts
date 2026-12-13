import { stripe } from "./stripe.js";
import { metronomeFetch } from "./metronome.js";

export type EmitUsageInput = {
  customerId: string;
  callId: string;
  turnId: string;
  sttSeconds: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  ttsChars: number;
};

export type EmitUsageResult = {
  stripe: "ok" | "error";
  metronome: "ok" | "error";
};

type MeterName = "stt_seconds" | "llm_tokens" | "tts_chars";

function meterValues(input: EmitUsageInput): { eventName: MeterName; value: number }[] {
  return [
    { eventName: "stt_seconds", value: Math.ceil(input.sttSeconds) },
    {
      eventName: "llm_tokens",
      value: input.llmInputTokens + input.llmOutputTokens,
    },
    { eventName: "tts_chars", value: input.ttsChars },
  ];
}

async function emitStripeMeters(
  input: EmitUsageInput,
  meters: { eventName: MeterName; value: number }[],
): Promise<"ok" | "error"> {
  try {
    for (const { eventName, value } of meters) {
      if (value === 0) continue;
      await stripe.billing.meterEvents.create({
        event_name: eventName,
        payload: {
          stripe_customer_id: input.customerId,
          value: String(value),
        },
        identifier: `${input.callId}:${input.turnId}:${eventName}`,
      });
    }
    return "ok";
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("Stripe meter emit failed:", msg);
    return "error";
  }
}

async function emitMetronome(
  input: EmitUsageInput,
  meters: { eventName: MeterName; value: number }[],
): Promise<"ok" | "error"> {
  try {
    const timestamp = new Date().toISOString();
    // Send properties.value as a string — Metronome property filters / SUM
    // treat event properties as strings; numeric JSON values are coerced on
    // ingest but string is the documented shape.
    const events = meters.map(({ eventName, value }) => ({
      transaction_id: `${input.callId}:${input.turnId}:${eventName}`,
      customer_id: input.customerId,
      event_type: eventName,
      timestamp,
      properties: {
        value: String(value),
        call_id: input.callId,
        turn_id: input.turnId,
      },
    }));

    const response = await metronomeFetch("/v1/ingest", {
      method: "POST",
      body: JSON.stringify(events),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      console.error(
        "Metronome ingest failed:",
        `status ${response.status}${text ? `: ${text.slice(0, 200)}` : ""}`,
      );
      return "error";
    }
    return "ok";
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("Metronome ingest failed:", msg);
    return "error";
  }
}

/**
 * Send raw usage to Stripe Billing Meters and Metronome ingest.
 * Never throws. Ledger remains source of truth for balance / creditsCharged.
 */
export async function emitUsage(input: EmitUsageInput): Promise<EmitUsageResult> {
  const meters = meterValues(input);
  const [stripeStatus, metronomeStatus] = await Promise.all([
    emitStripeMeters(input, meters),
    emitMetronome(input, meters),
  ]);
  return { stripe: stripeStatus, metronome: metronomeStatus };
}
