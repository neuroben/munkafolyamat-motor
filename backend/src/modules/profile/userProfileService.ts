import { AppError } from '../../shared/errors.js'
import { assertDirectusOk, type DirectusApiClient } from '../directus/directusApiClient.js'

export type ProfileThemeMode = 'light' | 'dark'

export interface UserProfilePreferences {
  userId: string
  themeName: string
  themeMode: ProfileThemeMode
  locale: string
  dateCreated: string
  dateUpdated: string
}

export interface UserProfilePreferencesPatch {
  themeName?: unknown
  themeMode?: unknown
  locale?: unknown
}

interface ProfileRowsResponse {
  data?: Array<Record<string, unknown>>
}

interface ProfileRowResponse {
  data?: Record<string, unknown>
}

const COLLECTION = 'user_profile_setting'

const PROFILE_FIELDS = 'id,user_id,theme_name,theme_mode,locale,date_created,date_updated'

const SUPPORTED_THEME_NAMES = ['blue', 'sage', 'sand', 'plum', 'terracotta', 'graphite']

const SUPPORTED_THEME_MODES: ProfileThemeMode[] = ['light', 'dark']

const SUPPORTED_LOCALES = ['hu', 'en']

const MAX_THEME_NAME_LENGTH = 64

export const DEFAULT_PROFILE_PREFERENCES = {
  themeName: 'blue',
  themeMode: 'light',
  locale: 'hu',
} as const

const normalizeText = (value: unknown): string => (typeof value === 'string' ? value : '')

const toPreferences = (userId: string, record: Record<string, unknown> | null): UserProfilePreferences => ({
  userId,
  themeName: normalizeText(record?.theme_name) || DEFAULT_PROFILE_PREFERENCES.themeName,
  themeMode: record?.theme_mode === 'dark' ? 'dark' : 'light',
  locale: normalizeText(record?.locale) || DEFAULT_PROFILE_PREFERENCES.locale,
  dateCreated: normalizeText(record?.date_created),
  dateUpdated: normalizeText(record?.date_updated),
})

export class UserProfileService {
  constructor(private readonly apiClient: DirectusApiClient) {}

  async getPreferences(userId: string): Promise<UserProfilePreferences> {
    const user = userId.trim()
    if (!user) {
      throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'An authenticated session is required.')
    }

    const row = await this.loadRow(user)
    return toPreferences(user, row)
  }

  async updatePreferences(userId: string, patch: UserProfilePreferencesPatch): Promise<UserProfilePreferences> {
    const user = userId.trim()
    if (!user) {
      throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'An authenticated session is required.')
    }

    const body: Record<string, unknown> = { date_updated: new Date().toISOString() }
    if (patch.themeName !== undefined) {
      body.theme_name = this.validateThemeName(patch.themeName)
    }
    if (patch.themeMode !== undefined) {
      body.theme_mode = this.validateThemeMode(patch.themeMode)
    }
    if (patch.locale !== undefined) {
      body.locale = this.validateLocale(patch.locale)
    }
    if (Object.keys(body).length === 1) {
      return this.getPreferences(user)
    }

    const existing = await this.loadRow(user)
    if (!existing) {
      const response = await this.apiClient.request(`/items/${COLLECTION}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: user,
          theme_name: body.theme_name ?? DEFAULT_PROFILE_PREFERENCES.themeName,
          theme_mode: body.theme_mode ?? DEFAULT_PROFILE_PREFERENCES.themeMode,
          locale: body.locale ?? DEFAULT_PROFILE_PREFERENCES.locale,
        }),
      })
      const created = await this.readRowResponse(response, 'Failed to save profile preferences')
      return toPreferences(user, created)
    }

    const response = await this.apiClient.request(`/items/${COLLECTION}/${existing.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const updated = await this.readRowResponse(response, 'Failed to save profile preferences')
    return toPreferences(user, updated)
  }

  private validateThemeName(value: unknown): string {
    const themeName = normalizeText(value).trim()
    if (!themeName || themeName.length > MAX_THEME_NAME_LENGTH || !SUPPORTED_THEME_NAMES.includes(themeName)) {
      throw new AppError(400, 'PROFILE_THEME_NAME_INVALID', 'The selected theme is not supported.')
    }
    return themeName
  }

  private validateThemeMode(value: unknown): ProfileThemeMode {
    const themeMode = normalizeText(value).trim()
    if (!SUPPORTED_THEME_MODES.includes(themeMode as ProfileThemeMode)) {
      throw new AppError(400, 'PROFILE_THEME_MODE_INVALID', 'Theme mode must be light or dark.')
    }
    return themeMode as ProfileThemeMode
  }

  private validateLocale(value: unknown): string {
    const locale = normalizeText(value).trim()
    if (!SUPPORTED_LOCALES.includes(locale)) {
      throw new AppError(400, 'PROFILE_LOCALE_INVALID', 'Locale must be hu or en.')
    }
    return locale
  }

  private async loadRow(userId: string): Promise<(Record<string, unknown> & { id: number }) | null> {
    const payload = await this.apiClient.readJson<ProfileRowsResponse>(
      `/items/${COLLECTION}`,
      {
        query: {
          fields: PROFILE_FIELDS,
          limit: 1,
          'filter[user_id][_eq]': userId,
        },
      },
      'Failed to load profile preferences',
    )
    const row = payload.data?.[0]
    if (!row || typeof row !== 'object' || typeof row.id !== 'number') {
      return null
    }
    return row as Record<string, unknown> & { id: number }
  }

  private async readRowResponse(response: Response, fallbackMessage: string): Promise<Record<string, unknown>> {
    await assertDirectusOk(response, fallbackMessage)
    const payload = (await response.json()) as ProfileRowResponse
    if (!payload.data || typeof payload.data !== 'object') {
      throw new AppError(500, 'WORKFLOW_DATA_INVALID', fallbackMessage)
    }
    return payload.data
  }
}
