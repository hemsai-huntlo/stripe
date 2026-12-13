import axios from 'axios'
import {
  endpoints,
  fromBalanceResponse,
  fromEndCallResponse,
  fromStartCallResponse,
  fromUsageResponse,
  streamEvents,
  toUsageRequest,
} from './billingContract.js'

// HTTP client for the billing backend. Field names and units are handled in billingContract.js.
// Forwarded to the billing backend by the Vite proxy in development and by vercel.json on Vercel, so
// the browser needs no cross-origin access.
const baseURL = '/api/billing'

const client = axios.create({
  baseURL,
  timeout: 15_000,
})

const CUSTOMER_STORAGE_KEY = 'talkmeter.customerId'

// Returns the response body, converted by `convert`. On failure, throws an Error with a displayable
// message, the HTTP status and error code when the backend sent them, and isUnavailable when it
// could not be reached or crashed. (The Vite proxy answers 502 when the backend is not running.)
async function request(method, url, { convert = (data) => data, ...options } = {}) {
  let response
  try {
    response = await client.request({ method, url, ...options })
  } catch (cause) {
    const details = cause.response?.data?.error
    const error = new Error(
      details?.message ?? 'Could not reach the billing backend. Check that it is running.',
      { cause },
    )
    error.code = details?.code
    error.status = cause.response?.status
    error.isUnavailable = error.status === undefined || error.status >= 500
    throw error
  }

  try {
    return convert(response.data)
  } catch (error) {
    error.code = 'invalid_response'
    error.status = 0 // the backend did answer, so repeating the request would not help
    throw error
  }
}

let customerIdPromise

async function loadCustomerId() {
  const existing =
    import.meta.env.VITE_CUSTOMER_ID || localStorage.getItem(CUSTOMER_STORAGE_KEY)
  if (existing) return existing

  const { customerId } = await request('post', endpoints.customers, {
    data: { email: 'demo@talkmeter.dev', name: 'Demo User' },
  })
  localStorage.setItem(CUSTOMER_STORAGE_KEY, customerId)
  return customerId
}

// There is no sign-in yet: each browser uses VITE_CUSTOMER_ID, or creates one demo customer.
function getCustomerId() {
  customerIdPromise ??= loadCustomerId().catch((error) => {
    customerIdPromise = undefined // try again on the next request
    throw error
  })
  return customerIdPromise
}

export async function getBalance() {
  return request('get', endpoints.balance(await getCustomerId()), { convert: fromBalanceResponse })
}

/**
 * Listens for balance changes. onUpdate receives the changed balance fields. onClose is called once
 * if the stream fails; it does not reconnect by itself.
 *
 * @returns {() => void} closes the stream, without calling onClose
 */
export function openBalanceStream({ onUpdate, onClose }) {
  let source = null
  let isClosed = false

  function close() {
    isClosed = true
    source?.close()
  }
  function fail() {
    if (isClosed) return
    close()
    onClose()
  }

  getCustomerId().then((customerId) => {
    if (isClosed) return
    source = new EventSource(`${baseURL}${endpoints.events(customerId)}`)
    source.onerror = fail
    for (const [type, convert] of Object.entries(streamEvents)) {
      source.addEventListener(type, (event) => {
        let update
        try {
          update = convert(JSON.parse(event.data))
        } catch {
          fail()
          return
        }
        if (!isClosed) onUpdate(update)
      })
    }
  }, fail)

  return close
}

export async function startCall() {
  const customerId = await getCustomerId()
  const call = await request('post', endpoints.calls, {
    data: { customerId },
    convert: fromStartCallResponse,
  })
  return { ...call, customerId }
}

// Safe to repeat: the backend charges each turnId once.
export function sendUsage(report) {
  return request('post', endpoints.usage(report.callId), {
    data: toUsageRequest(report),
    convert: fromUsageResponse,
  })
}

export function endCall(callId) {
  return request('post', endpoints.endCall(callId), { convert: fromEndCallResponse })
}

export async function createTopUpLink(credits) {
  return request('post', endpoints.topUpLink, {
    data: { customerId: await getCustomerId(), credits },
  })
}

export async function getProfitability() {
  return request('get', endpoints.profitability, { params: { customerId: await getCustomerId() } })
}
