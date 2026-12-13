/**
 * Verify Metronome attribution for Talkmeter usage events (read-only).
 *
 * Usage:
 *   npm run verify:metronome -- <transactionIdPrefix>
 *
 * Prefix is typically "<callId>:<turnId>". Looks up:
 *   <prefix>:stt_seconds, <prefix>:llm_tokens, <prefix>:tts_chars
 *
 * Reports matched customer and billable metrics honestly.
 * Note: Metronome event search returns matching metrics under `billable_metrics`
 * (docs sometimes call this `matched_billable_metrics` — we check both).
 */
import "dotenv/config";
import { metronomeFetch } from "../src/lib/metronome.js";

const EVENT_TYPES = ["stt_seconds", "llm_tokens", "tts_chars"] as const;

function abort(message: string): never {
  console.error(message);
  process.exit(1);
}

async function listMetricsReadonly(): Promise<void> {
  const listRes = await metronomeFetch("/v1/billable-metrics?limit=100");
  const listText = await listRes.text();
  if (!listRes.ok) {
    abort(
      `List billable metrics failed: status ${listRes.status}${listText ? `: ${listText.slice(0, 400)}` : ""}`,
    );
  }

  let listed: {
    data?: {
      name?: string;
      id?: string;
      archived_at?: string | null;
      event_type_filter?: { in_values?: string[] };
      property_filters?: unknown;
      aggregation_key?: string;
      aggregation_type?: string;
    }[];
  } = {};
  try {
    listed = JSON.parse(listText) as typeof listed;
  } catch {
    abort(`List billable metrics: could not parse body: ${listText.slice(0, 400)}`);
  }

  console.log("\n=== Billable metrics (read-only) ===\n");
  for (const eventType of EVENT_TYPES) {
    const m = (listed.data ?? []).find((row) => {
      if (row.archived_at) return false;
      if (row.name === eventType) return true;
      return (row.event_type_filter?.in_values ?? []).includes(eventType);
    });
    if (!m) {
      console.log(`metric ${eventType}: MISSING — run npm run setup:stripe`);
      continue;
    }
    console.log(
      `metric ${eventType}: ${m.id} agg=${m.aggregation_type} key=${m.aggregation_key} filters=${JSON.stringify(m.property_filters ?? [])}`,
    );
  }
}

function matchedMetrics(
  ev: Record<string, unknown>,
): { id?: string; name?: string }[] {
  const a = ev.matched_billable_metrics;
  const b = ev.billable_metrics;
  if (Array.isArray(a) && a.length > 0) {
    return a as { id?: string; name?: string }[];
  }
  if (Array.isArray(b) && b.length > 0) {
    return b as { id?: string; name?: string }[];
  }
  return [];
}

async function main() {
  const prefix = process.argv[2];
  if (!prefix) {
    abort(
      "Usage: npm run verify:metronome -- <transactionIdPrefix>\n" +
        "  Example: npm run verify:metronome -- call_abc:t_1",
    );
  }

  await listMetricsReadonly();

  const transactionIds = EVENT_TYPES.map((e) => `${prefix}:${e}`);
  console.log("\n=== Searching events ===\n");
  console.log(`transaction_ids: ${transactionIds.join(", ")}`);

  const searchRes = await metronomeFetch("/v1/events/search", {
    method: "POST",
    body: JSON.stringify({ transactionIds }),
  });
  const searchText = await searchRes.text();
  if (!searchRes.ok) {
    abort(
      `Event search failed: status ${searchRes.status}${searchText ? `: ${searchText.slice(0, 600)}` : ""}`,
    );
  }

  let events: unknown;
  try {
    events = JSON.parse(searchText);
  } catch {
    abort(`Event search: could not parse body: ${searchText.slice(0, 600)}`);
  }

  const rows: Record<string, unknown>[] = Array.isArray(events)
    ? (events as Record<string, unknown>[])
    : Array.isArray((events as { data?: unknown }).data)
      ? ((events as { data: Record<string, unknown>[] }).data)
      : [];

  if (rows.length === 0) {
    console.log("\nNo events found for those transaction_ids.");
    console.log("Raw response:", searchText.slice(0, 800));
    console.log(
      "\nHonest report: Metronome did not return matching events (yet, or at all).",
    );
    return;
  }

  console.log(`\nFound ${rows.length} event(s):\n`);
  let metricsMatched = 0;
  for (const ev of rows) {
    const matched = ev.matched_customer as
      | { id?: string; name?: string }
      | null
      | undefined;
    const metrics = matchedMetrics(ev);
    console.log(`transaction_id: ${String(ev.transaction_id ?? "")}`);
    console.log(`  event_type: ${String(ev.event_type ?? "")}`);
    console.log(`  ingest customer_id: ${String(ev.customer_id ?? "")}`);
    console.log(`  properties: ${JSON.stringify(ev.properties ?? {})}`);
    console.log(`  is_duplicate: ${String(ev.is_duplicate ?? "")}`);
    if (matched?.id) {
      console.log(`  matched_customer: ${matched.id} (${matched.name ?? ""})`);
    } else {
      console.log("  matched_customer: (none)");
    }
    if (metrics.length > 0) {
      metricsMatched += 1;
      console.log(
        `  matched_billable_metrics: ${metrics.map((m) => `${m.name ?? "?"}[${m.id ?? "?"}]`).join(", ")}`,
      );
    } else {
      console.log("  matched_billable_metrics: (none)");
      // Dump keys so we can see if Metronome renamed the field again
      console.log(
        `  event keys: ${Object.keys(ev).sort().join(", ")}`,
      );
    }
    console.log("");
  }

  const customerMatched = rows.filter(
    (ev) => (ev.matched_customer as { id?: string } | null | undefined)?.id,
  );
  console.log(
    `Honest report: ${customerMatched.length}/${rows.length} event(s) matched a Metronome customer; ` +
      `${metricsMatched}/${rows.length} event(s) matched billable metrics (NON-EMPTY).`,
  );
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error("verify-metronome failed:", msg);
  process.exit(1);
});
