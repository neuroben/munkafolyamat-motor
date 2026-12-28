import { normalizeBaseUrl, parseBoolean } from './url.js'

export interface AppConfig {
  port: number
  directusUrl: string
  filesUpstream: string
  directusToken: string
  directusAdminEmail: string
  directusAdminPassword: string
  superadminEmail: string
  superadminPassword: string
  corsOrigins: string[]
  redisUrl: string
  sessionCookieName: string
  sessionTtlSeconds: number
  sessionCookieSecure: boolean
  sessionCookieSameSite: 'lax' | 'strict' | 'none'
  sessionCookiePath: string
  profilePictureFolderName: string
  sessionCookieDomain: string
  workflowFileStagingTtlSeconds?: number
  loginAuditRetentionDaysDefault: number
}

const DEFAULT_REDIS_URL = 'redis://cache:6379'

const parseOrigins = (value: string | undefined): string[] =>
  (value ?? '*')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

const parsePositiveInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(String(value ?? ''), 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

const parseSameSite = (value: string | undefined): 'lax' | 'strict' | 'none' => {
  const normalized = String(value ?? 'lax').trim().toLowerCase()
  return normalized === 'strict' || normalized === 'none' ? normalized : 'lax'
}

const parseRetentionDaysDefault = (value: string | undefined, fallback: number): number => {
  if (value === undefined || String(value).trim() === '') {
    return fallback
  }

  const parsed = Number.parseInt(String(value).trim(), 10)
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback
  }

  return parsed
}

export const loadConfig = (environment: NodeJS.ProcessEnv = process.env): AppConfig => ({
  port: parsePositiveInt(environment.PORT, 8080),
  directusUrl: normalizeBaseUrl(environment.DIRECTUS_URL ?? 'http://localhost:8055'),
  filesUpstream: normalizeBaseUrl(environment.FILES_UPSTREAM ?? environment.DIRECTUS_URL ?? 'http://localhost:8055'),
  directusToken: String(environment.DIRECTUS_TOKEN ?? '').trim(),
  directusAdminEmail: String(environment.DIRECTUS_ADMIN_EMAIL ?? '').trim(),
  directusAdminPassword: String(environment.DIRECTUS_ADMIN_PASSWORD ?? '').trim(),
  superadminEmail: String(environment.SUPERADMIN_EMAIL ?? '').trim().toLowerCase(),
  // Not trimmed: spaces are part of the password.
  superadminPassword: String(environment.SUPERADMIN_PASSWORD ?? ''),
  corsOrigins: parseOrigins(environment.CORS_ORIGIN),
  redisUrl: String(environment.PROXY_REDIS_URL ?? environment.REDIS ?? DEFAULT_REDIS_URL).trim() || DEFAULT_REDIS_URL,
  sessionCookieName: String(environment.PROXY_SESSION_COOKIE_NAME ?? 'formworkflow_session').trim() || 'formworkflow_session',
  sessionTtlSeconds: parsePositiveInt(environment.PROXY_SESSION_TTL_SECONDS, 60 * 60 * 24),
  sessionCookieSecure: parseBoolean(environment.PROXY_SESSION_COOKIE_SECURE),
  sessionCookieSameSite: parseSameSite(environment.PROXY_SESSION_COOKIE_SAME_SITE),
  sessionCookiePath: String(environment.PROXY_SESSION_COOKIE_PATH ?? '/').trim() || '/',
  sessionCookieDomain: String(environment.PROXY_SESSION_COOKIE_DOMAIN ?? '').trim(),
  profilePictureFolderName: String(environment.PROXY_PROFILE_PICTURE_FOLDER_NAME ?? 'profilepictures').trim() || 'profilepictures',
  workflowFileStagingTtlSeconds: parsePositiveInt(environment.WORKFLOW_FILE_STAGING_TTL_SECONDS, 60 * 60 * 24),
  loginAuditRetentionDaysDefault: parseRetentionDaysDefault(environment.LOGIN_AUDIT_RETENTION_DAYS, 365),
})
