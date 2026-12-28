import type { AuthContext, AuthContextResolver } from './types.js'

const DEFAULT_ACTIVE_VERDICT_TTL_MS = 30_000
const MAX_CACHED_VERDICTS = 10_000

export type UserActiveCheck = (userId: string) => Promise<boolean>

/**
 * Ends the session of a user who is no longer active. A session only stores
 * the user id, so without this check a suspended or archived user would keep
 * working until the session expires.
 *
 * Only positive verdicts are cached: they cost one Directus request per user
 * per TTL, and a deactivated user loses access within the TTL at the latest.
 */
export class ActiveUserAuthContextResolver implements AuthContextResolver {
  private readonly activeUntilByUserId = new Map<string, number>()

  constructor(
    private readonly inner: AuthContextResolver,
    private readonly isUserActive: UserActiveCheck,
    private readonly verdictTtlMs: number = DEFAULT_ACTIVE_VERDICT_TTL_MS,
  ) {}

  async resolveFromRequest(cookieHeader: string | undefined): Promise<AuthContext> {
    const context = await this.inner.resolveFromRequest(cookieHeader)
    const userId = context.session?.userId?.trim() ?? ''
    if (context.resolution !== 'authenticated' || !userId) {
      return context
    }

    if ((this.activeUntilByUserId.get(userId) ?? 0) > Date.now()) {
      return context
    }

    let active: boolean
    try {
      active = await this.isUserActive(userId)
    } catch (error) {
      return {
        resolution: 'unavailable',
        sessionId: context.sessionId,
        session: null,
        error: error instanceof Error ? error : new Error(String(error)),
      }
    }

    if (active) {
      this.rememberActive(userId)
      return context
    }

    this.activeUntilByUserId.delete(userId)
    if (context.sessionId) {
      await this.inner.clearSession(context.sessionId)
    }

    return {
      resolution: 'invalid',
      sessionId: context.sessionId,
      session: null,
    }
  }

  async clearSession(sessionId: string): Promise<void> {
    await this.inner.clearSession(sessionId)
  }

  /** Forces a fresh check on the user's next request. */
  forgetUser(userId: string): void {
    this.activeUntilByUserId.delete(userId.trim())
  }

  private rememberActive(userId: string): void {
    if (this.activeUntilByUserId.size >= MAX_CACHED_VERDICTS) {
      this.activeUntilByUserId.clear()
    }

    this.activeUntilByUserId.set(userId, Date.now() + this.verdictTtlMs)
  }
}
