import { describe, expect, it, vi } from 'vitest'
import { ActiveUserAuthContextResolver } from '../modules/auth-core/activeUserAuthContextResolver.js'
import type { AuthContext, AuthContextResolver } from '../modules/auth-core/types.js'

const authenticated: AuthContext = {
  resolution: 'authenticated',
  sessionId: 'session-1',
  session: {
    sessionId: 'session-1',
    userId: 'user-1',
    createdAt: '2026-11-07T00:00:00.000Z',
    expiresAt: '2026-11-08T00:00:00.000Z',
  },
}

const createInner = (context: AuthContext = authenticated) => ({
  resolveFromRequest: vi.fn(async () => context),
  clearSession: vi.fn(async () => {}),
}) satisfies AuthContextResolver

describe('ActiveUserAuthContextResolver', () => {
  it('passes anonymous requests through without a lookup', async () => {
    const anonymous: AuthContext = { resolution: 'anonymous', sessionId: null, session: null }
    const isUserActive = vi.fn(async () => true)
    const resolver = new ActiveUserAuthContextResolver(createInner(anonymous), isUserActive)

    await expect(resolver.resolveFromRequest(undefined)).resolves.toEqual(anonymous)
    expect(isUserActive).not.toHaveBeenCalled()
  })

  it('keeps the session of an active user and caches the verdict', async () => {
    const isUserActive = vi.fn(async () => true)
    const resolver = new ActiveUserAuthContextResolver(createInner(), isUserActive)

    await expect(resolver.resolveFromRequest('cookie')).resolves.toEqual(authenticated)
    await expect(resolver.resolveFromRequest('cookie')).resolves.toEqual(authenticated)

    expect(isUserActive).toHaveBeenCalledTimes(1)
  })

  it('ends the session of an inactive user', async () => {
    const inner = createInner()
    const resolver = new ActiveUserAuthContextResolver(inner, vi.fn(async () => false))

    await expect(resolver.resolveFromRequest('cookie')).resolves.toEqual({
      resolution: 'invalid',
      sessionId: 'session-1',
      session: null,
    })
    expect(inner.clearSession).toHaveBeenCalledWith('session-1')
  })

  it('checks again once the verdict expires', async () => {
    const isUserActive = vi.fn(async () => true)
    const inner = createInner()
    const resolver = new ActiveUserAuthContextResolver(inner, isUserActive, 0)

    await resolver.resolveFromRequest('cookie')
    isUserActive.mockResolvedValue(false)
    const context = await resolver.resolveFromRequest('cookie')

    expect(context.resolution).toBe('invalid')
    expect(inner.clearSession).toHaveBeenCalledOnce()
  })

  it('applies a deactivation immediately after forgetUser', async () => {
    const isUserActive = vi.fn(async () => true)
    const resolver = new ActiveUserAuthContextResolver(createInner(), isUserActive)

    await resolver.resolveFromRequest('cookie')
    isUserActive.mockResolvedValue(false)
    resolver.forgetUser('user-1')

    await expect(resolver.resolveFromRequest('cookie')).resolves.toMatchObject({ resolution: 'invalid' })
  })

  it('reports an outage as unavailable and keeps the session', async () => {
    const inner = createInner()
    const resolver = new ActiveUserAuthContextResolver(inner, vi.fn(async () => {
      throw new Error('directus down')
    }))

    await expect(resolver.resolveFromRequest('cookie')).resolves.toMatchObject({
      resolution: 'unavailable',
      session: null,
    })
    expect(inner.clearSession).not.toHaveBeenCalled()
  })
})
