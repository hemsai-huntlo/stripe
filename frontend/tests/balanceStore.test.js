import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
import { createBalanceStore } from '../src/services/balanceStore.js'

const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve()
}
const snapshot = (balance) => ({ balance, currency: 'USD', lowBalance: false, insufficientBalance: false })

beforeEach(() => {
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout', 'Date'] })
})

// A fetch whose answers are controlled by the test.
function createFetch() {
  const requests = []
  const fetchBalance = () =>
    new Promise((resolve, reject) => requests.push({ resolve, reject }))
  return { requests, fetchBalance }
}

test('never overlaps requests', async () => {
  const { requests, fetchBalance } = createFetch()
  const store = createBalanceStore({ fetchBalance })
  store.start()
  store.start() // StrictMode runs effects twice
  store.refresh()
  assert.equal(requests.length, 1)
})

test('polls every 2 seconds only while an interview is active', async () => {
  let calls = 0
  const store = createBalanceStore({ fetchBalance: async () => snapshot((calls += 1)) })
  store.start()
  await settle()
  mock.timers.tick(10_000)
  await settle()
  assert.equal(calls, 1)

  store.startSession('call_1')
  await settle()
  assert.equal(calls, 2)
  for (let i = 0; i < 3; i += 1) {
    mock.timers.tick(2_000)
    await settle()
  }
  assert.equal(calls, 5)

  store.endSession()
  await settle()
  assert.equal(calls, 6)
  mock.timers.tick(60_000)
  await settle()
  assert.equal(calls, 6)
})

test('stops when unmounted, and while the tab is hidden', async () => {
  let calls = 0
  const store = createBalanceStore({ fetchBalance: async () => snapshot((calls += 1)) })
  store.start()
  store.startSession('call_1')
  await settle()
  const before = calls
  store.setPaused(true)
  mock.timers.tick(20_000)
  await settle()
  assert.equal(calls, before)
  store.setPaused(false)
  await settle()
  assert.equal(calls, before + 1)
  store.stop()
  mock.timers.tick(20_000)
  await settle()
  assert.equal(calls, before + 1)
})

test('backs off on failures, keeps the last balance and recovers', async () => {
  let calls = 0
  let isDown = false
  const store = createBalanceStore({
    fetchBalance: async () => {
      calls += 1
      if (isDown) throw new Error('down')
      return snapshot(4.85)
    },
  })
  store.start()
  store.startSession('call_1')
  await settle()

  isDown = true
  calls = 0
  for (let second = 0; second < 60; second += 1) {
    mock.timers.tick(1_000)
    await settle()
  }
  assert.ok(calls >= 4 && calls <= 5, `${calls} requests in a minute`)
  assert.equal(store.getState().balance, 4.85)
  assert.equal(store.getState().error, 'down')

  isDown = false
  await store.refresh()
  assert.equal(store.getState().error, null)
})

test('never shows a balance the backend did not report', async () => {
  const store = createBalanceStore({ fetchBalance: () => Promise.reject(new Error('down')) })
  store.start()
  await settle()
  assert.equal(store.getState().balance, null)
  assert.equal(store.getState().loading, false)
  assert.equal(store.getState().sessionCost, null)
})

test('an older answer does not replace a newer balance', async () => {
  const { requests, fetchBalance } = createFetch()
  const store = createBalanceStore({ fetchBalance })
  store.start()
  store.applySnapshot(snapshot(3)) // came with a usage report, after the request started
  store.refreshAfterChange()
  requests[0].resolve(snapshot(5))
  await settle()
  assert.equal(store.getState().balance, 3)
  assert.equal(requests.length, 2) // the request in progress may have missed the change
  requests[1].resolve(snapshot(2.9))
  await settle()
  assert.equal(store.getState().balance, 2.9)
})

// A stream controlled by the test.
function createStream() {
  const streams = []
  const openStream = (handlers) => {
    const stream = { ...handlers, isClosed: false }
    streams.push(stream)
    return () => {
      stream.isClosed = true
    }
  }
  return { streams, openStream }
}

test('uses the live stream instead of polling', async () => {
  let calls = 0
  const { streams, openStream } = createStream()
  const fetchBalance = async () => snapshot((calls += 1))
  const store = createBalanceStore({ fetchBalance, openStream })
  store.start()
  store.startSession('call_1')
  await settle()
  assert.equal(streams.length, 1)

  streams[0].onUpdate(snapshot(4.5))
  assert.equal(store.getState().balance, 4.5)
  const before = calls
  mock.timers.tick(29_000)
  await settle()
  assert.equal(calls, before)
  mock.timers.tick(1_000)
  await settle()
  assert.equal(calls, before + 1) // the occasional check that the stream still works
})

test('polls while the stream is down, and reconnects with backoff', async () => {
  let calls = 0
  const { streams, openStream } = createStream()
  const fetchBalance = async () => snapshot((calls += 1))
  const store = createBalanceStore({ fetchBalance, openStream })
  store.start()
  store.startSession('call_1')
  await settle()
  streams[0].onClose()

  calls = 0
  for (let second = 0; second < 60; second += 1) {
    mock.timers.tick(1_000)
    await settle()
    const last = streams.at(-1)
    if (streams.length > 1 && !last.hasFailed) {
      last.hasFailed = true
      last.onClose()
    }
  }
  assert.equal(calls, 30)
  assert.ok(streams.length >= 3 && streams.length <= 5, `${streams.length} streams in a minute`)
})

test('closes the stream while hidden and when unmounted', async () => {
  const { streams, openStream } = createStream()
  const store = createBalanceStore({ fetchBalance: async () => snapshot(5), openStream })
  store.start()
  await settle()
  store.setPaused(true)
  assert.equal(streams[0].isClosed, true)
  store.setPaused(false)
  await settle()
  assert.equal(streams.length, 2)
  store.stop()
  assert.equal(streams[1].isClosed, true)
})

test('a top-up event keeps the balance and its age', async () => {
  const { streams, openStream } = createStream()
  const store = createBalanceStore({ fetchBalance: async () => snapshot(0.9), openStream })
  store.start()
  await settle()
  const { lastUpdated } = store.getState()
  mock.timers.tick(5_000)
  streams[0].onUpdate({ topUp: { status: 'started', topUpLink: null } })
  assert.equal(store.getState().balance, 0.9)
  assert.equal(store.getState().lastUpdated, lastUpdated)
  assert.equal(store.getState().topUp.status, 'started')
})

test('replaces a stream that died without closing', async () => {
  let isDown = false
  const { streams, openStream } = createStream()
  const fetchBalance = async () => {
    if (isDown) throw new Error('down')
    return snapshot(5)
  }
  const store = createBalanceStore({ fetchBalance, openStream })
  store.start()
  await settle()
  streams[0].onUpdate(snapshot(5))
  isDown = true
  mock.timers.tick(30_000)
  await settle()
  assert.equal(streams[0].isClosed, true)
  assert.equal(store.getState().error, 'down')

  isDown = false
  mock.timers.tick(4_000)
  await settle()
  assert.equal(streams.length, 2)
  assert.equal(store.getState().error, null)
})
