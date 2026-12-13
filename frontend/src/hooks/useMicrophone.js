import { useCallback, useEffect, useRef, useState } from 'react'
import { useObjectUrl } from './useObjectUrl.js'

// Chrome, Edge and Firefox record WebM or Ogg; Safari records MP4.
const MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
]

// Clear enough for speech, and keeps about 15 minutes below Vercel's upload limit of 4.5 MB.
const AUDIO_BITS_PER_SECOND = 32_000

const ERROR_MESSAGES = {
  permission_denied:
    'Microphone access was denied. Allow it in your browser settings, then try again.',
  unavailable:
    'No microphone is available. Check that one is connected and not in use by another app.',
  unsupported: 'This browser does not support audio recording. You can type your answer instead.',
  insecure_context: 'Recording only works over HTTPS or on localhost.',
  recording_failed: 'Recording failed. Please try again.',
  empty_recording: 'No audio was captured. Please record your answer again.',
}

const GET_USER_MEDIA_ERRORS = {
  NotAllowedError: 'permission_denied',
  SecurityError: 'permission_denied',
  NotFoundError: 'unavailable',
  NotReadableError: 'unavailable',
  OverconstrainedError: 'unavailable',
  AbortError: 'unavailable',
}

function getEnvironmentError() {
  // Checked first: browsers hide mediaDevices entirely in insecure contexts.
  if (!window.isSecureContext) return 'insecure_context'
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return 'unsupported'
  return null
}

function stopTracks(stream) {
  stream.getTracks().forEach((track) => track.stop())
}

export function useMicrophone() {
  // idle | requesting_permission | recording | recorded | error
  const [recordingState, setRecordingState] = useState('idle')
  const [audioBlob, setAudioBlob] = useState(null)
  const [recordingDuration, setRecordingDuration] = useState(0) // seconds
  const [error, setError] = useState(null) // { code, message }
  const audioUrl = useObjectUrl(audioBlob)

  // The attempt in progress, from the permission request until the recorder has stopped.
  // Clearing it cancels the attempt: late callbacks compare against it and do nothing.
  const attemptRef = useRef(null)

  // Stops the recorder, timer and microphone of the current attempt, if there is one.
  const releaseAttempt = useCallback(() => {
    const attempt = attemptRef.current
    attemptRef.current = null
    if (!attempt) return

    clearInterval(attempt.timer)
    if (attempt.recorder && attempt.recorder.state !== 'inactive') attempt.recorder.stop()
    if (attempt.stream) stopTracks(attempt.stream)
  }, [])

  const fail = useCallback(
    (code) => {
      releaseAttempt()
      setRecordingDuration(0)
      setError({ code, message: ERROR_MESSAGES[code] })
      setRecordingState('error')
    },
    [releaseAttempt],
  )

  const startRecording = useCallback(async () => {
    if (attemptRef.current) return // already requesting or recording

    setAudioBlob(null)
    setRecordingDuration(0)
    setError(null)

    const environmentError = getEnvironmentError()
    if (environmentError) {
      fail(environmentError)
      return
    }

    const attempt = { stream: null, recorder: null, timer: null, startedAt: 0, stoppedAt: 0 }
    attemptRef.current = attempt
    const isCurrent = () => attemptRef.current === attempt
    setRecordingState('requesting_permission')

    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (cause) {
      if (isCurrent()) fail(GET_USER_MEDIA_ERRORS[cause.name] ?? 'recording_failed')
      return
    }

    // Cancelled while the permission prompt was open: turn the microphone straight off.
    if (!isCurrent()) {
      stopTracks(stream)
      return
    }
    attempt.stream = stream

    try {
      const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(stream, {
        ...(mimeType && { mimeType }),
        audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
      })
      const chunks = []
      attempt.recorder = recorder

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data)
      }

      recorder.onerror = () => {
        if (isCurrent()) fail('recording_failed')
      }

      // Also fires if the microphone is unplugged, which keeps whatever was captured.
      recorder.onstop = () => {
        if (!isCurrent()) return

        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType })
        if (blob.size === 0) {
          fail('empty_recording')
          return
        }

        const stoppedAt = attempt.stoppedAt || performance.now()
        releaseAttempt()
        setRecordingDuration((stoppedAt - attempt.startedAt) / 1000)
        setAudioBlob(blob)
        setRecordingState('recorded')
      }

      recorder.start()
      attempt.startedAt = performance.now()
      attempt.timer = setInterval(() => {
        setRecordingDuration((performance.now() - attempt.startedAt) / 1000)
      }, 250)
      setRecordingState('recording')
    } catch {
      fail('recording_failed')
    }
  }, [fail, releaseAttempt])

  // Finishes the recording and keeps the audio. The blob is ready once the state is "recorded".
  const stopRecording = useCallback(() => {
    const attempt = attemptRef.current
    if (attempt?.recorder?.state !== 'recording') return

    attempt.stoppedAt = performance.now()
    clearInterval(attempt.timer)
    attempt.recorder.stop()
  }, [])

  // Discards the recording, cancelling it first if it is still in progress.
  const deleteRecording = useCallback(() => {
    releaseAttempt()
    setAudioBlob(null)
    setRecordingDuration(0)
    setError(null)
    setRecordingState('idle')
  }, [releaseAttempt])

  useEffect(() => releaseAttempt, [releaseAttempt])

  return {
    startRecording,
    stopRecording,
    deleteRecording,
    audioBlob,
    audioUrl,
    recordingDuration,
    isRecording: recordingState === 'recording',
    recordingState,
    error,
  }
}
