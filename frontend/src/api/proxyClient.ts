const DEFAULT_PROXY_API_BASE_URL = '/api'

const normalizeBaseUrl = (value: string): string => value.replace(/\/+$/, '')

export const PROXY_API_BASE_URL = normalizeBaseUrl(
  import.meta.env.VITE_PROXY_API_BASE_URL?.trim() || DEFAULT_PROXY_API_BASE_URL
)

export const proxyApiUrl = (path: string): string => {
  if (!path) {
    return PROXY_API_BASE_URL
  }

  return `${PROXY_API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`
}
