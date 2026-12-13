import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as contract from '../src/services/billingContract.js'
import { formatAge, getBalanceView } from '../src/utils/balanceView.js'

test('maps the balance response from credits to dollars', () => {
  assert.deepEqual(
    contract.fromBalanceResponse({ balance: 485, lowThreshold: 100, isLow: false, hasPaymentMethod: true }),
    {
      balance: 4.85,
      currency: 'USD',
      insufficientBalance: false,
      lowBalance: false,
      lowBalanceThreshold: 1,
    },
  )
})

test('uses the low status sent by the backend, whatever the amount', () => {
  assert.equal(contract.fromBalanceResponse({ balance: 900, isLow: true }).lowBalance, true)
  assert.equal(contract.fromBalanceResponse({ balance: 5, isLow: false }).lowBalance, false)
  assert.equal(contract.fromBalanceResponse({ balance: 0, isLow: true }).insufficientBalance, true)
})

test('rejects responses without a usable balance', () => {
  assert.throws(() => contract.fromBalanceResponse('<html></html>'), /unexpected response/)
  assert.throws(() => contract.fromBalanceResponse({ balance: null }), /unexpected response/)
})

test('maps usage requests and responses', () => {
  const usage = { audio_seconds: 6.4, input_tokens: 820, output_tokens: 140, tts_characters: 410 }
  assert.deepEqual(contract.toUsageRequest({ turnId: 't_3', usage, eventIds: ['e'] }), {
    turnId: 't_3',
    sttSeconds: 6.4,
    llmInputTokens: 820,
    llmOutputTokens: 140,
    ttsChars: 410,
  })
  const topUp = { status: 'none', topUpLink: null }
  const result = contract.fromUsageResponse({ creditsCharged: 7, balance: 92, isLow: true, topUp })
  assert.equal(result.cost, 0.07)
  assert.equal(result.balance.balance, 0.92)
  assert.equal(result.balance.lowBalance, true)
})

test('describes every balance state', () => {
  const view = (state) => getBalanceView({ balance: 4.85, currency: 'USD', error: null, ...state })
  assert.equal(view({}).text, '$4.85')
  assert.equal(view({ lowBalance: true }).warning, 'Low balance')
  assert.equal(view({ lowBalance: true, insufficientBalance: true }).warning, 'Insufficient balance')
  assert.equal(view({ error: 'down' }).isStale, true)
  assert.equal(view({ balance: null, loading: true }).text, 'Loading...')
  assert.equal(view({ balance: null, loading: false }).text, 'Balance unavailable')
  assert.equal(formatAge(1000, 3500), '2 seconds ago')
})

test('maps stream events', () => {
  const { balance, topup_succeeded: succeeded, topup_failed: failed } = contract.streamEvents
  assert.equal(balance({ balance: 342, isLow: false }).balance, 3.42)
  assert.deepEqual(succeeded({ credits: 1000, balance: 1080 }), {
    balance: 10.8,
    currency: 'USD',
    insufficientBalance: false,
    topUp: null,
  })
  assert.deepEqual(failed({ reason: 'card_declined', topUpLink: 'https://x' }).topUp, {
    status: 'failed',
    topUpLink: 'https://x',
  })
})
