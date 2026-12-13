import { useEffect, useEffectEvent, useState } from 'react'
import { transcribeAudio } from '../services/transcriptionService.js'

/**
 * Transcribes each new recording once, as soon as it is available.
 *
 * recordedSeconds is the local length of the recording, kept only for comparison with the duration
 * that Deepgram reports.
 *
 * status: idle | transcribing | done | empty (no speech detected) | error
 */
export function useTranscription({
  audioBlob,
  recordedSeconds,
  interviewId,
  onTranscript,
  onUsage,
}) {
  const [result, setResult] = useState(null) // { blob, status, error }
  const [attempt, setAttempt] = useState(0)

  const handleTranscript = useEffectEvent(onTranscript)
  const handleUsage = useEffectEvent(onUsage)
  const getRecordedSeconds = useEffectEvent(() => recordedSeconds)

  useEffect(() => {
    if (!audioBlob) return undefined

    // Set once the recording is replaced or deleted, so a late result cannot overwrite a newer one.
    let ignore = false
    const usageOptions = { sessionId: interviewId, recordedSeconds: getRecordedSeconds() }
    transcribeAudio(audioBlob).then(
      ({ transcript, usage }) => {
        handleUsage(usage, usageOptions)
        if (ignore) return
        setResult({ blob: audioBlob, status: transcript ? 'done' : 'empty', error: null })
        if (transcript) handleTranscript(transcript)
      },
      (error) => {
        handleUsage(error.usage, usageOptions)
        if (!ignore) setResult({ blob: audioBlob, status: 'error', error: error.message })
      },
    )

    return () => {
      ignore = true
    }
  }, [audioBlob, interviewId, attempt])

  const current = result?.blob === audioBlob ? result : null
  let status = 'idle'
  if (audioBlob) status = current?.status ?? 'transcribing'

  function retry() {
    if (status !== 'error') return
    setResult(null)
    setAttempt((count) => count + 1)
  }

  return { status, error: current?.error ?? null, retry }
}
