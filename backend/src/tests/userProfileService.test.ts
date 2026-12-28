import { describe, expect, it, vi } from 'vitest'
import { UserProfileService } from '../modules/profile/userProfileService.js'
import type { DirectusApiClient } from '../modules/directus/directusApiClient.js'

const storedRow = {
  id: 7,
  user_id: 'user-anna',
  theme_name: 'default',
  theme_mode: 'dark',
  locale: 'en',
  date_created: '2026-09-06T10:00:00.000Z',
  date_updated: '2026-09-06T11:00:00.000Z',
}

const createApiClient = (overrides: {
  readJsonImpl?: (path: string) => Promise<unknown>
  requestImpl?: (path: string, options?: { body?: string }) => Promise<unknown>
} = {}) => {
  const readJson = vi.fn(async (path: string) => {
    if (overrides.readJsonImpl) {
      return overrides.readJsonImpl(path)
    }
    return { data: [storedRow] }
  })
  const request = vi.fn(async (path: string, options?: { body?: string }) => {
    if (overrides.requestImpl) {
      return overrides.requestImpl(path, options)
    }
    return {
      ok: true,
      json: async () => ({ data: storedRow }),
    }
  })
  return { readJson, request, apiClient: { readJson, request } as unknown as DirectusApiClient }
}

describe('UserProfileService', () => {
  it('returns stored preferences', async () => {
    const { apiClient } = createApiClient()
    const service = new UserProfileService(apiClient)

    const prefs = await service.getPreferences('user-anna')

    expect(prefs).toMatchObject({ userId: 'user-anna', themeName: 'default', themeMode: 'dark', locale: 'en' })
  })

  it('returns defaults when no row exists', async () => {
    const { apiClient } = createApiClient({ readJsonImpl: async () => ({ data: [] }) })
    const service = new UserProfileService(apiClient)

    const prefs = await service.getPreferences('user-new')

    expect(prefs).toMatchObject({ userId: 'user-new', themeName: 'blue', themeMode: 'light', locale: 'hu' })
  })

  it('creates a row on first update', async () => {
    const { request, apiClient } = createApiClient({ readJsonImpl: async () => ({ data: [] }) })
    const service = new UserProfileService(apiClient)

    await service.updatePreferences('user-new', { themeMode: 'dark' })

    expect(request).toHaveBeenCalledTimes(1)
    const [path, options] = request.mock.calls[0] as [string, { body?: string }]
    expect(path).toBe('/items/user_profile_setting')
    expect(JSON.parse(options.body ?? '{}')).toMatchObject({ user_id: 'user-new', theme_mode: 'dark' })
  })

  it('patches the existing row on later updates', async () => {
    const { request, apiClient } = createApiClient()
    const service = new UserProfileService(apiClient)

    await service.updatePreferences('user-anna', { locale: 'hu' })

    expect(request).toHaveBeenCalledTimes(1)
    const [path] = request.mock.calls[0] as [string, unknown]
    expect(path).toBe('/items/user_profile_setting/7')
  })

  it('rejects unknown theme names, modes and locales', async () => {
    const { apiClient } = createApiClient()
    const service = new UserProfileService(apiClient)

    await expect(service.updatePreferences('user-anna', { themeName: 'neon' })).rejects.toMatchObject({
      statusCode: 400,
      code: 'PROFILE_THEME_NAME_INVALID',
    })
    await expect(service.updatePreferences('user-anna', { themeMode: 'sepia' })).rejects.toMatchObject({
      statusCode: 400,
      code: 'PROFILE_THEME_MODE_INVALID',
    })
    await expect(service.updatePreferences('user-anna', { locale: 'de' })).rejects.toMatchObject({
      statusCode: 400,
      code: 'PROFILE_LOCALE_INVALID',
    })
  })

  it('accepts every theme family', async () => {
    const { request, apiClient } = createApiClient()
    const service = new UserProfileService(apiClient)

    for (const themeName of ['blue', 'sage', 'sand', 'plum', 'terracotta', 'graphite']) {
      await service.updatePreferences('user-anna', { themeName })
    }

    expect(request).toHaveBeenCalledTimes(6)
  })

  it('returns current preferences when the patch is empty', async () => {
    const { request, apiClient } = createApiClient()
    const service = new UserProfileService(apiClient)

    const prefs = await service.updatePreferences('user-anna', {})

    expect(request).not.toHaveBeenCalled()
    expect(prefs.themeMode).toBe('dark')
  })
})
