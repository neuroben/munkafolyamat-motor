import { assertDirectusOk, type DirectusApiClient } from '../directus/directusApiClient.js'
import { markAsUtc } from '../../shared/timestamps.js'

export type LoginAuditOutcome = 'success' | 'denied' | 'error'

export type LoginAuditResolution =
  | 'matched'
  | 'claimed'
  | 'jit_created'
  | 'rejected_unknown'
  | 'rejected_conflict'
  | 'rejected_inactive'
  | 'invalid_response'
  | 'expired_flow'
  | 'resolution_failed'
  | 'password_login'
  | 'rejected_credentials'
  | 'rejected_rate_limited'

export interface LoginAuditEntry {
  occurredAt: string
  outcome: LoginAuditOutcome
  resolution: LoginAuditResolution
  eppn?: string
  email?: string
  displayName?: string
  department?: string
  userId?: string
  idpEntityId?: string
  errorCode?: string
  errorDetail?: string
  remember?: boolean
  ipAddress?: string
  userAgent?: string
}

export interface LoginAuditRow extends LoginAuditEntry {
  id: number
}

export interface LoginAuditPage {
  items: LoginAuditRow[]
  total: number
  page: number
  perPage: number
}

export interface LoginAuditQuery {
  page: number
  perPage: number
  outcome?: string
  search?: string
}

interface LoginAuditRowsResponse {
  data?: Array<Record<string, unknown>>
  meta?: { filter_count?: number; total_count?: number }
}

const COLLECTION = 'saml_login_audit'

const normalizeText = (value: unknown): string => (typeof value === 'string' ? value : '')

const normalizeOptionalText = (value: unknown): string | null => {
  const text = normalizeText(value).trim()
  return text ? text : null
}

const toRow = (record: Record<string, unknown>): LoginAuditRow => ({
  id: typeof record.id === 'number' ? record.id : Number(record.id ?? 0),
  occurredAt: markAsUtc(normalizeText(record.occurred_at)),
  outcome: (normalizeText(record.outcome) || 'error') as LoginAuditOutcome,
  resolution: (normalizeText(record.resolution) || 'invalid_response') as LoginAuditResolution,
  eppn: normalizeText(record.eppn),
  email: normalizeText(record.email),
  displayName: normalizeText(record.display_name),
  department: normalizeText(record.department),
  userId: normalizeText(record.user_id),
  idpEntityId: normalizeText(record.idp_entity_id),
  errorCode: normalizeText(record.error_code),
  errorDetail: normalizeText(record.error_detail),
  remember: record.remember === true,
  ipAddress: normalizeText(record.ip_address),
  userAgent: normalizeText(record.user_agent),
})

export class LoginAuditService {
  constructor(private readonly apiClient: DirectusApiClient) {}

  async record(entry: LoginAuditEntry): Promise<void> {
    try {
      const response = await this.apiClient.request(`/items/${COLLECTION}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          occurred_at: entry.occurredAt,
          outcome: entry.outcome,
          resolution: entry.resolution,
          eppn: normalizeOptionalText(entry.eppn),
          email: normalizeOptionalText(entry.email),
          display_name: normalizeOptionalText(entry.displayName),
          department: normalizeOptionalText(entry.department),
          user_id: normalizeOptionalText(entry.userId),
          idp_entity_id: normalizeOptionalText(entry.idpEntityId),
          error_code: normalizeOptionalText(entry.errorCode),
          error_detail: normalizeOptionalText(entry.errorDetail),
          remember: entry.remember === true,
          ip_address: normalizeOptionalText(entry.ipAddress),
          user_agent: normalizeOptionalText(entry.userAgent),
        }),
      })
      await assertDirectusOk(response, 'Failed to record login audit entry')
    } catch (error) {
      console.warn(`[login-audit] Failed to record login attempt: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async list(query: LoginAuditQuery): Promise<LoginAuditPage> {
    const filters: Record<string, string | number> = {
      fields: 'id,occurred_at,outcome,resolution,eppn,email,display_name,department,user_id,idp_entity_id,error_code,error_detail,remember,ip_address,user_agent',
      sort: '-occurred_at',
      limit: query.perPage,
      offset: (query.page - 1) * query.perPage,
      meta: 'filter_count,total_count',
    }

    const outcome = query.outcome?.trim().toLowerCase() ?? ''
    if (outcome === 'success' || outcome === 'denied' || outcome === 'error') {
      filters['filter[outcome][_eq]'] = outcome
    }

    const search = query.search?.trim() ?? ''
    if (search) {
      filters['filter[_or][0][eppn][_contains]'] = search
      filters['filter[_or][1][email][_contains]'] = search
      filters['filter[_or][2][display_name][_contains]'] = search
      filters['filter[_or][3][error_code][_contains]'] = search
    }

    const payload = await this.apiClient.readJson<LoginAuditRowsResponse>(
      `/items/${COLLECTION}`,
      { query: filters },
      'Failed to list login audit entries',
    )

    const items = (payload.data ?? []).map((record) => toRow(record))
    const total = payload.meta?.filter_count ?? payload.meta?.total_count ?? items.length

    return { items, total, page: query.page, perPage: query.perPage }
  }

  async countExpired(cutoffIso: string): Promise<number> {
    const payload = await this.apiClient.readJson<LoginAuditRowsResponse>(
      `/items/${COLLECTION}`,
      {
        query: {
          'filter[occurred_at][_lt]': cutoffIso,
          fields: 'id',
          limit: 1,
          meta: 'filter_count',
        },
      },
      'Failed to count expired login audit entries',
    )

    return payload.meta?.filter_count ?? 0
  }

  async purgeExpired(cutoffIso: string): Promise<number> {
    const expired = await this.countExpired(cutoffIso)
    if (expired === 0) {
      return 0
    }

    const response = await this.apiClient.request(`/items/${COLLECTION}`, {
      method: 'DELETE',
      query: { 'filter[occurred_at][_lt]': cutoffIso },
    })
    await assertDirectusOk(response, 'Failed to purge expired login audit entries')

    return expired
  }
}
