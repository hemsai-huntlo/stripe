// Connects usage measurement to the billing backend: opens a call for each interview, reports the
// measured usage once per turn, and passes the backend's answers on to the balance.

/**
 * @param {object} options
 * @param {object} options.api see billingService.js
 * @param {object} options.tracker see usageService.js
 * @param {object} options.balance see balanceStore.js
 * @param {(handlers: object) => object} options.createQueue see usageQueue.js
 * @param {boolean} options.allowUnbilled development only: if the backend is down, measure the
 *   interview under a local id, without billing it
 */
export function createUsageSession({ api, tracker, balance, createQueue, allowUnbilled }) {
  const queue = createQueue({
    send: (job) => (job.type === 'end' ? api.endCall(job.callId) : api.sendUsage(job)),
    onDelivered(job, result) {
      if (job.type === 'end') {
        balance.setTotalCharge(job.callId, result.totalCost)
      } else {
        balance.addCharge(job.callId, result.cost)
        balance.applySnapshot(result.balance)
      }
      balance.refreshAfterChange()
    },
  })

  // Sends everything measured since the previous report.
  function reportTurn(sessionId) {
    const report = tracker.takeTurnReport(sessionId)
    if (report) queue.add({ type: 'usage', ...report })
  }

  // Usage can arrive after its session was closed, when there is no later turn to report it with.
  function reportIfClosed(sessionId) {
    if (tracker.isClosed(sessionId)) reportTurn(sessionId)
  }

  // The interview is over. The call stays open, because the summary still uses tokens.
  function endUsageSession(sessionId) {
    tracker.endUsageSession(sessionId)
    balance.endSession()
  }

  // Nothing more is expected: reports the remaining usage and ends the call.
  function closeUsageSession(sessionId) {
    const { session_id: id, call_id: callId } = tracker.getSessionUsage(sessionId)
    if (!id || !tracker.closeUsageSession(id)) return
    endUsageSession(id)
    reportTurn(id)
    if (callId) queue.add({ type: 'end', callId })
  }

  return {
    // Resolves to the session id. Rejects if the backend refuses the call, for example because the
    // balance is empty, so that no paid AI request is made.
    async startUsageSession() {
      let call = null
      try {
        call = await api.startCall()
      } catch (error) {
        if (!error.isUnavailable) balance.refresh()
        if (!allowUnbilled || !error.isUnavailable) throw error
      }

      closeUsageSession()
      const sessionId = tracker.startUsageSession({
        callId: call?.callId,
        customerId: call?.customerId,
      })
      if (call) balance.applySnapshot(call.balance)
      balance.startSession(sessionId)
      return sessionId
    },

    recordTranscriptionUsage(records, options) {
      records.forEach((record) => tracker.recordTranscriptionUsage(record, options))
      reportIfClosed(options?.sessionId)
    },
    recordGroqUsage(records, options) {
      records.forEach((record) => tracker.recordGroqUsage(record, options))
      reportIfClosed(options?.sessionId)
    },
    recordTTSUsage(record, options) {
      tracker.recordTTSUsage(record, options)
      reportIfClosed(options?.sessionId)
    },

    reportTurn,
    endUsageSession,
    closeUsageSession,
    resetUsage() {
      closeUsageSession()
      tracker.resetUsage()
    },

    getSessionUsage: tracker.getSessionUsage,
    subscribe: tracker.subscribe,
    queue,
  }
}
