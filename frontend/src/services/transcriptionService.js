import { postToAi } from './aiClient.js'

const EXTENSIONS = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' }

/**
 * Transcribes a recording with Deepgram, through the AI service.
 *
 * `transcript` is empty when no speech was detected. Metadata is null if Deepgram omits it.
 *
 * @param {Blob} blob
 * @returns {Promise<{ transcript: string, duration: number | null, confidence: number | null,
 *   requestId: string | null, usage: object[] }>}
 */
export function transcribeAudio(blob) {
  const extension = EXTENSIONS[blob.type.split(';')[0]] ?? 'audio'
  const form = new FormData()
  form.append('audio', blob, `answer.${extension}`)
  return postToAi('/transcribe', form)
}
