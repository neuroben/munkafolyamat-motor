/**
 * @deprecated Use ApiError / throwApiError instead.
 * Kept for backwards compatibility; the api layer now surfaces ApiError
 * for both gateway and direct-Directus calls.
 */
interface DirectusErrorItem {
  message?: unknown
}

interface DirectusErrorPayload {
  errors?: DirectusErrorItem[]
  message?: unknown
}

const removeQuotes = (value: string): string => value.replace(/"/g, '')

const extractDirectusMessage = (payload: unknown): string | null => {
  if (!payload || typeof payload !== 'object') {
    return null
  }

  const { errors } = payload as DirectusErrorPayload
  if (!Array.isArray(errors) || errors.length === 0) {
    const topLevelMessage = (payload as DirectusErrorPayload).message
    return typeof topLevelMessage === 'string' && topLevelMessage.trim()
      ? removeQuotes(topLevelMessage)
      : null
  }

  const firstMessage = errors[0]?.message
  if (typeof firstMessage !== 'string' || !firstMessage.trim()) {
    return null
  }

  return removeQuotes(firstMessage)
}

export const getDirectusErrorMessage = async (response: Response, fallbackMessage: string): Promise<string> => {
  try {
    const payload = await response.clone().json()
    const extractedMessage = extractDirectusMessage(payload)
    return extractedMessage ?? fallbackMessage
  } catch {
    return fallbackMessage
  }
}

export const throwDirectusError = async (response: Response, fallbackMessage: string): Promise<never> => {
  const message = await getDirectusErrorMessage(response, fallbackMessage)
  throw new Error(message)
}
