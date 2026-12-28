import { gatewayData, gatewayFetch, jsonHeaders } from './httpClient'
import { throwApiError } from '../utils/apiError'
import type { ThemeMode } from '../theme/theme'
import { normalizeThemeName } from '../theme/themes'

export interface ProfilePreferences {
  themeName: string
  themeMode: ThemeMode
  locale: string
}

export interface ProfilePreferencesPatch {
  themeName?: string
  themeMode?: ThemeMode
  locale?: string
}

interface ProfilePreferencesResponse {
  themeName?: unknown
  themeMode?: unknown
  locale?: unknown
}

const normalizePreferences = (record: ProfilePreferencesResponse): ProfilePreferences => ({
  themeName: normalizeThemeName(record.themeName),
  themeMode: record.themeMode === 'dark' ? 'dark' : 'light',
  locale: typeof record.locale === 'string' && record.locale ? record.locale : 'hu',
})

export const getProfilePreferences = async (): Promise<ProfilePreferences> => {
  const record = await gatewayData<ProfilePreferencesResponse>('/profile', 'Failed to load profile preferences', {
    method: 'GET',
  })
  return normalizePreferences(record)
}

export const updateProfilePreferences = async (patch: ProfilePreferencesPatch): Promise<ProfilePreferences> => {
  const response = await gatewayFetch('/profile', {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    await throwApiError(response, 'Failed to save profile preferences')
  }
  const payload = (await response.json()) as { data?: ProfilePreferencesResponse }
  return normalizePreferences(payload.data ?? {})
}
