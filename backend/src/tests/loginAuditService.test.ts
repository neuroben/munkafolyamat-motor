import { describe, expect, it, vi } from 'vitest'
import { LoginAuditService } from '../modules/saml/loginAuditService.js'
import type { DirectusApiClient } from '../modules/directus/directusApiClient.js'

const entry = {
  occurredAt: '2026-09-06T10:00:00.000Z',
  outcome: 'success' as const,
  resolution: 'claimed' as const,
  eppn: 'kovacs.anna@demo.hu',
  email: 'kovacs.anna@demo.hu',
  userId: 'user-anna',
  ipAddress: '10.0.0.9',
  userAgent: 'TestBrowser/1.0',
}

describe('LoginAuditService', () => {
  it('records entries without throwing when Directus fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const apiClient = {
        request: vi.fn(async () => ({ ok: false, status: 500, statusText: 'Server Error', text: async () => '' })),
      } as unknown as DirectusApiClient
      const service = new LoginAuditService(apiClient)

      await expect(service.record(entry)).resolves.toBeUndefined()
      expect(warn).toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('posts normalized entries', async () => {
    const request = vi.fn(
      async (_path: string, _options: { method?: string; body?: string; query?: Record<string, unknown> }) => ({
        ok: true,
        json: async () => ({ data: { id: 7 } }),
      }),
    )
    const apiClient = { request } as unknown as DirectusApiClient
    const service = new LoginAuditService(apiClient)

    await service.record({ ...entry, displayName: '', department: undefined, remember: true })

    expect(request).toHaveBeenCalledWith('/items/saml_login_audit', expect.objectContaining({ method: 'POST' }))
    const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body ?? '{}')) as Record<string, unknown>
    expect(body).toMatchObject({
      occurred_at: entry.occurredAt,
      outcome: 'success',
      resolution: 'claimed',
      eppn: 'kovacs.anna@demo.hu',
      user_id: 'user-anna',
      remember: true,
      ip_address: '10.0.0.9',
    })
    expect(body.display_name).toBeNull()
  })

  it('lists entries with filters, search and pagination metadata', async () => {
    const readJson = vi.fn(
      async (_path: string, _options: { query?: Record<string, unknown> }): Promise<{
        data: Array<Record<string, unknown>>
        meta: { filter_count: number; total_count: number }
      }> => ({
      data: [
        {
          id: 7,
          occurred_at: '2026-09-06T10:00:00',
          outcome: 'success',
          resolution: 'claimed',
          eppn: 'kovacs.anna@demo.hu',
          email: 'kovacs.anna@demo.hu',
          display_name: 'Anna Kovács',
          department: 'HR',
          user_id: 'user-anna',
          idp_entity_id: 'https://idp.example.hu',
          error_code: null,
          error_detail: null,
          remember: true,
          ip_address: '10.0.0.9',
          user_agent: 'TestBrowser/1.0',
        },
      ],
      meta: { filter_count: 42, total_count: 100 },
    }))
    const apiClient = { readJson, request: vi.fn() } as unknown as DirectusApiClient
    const service = new LoginAuditService(apiClient)

    const page = await service.list({ page: 2, perPage: 20, outcome: 'success', search: 'anna' })

    expect(page).toMatchObject({ total: 42, page: 2, perPage: 20 })
    expect(page.items).toHaveLength(1)
    expect(page.items[0]).toMatchObject({ id: 7, occurredAt: '2026-09-06T10:00:00Z', displayName: 'Anna Kovács', remember: true })
    const query = readJson.mock.calls[0]?.[1]?.query as Record<string, unknown>
    expect(query).toMatchObject({
      'filter[outcome][_eq]': 'success',
      'filter[_or][0][eppn][_contains]': 'anna',
      sort: '-occurred_at',
      limit: 20,
      offset: 20,
    })
  })

  it('purges expired entries and returns the deleted count', async () => {
    const request = vi.fn(
      async (_path: string, _options: { method?: string; body?: string; query?: Record<string, unknown> }) => ({
        ok: true,
        json: async () => ({}),
      }),
    )
    const readJson = vi.fn(async () => ({ data: [{ id: 1 }], meta: { filter_count: 5 } }))
    const apiClient = { readJson, request } as unknown as DirectusApiClient
    const service = new LoginAuditService(apiClient)

    const deleted = await service.purgeExpired('2025-09-06T00:00:00.000Z')

    expect(deleted).toBe(5)
    expect(request).toHaveBeenCalledWith('/items/saml_login_audit', expect.objectContaining({ method: 'DELETE' }))
    const query = request.mock.calls[0]?.[1]?.query as Record<string, unknown>
    expect(query).toMatchObject({ 'filter[occurred_at][_lt]': '2025-09-06T00:00:00.000Z' })
  })

  it('skips the delete call when nothing expired', async () => {
    const request = vi.fn(async () => ({ ok: true, json: async () => ({}) }))
    const readJson = vi.fn(async () => ({ data: [], meta: { filter_count: 0 } }))
    const apiClient = { readJson, request } as unknown as DirectusApiClient
    const service = new LoginAuditService(apiClient)

    await expect(service.purgeExpired('2025-09-06T00:00:00.000Z')).resolves.toBe(0)
    expect(request).not.toHaveBeenCalled()
  })
})
