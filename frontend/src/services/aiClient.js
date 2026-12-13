import axios from 'axios'

// The AI service holds the provider keys. In development, the Vite proxy forwards these requests to it.
const client = axios.create({ baseURL: '/api/ai', timeout: 90_000 })

// Returns the response body. On failure, throws an Error with a displayable message and the
// `usage` of any provider requests that were made before the failure.
export async function postToAi(path, body) {
  try {
    const { data } = await client.post(path, body)
    return data
  } catch (cause) {
    const data = cause.response?.data
    let fallback = 'Could not reach the AI service. Check that it is running, then try again.'
    if (cause.code === 'ECONNABORTED' || cause.response?.status === 504) {
      fallback = 'The AI service took too long to respond. Please try again.'
    } else if (cause.response?.status === 413) {
      fallback = 'The recording is too long to upload. Please record a shorter answer.'
    }
    const error = new Error(data?.error?.message ?? fallback, { cause })
    error.usage = data?.usage ?? []
    throw error
  }
}
