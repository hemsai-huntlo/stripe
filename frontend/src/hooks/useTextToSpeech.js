import { useCallback, useEffect, useRef, useState } from 'react'

const isSupported = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window

const PREFERRED_LANGUAGES = ['en-in', 'en-us']
const MAX_CHUNK_LENGTH = 200
// If nothing has started by then, the browser is most likely blocking automatic playback.
const START_TIMEOUT_MS = 4000

const languageOf = (voice) => voice.lang.toLowerCase().replace('_', '-')

// Best natural-sounding voice in a preferred language, then any preferred one, then any English one.
function pickVoice() {
  const rank = (voice) => {
    const language = PREFERRED_LANGUAGES.indexOf(languageOf(voice))
    if (language < 0) return 10
    const isNatural = /natural|google|premium|enhanced|siri/i.test(voice.name)
    return (isNatural ? 0 : 2) + language
  }
  return window.speechSynthesis
    .getVoices()
    .filter((voice) => /^en\b/.test(languageOf(voice)))
    .sort((a, b) => rank(a) - rank(b))[0]
}

// Chrome cuts off long utterances, so text is queued as chunks of whole sentences.
function splitText(text) {
  const sentences = text.match(/.+?(?:[.!?](?=\s)|$)\s*/gs) ?? [text]
  const chunks = ['']
  for (const sentence of sentences) {
    const last = chunks.length - 1
    if (chunks[last] && chunks[last].length + sentence.length > MAX_CHUNK_LENGTH) {
      chunks.push(sentence)
    } else {
      chunks[last] += sentence
    }
  }
  return chunks
}

/**
 * Reads text aloud with the browser's speech synthesis. speak() takes [{ kind, text }], where kind
 * is question, feedback or replay.
 *
 * onUsage receives { id, speechId, status: 'started', kind, characters } each time playback of a
 * chunk of text begins, and { id, speechId, status: 'cancelled', characters } if speech is stopped
 * or fails, with the number of characters that were never played.
 */
export function useTextToSpeech({ onUsage } = {}) {
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [isBlocked, setIsBlocked] = useState(false) // needs a click to play

  // The speech in progress. Clearing it makes late events from cancelled speech do nothing.
  // It also keeps the utterances referenced: Chrome drops their events if they are collected.
  const runRef = useRef(null)
  const isMutedRef = useRef(false)
  const onUsageRef = useRef(onUsage)

  useEffect(() => {
    onUsageRef.current = onUsage
  }, [onUsage])

  const finish = useCallback((isCompleted) => {
    const run = runRef.current
    runRef.current = null
    if (!run) return

    clearTimeout(run.startTimer)
    clearTimeout(run.blockedTimer)
    setIsSpeaking(false)
    if (isCompleted || run.unplayed === null) return
    onUsageRef.current?.({
      id: run.id,
      speechId: run.id,
      status: 'cancelled',
      characters: run.unplayed,
    })
  }, [])

  const stopSpeaking = useCallback(() => {
    if (!isSupported) return
    finish(false)
    window.speechSynthesis.cancel()
  }, [finish])

  const speak = useCallback(
    (segments) => {
      const chunks = segments
        .filter(({ text }) => text?.trim())
        .flatMap(({ kind, text }) => splitText(text.trim()).map((chunk) => ({ kind, chunk })))
      if (!isSupported || chunks.length === 0 || isMutedRef.current) return

      stopSpeaking()
      setIsBlocked(false)

      const run = {
        id: `tts-${crypto.randomUUID()}`,
        utterances: [],
        unplayed: null, // characters not played yet; null until the browser has been asked to speak
        startTimer: null,
        blockedTimer: null,
      }
      runRef.current = run
      const isCurrent = () => runRef.current === run

      // Some browsers drop speech that is queued in the same tick as cancel().
      run.startTimer = setTimeout(() => {
        const voice = pickVoice()
        run.utterances = chunks.map(({ kind, chunk }, index) => {
          const utterance = new SpeechSynthesisUtterance(chunk)
          if (voice) utterance.voice = voice
          utterance.lang = voice?.lang ?? 'en-US'
          utterance.rate = 1
          utterance.onstart = () => {
            if (!isCurrent()) return
            clearTimeout(run.blockedTimer)
            setIsBlocked(false)
            setIsSpeaking(true)
            run.unplayed -= chunk.length
            onUsageRef.current?.({
              id: `${run.id}:${index}`,
              speechId: run.id,
              status: 'started',
              kind,
              characters: chunk.length,
            })
          }
          utterance.onerror = (event) => {
            if (!isCurrent()) return
            if (event.error === 'not-allowed') setIsBlocked(true)
            finish(false)
            window.speechSynthesis.cancel()
          }
          return utterance
        })
        run.utterances.at(-1).onend = () => {
          if (isCurrent()) finish(true)
        }

        run.unplayed = chunks.reduce((total, { chunk }) => total + chunk.length, 0)
        run.blockedTimer = setTimeout(() => setIsBlocked(true), START_TIMEOUT_MS)
        run.utterances.forEach((utterance) => window.speechSynthesis.speak(utterance))
      }, 50)
    },
    [finish, stopSpeaking],
  )

  const toggleMute = useCallback(() => {
    isMutedRef.current = !isMutedRef.current
    setIsMuted(isMutedRef.current)
    if (isMutedRef.current) {
      stopSpeaking()
      setIsBlocked(false)
    }
  }, [stopSpeaking])

  useEffect(() => {
    if (!isSupported) return undefined
    window.speechSynthesis.getVoices() // voices load asynchronously; this starts it early

    // Speech can outlive the page, so also stop it on reload and tab close.
    window.addEventListener('pagehide', stopSpeaking)
    return () => {
      window.removeEventListener('pagehide', stopSpeaking)
      stopSpeaking()
    }
  }, [stopSpeaking])

  return { speak, stopSpeaking, toggleMute, isSpeaking, isMuted, isSupported, isBlocked }
}
