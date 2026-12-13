// The AI service: keeps the Groq and Deepgram keys out of the browser.
// It is separate from the billing backend. index.js runs it locally, and ../api/ai.js on Vercel.
import express from 'express'
import { ServiceError } from './errors.js'
import interviewRoutes from './routes/interview.js'
import transcriptionRoutes from './routes/transcription.js'
import { getDeepgramModel } from './services/deepgramService.js'
import { getGroqModel } from './services/groqService.js'

const app = express()
app.use(express.json({ limit: '200kb' }))

// Reports only whether each key is present, never its value.
app.get('/api/ai/health', (req, res) => {
  const groq = Boolean(process.env.GROQ_API_KEY?.trim())
  const deepgram = Boolean(process.env.DEEPGRAM_API_KEY?.trim())
  res.json({
    status: groq && deepgram ? 'ok' : 'missing_credentials',
    groq: { configured: groq, model: getGroqModel() },
    deepgram: { configured: deepgram, model: getDeepgramModel() },
  })
})

app.use('/api/ai', transcriptionRoutes, interviewRoutes)

app.use((req, res) => {
  res.status(404).json({ error: { code: 'not_found', message: 'Not found.' }, usage: [] })
})

// Express recognises error handlers by their four parameters.
app.use((error, req, res, next) => {
  if (res.headersSent) {
    next(error)
    return
  }

  let response = error
  if (!(error instanceof ServiceError)) {
    // body-parser errors (bad JSON, body too large) carry a 4xx status.
    response =
      error.status >= 400 && error.status < 500
        ? new ServiceError(error.status, 'invalid_request', 'The request could not be read.')
        : new ServiceError(500, 'internal_error', 'Something went wrong in the AI service.')
  }

  const cause = error.cause ?? error
  const providerStatus = cause.status ?? cause.statusCode
  console.error(
    `${req.method} ${req.path} failed: ${response.code}`,
    providerStatus ? `(status ${providerStatus})` : `(${cause.name}: ${cause.message})`,
  )
  res.status(response.status).json({
    error: { code: response.code, message: response.message },
    usage: response.usage,
  })
})

export default app
