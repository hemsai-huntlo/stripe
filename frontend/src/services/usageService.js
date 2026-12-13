// Measures the AI usage of each interview session. It has no React or network code: it receives
// the usage that providers reported, ignores repeats, and keeps session totals.

const METRICS = ['audio_seconds', 'input_tokens', 'output_tokens', 'total_tokens', 'tts_characters']

// The shape returned by getSessionUsage().
export const EMPTY_USAGE = Object.freeze({
  session_id: null,
  call_id: null, // from the billing backend; null when the session is measured but not billed
  customer_id: null,
  started_at: null,
  ended_at: null,

  audio_seconds: 0, // reported by Deepgram
  input_tokens: 0, // reported by Groq
  output_tokens: 0,
  total_tokens: 0,
  tts_characters: 0, // characters whose playback started

  ai_requests: 0,
  transcription_requests: 0,
  failed_requests: 0,
  missing_usage_reports: 0, // requests that the provider gave no usage for

  recorded_seconds: 0, // local microphone time of transcribed recordings; never billed
  tts_question_characters: 0,
  tts_feedback_characters: 0,
  tts_replay_characters: 0,
  tts_replays: 0,
  tts_cancelled: 0,
  tts_cancelled_characters: 0, // requested, but never played
})

// Returns null for anything that is not a usable amount, so it is never mistaken for a real zero.
const amount = (value) => (Number.isFinite(value) && value >= 0 ? value : null)

export function createUsageTracker({
  now = () => new Date().toISOString(),
  createId = () => crypto.randomUUID(),
} = {}) {
  const sessions = new Map() // session_id -> { usage, events, unreported, seen, turns, isClosed }
  const listeners = new Set()
  let currentId = null

  const find = (sessionId) => sessions.get(sessionId ?? currentId)

  function update(session, changes) {
    session.usage = { ...session.usage, ...changes }
    listeners.forEach((listener) => listener())
  }

  function add(session, increments) {
    const changes = {}
    for (const [key, value] of Object.entries(increments)) {
      changes[key] = session.usage[key] + (value ?? 0)
    }
    update(session, changes)
  }

  // Adds one event unless it was already recorded. Returns whether it was added.
  function addEvent(sessionId, key, details, counters) {
    const session = find(sessionId)
    if (!session || session.seen.has(key)) return false
    session.seen.add(key)

    const event = {
      event_id: createId(),
      session_id: session.usage.session_id,
      call_id: session.usage.call_id,
      customer_id: session.usage.customer_id,
      audio_seconds: null,
      input_tokens: null,
      output_tokens: null,
      total_tokens: null,
      tts_characters: null,
      ...details,
      timestamp: details.timestamp ?? now(),
    }
    session.events.push(event)
    session.unreported.push(event)
    add(session, {
      ...Object.fromEntries(METRICS.map((metric) => [metric, event[metric]])),
      ...counters,
    })
    return true
  }

  const providerKey = (record) =>
    `${record.provider}:${record.request_id ?? record.usage_id ?? createId()}`

  const providerDetails = ({ provider, operation, model, status, request_id, timestamp }) => ({
    provider,
    operation,
    model: model ?? null,
    status: status ?? 'completed',
    request_id: request_id ?? null,
    timestamp,
  })

  return {
    // Without a callId the session gets a local id, which must never be used for billing.
    startUsageSession({ callId = null, customerId = null } = {}) {
      const sessionId = callId ?? `local-${createId()}`
      sessions.set(sessionId, {
        usage: {
          ...EMPTY_USAGE,
          session_id: sessionId,
          call_id: callId,
          customer_id: customerId,
        },
        events: [],
        unreported: [],
        seen: new Set(),
        turns: 0,
        isClosed: false,
      })
      currentId = sessionId
      update(find(), { started_at: now() })
      return sessionId
    },

    recordTranscriptionUsage(record, { sessionId, recordedSeconds } = {}) {
      const audioSeconds = amount(record.audio_seconds)
      const isFailed = record.status === 'failed'
      return addEvent(
        sessionId,
        providerKey(record),
        { ...providerDetails(record), audio_seconds: audioSeconds },
        {
          transcription_requests: 1,
          failed_requests: isFailed ? 1 : 0,
          missing_usage_reports: !isFailed && audioSeconds === null ? 1 : 0,
          recorded_seconds: amount(recordedSeconds),
        },
      )
    },

    recordGroqUsage(record, { sessionId } = {}) {
      const tokens = {
        input_tokens: amount(record.prompt_tokens),
        output_tokens: amount(record.completion_tokens),
        total_tokens: amount(record.total_tokens),
      }
      return addEvent(
        sessionId,
        providerKey(record),
        { ...providerDetails(record), ...tokens },
        {
          ai_requests: 1,
          failed_requests: record.status === 'failed' ? 1 : 0,
          missing_usage_reports: Object.values(tokens).includes(null) ? 1 : 0,
        },
      )
    },

    // status "started": playback of `characters` began. status "cancelled": the rest of the speech
    // (`characters`, possibly 0) will not be played.
    recordTTSUsage({ id, speechId, status, kind, characters }, { sessionId } = {}) {
      const session = find(sessionId)
      const count = amount(characters)
      if (!session || count === null) return false

      const key = `browser:${status}:${id}`
      if (status === 'cancelled') {
        if (session.seen.has(key)) return false
        session.seen.add(key)
        add(session, { tts_cancelled: 1, tts_cancelled_characters: count })
        return true
      }

      const replayKey = `replay:${speechId}`
      const isNewReplay = kind === 'replay' && !session.seen.has(replayKey)
      const isAdded = addEvent(
        sessionId,
        key,
        {
          provider: 'browser',
          operation: `speech_${kind}`,
          model: null,
          status: 'completed',
          request_id: null,
          tts_characters: count,
        },
        { [`tts_${kind}_characters`]: count, tts_replays: isNewReplay ? 1 : 0 },
      )
      if (isAdded && isNewReplay) session.seen.add(replayKey)
      return isAdded
    },

    getSessionUsage: (sessionId) => find(sessionId)?.usage ?? EMPTY_USAGE,
    getUsageEvents: (sessionId) => [...(find(sessionId)?.events ?? [])],

    // Combines the events since the previous report into one, as POST /calls/:callId/usage expects.
    // Returns null when there is nothing to bill: the backend charges at least 1 credit per report.
    takeTurnReport(sessionId) {
      const session = find(sessionId)
      if (!session?.usage.call_id) return null

      const events = session.unreported
      session.unreported = []
      const total = (metric) => events.reduce((sum, event) => sum + (event[metric] ?? 0), 0)
      const usage = {
        audio_seconds: total('audio_seconds'),
        input_tokens: total('input_tokens'),
        output_tokens: total('output_tokens'),
        tts_characters: total('tts_characters'),
      }
      if (Object.values(usage).every((value) => value === 0)) return null

      session.turns += 1
      return {
        callId: session.usage.call_id,
        turnId: `t_${session.turns}`,
        usage,
        // Not part of the billing request; kept to reconcile a turn with provider records.
        eventIds: events.map((event) => event.event_id),
        requestIds: events.map((event) => event.request_id).filter(Boolean),
      }
    },

    // Stops the session clock. Usage that arrives later is still recorded.
    endUsageSession(sessionId) {
      const session = find(sessionId)
      if (session && !session.usage.ended_at) update(session, { ended_at: now() })
    },

    // Marks the session as fully reported. Returns false if it was already closed.
    closeUsageSession(sessionId) {
      const session = find(sessionId)
      if (!session || session.isClosed) return false
      session.isClosed = true
      return true
    },

    isClosed: (sessionId) => find(sessionId)?.isClosed ?? false,

    // Clears the displayed session. Late usage of earlier sessions is still recorded under their id.
    resetUsage() {
      currentId = null
      listeners.forEach((listener) => listener())
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
