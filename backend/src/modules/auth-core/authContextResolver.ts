import { parseCookies } from '../../shared/cookies.js'
import type { AuthContext, AuthContextResolver, SessionStore } from './types.js'

export class SessionCookieAuthContextResolver implements AuthContextResolver {
  constructor(
    private readonly sessionStore: SessionStore,
    private readonly cookieName: string,
    private readonly sessionTtlSeconds: number,
  ) {}

  async resolveFromRequest(cookieHeader: string | undefined): Promise<AuthContext> {
    const cookies = parseCookies(cookieHeader)
    const sessionId = cookies[this.cookieName]?.trim() ?? ''

    if (!sessionId) {
      return {
        resolution: 'anonymous',
        sessionId: null,
        session: null,
      }
    }

    try {
      const session = await this.sessionStore.get(sessionId)
      if (!session) {
        return {
          resolution: 'invalid',
          sessionId,
          session: null,
        }
      }

      // Sliding touch: extend only when less than 50% of the TTL is left.
      // Saves about half of the Redis writes compared with get+expire on every request.
      if (this.shouldTouch(session.expiresAt, this.sessionTtlSeconds)) {
        await this.sessionStore.touch(sessionId, this.sessionTtlSeconds)
      }

      return {
        resolution: 'authenticated',
        sessionId,
        session,
      }
    } catch (error) {
      return {
        resolution: 'unavailable',
        sessionId,
        session: null,
        error: error instanceof Error ? error : new Error(String(error)),
      }
    }
  }

  async clearSession(sessionId: string): Promise<void> {
    await this.sessionStore.delete(sessionId)
  }

  private shouldTouch(expiresAt: string, ttlSeconds: number): boolean {
    const expiresAtMs = Date.parse(expiresAt)
    if (!Number.isFinite(expiresAtMs) || ttlSeconds <= 0) {
      return true
    }

    const remainingMs = expiresAtMs - Date.now()
    return remainingMs < (ttlSeconds * 1000) / 2
  }
}
