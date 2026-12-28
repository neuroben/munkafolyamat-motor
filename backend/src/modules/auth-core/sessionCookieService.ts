import crypto from 'node:crypto'
import type { AppConfig } from '../../shared/config.js'
import type { SessionRecord, SessionStore } from './types.js'

const serializeCookie = (
  name: string,
  value: string,
  attributes: Array<[string, string | boolean]>,
): string => {
  const segments = [`${name}=${encodeURIComponent(value)}`]

  attributes.forEach(([key, rawValue]) => {
    if (rawValue === false || rawValue === '') {
      return
    }

    if (rawValue === true) {
      segments.push(key)
      return
    }

    segments.push(`${key}=${rawValue}`)
  })

  return segments.join('; ')
}

export class SessionCookieService {
  constructor(
    private readonly sessionStore: SessionStore,
    private readonly config: Pick<
      AppConfig,
      | 'sessionCookieName'
      | 'sessionTtlSeconds'
      | 'sessionCookieSecure'
      | 'sessionCookieSameSite'
      | 'sessionCookiePath'
      | 'sessionCookieDomain'
    >,
  ) {}

  async issueUserSession(
    userId: string,
    options: { persistent?: boolean } = {},
  ): Promise<{ session: SessionRecord; setCookieHeader: string }> {
    const persistent = options.persistent ?? true
    const sessionId = crypto.randomUUID()
    const createdAt = new Date()
    const expiresAt = new Date(createdAt.getTime() + this.config.sessionTtlSeconds * 1000)

    const session: SessionRecord = {
      sessionId,
      userId,
      createdAt: createdAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    }

    await this.sessionStore.set(session, this.config.sessionTtlSeconds)

    return {
      session,
      setCookieHeader: this.buildSessionCookie(sessionId, this.config.sessionTtlSeconds, persistent),
    }
  }

  async clearSession(sessionId: string | null): Promise<string> {
    if (sessionId) {
      await this.sessionStore.delete(sessionId)
    }

    return this.buildClearCookie()
  }

  buildClearCookie(): string {
    return serializeCookie(this.config.sessionCookieName, '', [
      ['Path', this.config.sessionCookiePath],
      ['Domain', this.config.sessionCookieDomain],
      ['HttpOnly', true],
      ['SameSite', this.config.sessionCookieSameSite],
      ['Secure', this.config.sessionCookieSecure],
      ['Max-Age', '0'],
      ['Expires', 'Thu, 01 Jan 1970 00:00:00 GMT'],
    ])
  }

  private buildSessionCookie(sessionId: string, ttlSeconds: number, persistent: boolean): string {
    return serializeCookie(this.config.sessionCookieName, sessionId, [
      ['Path', this.config.sessionCookiePath],
      ['Domain', this.config.sessionCookieDomain],
      ['HttpOnly', true],
      ['SameSite', this.config.sessionCookieSameSite],
      ['Secure', this.config.sessionCookieSecure],
      // Without Max-Age the cookie lives until the browser closes
      // ("remember me" unchecked).
      ['Max-Age', persistent ? String(ttlSeconds) : ''],
    ])
  }
}
