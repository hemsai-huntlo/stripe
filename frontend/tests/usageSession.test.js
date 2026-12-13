import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
import { createBalanceStore } from '../src/services/balanceStore.js'
import {
  fromBalanceResponse,
  fromEndCallResponse,
  fromStartCallResponse,
  fromUsageResponse,
  toUsageRequest,
} from '../src/services/billingContract.js'
import { createUsageQueue } from '../src/services/usageQueue.js'
import { createUsageTracker } from '../src/services/usageService.js'
import { createUsageSession } from '../src/services/usageSession.js'

const settle = async () => {
  for (let i = 0; i < 40; i += 1) await Promise.resolve()
}
const groq = (id) => ({
  provider: 'groq',
  request_id: id,
  prompt_tokens: 800,
  completion_tokens: 200,
  total_tokens: 1000,
})

beforeEach(() => {
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout'] })
})

function fail(status, code) {
  const error = new Error(code ?? 'unreachable')
  Object.assign(error, { status, code, isUnavailable: status === undefined || status >= 500 })
  throw error
}

// Behaves like backend/src/lib/ledger.ts: 3 credits per new turn, repeats are not charged again.
function createFakeBackend({ balance = 500 } = {}) {
  const backend = { balance, isDown: false, loseNextAnswer: false, turns: [], requests: [], ended: [] }
  const charged = () => backend.turns.length * 3
  backend.api = {
    async getBalance() {
      if (backend.isDown) fail()
      return fromBalanceResponse({ balance: backend.balance, isLow: backend.balance < 100 })
    },
    async startCall() {
      if (backend.isDown) fail()
      if (backend.balance <= 0) fail(402, 'insufficient_funds')
      const data = { callId: 'call_1', balance: backend.balance }
      return { ...fromStartCallResponse(data), customerId: 'cus_1' }
    },
    async sendUsage(report) {
      if (backend.isDown) fail()
      const body = toUsageRequest(report)
      backend.requests.push(body)
      if (!backend.turns.some((turn) => turn.turnId === body.turnId)) {
        backend.turns.push(body)
        backend.balance -= 3
      }
      if (backend.loseNextAnswer) {
        backend.loseNextAnswer = false
        fail()
      }
      return fromUsageResponse({ creditsCharged: 3, balance: backend.balance, isLow: false })
    },
    async endCall(callId) {
      if (backend.isDown) fail()
      backend.ended.push(callId)
      return fromEndCallResponse({ creditsCharged: charged() })
    },
  }
  return backend
}

function createStorage() {
  const items = new Map()
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) }
}

function createApp(backend, { allowUnbilled = true, storage } = {}) {
  const balance = createBalanceStore({ fetchBalance: backend.api.getBalance })
  const session = createUsageSession({
    api: backend.api,
    tracker: createUsageTracker(),
    balance,
    createQueue: (handlers) => createUsageQueue({ ...handlers, storage }),
    allowUnbilled,
  })
  balance.start()
  return { balance, session }
}

test('bills one report per turn and shows the cost from the backend', async () => {
  const backend = createFakeBackend()
  const { balance, session } = createApp(backend)
  const id = await session.startUsageSession()
  assert.equal(id, 'call_1')
  assert.equal(balance.getState().sessionCost, null)

  session.recordGroqUsage([groq('r1'), groq('r2')], { sessionId: id })
  session.reportTurn(id)
  session.reportTurn(id)
  await settle()
  assert.equal(backend.turns.length, 1)
  assert.equal(backend.turns[0].llmInputTokens, 1600)
  assert.equal(balance.getState().sessionCost, 0.03)
  assert.equal(balance.getState().balance, 4.97)

  session.endUsageSession(id)
  session.recordGroqUsage([groq('summary')], { sessionId: id })
  session.closeUsageSession(id)
  session.closeUsageSession(id)
  await settle()
  assert.equal(backend.turns.length, 2)
  assert.deepEqual(backend.ended, ['call_1'])
  assert.equal(balance.getState().sessionCost, 0.06)

  // For example a late transcription, or a summary that succeeded after "Try Again".
  session.recordGroqUsage([groq('late')], { sessionId: id })
  await settle()
  assert.equal(backend.turns.length, 3)
})

test('retries a lost answer with the same turnId, so it is charged once', async () => {
  const backend = createFakeBackend()
  const { balance, session } = createApp(backend)
  const id = await session.startUsageSession()
  backend.loseNextAnswer = true
  session.recordGroqUsage([groq('r1')], { sessionId: id })
  session.reportTurn(id)
  await settle()
  assert.equal(session.queue.getState().pending, 1)

  mock.timers.tick(2_000)
  await settle()
  assert.deepEqual(backend.requests.map((request) => request.turnId), ['t_1', 't_1'])
  assert.equal(backend.balance, 497)
  assert.equal(balance.getState().sessionCost, 0.03)
  assert.equal(session.queue.getState().pending, 0)
})

test('unsent usage survives a page reload', async () => {
  const backend = createFakeBackend()
  const storage = createStorage()
  const { session } = createApp(backend, { storage })
  const id = await session.startUsageSession()
  backend.isDown = true
  session.recordGroqUsage([groq('r1')], { sessionId: id })
  session.closeUsageSession(id)
  await settle()

  backend.isDown = false
  const reloaded = createApp(backend, { storage })
  reloaded.session.queue.run()
  await settle()
  assert.equal(backend.turns.length, 1)
  assert.deepEqual(backend.ended, ['call_1'])
})

test('measures without billing when the backend is down in development', async () => {
  const backend = createFakeBackend()
  backend.isDown = true
  const { balance, session } = createApp(backend)
  const id = await session.startUsageSession()
  session.recordGroqUsage([groq('r1')], { sessionId: id })
  session.reportTurn(id)
  session.closeUsageSession(id)
  backend.isDown = false
  await settle()

  assert.equal(session.getSessionUsage().total_tokens, 1000)
  assert.equal(session.getSessionUsage().call_id, null)
  assert.equal(backend.requests.length, 0)
  assert.equal(balance.getState().sessionCost, null)
})

test('does not start when the backend is down in production', async () => {
  const backend = createFakeBackend()
  backend.isDown = true
  const { session } = createApp(backend, { allowUnbilled: false })
  await assert.rejects(session.startUsageSession())
  assert.equal(session.getSessionUsage().session_id, null)
})

test('does not start without credit, even in development', async () => {
  const { balance, session } = createApp(createFakeBackend({ balance: 0 }))
  await assert.rejects(session.startUsageSession(), { code: 'insufficient_funds' })
  await settle()
  assert.equal(balance.getState().insufficientBalance, true)
})
