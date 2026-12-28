import { createClient, type RedisClientType } from 'redis'
import type { SessionRecord, SessionStore } from './types.js'

const buildSessionKey = (sessionId: string): string => `proxy:session:${sessionId}`

export class RedisSessionStore implements SessionStore {
  constructor(
    private readonly client: RedisClientType,
    private readonly defaultTtlSeconds: number,
  ) {}

  async get(sessionId: string): Promise<SessionRecord | null> {
    const rawValue = await this.client.get(buildSessionKey(sessionId))
    if (!rawValue) {
      return null
    }

    try {
      return JSON.parse(rawValue) as SessionRecord
    } catch {
      // Corrupt session entry: delete it so it cannot poison later requests.
      await this.client.del(buildSessionKey(sessionId)).catch(() => undefined)
      return null
    }
  }

  async set(session: SessionRecord, ttlSeconds = this.defaultTtlSeconds): Promise<void> {
    await this.client.set(buildSessionKey(session.sessionId), JSON.stringify(session), {
      EX: ttlSeconds,
    })
  }

  async delete(sessionId: string): Promise<void> {
    await this.client.del(buildSessionKey(sessionId))
  }

  async touch(sessionId: string, ttlSeconds = this.defaultTtlSeconds): Promise<void> {
    await this.client.expire(buildSessionKey(sessionId), ttlSeconds)
  }
}

export const createRedisSessionStore = async (
  redisUrl: string,
  defaultTtlSeconds: number,
): Promise<{ client: RedisClientType; store: RedisSessionStore }> => {
  const client = createClient({ url: redisUrl })

  // The redis client retries failed connects indefinitely, which would hang
  // application boot when Redis is down. Bound the initial attempt instead;
  // callers fall back to a no-op store on failure.
  const connectTimeoutMs = 2000
  let timeout: NodeJS.Timeout | undefined
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error('Connection timeout')), connectTimeoutMs)
    timeout.unref?.()
  })

  try {
    await Promise.race([client.connect(), timeoutPromise])
  } catch (error) {
    clearTimeout(timeout)
    try {
      client.destroy()
    } catch {
      // Ignore teardown errors; the original connection error is rethrown.
    }
    throw error
  }

  clearTimeout(timeout)

  return {
    client,
    store: new RedisSessionStore(client, defaultTtlSeconds),
  }
}
