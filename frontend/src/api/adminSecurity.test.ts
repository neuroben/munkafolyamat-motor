import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  generateSpKeyPair,
  getAdminSettings,
  getLoginAuditPage,
  getSsoConfig,
  previewIdpMetadata,
  purgeLoginAudit,
  updateAdminSettings,
  updateSsoConfig,
} from './adminSecurity'

type MockFetchResponse = {
  ok: boolean
  status?: number
  json: () => Promise<unknown>
}

const createJsonResponse = (data: unknown, ok = true, status = 200): MockFetchResponse => ({
  ok,
  status,
  json: async () => data,
})

describe('adminSecurity api', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('serializes the login audit query into the backend contract', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe('/api/admin/login-audit?search=anna&outcome=denied&page=2&perPage=20')

      return createJsonResponse({
        data: {
          items: [],
          total: 0,
          page: 2,
          perPage: 20,
        },
      })
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await getLoginAuditPage({ search: 'anna', outcome: 'denied', page: 2, perPage: 20 })

    expect(result.page).toBe(2)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('purges expired audit rows through the gateway endpoint', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/admin/login-audit/purge')
      expect(init).toEqual(expect.objectContaining({ method: 'POST' }))

      return createJsonResponse({ data: { deleted: 4, retentionDays: 30, cutoff: '2026-08-07T00:00:00.000Z' } })
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await purgeLoginAudit()

    expect(result).toEqual({ deleted: 4, retentionDays: 30, cutoff: '2026-08-07T00:00:00.000Z' })
  })

  it('loads and saves admin settings through the settings endpoint', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/admin/settings')

      if ((init?.method ?? 'GET') === 'PATCH') {
        expect(init?.body).toBe(JSON.stringify({ settings: { 'login_audit.retention_days': '90' } }))
        return createJsonResponse({
          data: [{ key: 'login_audit.retention_days', value: '90', description: '', valueKind: 'integer' }],
        })
      }

      return createJsonResponse({
        data: [{ key: 'login_audit.retention_days', value: '365', description: '', valueKind: 'integer' }],
      })
    })

    vi.stubGlobal('fetch', fetchMock)

    const loaded = await getAdminSettings()
    expect(loaded[0]).toMatchObject({ key: 'login_audit.retention_days', value: '365' })

    const saved = await updateAdminSettings({ 'login_audit.retention_days': '90' })
    expect(saved[0]).toMatchObject({ value: '90' })
  })

  it('loads and saves the SSO configuration', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/admin/sso')

      if ((init?.method ?? 'GET') === 'PATCH') {
        expect(JSON.parse(String(init?.body))).toEqual({ enabled: true, loginButtonLabel: 'eduID' })
      }

      return createJsonResponse({ data: { source: 'database', enabled: true, ready: true } })
    })

    vi.stubGlobal('fetch', fetchMock)

    await expect(getSsoConfig()).resolves.toMatchObject({ source: 'database', ready: true })
    await expect(updateSsoConfig({ enabled: true, loginButtonLabel: 'eduID' })).resolves.toMatchObject({ enabled: true })
  })

  it('previews the identity providers of a metadata URL', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/admin/sso/idp-preview')
      expect(JSON.parse(String(init?.body))).toEqual({ url: 'https://metadata.eduid.hu/current/href.xml' })

      return createJsonResponse({ data: { entities: [{ entityId: 'https://idp.sze.hu', displayName: 'SZE', ssoUrl: '' }] } })
    })

    vi.stubGlobal('fetch', fetchMock)

    const entities = await previewIdpMetadata({ url: 'https://metadata.eduid.hu/current/href.xml' })

    expect(entities.map((entity) => entity.entityId)).toEqual(['https://idp.sze.hu'])
  })

  it('generates the SP key pair on the server', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/admin/sso/sp-keypair')
      expect(init?.method).toBe('POST')

      return createJsonResponse({ data: { spPrivateKeyPresent: true } })
    })

    vi.stubGlobal('fetch', fetchMock)

    await expect(generateSpKeyPair()).resolves.toMatchObject({ spPrivateKeyPresent: true })
  })
})
