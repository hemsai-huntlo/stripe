// An error that is safe to show to the user. `usage` lists provider requests that were
// still made (and may be billed) even though the operation failed.
export class ServiceError extends Error {
  constructor(status, code, message, { usage = [], cause } = {}) {
    super(message, { cause })
    this.status = status
    this.code = code
    this.usage = usage
  }
}

// Reads a private key from the environment, or fails with a clear message.
export function requireKey(name) {
  const key = process.env[name]?.trim()
  if (!key) {
    throw new ServiceError(503, 'missing_credentials', `${name} is not set. Add it to frontend/.env, or to the environment variables on Vercel.`)
  }
  return key
}

// Converts a provider SDK error into a ServiceError.
export function fromProviderError(provider, keyName, error) {
  const status = error.status ?? error.statusCode
  const options = { cause: error }

  if (status === 401 || status === 403) {
    return new ServiceError(
      502,
      'invalid_credentials',
      `${provider} rejected the API key. Check the value of ${keyName}.`,
      options,
    )
  }
  if (status === 402) {
    return new ServiceError(502, 'no_provider_credit', `The ${provider} account is out of credit.`, options)
  }
  if (status === 404) {
    return new ServiceError(
      502,
      'model_unavailable',
      `The configured ${provider} model is not available to this account.`,
      options,
    )
  }
  if (status === 429) {
    return new ServiceError(
      429,
      'rate_limited',
      `${provider} is rate limiting requests. Wait a moment, then try again.`,
      options,
    )
  }
  if (status) {
    return new ServiceError(502, 'provider_error', `${provider} could not process the request.`, options)
  }
  return new ServiceError(
    504,
    'provider_unreachable',
    `Could not reach ${provider}. Check the internet connection, then try again.`,
    options,
  )
}
