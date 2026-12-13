// The only place that knows the billing backend's endpoints, field names and units.
// Confirmed against ../API.md and backend/src/routes. Change it here if the contract changes.

const CREDITS_PER_USD = 100 // API.md: 1 credit = $0.01
const CURRENCY = 'USD' // API.md; responses do not include a currency

export const endpoints = {
  customers: '/customers',
  balance: (customerId) => `/customers/${encodeURIComponent(customerId)}/balance`,
  events: (customerId) => `/customers/${encodeURIComponent(customerId)}/events`,
  calls: '/calls',
  usage: (callId) => `/calls/${encodeURIComponent(callId)}/usage`,
  endCall: (callId) => `/calls/${encodeURIComponent(callId)}/end`,
  topUpLink: '/topup/link',
  profitability: '/dashboard/profitability',
}

function toUsd(credits, field) {
  if (!Number.isFinite(credits)) {
    throw new Error(`The billing backend sent an unexpected response (no valid ${field}).`)
  }
  return credits / CREDITS_PER_USD
}

// Every endpoint that returns a balance uses these fields. The backend has no "insufficient" flag:
// it refuses new calls at a balance of 0, so 0 is what that status means here.
function toBalance(data) {
  const balance = toUsd(data?.balance, 'balance')
  return {
    balance,
    currency: CURRENCY,
    insufficientBalance: balance <= 0,
    ...(typeof data.isLow === 'boolean' && { lowBalance: data.isLow }),
  }
}

// GET /customers/:customerId/balance
export function fromBalanceResponse(data) {
  return {
    ...toBalance(data),
    lowBalance: data.isLow === true,
    lowBalanceThreshold: Number.isFinite(data.lowThreshold)
      ? data.lowThreshold / CREDITS_PER_USD
      : null,
  }
}

// GET /customers/:customerId/events (server-sent events). Each one returns the balance fields that
// it changes.
export const streamEvents = {
  balance: (data) => toBalance(data),
  topup_started: () => ({ topUp: { status: 'started', topUpLink: null } }),
  topup_succeeded: (data) => ({ ...toBalance(data), topUp: null }),
  topup_failed: (data) => ({ topUp: { status: 'failed', topUpLink: data?.topUpLink ?? null } }),
}

// POST /calls
export function fromStartCallResponse(data) {
  if (typeof data?.callId !== 'string' || !data.callId) {
    throw new Error('The billing backend sent an unexpected response (no callId).')
  }
  return { callId: data.callId, balance: toBalance(data) }
}

// POST /calls/:callId/usage. Takes raw, incremental amounts; the backend charges a turnId once.
export function toUsageRequest({ turnId, usage }) {
  return {
    turnId,
    sttSeconds: usage.audio_seconds,
    llmInputTokens: usage.input_tokens,
    llmOutputTokens: usage.output_tokens,
    ttsChars: usage.tts_characters,
  }
}

export function fromUsageResponse(data) {
  return {
    cost: toUsd(data?.creditsCharged, 'creditsCharged'),
    balance: { ...toBalance(data), topUp: data.topUp ?? null },
  }
}

// POST /calls/:callId/end
export function fromEndCallResponse(data) {
  return { totalCost: toUsd(data?.creditsCharged, 'creditsCharged') }
}
