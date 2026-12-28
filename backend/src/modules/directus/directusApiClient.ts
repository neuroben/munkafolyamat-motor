import { AppError } from '../../shared/errors.js'
import type { DirectusTokenProvider } from './directusTokenProvider.js'

export interface DirectusRequestOptions {
  method?: string
  headers?: HeadersInit
  body?: BodyInit | null
  query?: Record<string, string | number | boolean | null | undefined | Array<string | number | boolean>>
  injectAuth?: boolean
}

export class DirectusApiClient {
  private readonly fetchImplementation: typeof fetch

  constructor(
    private readonly directusUrl: string,
    private readonly tokenProvider: DirectusTokenProvider,
    fetchImplementation?: typeof fetch,
  ) {
    this.fetchImplementation = fetchImplementation ?? fetch
  }

  async request(path: string, options: DirectusRequestOptions = {}): Promise<Response> {
    const url = new URL(path, `${this.directusUrl}/`)
    const { query } = options

    if (query) {
      Object.entries(query).forEach(([key, value]) => {
        if (value == null || value === '') {
          return
        }

        if (Array.isArray(value)) {
          value.forEach((entry) => {
            url.searchParams.append(key, String(entry))
          })
          return
        }

        url.searchParams.set(key, String(value))
      })
    }

    const headers = new Headers(options.headers)
    if (options.injectAuth ?? true) {
      const authorizationHeader = await this.tokenProvider.getAdminAuthorizationHeader()
      if (!authorizationHeader) {
        throw new AppError(500, 'DIRECTUS_AUTH_MISSING', 'Missing Directus admin credentials or token.')
      }

      headers.set('Authorization', authorizationHeader)
    }

    return this.fetchImplementation(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body ?? null,
    })
  }

  async readJson<T>(path: string, options: DirectusRequestOptions, fallbackMessage: string): Promise<T> {
    const response = await this.request(path, options)
    await assertDirectusOk(response, fallbackMessage)
    return (await response.json()) as T
  }
}

export const readResponseBodyText = async (response: Response): Promise<string> => {
  try {
    return await response.text()
  } catch {
    return ''
  }
}

const parseDirectusErrorMessage = (rawBody: string): string => {
  if (!rawBody) {
    return ''
  }

  try {
    const payload = JSON.parse(rawBody) as { errors?: Array<{ message?: string }> }
    const message = payload.errors?.[0]?.message
    return typeof message === 'string' ? message : ''
  } catch {
    return ''
  }
}

/** Directus answers these for an unknown or malformed id. */
export const isDirectusNotFound = (error: unknown): boolean =>
  error instanceof AppError && error.code === 'DIRECTUS_REQUEST_FAILED' && [400, 403, 404].includes(error.statusCode)

export const assertDirectusOk = async (response: Response, fallbackMessage: string): Promise<void> => {
  if (response.ok) {
    return
  }

  const rawBody = await readResponseBodyText(response)
  const directusMessage = parseDirectusErrorMessage(rawBody)
  const message = directusMessage || rawBody || response.statusText || fallbackMessage

  // Upstream 4xx statuses are passed through (404/403/409 stay distinguishable),
  // 5xx and unknown statuses surface as 502. The code stays
  // DIRECTUS_REQUEST_FAILED, so existing code-based branches keep working.
  const status = response.status >= 400 && response.status < 500 ? response.status : 502
  throw new AppError(status, 'DIRECTUS_REQUEST_FAILED', `${fallbackMessage} (${response.status}): ${message}`)
}
