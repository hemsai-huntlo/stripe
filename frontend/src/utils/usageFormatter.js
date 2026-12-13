import { formatDuration } from './formatDuration.js'
import { formatAmount } from './formatMoney.js'

const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const seconds = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export const formatCount = (value) => integer.format(value)
export const formatSeconds = (value) => `${seconds.format(value)} sec`

// `now` is in ms. Returns 0 before the first interview.
export function getDurationSeconds({ started_at: startedAt, ended_at: endedAt }, now) {
  if (!startedAt) return 0
  return Math.max(0, (endedAt ? Date.parse(endedAt) : now) - Date.parse(startedAt)) / 1000
}

export function getUsageRows(usage, now) {
  return [
    { label: 'Interview Duration', value: formatDuration(getDurationSeconds(usage, now)) },
    { label: 'Audio Processed', value: formatSeconds(usage.audio_seconds) },
    { label: 'Input Tokens', value: formatCount(usage.input_tokens) },
    { label: 'Output Tokens', value: formatCount(usage.output_tokens) },
    { label: 'Total Tokens', value: formatCount(usage.total_tokens) },
    { label: 'TTS Characters', value: formatCount(usage.tts_characters) },
    { label: 'AI Requests', value: formatCount(usage.ai_requests) },
    { label: 'Transcriptions', value: formatCount(usage.transcription_requests) },
  ]
}

export const formatSessionCost = (cost, currency) =>
  cost === null ? 'Pending' : formatAmount(cost, currency)
