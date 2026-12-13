import { postToAi } from './aiClient.js'

// Sends only text to the AI service: no audio blobs or object URLs.
function toRequest({ role, difficulty, history }) {
  return {
    role,
    difficulty,
    history: history.map((entry) => ({
      question: entry.question.text,
      answer: entry.text,
      feedback: entry.feedback,
    })),
  }
}

/**
 * Returns feedback on the latest answer (null before the first one) and the next question
 * (null after the last answer).
 *
 * @param {object} params
 * @param {string} params.role
 * @param {string} params.difficulty
 * @param {Array<{ question: { text: string }, text: string, feedback: string | null }>} params.history
 * @returns {Promise<{ feedback: string | null, question: string | null, usage: object[] }>}
 */
export function getNextTurn({ role, difficulty, history }) {
  return history.length === 0
    ? postToAi('/start', { role, difficulty })
    : postToAi('/answer', toRequest({ role, difficulty, history }))
}

/**
 * Returns an AI assessment of the submitted answers. Needs at least one answer.
 *
 * @returns {Promise<{ score: number, overallFeedback: string, strengths: string[],
 *   improvements: string[], recommendedTopics: string[], usage: object[] }>}
 */
export function getSummary({ role, difficulty, history }) {
  return postToAi('/summary', toRequest({ role, difficulty, history }))
}
