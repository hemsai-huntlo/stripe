// Delivers billing jobs one at a time and in order. A failed job stays first in the queue and is
// retried with the same turnId, so the backend can recognise a repeat and charge it once.

const STORAGE_KEY = 'talkmeter.unsentUsage'
const FIRST_RETRY_MS = 2_000
const MAX_RETRY_MS = 60_000

// No status means the backend was unreachable. Other 4xx errors would fail the same way again.
const canRetry = ({ status }) =>
  status === undefined || status >= 500 || [402, 408, 429].includes(status)

function load(storage) {
  try {
    const jobs = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(jobs) ? jobs : []
  } catch {
    return []
  }
}

/**
 * @param {object} options
 * @param {(job: object) => Promise<any>} options.send
 * @param {(job: object, result: any) => void} options.onDelivered
 * @param {Storage} [options.storage] keeps unsent jobs when the page is reloaded
 */
export function createUsageQueue({ send, onDelivered, storage }) {
  const jobs = load(storage)
  const listeners = new Set()
  let state = { pending: jobs.length, error: null }
  let isSending = false
  let failures = 0
  let timer = null

  function update(changes) {
    state = { ...state, ...changes, pending: jobs.length }
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(jobs))
    } catch {
      // Storage can be full or blocked. The queue still works until the page is closed.
    }
    listeners.forEach((listener) => listener())
  }

  async function run() {
    if (isSending) return
    isSending = true
    clearTimeout(timer)

    while (jobs.length > 0) {
      const job = jobs[0]
      let result
      try {
        result = await send(job)
      } catch (error) {
        if (canRetry(error)) {
          failures += 1
          timer = setTimeout(run, Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS))
          update({ error: 'Some usage has not reached the billing backend yet. Retrying.' })
          break
        }
        // A call the backend does not know fails for all of its jobs.
        const isLost = (item) => item === job || (error.status === 404 && item.callId === job.callId)
        jobs.splice(0, jobs.length, ...jobs.filter((item) => !isLost(item)))
        update({ error: `The billing backend rejected some usage, so it was not billed. ${error.message}` })
        continue
      }
      failures = 0
      jobs.shift()
      update({ error: null })
      onDelivered(job, result)
    }
    isSending = false
  }

  return {
    add(job) {
      jobs.push(job)
      update({})
      // While a retry is scheduled, wait for it rather than sending to an unreachable backend.
      if (failures === 0) run()
    },
    run,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
