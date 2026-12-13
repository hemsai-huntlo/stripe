/**
 * Idempotent Talkmeter schema migration.
 * Creates talkmeter_* tables only (shared DB — never DROP/TRUNCATE).
 */
import "dotenv/config";
import { VENDOR_COST_USD } from "../src/config/pricing.js";
import { pool } from "../src/lib/db.js";

async function main() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    await client.query(`
      CREATE TABLE IF NOT EXISTS talkmeter_customers (
        customer_id text PRIMARY KEY,
        email text,
        name text,
        balance integer NOT NULL DEFAULT 0,
        has_payment_method boolean NOT NULL DEFAULT false,
        created_at timestamptz DEFAULT now()
      )
    `);

    await client.query(`
      ALTER TABLE talkmeter_customers
      ADD COLUMN IF NOT EXISTS topup_pending_at timestamptz
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS talkmeter_calls (
        call_id text PRIMARY KEY,
        customer_id text REFERENCES talkmeter_customers (customer_id),
        started_at timestamptz DEFAULT now(),
        ended_at timestamptz
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS talkmeter_turns (
        id bigserial PRIMARY KEY,
        call_id text REFERENCES talkmeter_calls (call_id),
        turn_id text NOT NULL,
        stt_seconds numeric,
        llm_input_tokens integer,
        llm_output_tokens integer,
        tts_chars integer,
        credits_charged integer,
        vendor_cost_usd numeric,
        created_at timestamptz DEFAULT now(),
        UNIQUE (call_id, turn_id)
      )
    `);

    await client.query(`
      ALTER TABLE talkmeter_turns
      ADD COLUMN IF NOT EXISTS stt_cost_usd numeric
    `);
    await client.query(`
      ALTER TABLE talkmeter_turns
      ADD COLUMN IF NOT EXISTS llm_cost_usd numeric
    `);
    await client.query(`
      ALTER TABLE talkmeter_turns
      ADD COLUMN IF NOT EXISTS tts_cost_usd numeric
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS talkmeter_topups (
        stripe_ref text PRIMARY KEY,
        customer_id text NOT NULL,
        credits integer NOT NULL,
        created_at timestamptz DEFAULT now()
      )
    `);

    // Backfill vendor cost breakdown for existing turns (idempotent WHERE NULL)
    await client.query(
      `
      UPDATE talkmeter_turns
      SET
        stt_cost_usd = COALESCE(stt_seconds, 0) * $1,
        llm_cost_usd = ((COALESCE(llm_input_tokens, 0) + COALESCE(llm_output_tokens, 0)) / 1000.0) * $2,
        tts_cost_usd = (COALESCE(tts_chars, 0) / 1000.0) * $3
      WHERE stt_cost_usd IS NULL
         OR llm_cost_usd IS NULL
         OR tts_cost_usd IS NULL
    `,
      [
        VENDOR_COST_USD.perSttSecond,
        VENDOR_COST_USD.per1kLlmTokens,
        VENDOR_COST_USD.per1kTtsChars,
      ],
    );

    await client.query("COMMIT");
    console.log(
      "migrate: talkmeter_customers, talkmeter_calls, talkmeter_turns, talkmeter_topups OK",
    );
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error("migrate failed:", msg);
  process.exit(1);
});
