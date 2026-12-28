import crypto from 'node:crypto'
import type { RedisClientType } from 'redis'

export interface RelayStateRecord {
  returnPath: string
  remember: boolean
}

export interface RelayStateStore {
  create(record: RelayStateRecord, ttlSeconds: number): Promise<string>
  consume(token: string): Promise<RelayStateRecord | null>
}

const buildKey = (token: string): string => `saml:relay:${token}`

export class RedisRelayStateStore implements RelayStateStore {
  constructor(private readonly client: RedisClientType) {}

  async create(record: RelayStateRecord, ttlSeconds: number): Promise<string> {
    const token = crypto.randomUUID()
    await this.client.set(buildKey(token), JSON.stringify(record), { EX: ttlSeconds })
    return token
  }

  async consume(token: string): Promise<RelayStateRecord | null> {
    if (!token) {
      return null
    }

    const key = buildKey(token)
    const rawValue = await this.client.get(key)
    if (!rawValue) {
      return null
    }

    await this.client.del(key).catch(() => undefined)

    try {
      const parsed = JSON.parse(rawValue) as Partial<RelayStateRecord>
      if (typeof parsed.returnPath !== 'string') {
        return null
      }

      return { returnPath: parsed.returnPath, remember: parsed.remember === true }
    } catch {
      return null
    }
  }
}

export class MemoryRelayStateStore implements RelayStateStore {
  private readonly records = new Map<string, { record: RelayStateRecord; expiresAtMs: number }>()

  async create(record: RelayStateRecord, ttlSeconds: number): Promise<string> {
    const token = crypto.randomUUID()
    this.records.set(token, { record, expiresAtMs: Date.now() + ttlSeconds * 1000 })
    return token
  }

  async consume(token: string): Promise<RelayStateRecord | null> {
    const entry = this.records.get(token)
    if (!entry) {
      return null
    }

    this.records.delete(token)
    if (entry.expiresAtMs <= Date.now()) {
      return null
    }

    return entry.record
  }
}
