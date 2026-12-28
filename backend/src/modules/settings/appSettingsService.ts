import { AppError } from '../../shared/errors.js'
import { assertDirectusOk, type DirectusApiClient } from '../directus/directusApiClient.js'

export const LOGIN_AUDIT_RETENTION_DAYS_KEY = 'login_audit.retention_days'

export const DEFAULT_LOGIN_AUDIT_RETENTION_DAYS = 365
export const MIN_LOGIN_AUDIT_RETENTION_DAYS = 7
export const MAX_LOGIN_AUDIT_RETENTION_DAYS = 3650

const SETTINGS_COLLECTION = 'app_setting'
const SETTINGS_CACHE_TTL_MS = 60 * 1000

export interface AppSettingDefinition {
  key: string
  description: string
  valueKind: 'integer' | 'boolean'
}

export interface AppSettingValue {
  key: string
  value: string
  description: string
  valueKind: 'integer' | 'boolean'
}

interface SettingRow {
  key?: string
  value?: string | number | boolean | null
}

interface SettingRowsResponse {
  data?: SettingRow[]
}

const SETTING_DEFINITIONS: AppSettingDefinition[] = [
  {
    key: LOGIN_AUDIT_RETENTION_DAYS_KEY,
    description: 'Login audit retention in days. 0 disables periodic deletion.',
    valueKind: 'integer',
  },
]

const DEFINITIONS_BY_KEY = new Map(SETTING_DEFINITIONS.map((definition) => [definition.key, definition]))

const normalizeKey = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const rowValueToString = (value: SettingRow['value']): string | null => {
  if (typeof value === 'string') {
    return value
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }

  return null
}

export const parseRetentionDays = (raw: unknown, fallback: number): number => {
  const parsed = Number.parseInt(String(raw ?? '').trim(), 10)
  if (!Number.isFinite(parsed)) {
    return fallback
  }

  if (parsed === 0) {
    return 0
  }

  if (parsed < MIN_LOGIN_AUDIT_RETENTION_DAYS || parsed > MAX_LOGIN_AUDIT_RETENTION_DAYS) {
    return fallback
  }

  return parsed
}

const validateSettingValue = (definition: AppSettingDefinition, rawValue: unknown): string => {
  const text = typeof rawValue === 'string' ? rawValue.trim() : String(rawValue ?? '').trim()

  if (definition.valueKind === 'boolean') {
    const normalized = text.toLowerCase()
    if (!['1', '0', 'true', 'false', 'yes', 'no', 'on', 'off'].includes(normalized)) {
      throw new AppError(400, 'SETTING_VALUE_INVALID', `Setting "${definition.key}" must be a boolean value.`)
    }

    return ['1', 'true', 'yes', 'on'].includes(normalized) ? 'true' : 'false'
  }

  const parsed = Number.parseInt(text, 10)
  const valid = Number.isFinite(parsed)
    && (parsed === 0 || (parsed >= MIN_LOGIN_AUDIT_RETENTION_DAYS && parsed <= MAX_LOGIN_AUDIT_RETENTION_DAYS))
  if (!valid) {
    throw new AppError(
      400,
      'SETTING_VALUE_INVALID',
      `Setting "${definition.key}" must be 0 (disabled) or between ${MIN_LOGIN_AUDIT_RETENTION_DAYS} and ${MAX_LOGIN_AUDIT_RETENTION_DAYS}.`,
    )
  }

  return String(parsed)
}

export class AppSettingsService {
  private readonly cache = new Map<string, { value: string | null; expiresAt: number }>()

  constructor(
    private readonly apiClient: DirectusApiClient,
    private readonly defaultRetentionDays: number = DEFAULT_LOGIN_AUDIT_RETENTION_DAYS,
  ) {}

  listDefinitions(): AppSettingDefinition[] {
    return [...SETTING_DEFINITIONS]
  }

  async listSettings(): Promise<AppSettingValue[]> {
    const stored = await this.readStoredValues()
    return SETTING_DEFINITIONS.map((definition) => ({
      key: definition.key,
      value: stored.get(definition.key) ?? this.fallbackValue(definition),
      description: definition.description,
      valueKind: definition.valueKind,
    }))
  }

  async getSetting(key: string): Promise<string | null> {
    const normalized = normalizeKey(key)
    if (!normalized) {
      return null
    }

    const cached = this.cache.get(normalized)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value
    }

    const stored = await this.readStoredValues()
    const value = stored.get(normalized) ?? null
    this.cache.set(normalized, { value, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS })
    return value
  }

  async getLoginAuditRetentionDays(): Promise<number> {
    const stored = await this.getSetting(LOGIN_AUDIT_RETENTION_DAYS_KEY)
    return parseRetentionDays(stored, this.defaultRetentionDays)
  }

  /**
   * Reads a value that is not listed among the editable settings, such as
   * the SSO configuration. Never cached.
   */
  async readInternalSetting(key: string): Promise<string | null> {
    try {
      const response = await this.readRowsByKey(key, 'value')
      return rowValueToString(response.data?.[0]?.value)
    } catch (error) {
      if (error instanceof AppError && error.code === 'DIRECTUS_REQUEST_FAILED' && error.statusCode === 404) {
        return null
      }

      throw error
    }
  }

  async writeInternalSetting(key: string, value: string, updatedBy: string): Promise<void> {
    await this.upsertSetting(key, value, updatedBy)
  }

  async updateSettings(values: Record<string, unknown>, updatedBy: string): Promise<AppSettingValue[]> {
    const entries = Object.entries(values)
    if (entries.length === 0) {
      throw new AppError(400, 'SETTING_VALUE_INVALID', 'At least one setting must be provided.')
    }

    const updated: AppSettingValue[] = []
    for (const [rawKey, rawValue] of entries) {
      const key = normalizeKey(rawKey)
      const definition = DEFINITIONS_BY_KEY.get(key)
      if (!definition) {
        throw new AppError(400, 'SETTING_UNKNOWN_KEY', `Unknown setting "${key}".`)
      }

      const value = validateSettingValue(definition, rawValue)
      await this.upsertSetting(key, value, updatedBy)
      this.cache.delete(key)
      updated.push({ key, value, description: definition.description, valueKind: definition.valueKind })
    }

    return updated
  }

  private fallbackValue(definition: AppSettingDefinition): string {
    if (definition.key === LOGIN_AUDIT_RETENTION_DAYS_KEY) {
      return String(parseRetentionDays(this.defaultRetentionDays, DEFAULT_LOGIN_AUDIT_RETENTION_DAYS))
    }

    return ''
  }

  private async readRowsByKey(key: string, fields: string): Promise<SettingRowsResponse> {
    return this.apiClient.readJson<SettingRowsResponse>(
      `/items/${SETTINGS_COLLECTION}`,
      { query: { 'filter[key][_eq]': key, fields, limit: 1 } },
      'Failed to read application setting',
    )
  }

  private async readStoredValues(): Promise<Map<string, string>> {
    const stored = new Map<string, string>()
    let response: SettingRowsResponse
    try {
      response = await this.apiClient.readJson<SettingRowsResponse>(
        `/items/${SETTINGS_COLLECTION}`,
        {
          query: {
            fields: 'key,value',
            'filter[key][_in]': SETTING_DEFINITIONS.map((definition) => definition.key).join(','),
            limit: 100,
          },
        },
        'Failed to read application settings',
      )
    } catch (error) {
      if (error instanceof AppError && error.code === 'DIRECTUS_REQUEST_FAILED' && error.statusCode === 404) {
        return stored
      }

      throw error
    }

    for (const row of response.data ?? []) {
      const key = normalizeKey(row?.key)
      const value = rowValueToString(row?.value)
      if (key && value !== null) {
        stored.set(key, value)
      }
    }

    return stored
  }

  private async upsertSetting(key: string, value: string, updatedBy: string): Promise<void> {
    const existing = await this.readRowsByKey(key, 'id')
    const existingId = (existing.data?.[0] as { id?: string | number } | undefined)?.id

    if (existingId === undefined || existingId === null || existingId === '') {
      const response = await this.apiClient.request(`/items/${SETTINGS_COLLECTION}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value, updated_by: updatedBy || null }),
      })
      await assertDirectusOk(response, 'Failed to create application setting')
      return
    }

    const response = await this.apiClient.request(
      `/items/${SETTINGS_COLLECTION}/${encodeURIComponent(String(existingId))}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value, updated_by: updatedBy || null }),
      },
    )
    await assertDirectusOk(response, 'Failed to update application setting')
  }
}
