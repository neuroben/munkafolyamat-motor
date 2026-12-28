import { describe, expect, it, vi } from 'vitest'
import { AppSettingsService, LOGIN_AUDIT_RETENTION_DAYS_KEY } from '../modules/settings/appSettingsService.js'
import type { DirectusApiClient } from '../modules/directus/directusApiClient.js'

const createApiClient = (rows: Array<Record<string, unknown>> = []) => {
  const requests: Array<{ path: string; method: string; body?: string }> = []
  const apiClient = {
    requests,
    async readJson(path: string, options: { query?: Record<string, string | number> }) {
      void path
      const keyFilter = options.query?.['filter[key][_eq]']
      if (typeof keyFilter === 'string') {
        return { data: rows.filter((row) => row.key === keyFilter) }
      }
      return { data: rows }
    },
    async request(path: string, options: { method?: string; body?: string }) {
      requests.push({ path, method: options.method ?? 'GET', body: options.body })
      if ((options.method ?? 'GET') === 'POST') {
        const body = JSON.parse(options.body ?? '{}') as Record<string, unknown>
        rows.push({ id: rows.length + 1, ...body })
      }
      if ((options.method ?? 'GET') === 'PATCH') {
        const id = Number(path.split('/').pop())
        const body = JSON.parse(options.body ?? '{}') as Record<string, unknown>
        const row = rows.find((entry) => entry.id === id)
        if (row) {
          Object.assign(row, body)
        }
      }
      return { ok: true, json: async () => ({ data: {} }) }
    },
  }

  return { apiClient: apiClient as unknown as DirectusApiClient, requests, rows }
}

describe('AppSettingsService', () => {
  it('falls back to the configured default retention when nothing is stored', async () => {
    const { apiClient } = createApiClient()
    const service = new AppSettingsService(apiClient, 365)

    await expect(service.getLoginAuditRetentionDays()).resolves.toBe(365)
  })

  it('reads the stored retention value', async () => {
    const { apiClient } = createApiClient([{ id: 1, key: LOGIN_AUDIT_RETENTION_DAYS_KEY, value: '30' }])
    const service = new AppSettingsService(apiClient, 365)

    await expect(service.getLoginAuditRetentionDays()).resolves.toBe(30)
  })

  it('accepts 0 as disabled retention', async () => {
    const { apiClient } = createApiClient([{ id: 1, key: LOGIN_AUDIT_RETENTION_DAYS_KEY, value: '0' }])
    const service = new AppSettingsService(apiClient, 365)

    await expect(service.getLoginAuditRetentionDays()).resolves.toBe(0)
  })

  it('falls back on out-of-range stored retention values', async () => {
    const { apiClient } = createApiClient([{ id: 1, key: LOGIN_AUDIT_RETENTION_DAYS_KEY, value: '3' }])
    const service = new AppSettingsService(apiClient, 365)

    await expect(service.getLoginAuditRetentionDays()).resolves.toBe(365)
  })

  it('rejects invalid retention updates', async () => {
    const { apiClient } = createApiClient()
    const service = new AppSettingsService(apiClient)

    await expect(service.updateSettings({ [LOGIN_AUDIT_RETENTION_DAYS_KEY]: '3' }, 'admin-1')).rejects.toMatchObject({
      code: 'SETTING_VALUE_INVALID',
    })
    await expect(service.updateSettings({ [LOGIN_AUDIT_RETENTION_DAYS_KEY]: 'soon' }, 'admin-1')).rejects.toMatchObject({
      code: 'SETTING_VALUE_INVALID',
    })
  })

  it('rejects unknown setting keys', async () => {
    const { apiClient } = createApiClient()
    const service = new AppSettingsService(apiClient)

    await expect(service.updateSettings({ 'nope.key': '1' }, 'admin-1')).rejects.toMatchObject({
      code: 'SETTING_UNKNOWN_KEY',
    })
  })

  it('creates and updates settings', async () => {
    const { apiClient, rows } = createApiClient()
    const service = new AppSettingsService(apiClient)

    const created = await service.updateSettings({ [LOGIN_AUDIT_RETENTION_DAYS_KEY]: '90' }, 'admin-1')
    expect(created).toEqual([
      expect.objectContaining({ key: LOGIN_AUDIT_RETENTION_DAYS_KEY, value: '90' }),
    ])
    expect(rows).toHaveLength(1)

    const updated = await service.updateSettings({ [LOGIN_AUDIT_RETENTION_DAYS_KEY]: '180' }, 'admin-2')
    expect(updated[0]?.value).toBe('180')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ value: '180', updated_by: 'admin-2' })
  })

  it('keeps internal settings apart from the editable ones', async () => {
    const { apiClient, rows } = createApiClient()
    const service = new AppSettingsService(apiClient)

    await expect(service.readInternalSetting('sso.config')).resolves.toBeNull()
    await service.writeInternalSetting('sso.config', '{"enabled":false}', 'root')
    await service.writeInternalSetting('sso.config', '{"enabled":true}', 'root')

    expect(rows).toHaveLength(1)
    await expect(service.readInternalSetting('sso.config')).resolves.toBe('{"enabled":true}')
    await expect(service.updateSettings({ 'sso.config': '{}' }, 'admin-1')).rejects.toMatchObject({
      code: 'SETTING_UNKNOWN_KEY',
    })
  })

  it('caches reads for a minute', async () => {
    const readJson = vi.fn(async () => ({ data: [{ key: LOGIN_AUDIT_RETENTION_DAYS_KEY, value: '60' }] }))
    const apiClient = { readJson, request: vi.fn(async () => ({ ok: true, json: async () => ({}) })) }
    const service = new AppSettingsService(apiClient as unknown as DirectusApiClient)

    await service.getLoginAuditRetentionDays()
    await service.getLoginAuditRetentionDays()

    expect(readJson).toHaveBeenCalledTimes(1)
  })

  it('lists all known settings with fallbacks', async () => {
    const { apiClient } = createApiClient()
    const service = new AppSettingsService(apiClient, 365)

    const settings = await service.listSettings()
    expect(settings).toEqual([
      expect.objectContaining({ key: LOGIN_AUDIT_RETENTION_DAYS_KEY, value: '365' }),
    ])
  })
})
