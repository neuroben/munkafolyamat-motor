export interface ApiErrorDetails {
  [key: string]: unknown
}

export class ApiError extends Error {
  statusCode: number
  code: string
  details: ApiErrorDetails | null

  constructor(statusCode: number, code: string, message: string, details: ApiErrorDetails | null = null) {
    super(message)
    this.name = 'ApiError'
    this.statusCode = statusCode
    this.code = code
    this.details = details
  }
}

export const throwApiError = async (response: Response, fallbackMessage: string): Promise<never> => {
  try {
    const payload = await response.clone().json() as {
      error?: unknown
      message?: unknown
      details?: unknown
      errors?: Array<{ message?: unknown }>
    }
    const directMessage =
      typeof payload.message === 'string' && payload.message.trim()
        ? payload.message.trim()
        : typeof payload.errors?.[0]?.message === 'string' && payload.errors[0].message.trim()
          ? payload.errors[0].message.trim()
          : fallbackMessage
    const code = typeof payload.error === 'string' && payload.error.trim() ? payload.error.trim() : 'API_ERROR'
    const details =
      payload.details && typeof payload.details === 'object' && !Array.isArray(payload.details)
        ? payload.details as ApiErrorDetails
        : null

    throw new ApiError(response.status, code, directMessage, details)
  } catch (error) {
    if (error instanceof ApiError) {
      throw error
    }

    throw new ApiError(response.status, 'API_ERROR', fallbackMessage, null)
  }
}
