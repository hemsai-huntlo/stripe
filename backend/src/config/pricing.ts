/**
 * Placeholder pricing for Talkmeter.
 * TODO: replace with real rates once settled with Metronome / vendors.
 * 1 credit = $0.01 (USD).
 */

/** Credits charged to the customer per unit of usage. */
export const CREDITS = {
  /** TODO: credits per second of STT audio */
  perSttSecond: 0.5,
  /** TODO: credits per 1_000 LLM input+output tokens */
  per1kLlmTokens: 2,
  /** TODO: credits per 1_000 TTS characters */
  per1kTtsChars: 1.5,
} as const;

/** Estimated vendor cost in USD per unit (for margin / profitability). */
export const VENDOR_COST_USD = {
  /** TODO: USD per second of STT */
  perSttSecond: 0.001,
  /** TODO: USD per 1_000 LLM tokens */
  per1kLlmTokens: 0.0008,
  /** TODO: USD per 1_000 TTS characters */
  per1kTtsChars: 0.0006,
} as const;

export const LOW_THRESHOLD_CREDITS = 100;
export const AUTO_TOPUP_CREDITS = 1000;
export const STARTER_CREDITS = 500;
