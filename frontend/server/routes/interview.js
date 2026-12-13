import { Router } from 'express'
import {
  DIFFICULTY_LEVELS,
  INTERVIEW_ROLES,
  MAX_ANSWER_LENGTH,
  QUESTIONS_PER_INTERVIEW,
} from '../../src/data/interviewQuestions.js'
import { ServiceError } from '../errors.js'
import { evaluateAnswer, startInterview, summarizeInterview } from '../services/groqService.js'

const invalid = (message) => new ServiceError(400, 'invalid_request', message)

function readSelection(body) {
  const { role, difficulty } = body ?? {}
  if (!INTERVIEW_ROLES.includes(role)) throw invalid('Unknown interview role.')
  if (!DIFFICULTY_LEVELS.includes(difficulty)) throw invalid('Unknown difficulty.')
  return { role, difficulty }
}

function readText(value, name) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) throw invalid(`Every history entry needs a non-empty ${name}.`)
  if (text.length > MAX_ANSWER_LENGTH) {
    throw invalid(`The ${name} is longer than ${MAX_ANSWER_LENGTH} characters.`)
  }
  return text
}

function readHistory(body) {
  const history = body?.history
  if (!Array.isArray(history) || history.length < 1 || history.length > QUESTIONS_PER_INTERVIEW) {
    throw invalid(`history must contain 1 to ${QUESTIONS_PER_INTERVIEW} answered questions.`)
  }
  return history.map((entry) => ({
    question: readText(entry?.question, 'question'),
    answer: readText(entry?.answer, 'answer'),
    feedback: entry?.feedback ? readText(entry.feedback, 'feedback') : null,
  }))
}

const router = Router()

router.post('/start', async (req, res) => {
  res.json(await startInterview(readSelection(req.body)))
})

router.post('/answer', async (req, res) => {
  res.json(await evaluateAnswer({ ...readSelection(req.body), history: readHistory(req.body) }))
})

router.post('/summary', async (req, res) => {
  res.json(await summarizeInterview({ ...readSelection(req.body), history: readHistory(req.body) }))
})

export default router
