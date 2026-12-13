import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createUsageTracker } from '../src/services/usageService.js'
import { getUsageRows } from '../src/utils/usageFormatter.js'

const groq = (id, input = 250, output = 80) => ({
  provider: 'groq',
  operation: 'interview_answer',
  request_id: id,
  prompt_tokens: input,
  completion_tokens: output,
  total_tokens: input + output,
})
const deepgram = (id, seconds) => ({ provider: 'deepgram', request_id: id, audio_seconds: seconds })
const speech = (id, kind, characters, speechId = 'a') => ({
  id,
  speechId,
  status: 'started',
  kind,
  characters,
})

function startTracker(callId = 'call_1') {
  const tracker = createUsageTracker()
  tracker.startUsageSession({ callId, customerId: 'cus_1' })
  return tracker
}

test('adds up provider usage across the session', () => {
  const tracker = startTracker()
  tracker.recordGroqUsage(groq('r1'))
  tracker.recordGroqUsage(groq('r2', 1000, 350))
  tracker.recordTranscriptionUsage(deepgram('d1', 12.54), { recordedSeconds: 13 })
  tracker.recordTranscriptionUsage(deepgram('d2', 30.25))
  tracker.recordTTSUsage(speech('s1', 'feedback', 100))
  tracker.recordTTSUsage(speech('s2', 'question', 45))

  const usage = tracker.getSessionUsage()
  assert.equal(usage.audio_seconds, 42.79)
  assert.equal(usage.recorded_seconds, 13)
  assert.equal(usage.input_tokens, 1250)
  assert.equal(usage.output_tokens, 430)
  assert.equal(usage.total_tokens, 1680)
  assert.equal(usage.tts_characters, 145)
  assert.equal(usage.ai_requests, 2)
  assert.equal(usage.transcription_requests, 2)
})

test('counts each provider response once', () => {
  const tracker = startTracker()
  assert.equal(tracker.recordGroqUsage(groq('r1')), true)
  assert.equal(tracker.recordGroqUsage(groq('r1')), false)
  tracker.recordTranscriptionUsage(deepgram('d1', 5))
  tracker.recordTranscriptionUsage(deepgram('d1', 5))
  tracker.recordTTSUsage(speech('s1', 'question', 10))
  tracker.recordTTSUsage(speech('s1', 'question', 10))

  const usage = tracker.getSessionUsage()
  assert.equal(usage.input_tokens, 250)
  assert.equal(usage.audio_seconds, 5)
  assert.equal(usage.tts_characters, 10)
  assert.equal(new Set(tracker.getUsageEvents().map((event) => event.event_id)).size, 3)
})

test('records missing provider usage as missing, not as an amount', () => {
  const tracker = startTracker()
  tracker.recordTranscriptionUsage(deepgram('d1', null))
  tracker.recordGroqUsage({ provider: 'groq', request_id: null, usage_id: 'u1' })

  const usage = tracker.getSessionUsage()
  assert.equal(usage.missing_usage_reports, 2)
  assert.equal(usage.audio_seconds, 0)
  assert.equal(tracker.getUsageEvents()[0].audio_seconds, null)
})

test('keeps replays and cancelled speech apart', () => {
  const tracker = startTracker()
  tracker.recordTTSUsage(speech('b:0', 'replay', 30, 'b'))
  tracker.recordTTSUsage(speech('b:1', 'replay', 20, 'b'))
  tracker.recordTTSUsage({ id: 'c', speechId: 'c', status: 'cancelled', characters: 70 })

  const usage = tracker.getSessionUsage()
  assert.equal(usage.tts_replays, 1)
  assert.equal(usage.tts_replay_characters, 50)
  assert.equal(usage.tts_characters, 50)
  assert.equal(usage.tts_cancelled, 1)
  assert.equal(usage.tts_cancelled_characters, 70)
})

test('reports only the usage since the previous turn, and never an empty turn', () => {
  const tracker = startTracker()
  assert.equal(tracker.takeTurnReport(), null)
  tracker.recordGroqUsage(groq('r1'))
  const first = tracker.takeTurnReport()
  assert.equal(first.turnId, 't_1')
  assert.deepEqual(first.requestIds, ['r1'])
  assert.equal(tracker.takeTurnReport(), null)

  tracker.recordGroqUsage(groq('r2', 10, 5))
  const second = tracker.takeTurnReport()
  assert.equal(second.turnId, 't_2')
  assert.equal(second.usage.input_tokens, 10)
})

test('starts a new interview from zero and keeps late usage with the old one', () => {
  const tracker = startTracker('call_1')
  tracker.recordGroqUsage(groq('r1'))
  tracker.startUsageSession({ callId: 'call_2' })
  assert.equal(tracker.getSessionUsage().input_tokens, 0)

  tracker.recordGroqUsage(groq('r2'), { sessionId: 'call_1' })
  assert.equal(tracker.getSessionUsage().input_tokens, 0)
  assert.equal(tracker.getSessionUsage('call_1').input_tokens, 500)
})

test('keeps usage after the interview ends, until reset', () => {
  const tracker = startTracker()
  tracker.recordGroqUsage(groq('r1'))
  tracker.endUsageSession()
  assert.ok(tracker.getSessionUsage().ended_at)
  assert.equal(tracker.getSessionUsage().input_tokens, 250)
  tracker.resetUsage()
  assert.equal(tracker.getSessionUsage().input_tokens, 0)
})

test('a session without a backend call is marked local and is never reported', () => {
  const tracker = startTracker(null)
  tracker.recordGroqUsage(groq('r1'))
  const usage = tracker.getSessionUsage()
  assert.match(usage.session_id, /^local-/)
  assert.equal(usage.call_id, null)
  assert.equal(tracker.takeTurnReport(), null)
})

test('formats the usage panel', () => {
  const started = '2026-01-01T00:00:00.000Z'
  const tracker = startTracker()
  const usage = { ...tracker.getSessionUsage(), started_at: started, audio_seconds: 42.5, input_tokens: 1250 }
  const rows = getUsageRows(usage, Date.parse(started) + 205_000)
  assert.deepEqual(rows.slice(0, 3).map((row) => row.value), ['03:25', '42.50 sec', '1,250'])
})
