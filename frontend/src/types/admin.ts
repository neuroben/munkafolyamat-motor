// The superadmin comes from configuration and cannot be assigned.
export type AssignableRole = 'user' | 'editor' | 'admin'

export type AppRole = AssignableRole | 'superadmin'

export interface AdminTagType {
  key: string
  label: string
  pluralLabel: string
  sortOrder: number
}

export interface AdminUserTagRef {
  id: string
  name: string
  slug: string
  description: string
  typeKey: string
  typeLabel: string
}

export interface AdminUserRecord {
  id: string
  firstName: string
  lastName: string
  name: string
  email: string
  title: string
  role: string
  status: string
  isActive: boolean
  appRole: AppRole
  isAdmin: boolean
  isRoleLocked: boolean
  department: string
  legacyDepartment: string
  avatarFileId: string
  avatarFilenameDownload: string
  avatarUrl: string
  tagMemberships: Record<string, AdminUserTagRef[]>
  tags: AdminUserTagRef[]
}

export interface PaginatedAdminUsers {
  items: AdminUserRecord[]
  total: number
  page: number
  perPage: number
}

export interface AdminUserListQuery {
  search?: string
  status?: 'all' | 'active' | 'inactive'
  departmentIds?: string[]
  projectIds?: string[]
  page?: number
  perPage?: number | 'all'
  sortBy?: string
  sortDir?: 'asc' | 'desc'
}

export interface AdminTagEntity {
  id: string
  tagTypeKey: string
  name: string
  slug: string
  description: string
  isActive: boolean
  memberCount: number
}

export interface AdminTagEntityPayload {
  name: string
  slug: string
  description: string
  isActive: boolean
}

export interface AdminUserProfilePayload {
  first_name: string
  last_name: string
  email: string
  title: string
  department: string
  status: string
}

export interface AdminBulkTagAssignmentPayload {
  userIds: string[]
  tagTypeKey: string
  tagIds: string[]
  operation?: 'add' | 'remove'
}

export interface AdminActivityRow {
  id: string
  instanceId: string
  templateId: string
  templateTitle: string
  templateVersionLabel: string
  timestamp: string
  eventType: string
  statusChangeText: string
  assignmentLabel: string
  changedFieldCount: number
  changedFields: Array<{ key: string; value: string }>
  comment: string
  userRoleLabel: string
  isOwnEvent: boolean
  isRelatedInstance: boolean
}

export interface AdminActivityRowsPage {
  items: AdminActivityRow[]
  total: number
  page: number
  perPage: number
}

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

export interface LoginAuditRow {
  id: number
  occurredAt: string
  outcome: LoginAuditOutcome
  resolution: LoginAuditResolution
  eppn: string
  email: string
  displayName: string
  department: string
  userId: string
  idpEntityId: string
  errorCode: string
  errorDetail: string
  remember: boolean
  ipAddress: string
  userAgent: string
}

export interface LoginAuditPage {
  items: LoginAuditRow[]
  total: number
  page: number
  perPage: number
}

export interface LoginAuditListQuery {
  page?: number
  perPage?: number
  outcome?: 'all' | LoginAuditOutcome
  search?: string
}

export interface LoginAuditPurgeResult {
  deleted: number
  retentionDays: number
  cutoff: string
}

export interface AdminSettingValue {
  key: string
  value: string
  description: string
  valueKind: 'integer' | 'boolean'
}

export interface CertificateSummary {
  fingerprintSha256: string
  subject: string
  validTo: string
  expired: boolean
}

/** The university SSO connection as the superadmin sees it. */
export interface SsoConfigView {
  source: 'environment' | 'database'
  enabled: boolean
  ready: boolean
  publicBaseUrl: string
  spEntityId: string
  spEntityIdOverride: string
  spAcsUrl: string
  spMetadataUrl: string
  spCertificate: string
  spCertificateInfo: CertificateSummary | null
  spPrivateKeyPresent: boolean
  idpMetadataUrl: string
  idpEntityId: string
  idpSsoUrl: string
  idpCertificateInfo: CertificateSummary | null
  jitProvisioning: boolean
  validateInResponseTo: boolean
  loginButtonLabel: string
  updatedAt: string
  updatedBy: string
}

export interface SsoConfigUpdate {
  enabled?: boolean
  publicBaseUrl?: string
  spEntityId?: string
  idpMetadataUrl?: string
  idpMetadataXml?: string
  idpEntityId?: string
  refreshIdpMetadata?: boolean
  jitProvisioning?: boolean
  validateInResponseTo?: boolean
  loginButtonLabel?: string
}

export interface IdpEntitySummary {
  entityId: string
  displayName: string
  ssoUrl: string
}
