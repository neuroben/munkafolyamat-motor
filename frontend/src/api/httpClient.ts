import { throwApiError } from '../utils/apiError'
import { proxyApiUrl } from './proxyClient'

/**
 * Shared fetch layer for the gateway (`/api`, cookie session).
 * All errors surface as ApiError so callers can branch on code/status.
 */

export const jsonHeaders: HeadersInit = { 'Content-Type': 'application/json' }

export const gatewayFetch = (path: string, init: RequestInit = {}): Promise<Response> =>
  fetch(proxyApiUrl(path), { credentials: 'include', ...init })

/** Throw ApiError on !ok, otherwise return the `{ data }` payload. */
export const readData = async <T>(response: Response, fallbackMessage: string): Promise<T> => {
  if (!response.ok) {
    await throwApiError(response, fallbackMessage)
  }

  const payload = (await response.json()) as { data?: T }
  return payload.data as T
}

/** Throw ApiError on !ok, otherwise return the raw JSON payload (for bare, non-`{ data }` responses). */
export const readJson = async <T>(response: Response, fallbackMessage: string): Promise<T> => {
  if (!response.ok) {
    await throwApiError(response, fallbackMessage)
  }

  return (await response.json()) as T
}

export const gatewayData = <T>(path: string, fallbackMessage: string, init: RequestInit = {}): Promise<T> =>
  gatewayFetch(path, init).then((response) => readData<T>(response, fallbackMessage))

export const gatewayJson = <T>(path: string, fallbackMessage: string, init: RequestInit = {}): Promise<T> =>
  gatewayFetch(path, init).then((response) => readJson<T>(response, fallbackMessage))

export const gatewayJsonData = <T>(path: string, fallbackMessage: string, body: unknown, method = 'POST'): Promise<T> =>
  gatewayData<T>(path, fallbackMessage, {
    method,
    headers: jsonHeaders,
    body: JSON.stringify(body),
  })
