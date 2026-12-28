import type { RedisClientType } from 'redis'

/** Counts failed sign-ins per key within a fixed window. */
export interface LoginAttemptLimiter {
  isBlocked(key: string): Promise<boolean>
  recordFailure(key: string): Promise<void>
  reset(key: string): Promise<void>
}

export const MAX_FAILED_LOGINS = 5
export const FAILED_LOGIN_WINDOW_SECONDS = 15 * 60

const buildKey = (key: string): string => `login:failures:${key}`

export class RedisLoginAttemptLimiter implements LoginAttemptLimiter {
  constructor(private readonly client: RedisClientType) {}

  async isBlocked(key: string): Promise<boolean> {
    return Number(await this.client.get(buildKey(key))) >= MAX_FAILED_LOGINS
  }

  async recordFailure(key: string): Promise<void> {
    const failures = await this.client.incr(buildKey(key))
    if (failures === 1) {
      await this.client.expire(buildKey(key), FAILED_LOGIN_WINDOW_SECONDS)
    }
  }

  async reset(key: string): Promise<void> {
    await this.client.del(buildKey(key))
  }
}

export class MemoryLoginAttemptLimiter implements LoginAttemptLimiter {
  private readonly failures = new Map<string, { count: number; expiresAtMs: number }>()

  constructor(private readonly now: () => number = Date.now) {}

  async isBlocked(key: string): Promise<boolean> {
    return this.current(key) >= MAX_FAILED_LOGINS
  }

  async recordFailure(key: string): Promise<void> {
    const count = this.current(key) + 1
    const existing = this.failures.get(key)
    this.failures.set(key, {
      count,
      expiresAtMs: count === 1 || !existing ? this.now() + FAILED_LOGIN_WINDOW_SECONDS * 1000 : existing.expiresAtMs,
    })
  }

  async reset(key: string): Promise<void> {
    this.failures.delete(key)
  }

  private current(key: string): number {
    const entry = this.failures.get(key)
    if (!entry || entry.expiresAtMs <= this.now()) {
      this.failures.delete(key)
      return 0
    }

    return entry.count
  }
}
