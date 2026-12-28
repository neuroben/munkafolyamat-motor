import { AppError } from '../../shared/errors.js'

export interface DirectusTokenProvider {
  getAdminAuthorizationHeader(forceRefresh?: boolean): Promise<string | null>
  invalidate(): void
}

export interface DirectusTokenProviderOptions {
  directusUrl: string
  staticToken: string
  adminEmail: string
  adminPassword: string
  fetchImplementation?: typeof fetch
}

interface DirectusLoginPayload {
  data?: {
    access_token?: string
    expires?: number
  }
}

export class CachedDirectusTokenProvider implements DirectusTokenProvider {
  private cachedAccessToken = ''

  private cachedAccessTokenExpiresAt = 0

  private loginPromise: Promise<string> | null = null

  private readonly fetchImplementation: typeof fetch

  constructor(private readonly options: DirectusTokenProviderOptions) {
    this.fetchImplementation = options.fetchImplementation ?? fetch
  }

  invalidate(): void {
    this.cachedAccessToken = ''
    this.cachedAccessTokenExpiresAt = 0
  }

  async getAdminAuthorizationHeader(forceRefresh = false): Promise<string | null> {
    if (this.options.adminEmail && this.options.adminPassword) {
      const accessToken = await this.getLoginAccessToken(forceRefresh)
      return `Bearer ${accessToken}`
    }

    if (this.options.staticToken) {
      return `Bearer ${this.options.staticToken}`
    }

    return null
  }

  private isCachedTokenValid(): boolean {
    return Boolean(this.cachedAccessToken) && Date.now() < this.cachedAccessTokenExpiresAt
  }

  private async getLoginAccessToken(forceRefresh: boolean): Promise<string> {
    if (forceRefresh) {
      this.invalidate()
    }

    if (this.isCachedTokenValid()) {
      return this.cachedAccessToken
    }

    if (this.loginPromise) {
      return this.loginPromise
    }

    this.loginPromise = this.login()

    try {
      return await this.loginPromise
    } finally {
      this.loginPromise = null
    }
  }

  private async login(): Promise<string> {
    const loginUrl = new URL('/auth/login', `${this.options.directusUrl}/`)
    const response = await this.fetchImplementation(loginUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: this.options.adminEmail,
        password: this.options.adminPassword,
      }),
    })

    if (!response.ok) {
      let responseBody = ''
      try {
        responseBody = await response.text()
      } catch {
        responseBody = ''
      }

      throw new AppError(
        502,
        'DIRECTUS_LOGIN_FAILED',
        `Directus login failed (${response.status}): ${responseBody || response.statusText}`,
      )
    }

    const payload = (await response.json()) as DirectusLoginPayload
    const accessToken = payload.data?.access_token?.trim() ?? ''
    const expiresRaw = Number(payload.data?.expires ?? 0)

    if (!accessToken) {
      throw new AppError(502, 'DIRECTUS_LOGIN_FAILED', 'Directus login did not return access_token.')
    }

    const fallbackTtlMs = 10 * 60 * 1000
    const expiresInMs = Number.isFinite(expiresRaw) && expiresRaw > 0 ? expiresRaw : fallbackTtlMs

    this.cachedAccessToken = accessToken
    this.cachedAccessTokenExpiresAt = Date.now() + Math.max(5_000, expiresInMs - 10_000)

    return accessToken
  }
}
