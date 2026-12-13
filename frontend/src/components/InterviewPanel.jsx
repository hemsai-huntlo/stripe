import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  DIFFICULTY_LEVELS,
  INTERVIEW_ROLES,
  MAX_ANSWER_LENGTH,
} from '../data/interviewQuestions.js'
import { useMicrophone } from '../hooks/useMicrophone.js'
import { useTextToSpeech } from '../hooks/useTextToSpeech.js'
import { useTranscription } from '../hooks/useTranscription.js'
import { useUsage } from '../hooks/useUsage.js'
import { formatDuration } from '../utils/formatDuration.js'
import AudioPreview from './AudioPreview.jsx'
import ConversationHistory from './ConversationHistory.jsx'
import InterviewSummary from './InterviewSummary.jsx'
import MicrophoneButton from './MicrophoneButton.jsx'
import SpeechControls from './SpeechControls.jsx'

function SelectField({ id, label, options, value, onChange, disabled }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        className="field"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      >
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </div>
  )
}

function getStatusText({ interview, microphone, transcription, speech }) {
  if (microphone.isRecording) return 'Recording...'
  if (transcription.status === 'transcribing') return 'Transcribing...'
  if (interview.isLoadingQuestion) {
    return interview.history.length === 0 ? 'Generating question...' : 'Evaluating answer...'
  }
  if (interview.isLoadingSummary) return 'Generating interview summary...'
  if (
    interview.questionError ||
    interview.summaryError ||
    microphone.error ||
    transcription.status === 'error'
  ) {
    return 'Error'
  }
  if (interview.status === 'completed') return 'Interview completed'
  if (speech.isSpeaking) return 'AI Speaking...'
  return 'Ready'
}

export default function InterviewPanel({ interview }) {
  const [role, setRole] = useState(INTERVIEW_ROLES[0])
  const [difficulty, setDifficulty] = useState(DIFFICULTY_LEVELS[0])
  const [answer, setAnswer] = useState('')
  const [isStarting, setIsStarting] = useState(false)
  const isStartingRef = useRef(false) // blocks a second click before the button is disabled
  const [startError, setStartError] = useState(null)
  const { startUsageSession, recordTranscriptionUsage, recordTTSUsage } = useUsage()
  const microphone = useMicrophone()
  const speech = useTextToSpeech({ onUsage: handleSpeechUsage })
  const playedQuestionRef = useRef(null) // id of the last question that was read aloud
  const lastTranscriptRef = useRef('')
  const transcription = useTranscription({
    audioBlob: microphone.audioBlob,
    recordedSeconds: microphone.recordingDuration,
    interviewId: interview.interviewId,
    onTranscript: handleTranscript,
    onUsage: recordTranscriptionUsage,
  })

  const isActive = interview.status === 'active'
  const isCompleted = interview.status === 'completed'
  const canAnswer = isActive && Boolean(interview.question)
  const isMicrophoneBusy =
    microphone.isRecording || microphone.recordingState === 'requesting_permission'
  const isTranscribing = transcription.status === 'transcribing'
  const isTooLong = answer.trim().length > MAX_ANSWER_LENGTH
  const canSubmit =
    canAnswer && !isMicrophoneBusy && !isTranscribing && !isTooLong && Boolean(answer.trim())

  // Read each new question aloud once, after the feedback on the previous answer.
  const questionId = interview.question?.id
  const speakNewQuestion = useEffectEvent(() => {
    speech.speak([
      { kind: 'feedback', text: interview.latestFeedback },
      { kind: 'question', text: interview.question.text },
    ])
  })
  useEffect(() => {
    if (questionId) speakNewQuestion()
  }, [questionId])

  function handleSpeechUsage(record) {
    if (record.kind === 'question') playedQuestionRef.current = questionId
    recordTTSUsage(record, { sessionId: interview.interviewId })
  }

  // If the question was muted or blocked before, this is its first playback and not a replay.
  function handleReplay() {
    const kind = playedQuestionRef.current === questionId ? 'replay' : 'question'
    speech.speak([{ kind, text: interview.question.text }])
  }

  // A new transcript replaces the previous one, but is added after anything the user typed.
  function handleTranscript(transcript) {
    const current = answer.trim()
    const isReplaceable = !current || current === lastTranscriptRef.current
    setAnswer(isReplaceable ? transcript : `${current} ${transcript}`)
    lastTranscriptRef.current = transcript
  }

  function clearDraft() {
    setAnswer('')
    lastTranscriptRef.current = ''
    microphone.deleteRecording()
  }

  function handleRecord() {
    speech.stopSpeaking() // so the microphone does not pick up the AI voice
    microphone.startRecording()
  }

  // The usage session comes first, so that the billing backend can refuse the interview and all
  // usage can be charged to its call.
  async function handleStart() {
    if (isStartingRef.current) return
    isStartingRef.current = true
    speech.stopSpeaking()
    clearDraft()
    setStartError(null)
    setIsStarting(true)
    try {
      const sessionId = await startUsageSession()
      interview.startInterview({ role, difficulty, interviewId: sessionId })
    } catch (error) {
      setStartError(
        error.code === 'insufficient_funds'
          ? 'Your balance is empty. Top up to start an interview.'
          : error.message,
      )
    } finally {
      isStartingRef.current = false
      setIsStarting(false)
    }
  }

  function handleEnd() {
    speech.stopSpeaking()
    clearDraft()
    interview.endInterview()
  }

  function handleSubmit(event) {
    event.preventDefault()
    if (!canSubmit) return

    const audio = microphone.audioBlob && {
      blob: microphone.audioBlob,
      duration: microphone.recordingDuration,
    }
    if (interview.submitAnswer({ text: answer, audio })) {
      speech.stopSpeaking()
      clearDraft()
    }
  }

  return (
    <div className="space-y-4">
      <section className="card space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            id="role"
            label="Interview role"
            options={INTERVIEW_ROLES}
            value={role}
            onChange={setRole}
            disabled={isActive}
          />
          <SelectField
            id="difficulty"
            label="Difficulty"
            options={DIFFICULTY_LEVELS}
            value={difficulty}
            onChange={setDifficulty}
            disabled={isActive}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary" onClick={handleStart} disabled={isActive || isStarting}>
            {isCompleted ? 'Start New Interview' : 'Start Interview'}
          </button>
          <button type="button" className="btn-secondary" onClick={handleEnd} disabled={!isActive}>
            End Interview
          </button>
          <span className="text-sm text-gray-600 sm:ml-auto">
            Time: {formatDuration(interview.elapsedSeconds)}
          </span>
        </div>
        {startError && (
          <p role="alert" className="text-sm text-red-600">
            {startError}
          </p>
        )}
        <p role="status" className="text-sm text-gray-600">
          Status: {getStatusText({ interview, microphone, transcription, speech })}
        </p>
      </section>

      {isCompleted ? (
        <InterviewSummary
          role={interview.role}
          difficulty={interview.difficulty}
          answeredCount={interview.history.length}
          totalQuestions={interview.totalQuestions}
          durationSeconds={interview.elapsedSeconds}
          summary={interview.summary}
          error={interview.summaryError}
          onRetry={interview.retrySummary}
        />
      ) : (
        <section className="card">
          <div className="flex justify-between gap-4 text-sm">
            <h2 className="font-medium">AI question</h2>
            {isActive && (
              <span className="text-gray-600">
                Question {interview.questionNumber} of {interview.totalQuestions}
              </span>
            )}
          </div>
          <div className="mt-2" aria-live="polite">
            {interview.question && (
              <div className="space-y-2">
                {interview.latestFeedback && (
                  <p className="text-sm text-gray-600">
                    <span className="font-medium">Feedback:</span> {interview.latestFeedback}
                  </p>
                )}
                <p>{interview.question.text}</p>
              </div>
            )}
            {!isActive && (
              <p className="text-gray-600">Your interview question will appear here.</p>
            )}
            {interview.isLoadingQuestion && (
              <p className="text-gray-600">
                {interview.history.length === 0 ? 'Generating question...' : 'Evaluating answer...'}
              </p>
            )}
            {interview.questionError && (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm text-red-600">{interview.questionError}</p>
                <button type="button" className="btn-secondary" onClick={interview.retryQuestion}>
                  Try Again
                </button>
              </div>
            )}
          </div>
          {isActive && (
            <div className="mt-4">
              <SpeechControls
                speech={speech}
                onReplay={handleReplay}
                canReplay={canAnswer && !isMicrophoneBusy}
              />
            </div>
          )}
        </section>
      )}

      <ConversationHistory history={interview.history} />

      {!isCompleted && (
        <form className="card space-y-3" onSubmit={handleSubmit}>
          <label htmlFor="answer" className="block text-sm font-medium">
            Your answer
          </label>
          <textarea
            id="answer"
            className="field"
            rows={4}
            placeholder="Type your answer here, or record it."
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            disabled={!canAnswer}
          />
          {isTooLong && (
            <p role="alert" className="text-sm text-red-600">
              Answers can have up to {MAX_ANSWER_LENGTH} characters. Please shorten yours.
            </p>
          )}
          <AudioPreview
            src={microphone.audioUrl}
            duration={microphone.recordingDuration}
            onDelete={microphone.deleteRecording}
          />
          {isTranscribing && <p className="text-sm text-gray-600">Transcribing...</p>}
          {transcription.status === 'empty' && (
            <p role="alert" className="text-sm text-red-600">
              No speech was detected. Record again or type your answer.
            </p>
          )}
          {transcription.status === 'error' && (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-sm text-red-600">
                {transcription.error} You can also type your answer.
              </p>
              <button type="button" className="btn-secondary" onClick={transcription.retry}>
                Retry Transcription
              </button>
            </div>
          )}
          {microphone.error && (
            <p role="alert" className="text-sm text-red-600">
              {microphone.error.message}
            </p>
          )}
          <div className="flex flex-wrap justify-between gap-3">
            <MicrophoneButton
              recordingState={microphone.recordingState}
              duration={microphone.recordingDuration}
              onStart={handleRecord}
              onStop={microphone.stopRecording}
              disabled={!canAnswer || isTranscribing}
            />
            <button type="submit" className="btn-primary" disabled={!canSubmit}>
              Submit Answer
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
