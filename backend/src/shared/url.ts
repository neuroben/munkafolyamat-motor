import { AppError } from './errors.js'

export const normalizeBaseUrl = (value: string): string => value.trim().replace(/\/+$/, '')

/**
 * Joins a client-controlled path to a configured base URL. The two are
 * concatenated on purpose: `new URL(path, base)` reads `//host/x` and `/\host/x`
 * as another host, which would let the caller pick the server we talk to.
 * The leading slash ends the host part, so the path cannot extend it either.
 */
export const buildUpstreamUrl = (baseUrl: string, upstreamPath: string): URL => {
  if (!upstreamPath.startsWith('/')) {
    throw new AppError(400, 'PROXY_PATH_INVALID', 'The proxy path must start with a slash.')
  }

  return new URL(`${baseUrl}${upstreamPath}`)
}

export const stripPrefix = (requestUrl: string, prefix: string): string => {
  const parsedUrl = new URL(requestUrl, 'http://internal.local')
  const strippedPath = parsedUrl.pathname === prefix ? '/' : parsedUrl.pathname.slice(prefix.length) || '/'
  return `${strippedPath}${parsedUrl.search}`
}

export const parseBoolean = (value: string | undefined): boolean => {
  const normalized = String(value ?? '').trim().toLowerCase()
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on'
}

export const slugifyValue = (value: string, fallback = 'file'): string => {
  const normalized = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const slug = normalized
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')

  return slug || fallback
}
