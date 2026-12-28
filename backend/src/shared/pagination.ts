export interface PaginationParams {
  page: number
  perPage: number
  offset: number
}

const toFiniteNumber = (value: unknown): number | null => {
  const numeric = typeof value === 'string' && value.trim() === '' ? Number.NaN : Number(value)
  return Number.isFinite(numeric) ? numeric : null
}

/** 1-based page number, minimum 1. */
export const parsePage = (value: unknown, defaultPage = 1): number => {
  const numeric = toFiniteNumber(value)
  if (numeric === null || numeric < 1) {
    return defaultPage
  }

  return Math.floor(numeric)
}

/**
 * Page size with a capped maximum.
 * An oversized request is clamped to the maximum, replacing the former
 * `perPage=all -> MAX_SAFE_INTEGER` full-scan DoS vector.
 */
export const parsePerPage = (value: unknown, defaultPerPage: number, maxPerPage: number): number => {
  if (typeof value === 'string' && value.trim().toLowerCase() === 'all') {
    return maxPerPage
  }

  const numeric = toFiniteNumber(value)
  if (numeric === null || numeric <= 0) {
    return defaultPerPage
  }

  return Math.min(Math.floor(numeric), maxPerPage)
}

export const toPagination = (
  pageValue: unknown,
  perPageValue: unknown,
  defaultPerPage: number,
  maxPerPage: number,
): PaginationParams => {
  const perPage = parsePerPage(perPageValue, defaultPerPage, maxPerPage)
  const page = parsePage(pageValue, 1)

  return { page, perPage, offset: (page - 1) * perPage }
}

/** For `limit/offset` style endpoints (e.g. workflow-instance-list). */
export const parseLimitOffset = (
  limitValue: unknown,
  offsetValue: unknown,
  defaultLimit = 50,
  maxLimit = 200,
): { limit: number; offset: number } => {
  const rawLimit = toFiniteNumber(limitValue)
  const limit = rawLimit === null || rawLimit <= 0
    ? defaultLimit
    : Math.min(Math.floor(rawLimit), maxLimit)
  const rawOffset = toFiniteNumber(offsetValue)
  const offset = rawOffset === null || rawOffset < 0 ? 0 : Math.floor(rawOffset)

  return { limit: Math.max(limit, 1), offset }
}
