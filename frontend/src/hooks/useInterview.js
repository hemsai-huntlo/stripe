import { useEffect, useReducer, useState } from 'react'
import { QUESTIONS_PER_INTERVIEW } from '../data/interviewQuestions.js'
import { getNextTurn, getSummary } from '../services/interviewService.js'
import { useUsage } from './useUsage.js'

const initialState = {
  interviewId: null,
  status: 'idle', // idle | active | completed
  role: null,
  difficulty: null,
  question: null, // { id, text }, or null while the AI is preparing the next one
  questionError: null,
  history: [], // { question, text, audio: { blob, duration } | null, feedback }
  summary: null,
  summaryError: null,
  startedAt: 0,
  endedAt: 0,
}

function reducer(state, action) {
  switch (action.type) {
    case 'start':
      if (state.status === 'active') return state
      return {
        ...initialState,
        interviewId: action.interviewId,
        status: 'active',
        role: action.role,
        difficulty: action.difficulty,
        startedAt: action.now,
      }

    case 'turnLoaded': {
      const history = state.history.map((entry, index) =>
        index === state.history.length - 1 ? { ...entry, feedback: action.feedback } : entry,
      )
      // The answer count decides when the interview ends, whatever the AI returned.
      if (history.length >= QUESTIONS_PER_INTERVIEW) {
        return { ...state, history, status: 'completed', endedAt: action.now }
      }
      if (!action.question) {
        return { ...state, questionError: 'The AI did not return a question. Please try again.' }
      }
      return {
        ...state,
        history,
        question: { id: `${state.interviewId}/${history.length}`, text: action.question },
      }
    }

    case 'turnFailed':
      return { ...state, questionError: action.message }

    case 'retryQuestion':
      return { ...state, questionError: null }

    case 'submit':
      // The id check ignores a second submit of the same question (e.g. a double click).
      if (state.status !== 'active' || state.question?.id !== action.questionId) return state
      return {
        ...state,
        history: [
          ...state.history,
          { question: state.question, text: action.text, audio: action.audio, feedback: null },
        ],
        question: null,
      }

    case 'end':
      if (state.status !== 'active') return state
      return { ...state, status: 'completed', question: null, questionError: null, endedAt: action.now }

    case 'summaryLoaded':
      return { ...state, summary: action.summary }

    case 'summaryFailed':
      return { ...state, summaryError: action.message }

    case 'retrySummary':
      return { ...state, summaryError: null }

    default:
      return state
  }
}

export function useInterview() {
  const [state, dispatch] = useReducer(reducer, initialState)
  const [now, setNow] = useState(0)
  const { interviewId, status, role, difficulty, question, questionError, history } = state
  const { summary, summaryError, startedAt, endedAt } = state

  // Usage is recorded even when the result itself is no longer wanted.
  const { recordGroqUsage } = useUsage()

  // Ask the AI for the next turn whenever an active interview has no question.
  const needsQuestion = status === 'active' && !question && !questionError

  useEffect(() => {
    if (!needsQuestion) return undefined

    // Ignore the result if the interview ended or restarted in the meantime.
    let ignore = false
    getNextTurn({ role, difficulty, history }).then(
      (turn) => {
        recordGroqUsage(turn.usage, { sessionId: interviewId })
        if (ignore) return
        dispatch({
          type: 'turnLoaded',
          feedback: turn.feedback,
          question: turn.question,
          now: performance.now(),
        })
      },
      (error) => {
        recordGroqUsage(error.usage, { sessionId: interviewId })
        if (!ignore) dispatch({ type: 'turnFailed', message: error.message })
      },
    )

    return () => {
      ignore = true
    }
  }, [needsQuestion, interviewId, role, difficulty, history, recordGroqUsage])

  // Without any answers there is nothing to assess.
  const needsSummary = status === 'completed' && history.length > 0 && !summary && !summaryError

  useEffect(() => {
    if (!needsSummary) return undefined

    let ignore = false
    getSummary({ role, difficulty, history }).then(
      ({ usage, ...result }) => {
        recordGroqUsage(usage, { sessionId: interviewId })
        if (!ignore) dispatch({ type: 'summaryLoaded', summary: result })
      },
      (error) => {
        recordGroqUsage(error.usage, { sessionId: interviewId })
        if (!ignore) dispatch({ type: 'summaryFailed', message: error.message })
      },
    )

    return () => {
      ignore = true
    }
  }, [needsSummary, interviewId, role, difficulty, history, recordGroqUsage])

  useEffect(() => {
    if (status !== 'active') return undefined
    const timer = setInterval(() => setNow(performance.now()), 250)
    return () => clearInterval(timer)
  }, [status])

  const currentTime = status === 'completed' ? endedAt : now

  function submitAnswer({ text = '', audio = null }) {
    const trimmed = text.trim()
    if (status !== 'active' || !question || !trimmed) return false

    dispatch({ type: 'submit', questionId: question.id, text: trimmed, audio })
    return true
  }

  return {
    interviewId,
    status,
    role,
    difficulty,
    question,
    questionError,
    isLoadingQuestion: needsQuestion,
    history,
    // Feedback on the previous answer, shown together with the current question.
    latestFeedback: history.at(-1)?.feedback ?? null,
    summary,
    summaryError,
    isLoadingSummary: needsSummary,
    questionNumber: Math.min(history.length + 1, QUESTIONS_PER_INTERVIEW),
    totalQuestions: QUESTIONS_PER_INTERVIEW,
    elapsedSeconds: status === 'idle' ? 0 : Math.max(0, currentTime - startedAt) / 1000,
    // interviewId is the usage session id: the billing backend's call id, when there is one.
    startInterview: ({ interviewId: id, ...selection }) =>
      dispatch({ type: 'start', ...selection, interviewId: id, now: performance.now() }),
    submitAnswer,
    retryQuestion: () => dispatch({ type: 'retryQuestion' }),
    retrySummary: () => dispatch({ type: 'retrySummary' }),
    endInterview: () => dispatch({ type: 'end', now: performance.now() }),
  }
}
