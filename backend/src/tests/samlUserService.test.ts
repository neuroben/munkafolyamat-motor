import { describe, expect, it, vi } from 'vitest'
import { SamlUserService } from '../modules/saml/samlUserService.js'
import type { DirectusApiClient } from '../modules/directus/directusApiClient.js'
import type { NormalizedSamlIdentity } from '../modules/saml/samlAttributeMap.js'

const identity: NormalizedSamlIdentity = {
  eppn: 'kiss.daniel@demo.hu',
  email: 'kiss.daniel@demo.hu',
  firstName: 'Dániel',
  lastName: 'Kiss',
  displayName: 'Kiss Dániel',
  affiliation: 'employee',
  department: 'Fejlesztés',
  niifPersonOrgID: 'DEMO-DEV-004',
  nameID: 'daniel-subject',
}

const createApiClient = (existing: Array<Record<string, string | undefined>>): DirectusApiClient => {
  const calls: Array<{ path: string; method: string; body?: string }> = []

  const apiClient = {
    calls,
    async readJson(path: string, options: { query?: Record<string, string> }) {
      void path
      const externalId = options.query?.['filter[external_identifier][_eq]']
      const email = options.query?.['filter[email][_eq]']
      const match = existing.find((user) => {
        if (externalId !== undefined) {
          return user.external_identifier === externalId
        }

        if (email !== undefined) {
          return user.email === email
        }

        return false
      })
      return { data: match ? [{ status: 'active', ...match }] : [] }
    },
    async request(path: string, options: { method?: string; body?: string }) {
      calls.push({ path, method: options.method ?? 'GET', body: options.body })
      return {
        ok: true,
        json: async () => ({ data: { id: 'user-created-1' } }),
      }
    },
  }

  return apiClient as unknown as DirectusApiClient
}

describe('SamlUserService', () => {
  it.each(['suspended', 'archived', 'invited'])('rejects a %s user without touching the account', async (status) => {
    const byBinding = createApiClient([{ id: 'user-1', email: identity.email, external_identifier: identity.eppn, status }])
    const byEmail = createApiClient([{ id: 'user-2', email: identity.email, status }])

    for (const apiClient of [byBinding, byEmail]) {
      await expect(new SamlUserService(apiClient, true).resolveUserId(identity)).rejects.toMatchObject({
        statusCode: 403,
        code: 'SAML_USER_INACTIVE',
      })
      expect((apiClient as unknown as { calls: unknown[] }).calls).toHaveLength(0)
    }
  })

  it('returns the existing user matched by external identifier', async () => {
    const apiClient = createApiClient([
      {
        id: 'user-1',
        email: identity.email,
        first_name: 'Dániel',
        last_name: 'Kiss',
        department: 'Fejlesztés',
        external_identifier: identity.eppn,
      },
    ])
    const service = new SamlUserService(apiClient, true)

    const resolved = await service.resolveUserId(identity)

    expect(resolved).toEqual({ userId: 'user-1', resolution: 'matched' })
    expect((apiClient as unknown as { calls: unknown[] }).calls).toHaveLength(0)
  })

  it('claims an e-mail-matched user without a binding', async () => {
    const apiClient = createApiClient([
      { id: 'user-1', email: identity.email, first_name: 'Dániel', last_name: 'Kiss', department: 'Fejlesztés' },
    ])
    const service = new SamlUserService(apiClient, true)

    const resolved = await service.resolveUserId(identity)

    expect(resolved).toEqual({ userId: 'user-1', resolution: 'claimed' })
    const calls = (apiClient as unknown as { calls: Array<{ path: string; method: string; body?: string }> }).calls
    const bindingCall = calls.find((call) => (call.body ?? '').includes('external_identifier'))
    expect(bindingCall?.method).toBe('PATCH')
    expect(JSON.parse(bindingCall?.body ?? '{}')).toMatchObject({
      external_identifier: identity.eppn,
    })
  })

  it('refuses to claim a user bound to a different external identity', async () => {
    const apiClient = createApiClient([
      {
        id: 'user-1',
        email: identity.email,
        external_identifier: 'someone-else@demo.hu',
      },
    ])
    const service = new SamlUserService(apiClient, true)

    await expect(service.resolveUserId(identity)).rejects.toMatchObject({ code: 'SAML_USER_CONFLICT' })
  })

  it('syncs changed profile fields', async () => {
    const apiClient = createApiClient([
      {
        id: 'user-1',
        email: identity.email,
        first_name: 'Dániel',
        last_name: 'Kiss',
        department: 'Régi részleg',
        external_identifier: identity.eppn,
      },
    ])
    const service = new SamlUserService(apiClient, true)

    await service.resolveUserId(identity)

    const calls = (apiClient as unknown as { calls: Array<{ path: string; method: string; body?: string }> }).calls
    expect(calls).toHaveLength(1)
    expect(calls[0]?.path).toContain('/users/user-1')
    expect(calls[0]?.method).toBe('PATCH')
    expect(calls[0]?.body).toContain('Fejlesztés')
  })

  it('falls back to e-mail matching', async () => {
    let lookups = 0
    const apiClient = {
      async readJson() {
        lookups += 1
        return lookups === 1
          ? { data: [] }
          : {
            data: [
              {
                id: 'user-9',
                email: identity.email,
                first_name: 'Dániel',
                last_name: 'Kiss',
                department: 'Fejlesztés',
                external_identifier: identity.eppn,
                status: 'active',
              },
            ],
          }
      },
      async request() {
        throw new Error('must not write')
      },
    }

    const service = new SamlUserService(apiClient as unknown as DirectusApiClient, true)
    await expect(service.resolveUserId(identity)).resolves.toEqual({ userId: 'user-9', resolution: 'claimed' })
  })

  it('provisions unknown users when JIT is enabled', async () => {
    const apiClient = createApiClient([])
    const service = new SamlUserService(apiClient, true)

    const resolved = await service.resolveUserId(identity)

    expect(resolved).toEqual({ userId: 'user-created-1', resolution: 'jit_created' })
    const calls = (apiClient as unknown as { calls: Array<{ path: string; method: string; body?: string }> }).calls
    expect(calls).toHaveLength(1)
    expect(calls[0]?.path).toBe('/users')
    const body = JSON.parse(calls[0]?.body ?? '{}') as Record<string, unknown>
    expect(body).toMatchObject({
      email: identity.email,
      status: 'active',
      external_identifier: identity.eppn,
    })
    expect(body).not.toHaveProperty('provider')
  })

  it('rejects unknown users when JIT is disabled', async () => {
    const apiClient = createApiClient([])
    const service = new SamlUserService(apiClient, false)

    await expect(service.resolveUserId(identity)).rejects.toMatchObject({ code: 'SAML_USER_UNKNOWN' })
  })

  it('supports a JIT provider function evaluated per login', async () => {
    const enabledClient = createApiClient([])
    const enabledService = new SamlUserService(enabledClient, async () => true)
    await expect(enabledService.resolveUserId(identity)).resolves.toEqual({
      userId: 'user-created-1',
      resolution: 'jit_created',
    })

    const disabledClient = createApiClient([])
    const disabledService = new SamlUserService(disabledClient, () => false)
    await expect(disabledService.resolveUserId(identity)).rejects.toMatchObject({ code: 'SAML_USER_UNKNOWN' })
  })
})
