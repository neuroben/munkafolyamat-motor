import { afterEach, describe, expect, it, vi } from 'vitest'
import { getProfilePreferences, updateProfilePreferences } from './profile'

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

describe('profile api', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('loads preferences through the gateway endpoint', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/profile')
      expect(init).toEqual(expect.objectContaining({ method: 'GET' }))

      return createJsonResponse({
        data: { userId: 'user-1', themeName: 'sage', themeMode: 'dark', locale: 'en' },
      })
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await getProfilePreferences()

    expect(result).toEqual({ themeName: 'sage', themeMode: 'dark', locale: 'en' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('normalizes missing fields to defaults', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => createJsonResponse({ data: {} })),
    )

    const result = await getProfilePreferences()

    expect(result).toEqual({ themeName: 'blue', themeMode: 'light', locale: 'hu' })
  })

  it('maps the legacy default theme to blue', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => createJsonResponse({ data: { themeName: 'default' } })),
    )

    const result = await getProfilePreferences()

    expect(result.themeName).toBe('blue')
  })

  it('saves preferences with a PATCH contract', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/profile')
      expect(init).toEqual(expect.objectContaining({ method: 'PATCH' }))
      expect(JSON.parse(String(init?.body))).toEqual({ themeMode: 'dark' })

      return createJsonResponse({
        data: { userId: 'user-1', themeName: 'sage', themeMode: 'dark', locale: 'hu' },
      })
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await updateProfilePreferences({ themeMode: 'dark' })

    expect(result.themeMode).toBe('dark')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
