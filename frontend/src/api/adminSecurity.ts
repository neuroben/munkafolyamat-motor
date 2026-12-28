import {
  AdminSettingValue,
  IdpEntitySummary,
  LoginAuditListQuery,
  LoginAuditPage,
  LoginAuditPurgeResult,
  SsoConfigUpdate,
  SsoConfigView,
} from '../types'
import { throwApiError } from '../utils/apiError'
import { gatewayData, gatewayFetch, jsonHeaders } from './httpClient'

const adminPath = (path: string): string => `/admin${path.startsWith('/') ? path : `/${path}`}`

export const getLoginAuditPage = async (query: LoginAuditListQuery = {}): Promise<LoginAuditPage> => {
  const params = new URLSearchParams()

  if (query.search?.trim()) {
    params.set('search', query.search.trim())
  }

  if (query.outcome && query.outcome !== 'all') {
    params.set('outcome', query.outcome)
  }

  if (query.page && query.page > 1) {
    params.set('page', String(query.page))
  }

  if (query.perPage) {
    params.set('perPage', String(query.perPage))
  }

  const suffix = params.size > 0 ? `?${params.toString()}` : ''
  return gatewayData<LoginAuditPage>(adminPath(`/login-audit${suffix}`), 'Failed to load login audit log', {
    method: 'GET',
  })
}

export const purgeLoginAudit = async (): Promise<LoginAuditPurgeResult> => {
  const response = await gatewayFetch(adminPath('/login-audit/purge'), { method: 'POST' })

  if (!response.ok) {
    await throwApiError(response, 'Failed to purge login audit log')
  }

  const payload = (await response.json()) as { data?: LoginAuditPurgeResult }
  return payload.data as LoginAuditPurgeResult
}

export const getAdminSettings = async (): Promise<AdminSettingValue[]> =>
  gatewayData<AdminSettingValue[]>(adminPath('/settings'), 'Failed to load admin settings', { method: 'GET' })

export const updateAdminSettings = async (settings: Record<string, string>): Promise<AdminSettingValue[]> =>
  gatewayData<AdminSettingValue[]>(adminPath('/settings'), 'Failed to save admin settings', {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ settings }),
  })

export const getSsoConfig = async (): Promise<SsoConfigView> =>
  gatewayData<SsoConfigView>(adminPath('/sso'), 'Failed to load the SSO configuration', { method: 'GET' })

export const updateSsoConfig = async (update: SsoConfigUpdate): Promise<SsoConfigView> =>
  gatewayData<SsoConfigView>(adminPath('/sso'), 'Failed to save the SSO configuration', {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify(update),
  })

export const previewIdpMetadata = async (source: { url?: string; xml?: string }): Promise<IdpEntitySummary[]> => {
  const preview = await gatewayData<{ entities: IdpEntitySummary[] }>(
    adminPath('/sso/idp-preview'),
    'Failed to read the IdP metadata',
    { method: 'POST', headers: jsonHeaders, body: JSON.stringify(source) },
  )
  return preview.entities
}

export const generateSpKeyPair = async (): Promise<SsoConfigView> =>
  gatewayData<SsoConfigView>(adminPath('/sso/sp-keypair'), 'Failed to generate the SP key pair', { method: 'POST' })
