// Keeps one copy of the balance for the whole app. The billing backend pushes changes over a stream;
// while the stream is down, the balance is polled during interviews. Amounts and statuses always
// come from the backend; nothing is deducted here.

const POLL_MS = 2_000
const LIVE_CHECK_MS = 30_000 // a broken connection can look like a quiet stream
const MAX_RETRY_MS = 60_000

const INITIAL_STATE = {
  balance: null, // in `currency` units, or null until the backend has reported it
  currency: null,
  lowBalance: false,
  insufficientBalance: false,
  lowBalanceThreshold: null,
  topUp: null, // { status, topUpLink } from the latest usage report
  sessionCost: null, // null until the backend has charged something
  loading: true, // no balance yet, and a request is in progress
  error: null, // if there is also a balance, that balance is out of date
  lastUpdated: null, // when the backend last answered (ms since epoch)
}

export function createBalanceStore({ fetchBalance, openStream, now = Date.now }) {
  const listeners = new Set()
  let state = INITIAL_STATE
  let isRunning = false
  let isPaused = false
  let isPolling = false
  let callId = null
  let timer = null
  let failures = 0
  let inFlight = null
  let refreshAgain = false
  let closeStream = null // set while a stream is open or connecting
  let isLive = false // the open stream has delivered something
  let streamFailures = 0
  let streamRetryAt = 0
  // Requests are numbered so that a slow, older answer cannot replace a newer one.
  let lastRequest = 0
  let lastApplied = 0

  function update(changes) {
    state = { ...state, ...changes }
    listeners.forEach((listener) => listener())
  }

  function apply(snapshot, number) {
    if (number < lastApplied) return
    lastApplied = number
    update({ ...snapshot, loading: false, error: null, lastUpdated: now() })
  }

  const backoff = (count) => Math.min(POLL_MS * 2 ** count, MAX_RETRY_MS)

  // The next request: a retry after a failure, a poll, or a check whether the stream works again.
  function schedule() {
    clearTimeout(timer)
    if (!isRunning || isPaused) return
    if (failures > 0) timer = setTimeout(refresh, backoff(failures))
    else if (isLive) timer = setTimeout(refresh, LIVE_CHECK_MS)
    else if (isPolling) timer = setTimeout(refresh, POLL_MS)
    else if (streamFailures > 0) timer = setTimeout(refresh, backoff(streamFailures))
  }

  // Only called after a successful request, so a backend that is down is not tried twice.
  function connect() {
    if (!openStream || closeStream || !isRunning || isPaused || now() < streamRetryAt) return
    closeStream = openStream({
      onUpdate(snapshot) {
        isLive = true
        streamFailures = 0
        // Top-up events carry no balance, so they say nothing about how current it is.
        if (snapshot.balance === undefined) update(snapshot)
        else applySnapshot(snapshot)
        schedule()
      },
      onClose() {
        closeStream = null
        isLive = false
        streamFailures += 1
        streamRetryAt = now() + backoff(streamFailures)
        schedule()
      },
    })
  }

  function disconnect() {
    closeStream?.()
    closeStream = null
    isLive = false
  }

  // Uses a balance that came another way than refresh(), such as with a usage report.
  function applySnapshot(snapshot) {
    lastRequest += 1
    apply(snapshot, lastRequest)
  }

  // Returns the request in progress if there is one, so requests never overlap.
  function refresh() {
    if (inFlight) return inFlight
    clearTimeout(timer)
    if (state.balance === null && !state.loading) update({ loading: true })

    lastRequest += 1
    const number = lastRequest
    inFlight = fetchBalance()
      .then(
        (snapshot) => {
          failures = 0
          apply(snapshot, number)
          connect()
        },
        (error) => {
          failures += 1
          disconnect()
          if (number >= lastApplied) update({ loading: false, error: error.message })
        },
      )
      .then(() => {
        inFlight = null
        if (!refreshAgain) {
          schedule()
          return undefined
        }
        refreshAgain = false
        return refresh()
      })
    return inFlight
  }

  // For when the balance has just changed: a request already in progress may have missed it.
  function refreshAfterChange() {
    if (inFlight) refreshAgain = true
    return refresh()
  }

  return {
    start() {
      isRunning = true
      refresh()
    },
    stop() {
      isRunning = false
      clearTimeout(timer)
      disconnect()
    },
    // Pausing stops the stream and polling while the tab is hidden.
    setPaused(value) {
      if (isPaused === value) return
      isPaused = value
      if (value) {
        clearTimeout(timer)
        disconnect()
      } else if (isRunning) {
        refresh()
      }
    },
    startSession(id) {
      callId = id
      isPolling = true
      update({ sessionCost: null })
      refreshAfterChange()
    },
    endSession() {
      if (!isPolling) return
      isPolling = false
      refreshAfterChange()
    },
    applySnapshot,
    addCharge(id, cost) {
      if (id === callId) update({ sessionCost: (state.sessionCost ?? 0) + cost })
    },
    setTotalCharge(id, cost) {
      if (id === callId) update({ sessionCost: cost })
    },
    refresh,
    refreshAfterChange,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
