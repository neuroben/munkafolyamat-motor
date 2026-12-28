import { describe, expect, it, vi } from 'vitest'
import { CachedDirectusTokenProvider } from '../modules/directus/directusTokenProvider.js'

describe('CachedDirectusTokenProvider', () => {
  it('caches logged-in admin token until invalidated', async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(
        JSON.stringify({
          data: {
            access_token: 'abc123',
            expires: 60_000,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const provider = new CachedDirectusTokenProvider({
      directusUrl: 'http://directus:8055',
      staticToken: '',
      adminEmail: 'admin@example.com',
      adminPassword: 'secret',
      fetchImplementation,
    })

    await expect(provider.getAdminAuthorizationHeader()).resolves.toBe('Bearer abc123')
    await expect(provider.getAdminAuthorizationHeader()).resolves.toBe('Bearer abc123')
    expect(fetchImplementation).toHaveBeenCalledTimes(1)

    provider.invalidate()
    await expect(provider.getAdminAuthorizationHeader()).resolves.toBe('Bearer abc123')
    expect(fetchImplementation).toHaveBeenCalledTimes(2)
  })

  it('falls back to static token when login credentials are missing', async () => {
    const provider = new CachedDirectusTokenProvider({
      directusUrl: 'http://directus:8055',
      staticToken: 'static-token',
      adminEmail: '',
      adminPassword: '',
    })

    await expect(provider.getAdminAuthorizationHeader()).resolves.toBe('Bearer static-token')
  })
})
