import { describe, expect, it, vi } from 'vitest'
import { MemoryRelayStateStore } from '../modules/saml/relayStateStore.js'

describe('MemoryRelayStateStore', () => {
  it('creates single-use relay records', async () => {
    const store = new MemoryRelayStateStore()

    const token = await store.create({ returnPath: '/tasks', remember: false }, 300)
    expect(token).not.toBe('')

    const record = await store.consume(token)
    expect(record).toEqual({ returnPath: '/tasks', remember: false })

    await expect(store.consume(token)).resolves.toBeNull()
  })

  it('rejects unknown tokens', async () => {
    const store = new MemoryRelayStateStore()

    await expect(store.consume('nope')).resolves.toBeNull()
    await expect(store.consume('')).resolves.toBeNull()
  })

  it('expires records', async () => {
    vi.useFakeTimers()
    try {
      const store = new MemoryRelayStateStore()
      const token = await store.create({ returnPath: '/', remember: true }, 300)

      await vi.advanceTimersByTimeAsync(301_000)

      await expect(store.consume(token)).resolves.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
