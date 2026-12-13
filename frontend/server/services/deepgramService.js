import { randomUUID } from 'node:crypto'
import { DeepgramClient } from '@deepgram/sdk'
import { fromProviderError, requireKey, ServiceError } from '../errors.js'

export const getDeepgramModel = () => process.env.DEEPGRAM_MODEL?.trim() || 'nova-3'

let client

// `usage_id` identifies the record when Deepgram does not return a request id.
const usageRecord = (fields) => ({
  provider: 'deepgram',
  operation: 'transcribe',
  usage_id: randomUUID(),
  timestamp: new Date().toISOString(),
  ...fields,
})

export async function transcribe({ buffer, mimeType }) {
  client ??= new DeepgramClient({ apiKey: requireKey('DEEPGRAM_API_KEY') })

  let response
  try {
    response = await client.listen.v1.media.transcribeFile(
      { data: buffer, contentType: mimeType },
      { model: getDeepgramModel(), language: 'en', smart_format: true, punctuate: true },
      { timeoutInSeconds: 60, maxRetries: 1 },
    )
  } catch (error) {
    const serviceError =
      error.statusCode === 400
        ? new ServiceError(
            422,
            'unreadable_audio',
            'Deepgram could not read this recording. Please record again.',
            { cause: error },
          )
        : fromProviderError('Deepgram', 'DEEPGRAM_API_KEY', error)
    serviceError.usage = [
      usageRecord({
        status: 'failed',
        model: getDeepgramModel(),
        request_id: error.body?.request_id ?? null,
        audio_seconds: null,
      }),
    ]
    throw serviceError
  }

  // Anything Deepgram does not report stays null rather than being guessed.
  const alternative = response.results?.channels?.[0]?.alternatives?.[0]
  const metadata = response.metadata
  const duration = metadata?.duration ?? null
  const requestId = metadata?.request_id ?? null
  // model_info also lists helper models; only the speech model has an architecture.
  const speechModel = Object.values(metadata?.model_info ?? {}).find((info) => info.arch)

  return {
    transcript: alternative?.transcript?.trim() ?? '',
    duration,
    confidence: alternative?.confidence ?? null,
    requestId,
    usage: [
      usageRecord({
        status: 'completed',
        model: speechModel?.name ?? getDeepgramModel(),
        request_id: requestId,
        audio_seconds: duration,
      }),
    ],
  }
}
