import {
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
} from 'react'
import { useSearchParams } from 'react-router'
import AppMultiSelect from '../components/AppMultiSelect'
import AppSelect from '../components/AppSelect'
import StatusBadge from '../components/StatusBadge'
import { UserContext } from '../context/UserContext'
import { useToast } from '../context/ToastContext'
import { useI18n } from '../i18n/useI18n'
import {
  archiveAdminUser,
  archiveAdminUsers,
  bulkAssignAdminTags,
  createAdminTagEntity,
  deleteAdminTagEntity,
  deleteAdminUserAvatar,
  getAdminTagEntities,
  getAdminTagTypes,
  getAdminUser,
  getAdminUserActivity,
  getAdminUsersPage,
  setAdminUserStatus,
  setAdminUserTags,
  toggleAdminUserStatus,
  setAdminUserRole,
  toggleAdminUsersStatus,
  updateAdminTagEntity,
  updateAdminUserProfile,
  uploadAdminUserAvatar,
} from '../api/adminUsers'
import {
  getAdminSettings,
  getLoginAuditPage,
  purgeLoginAudit,
  updateAdminSettings,
} from '../api/adminSecurity'
import AdminSsoSection from './AdminSsoSection'
import { UserContextType } from '../types'
import type {
  AdminActivityRow,
  AdminActivityRowsPage,
  AdminTagEntity,
  AdminTagType,
  AdminUserListQuery,
  AdminUserRecord,
  AppRole,
  LoginAuditListQuery,
  LoginAuditPage,
  LoginAuditRow,
  PaginatedAdminUsers,
} from '../types'
import { slugifyDisplayName } from '../utils/slugify'

type AdminSection = 'users' | 'tags' | 'login-audit' | 'saml'
type SortDirection = 'asc' | 'desc'
type UserTableInteractionMode = 'open' | 'select'

interface UserQueryState {
  section: AdminSection
  userId: string
  search: string
  status: 'all' | 'active' | 'inactive'
  departmentIds: string[]
  projectIds: string[]
  page: number
  perPage: number | 'all'
  sortBy: string
  sortDir: SortDirection
}

interface ProfileDraft {
  firstName: string
  lastName: string
  email: string
  title: string
  department: string
  appRole: AppRole
}

interface TagEditorDraft {
  id: string | null
  name: string
  slug: string
  description: string
  isActive: boolean
}

const DEFAULT_QUERY: UserQueryState = {
  section: 'users',
  userId: '',
  search: '',
  status: 'all',
  departmentIds: [],
  projectIds: [],
  page: 1,
  perPage: 20,
  sortBy: 'name',
  sortDir: 'asc',
}

const EMPTY_USERS_PAGE: PaginatedAdminUsers = {
  items: [],
  total: 0,
  page: 1,
  perPage: 20,
}

const EMPTY_ACTIVITY_PAGE: AdminActivityRowsPage = {
  items: [],
  total: 0,
  page: 1,
  perPage: 10,
}

const EMPTY_LOGIN_AUDIT_PAGE: LoginAuditPage = {
  items: [],
  total: 0,
  page: 1,
  perPage: 20,
}

const LOGIN_AUDIT_RETENTION_KEY = 'login_audit.retention_days'
const EMPTY_TAG_EDITOR: TagEditorDraft = {
  id: null,
  name: '',
  slug: '',
  description: '',
  isActive: true,
}

const ROWS_PER_PAGE_OPTIONS: Array<number | 'all'> = [20, 50, 100, 'all']

const readCsvParam = (searchParams: URLSearchParams, key: string): string[] => {
  const directValues = searchParams.getAll(key).map((item) => item.trim()).filter(Boolean)
  if (directValues.length > 0) {
    return Array.from(new Set(directValues))
  }

  const csvValue = searchParams.get(key)?.trim() ?? ''
  if (!csvValue) {
    return []
  }

  return Array.from(new Set(csvValue.split(',').map((item) => item.trim()).filter(Boolean)))
}

const parseQueryState = (searchParams: URLSearchParams): UserQueryState => {
  const rawPerPage = searchParams.get('perPage')?.trim() ?? ''
  const parsedPerPage = rawPerPage === 'all'
    ? 'all'
    : Number.isFinite(Number(rawPerPage)) && Number(rawPerPage) > 0
      ? Number(rawPerPage)
      : DEFAULT_QUERY.perPage
  const parsedPage = Number(searchParams.get('page') ?? DEFAULT_QUERY.page)
  const rawStatus = searchParams.get('status')?.trim()
  const rawSection = searchParams.get('section')?.trim()
  const rawSortDir = searchParams.get('sortDir')?.trim()

  return {
    section: rawSection === 'tags' || rawSection === 'login-audit' || rawSection === 'saml' ? rawSection : 'users',
    userId: searchParams.get('user')?.trim() ?? '',
    search: searchParams.get('search')?.trim() ?? '',
    status: rawStatus === 'active' || rawStatus === 'inactive' ? rawStatus : 'all',
    departmentIds: readCsvParam(searchParams, 'department'),
    projectIds: readCsvParam(searchParams, 'project'),
    page: Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : DEFAULT_QUERY.page,
    perPage: parsedPerPage,
    sortBy: searchParams.get('sortBy')?.trim() || DEFAULT_QUERY.sortBy,
    sortDir: rawSortDir === 'desc' ? 'desc' : 'asc',
  }
}

const toUserListQuery = (state: UserQueryState): AdminUserListQuery => ({
  search: state.search,
  status: state.status,
  departmentIds: state.departmentIds,
  projectIds: state.projectIds,
  page: state.page,
  perPage: state.perPage,
  sortBy: state.sortBy,
  sortDir: state.sortDir,
})

const buildSearchParams = (
  current: URLSearchParams,
  updates: Partial<{
    section: AdminSection
    user: string | null
    search: string
    status: 'all' | 'active' | 'inactive'
    department: string[]
    project: string[]
    page: number
    perPage: number | 'all'
    sortBy: string
    sortDir: SortDirection
  }>,
): URLSearchParams => {
  const next = new URLSearchParams(current)

  const setScalar = (key: string, value: string | number | null | undefined, removeWhen?: Array<string | number>) => {
    if (
      value === null
      || value === undefined
      || value === ''
      || (removeWhen && removeWhen.includes(value))
    ) {
      next.delete(key)
      return
    }

    next.set(key, String(value))
  }

  if ('section' in updates) {
    setScalar('section', updates.section, ['users'])
  }

  if ('user' in updates) {
    setScalar('user', updates.user)
  }

  if ('search' in updates) {
    setScalar('search', updates.search?.trim() ?? '')
  }

  if ('status' in updates) {
    setScalar('status', updates.status, ['all'])
  }

  if ('department' in updates) {
    const values = Array.from(new Set((updates.department ?? []).map((item) => item.trim()).filter(Boolean)))
    setScalar('department', values.length > 0 ? values.join(',') : '')
  }

  if ('project' in updates) {
    const values = Array.from(new Set((updates.project ?? []).map((item) => item.trim()).filter(Boolean)))
    setScalar('project', values.length > 0 ? values.join(',') : '')
  }

  if ('page' in updates) {
    setScalar('page', updates.page, [1])
  }

  if ('perPage' in updates) {
    setScalar('perPage', updates.perPage, [20])
  }

  if ('sortBy' in updates) {
    setScalar('sortBy', updates.sortBy, ['name'])
  }

  if ('sortDir' in updates) {
    setScalar('sortDir', updates.sortDir, ['asc'])
  }

  return next
}

const createProfileDraft = (user: AdminUserRecord | null): ProfileDraft => ({
  firstName: user?.firstName ?? '',
  lastName: user?.lastName ?? '',
  email: user?.email ?? '',
  title: user?.title ?? '',
  department: user?.legacyDepartment ?? '',
  appRole: user?.appRole ?? 'user',
})

const getStatusLabelKey = (status: string): string =>
  status === 'active'
    ? 'common.active'
    : 'common.inactive'

const getUserInitials = (user: Pick<AdminUserRecord, 'firstName' | 'lastName' | 'name'>): string => {
  const first = user.firstName?.trim().charAt(0) ?? ''
  const last = user.lastName?.trim().charAt(0) ?? ''

  if (first || last) {
    return `${last}${first}`.toUpperCase()
  }

  return user.name.trim().slice(0, 2).toUpperCase() || '?'
}

const formatTimestamp = (value: string, locale: string): string => {
  if (!value) {
    return '—'
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }

  return date.toLocaleString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const buildPageItems = (currentPage: number, totalPages: number): Array<number | 'ellipsis'> => {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1)
  }

  const pages = new Set<number>([1, totalPages, currentPage - 1, currentPage, currentPage + 1, 2, totalPages - 1])
  const sorted = Array.from(pages).filter((page) => page >= 1 && page <= totalPages).sort((left, right) => left - right)
  const items: Array<number | 'ellipsis'> = []

  sorted.forEach((page, index) => {
    const previous = sorted[index - 1]
    if (typeof previous === 'number' && page - previous > 1) {
      items.push('ellipsis')
    }
    items.push(page)
  })

  return items
}

const buildTagMemberships = (
  user: AdminUserRecord,
  tagTypeKey: string,
  targetIds: string[],
  tagTypes: AdminTagType[],
  tagEntitiesByType: Record<string, AdminTagEntity[]>,
): AdminUserRecord => {
  const typeLabel = tagTypes.find((item) => item.key === tagTypeKey)?.label ?? tagTypeKey
  const currentById = new Map(user.tags.map((tag) => [tag.id, tag]))
  const nextTags = targetIds.map((tagId) => {
    const entity = tagEntitiesByType[tagTypeKey]?.find((item) => item.id === tagId)
    const fallback = currentById.get(tagId)

    return {
      id: tagId,
      name: entity?.name ?? fallback?.name ?? tagId,
      slug: entity?.slug ?? fallback?.slug ?? '',
      description: entity?.description ?? fallback?.description ?? '',
      typeKey: tagTypeKey,
      typeLabel,
    }
  })

  const nextMemberships = {
    ...user.tagMemberships,
    [tagTypeKey]: nextTags,
  }
  const sortOrderByType = new Map(tagTypes.map((type) => [type.key, type.sortOrder]))
  const flattenedTags = Object.values(nextMemberships)
    .flat()
    .sort((left, right) => {
      const leftOrder = sortOrderByType.get(left.typeKey) ?? 999
      const rightOrder = sortOrderByType.get(right.typeKey) ?? 999

      if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder
      }

      return left.name.localeCompare(right.name, 'hu')
    })

  return {
    ...user,
    tagMemberships: nextMemberships,
    tags: flattenedTags,
  }
}

const ActionMenu: FC<{
  isOpen: boolean
  onToggle: () => void
  onClose: () => void
  children: React.ReactNode
}> = ({ isOpen, onToggle, onClose, children }) => {
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!isOpen) {
      return
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (!rootRef.current?.contains(target)) {
        onClose()
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [isOpen, onClose])

  return (
    <div ref={rootRef} className="admin-workspace__menu">
      <button
        type="button"
        className="btn btn-outline-secondary btn-sm admin-workspace__menu-trigger"
        aria-expanded={isOpen}
        onClick={(event) => {
          event.stopPropagation()
          onToggle()
        }}
      >
        ⋯
      </button>

      {isOpen && (
        <div className="admin-workspace__menu-popover" onClick={(event) => event.stopPropagation()}>
          {children}
        </div>
      )}
    </div>
  )
}

const ActivityTable: FC<{
  rows: AdminActivityRow[]
  locale: string
  emptyLabel: string
}> = ({ rows, locale, emptyLabel }) => {
  const { t } = useI18n()

  if (rows.length === 0) {
    return <div className="text-muted">{emptyLabel}</div>
  }

  return (
    <div className="table-responsive">
      <table className="table table-hover align-middle mb-0">
        <thead className="app-table-head">
          <tr>
            <th>{t('common.date')}</th>
            <th>{t('admin.activityEvent')}</th>
            <th>{t('admin.activityDescription')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{formatTimestamp(row.timestamp, locale)}</td>
              <td>
                <div className="app-table-titlecell">{row.templateTitle}</div>
                <small className="text-muted">{row.templateVersionLabel}</small>
              </td>
              <td>
                <div className="fw-semibold">{row.statusChangeText || row.eventType}</div>
                <small className="text-muted">
                  {row.assignmentLabel || row.comment || row.userRoleLabel || row.instanceId}
                </small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const TagGroupSection: FC<{
  tagType: AdminTagType
  options: AdminTagEntity[]
  selectedIds: string[]
  isSaving: boolean
  onChange: (nextIds: string[]) => void
}> = ({ tagType, options, selectedIds, isSaving, onChange }) => {
  const { t } = useI18n()

  return (
    <section className="admin-workspace__section-card">
      <div className="admin-workspace__section-head">
        <div>
          <h6 className="mb-1">{tagType.pluralLabel}</h6>
          <p className="text-muted mb-0">{t('admin.dynamicTagSectionHelp', { label: tagType.label })}</p>
        </div>
      </div>
      <AppMultiSelect
        ariaLabel={tagType.pluralLabel}
        value={selectedIds}
        options={options
          .filter((item) => item.isActive)
          .map((item) => ({
            value: item.id,
            label: item.name,
            description: item.description,
          }))}
        disabled={isSaving}
        placeholder={t('admin.selectTagsPlaceholder', { label: tagType.pluralLabel })}
        onChange={onChange}
      />
    </section>
  )
}

const getLoginAuditResolutionLabelKey = (resolution: LoginAuditRow['resolution']): string => {
  switch (resolution) {
    case 'matched':
      return 'admin.loginAuditResolutionMatched'
    case 'claimed':
      return 'admin.loginAuditResolutionClaimed'
    case 'jit_created':
      return 'admin.loginAuditResolutionJitCreated'
    case 'rejected_unknown':
      return 'admin.loginAuditResolutionRejectedUnknown'
    case 'rejected_conflict':
      return 'admin.loginAuditResolutionRejectedConflict'
    case 'rejected_inactive':
      return 'admin.loginAuditResolutionRejectedInactive'
    case 'expired_flow':
      return 'admin.loginAuditResolutionExpiredFlow'
    case 'resolution_failed':
      return 'admin.loginAuditResolutionFailed'
    case 'password_login':
      return 'admin.loginAuditResolutionPasswordLogin'
    case 'rejected_credentials':
      return 'admin.loginAuditResolutionRejectedCredentials'
    case 'rejected_rate_limited':
      return 'admin.loginAuditResolutionRejectedRateLimited'
    case 'invalid_response':
    default:
      return 'admin.loginAuditResolutionInvalidResponse'
  }
}

const LoginAuditSection: FC = () => {
  const { addToast } = useToast()
  const { locale, t } = useI18n()
  const [page, setPage] = useState(1)
  const [outcome, setOutcome] = useState<LoginAuditListQuery['outcome']>('all')
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [auditPage, setAuditPage] = useState<LoginAuditPage>(EMPTY_LOGIN_AUDIT_PAGE)
  const [isLoading, setIsLoading] = useState(false)
  const [retentionDraft, setRetentionDraft] = useState('')
  const [isSavingSettings, setIsSavingSettings] = useState(false)
  const [isPurging, setIsPurging] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchDraft.trim())
      setPage(1)
    }, 400)

    return () => clearTimeout(timer)
  }, [searchDraft])

  const loadSettings = useCallback(async () => {
    const loaded = await getAdminSettings()
    const retention = loaded.find((item) => item.key === LOGIN_AUDIT_RETENTION_KEY)?.value ?? ''
    setRetentionDraft((prev) => (prev === '' ? retention : prev))
  }, [])

  useEffect(() => {
    const bootstrap = async () => {
      try {
        await loadSettings()
      } catch (error) {
        addToast('error', error instanceof Error ? error.message : String(error))
      }
    }

    void bootstrap()
  }, [addToast, loadSettings])

  useEffect(() => {
    const loadAudit = async () => {
      setIsLoading(true)

      try {
        const nextPage = await getLoginAuditPage({ page, perPage: 20, outcome, search })
        setAuditPage(nextPage)
      } catch (error) {
        addToast('error', error instanceof Error ? error.message : String(error))
      } finally {
        setIsLoading(false)
      }
    }

    void loadAudit()
  }, [addToast, page, outcome, search, reloadKey])

  const totalPages = Math.max(1, Math.ceil(auditPage.total / Math.max(1, auditPage.perPage)))
  const retentionDisabled = retentionDraft.trim() === '0'

  const handleSaveRetention = async () => {
    setIsSavingSettings(true)

    try {
      const updated = await updateAdminSettings({ [LOGIN_AUDIT_RETENTION_KEY]: retentionDraft.trim() })
      const saved = updated.find((item) => item.key === LOGIN_AUDIT_RETENTION_KEY)?.value ?? retentionDraft.trim()
      setRetentionDraft(saved)
      addToast('success', t('admin.loginAuditRetentionSaved'))
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setIsSavingSettings(false)
    }
  }

  const handlePurge = async () => {
    setIsPurging(true)

    try {
      const result = await purgeLoginAudit()
      addToast('success', t('admin.loginAuditPurged', { count: result.deleted }))
      setPage(1)
      setReloadKey((prev) => prev + 1)
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setIsPurging(false)
    }
  }

  return (
    <Fragment>
      <section className="admin-workspace__section-card">
        <div className="admin-workspace__section-head">
          <div>
            <h6 className="mb-1">{t('admin.loginAuditRetentionTitle')}</h6>
            <p className="text-muted mb-0">{t('admin.loginAuditRetentionHelp')}</p>
          </div>
        </div>
        <div className="d-flex flex-wrap align-items-end gap-2">
          <div>
            <label className="form-label" htmlFor="login-audit-retention">
              {t('admin.loginAuditRetentionLabel')}
            </label>
            <input
              id="login-audit-retention"
              className="form-control"
              inputMode="numeric"
              value={retentionDraft}
              onChange={(event) => setRetentionDraft(event.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isSavingSettings}
            onClick={() => {
              void handleSaveRetention()
            }}
          >
            {isSavingSettings ? t('common.saving') : t('admin.loginAuditRetentionSave')}
          </button>
          <button
            type="button"
            className="btn btn-outline-danger"
            disabled={isPurging}
            onClick={() => {
              void handlePurge()
            }}
          >
            {t('admin.loginAuditPurgeNow')}
          </button>
        </div>
        {retentionDisabled && <p className="text-muted mb-0 mt-2">{t('admin.loginAuditPurgeDisabled')}</p>}
      </section>

      <div className="card admin-workspace__tags-shell">
        <div className="card-body">
          <div className="d-flex flex-wrap gap-2 mb-3">
            <input
              className="form-control"
              style={{ maxWidth: '24rem' }}
              value={searchDraft}
              placeholder={t('admin.loginAuditSearchPlaceholder')}
              onChange={(event) => setSearchDraft(event.target.value)}
            />
            <select
              className="form-select"
              style={{ maxWidth: '12rem' }}
              aria-label={t('common.status')}
              value={outcome ?? 'all'}
              onChange={(event) => {
                const next = event.target.value
                setOutcome(next === 'success' || next === 'denied' || next === 'error' ? next : 'all')
                setPage(1)
              }}
            >
              <option value="all">{t('admin.loginAuditOutcomeAll')}</option>
              <option value="success">{t('admin.loginAuditOutcomeSuccess')}</option>
              <option value="denied">{t('admin.loginAuditOutcomeDenied')}</option>
              <option value="error">{t('admin.loginAuditOutcomeError')}</option>
            </select>
          </div>

          {isLoading && auditPage.items.length === 0 ? (
            <div className="text-muted">{t('common.loading')}</div>
          ) : auditPage.items.length === 0 ? (
            <div className="app-empty-hint">{t('admin.loginAuditNoRows')}</div>
          ) : (
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0">
                <thead className="app-table-head">
                  <tr>
                    <th>{t('common.date')}</th>
                    <th>{t('admin.userColumn')}</th>
                    <th>{t('common.status')}</th>
                    <th>{t('admin.eventColumn')}</th>
                  </tr>
                </thead>
                <tbody>
                  {auditPage.items.map((row) => (
                    <tr key={row.id}>
                      <td className="text-nowrap">{formatTimestamp(row.occurredAt, locale)}</td>
                      <td>
                        <div className="app-table-titlecell">{row.displayName || row.email || row.eppn || '—'}</div>
                        <small className="text-muted">{[row.email, row.eppn].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ')}</small>
                        {row.ipAddress && <small className="text-muted d-block">{row.ipAddress}</small>}
                      </td>
                      <td>
                        <StatusBadge tone={row.outcome === 'success' ? 'success' : 'danger'}>
                          {row.outcome === 'success'
                            ? t('admin.loginAuditOutcomeSuccess')
                            : row.outcome === 'denied'
                              ? t('admin.loginAuditOutcomeDenied')
                              : t('admin.loginAuditOutcomeError')}
                        </StatusBadge>
                      </td>
                      <td>
                        <div className="fw-semibold">{t(getLoginAuditResolutionLabelKey(row.resolution))}</div>
                        <small className="text-muted">
                          {[row.errorCode, row.department].filter(Boolean).join(' · ') || row.userId}
                        </small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="admin-workspace__pagination">
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              disabled={auditPage.page <= 1 || isLoading}
              onClick={() => setPage(Math.max(1, auditPage.page - 1))}
            >
              {t('admin.previousPage')}
            </button>
            <div className="text-muted">
              {t('admin.pageIndicator', { page: auditPage.page, total: totalPages })}
            </div>
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              disabled={isLoading || auditPage.page >= totalPages}
              onClick={() => setPage(Math.min(totalPages, auditPage.page + 1))}
            >
              {t('admin.nextPage')}
            </button>
          </div>
        </div>
      </div>
    </Fragment>
  )
}

const AdminUsersContent: FC<{ context: UserContextType }> = ({ context }) => {
  const { addToast } = useToast()
  const { locale, t } = useI18n()
  const [searchParams, setSearchParams] = useSearchParams()
  const query = useMemo(() => parseQueryState(searchParams), [searchParams])
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false)
  const [tagTypes, setTagTypes] = useState<AdminTagType[]>([])
  const [activeTagTypeKey, setActiveTagTypeKey] = useState<string>('')
  const [tagEntitiesByType, setTagEntitiesByType] = useState<Record<string, AdminTagEntity[]>>({})
  const [usersPage, setUsersPage] = useState<PaginatedAdminUsers>(EMPTY_USERS_PAGE)
  const [isBootLoading, setIsBootLoading] = useState<boolean>(true)
  const [isUsersLoading, setIsUsersLoading] = useState<boolean>(false)
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([])
  const [openMenuUserId, setOpenMenuUserId] = useState<string>('')
  const [drawerUser, setDrawerUser] = useState<AdminUserRecord | null>(null)
  const [isDrawerLoading, setIsDrawerLoading] = useState<boolean>(false)
  const [profileDraft, setProfileDraft] = useState<ProfileDraft>(createProfileDraft(null))
  const [activityPreview, setActivityPreview] = useState<AdminActivityRowsPage>(EMPTY_ACTIVITY_PAGE)
  const [activityModalPage, setActivityModalPage] = useState<AdminActivityRowsPage>(EMPTY_ACTIVITY_PAGE)
  const [isActivityModalOpen, setIsActivityModalOpen] = useState<boolean>(false)
  const [isActivityModalLoading, setIsActivityModalLoading] = useState<boolean>(false)
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false)
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string>('')
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false)
  const [isDeletingAvatar, setIsDeletingAvatar] = useState<boolean>(false)
  const [tagSaveKey, setTagSaveKey] = useState<string>('')
  const [isBulkPanelOpen, setIsBulkPanelOpen] = useState<boolean>(false)
  const [bulkTagTypeKey, setBulkTagTypeKey] = useState<string>('')
  const [bulkTagIds, setBulkTagIds] = useState<string[]>([])
  const [isBulkSubmitting, setIsBulkSubmitting] = useState<boolean>(false)
  const [tagEditorDrafts, setTagEditorDrafts] = useState<Record<string, TagEditorDraft>>({})
  const [tagSaveTypeKey, setTagSaveTypeKey] = useState<string>('')
  const [tagDeleteKey, setTagDeleteKey] = useState<string>('')
  const [isTagListLoading, setIsTagListLoading] = useState<boolean>(false)
  const [usersReloadKey, setUsersReloadKey] = useState<number>(0)
  const [tagsReloadKey, setTagsReloadKey] = useState<number>(0)
  const [interactionMode, setInteractionMode] = useState<UserTableInteractionMode>('open')
  const drawerTagSectionRef = useRef<HTMLDivElement | null>(null)
  const headerCheckboxRef = useRef<HTMLInputElement | null>(null)
  const usersListQuery = useMemo<AdminUserListQuery>(() => toUserListQuery(query), [query])

  const visibleUserIds = useMemo(() => usersPage.items.map((item) => item.id), [usersPage.items])
  const visibleSelectedCount = useMemo(
    () => visibleUserIds.filter((id) => selectedRowIds.includes(id)).length,
    [selectedRowIds, visibleUserIds],
  )
  const allVisibleSelected = visibleUserIds.length > 0 && visibleSelectedCount === visibleUserIds.length
  const hasActiveFilters = Boolean(
    query.search
    || query.status !== 'all'
    || query.departmentIds.length > 0
    || query.projectIds.length > 0,
  )
  const departmentOptions = useMemo(
    () => (tagEntitiesByType.department ?? []).map((entity) => ({
      value: entity.id,
      label: entity.name,
      description: entity.description,
    })),
    [tagEntitiesByType.department],
  )
  const projectOptions = useMemo(
    () => (tagEntitiesByType.project ?? []).map((entity) => ({
      value: entity.id,
      label: entity.name,
      description: entity.description,
    })),
    [tagEntitiesByType.project],
  )
  const activeTagType = tagTypes.find((item) => item.key === activeTagTypeKey) ?? tagTypes[0] ?? null
  const previewAvatarUrl = avatarPreviewUrl || drawerUser?.avatarUrl || ''
  const isOwnAccount = drawerUser?.id === context.currentUser?.id
  const canManageSso = context.capabilities.includes('sso:manage')
  const canManageAudit = context.capabilities.includes('login-audit:manage')

  useEffect(() => {
    if (!avatarPreviewUrl.startsWith('blob:')) {
      return
    }

    return () => {
      URL.revokeObjectURL(avatarPreviewUrl)
    }
  }, [avatarPreviewUrl])

  useEffect(() => {
    if (!headerCheckboxRef.current) {
      return
    }

    headerCheckboxRef.current.indeterminate = visibleSelectedCount > 0 && !allVisibleSelected
  }, [allVisibleSelected, visibleSelectedCount])

  const updateUrl = useCallback((
    updates: Partial<{
      section: AdminSection
      user: string | null
      search: string
      status: 'all' | 'active' | 'inactive'
      department: string[]
      project: string[]
      page: number
      perPage: number | 'all'
      sortBy: string
      sortDir: SortDirection
    }>,
  ) => {
    setSearchParams((current) => buildSearchParams(current, updates))
  }, [setSearchParams])

  const refreshUsers = () => setUsersReloadKey((prev) => prev + 1)
  const refreshTags = () => setTagsReloadKey((prev) => prev + 1)

  const loadAllTagEntities = async (availableTagTypes: AdminTagType[]) => {
    setIsTagListLoading(true)

    try {
      const pairs = await Promise.all(
        availableTagTypes.map(async (tagType) => [tagType.key, await getAdminTagEntities(tagType.key)] as const),
      )
      const nextByType = pairs.reduce<Record<string, AdminTagEntity[]>>((acc, [key, items]) => {
        acc[key] = items
        return acc
      }, {})
      setTagEntitiesByType(nextByType)
      setTagEditorDrafts((prev) => {
        const next = { ...prev }
        availableTagTypes.forEach((tagType) => {
          if (!next[tagType.key]) {
            next[tagType.key] = { ...EMPTY_TAG_EDITOR }
          }
        })
        return next
      })
    } finally {
      setIsTagListLoading(false)
    }
  }

  useEffect(() => {
    const bootstrap = async () => {
      setIsBootLoading(true)

      try {
        const loadedTagTypes = await getAdminTagTypes()
        setTagTypes(loadedTagTypes)
        setActiveTagTypeKey((prev) => prev || loadedTagTypes[0]?.key || '')
        await loadAllTagEntities(loadedTagTypes)
      } catch (error) {
        addToast('error', error instanceof Error ? error.message : String(error))
      } finally {
        setIsBootLoading(false)
      }
    }

    void bootstrap()
  }, [addToast])

  useEffect(() => {
    if (tagTypes.length === 0) {
      return
    }

    // oxlint-disable-next-line react-hooks/set-state-in-effect -- reloading tag entities when types or the reload key change is an intentional data-fetch effect
    void loadAllTagEntities(tagTypes)
  }, [tagTypes, tagsReloadKey])

  useEffect(() => {
    const loadUsers = async () => {
      setIsUsersLoading(true)

      try {
        const nextPage = await getAdminUsersPage(usersListQuery)
        setUsersPage(nextPage)
        setSelectedRowIds((prev) => prev.filter((id) => nextPage.items.some((item) => item.id === id)))
      } catch (error) {
        addToast('error', error instanceof Error ? error.message : String(error))
      } finally {
        setIsUsersLoading(false)
      }
    }

    void loadUsers()
  }, [addToast, usersListQuery, usersReloadKey])

  useEffect(() => {
    const loadDrawerState = async () => {
      if (!query.userId) {
        setDrawerUser(null)
        setProfileDraft(createProfileDraft(null))
        setAvatarFile(null)
        setAvatarPreviewUrl('')
        setActivityPreview(EMPTY_ACTIVITY_PAGE)
        return
      }

      setIsDrawerLoading(true)

      try {
        const [user, preview] = await Promise.all([
          getAdminUser(query.userId),
          getAdminUserActivity(query.userId, {
            includeRelatedInstances: true,
            page: 1,
            perPage: 10,
          }),
        ])
        setDrawerUser(user)
        setProfileDraft(createProfileDraft(user))
        setAvatarFile(null)
        setAvatarPreviewUrl('')
        setActivityPreview(preview)
      } catch (error) {
        addToast('error', error instanceof Error ? error.message : String(error))
      } finally {
        setIsDrawerLoading(false)
      }
    }

    void loadDrawerState()
  }, [addToast, query.userId])

  useEffect(() => {
    if (!query.userId) {
      return
    }

    document.body.classList.add('app-modal-open')

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        updateUrl({ user: null })
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.classList.remove('app-modal-open')
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [query.userId, updateUrl])

  const patchUserRecord = (
    userId: string,
    updater: (user: AdminUserRecord) => AdminUserRecord,
  ) => {
    setUsersPage((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === userId ? updater(item) : item)),
    }))
    setDrawerUser((prev) => (prev && prev.id === userId ? updater(prev) : prev))
  }

  const handleOpenDrawer = (userId: string, scrollToTags = false) => {
    updateUrl({ user: userId })
    setOpenMenuUserId('')

    if (scrollToTags) {
      window.setTimeout(() => {
        drawerTagSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 260)
    }
  }

  const handleStatusToggle = async (user: AdminUserRecord) => {
    const previousStatus = user.status
    const nextStatus = user.status === 'active' ? 'suspended' : 'active'

    patchUserRecord(user.id, (current) => ({
      ...current,
      status: nextStatus,
      isActive: nextStatus === 'active',
    }))

    try {
      await toggleAdminUserStatus(user.id)
      void context.refreshDirectory()
    } catch (error) {
      patchUserRecord(user.id, (current) => ({
        ...current,
        status: previousStatus,
        isActive: previousStatus === 'active',
      }))
      throw error
    }
  }

  const handleSetExplicitStatus = async (user: AdminUserRecord, nextStatus: string) => {
    const previousStatus = user.status

    patchUserRecord(user.id, (current) => ({
      ...current,
      status: nextStatus,
      isActive: nextStatus === 'active',
    }))

    try {
      await setAdminUserStatus(user.id, nextStatus)
      void context.refreshDirectory()
    } catch (error) {
      patchUserRecord(user.id, (current) => ({
        ...current,
        status: previousStatus,
        isActive: previousStatus === 'active',
      }))
      throw error
    }
  }

  const handleArchiveUser = async (user: AdminUserRecord) => {
    const confirmed = window.confirm(t('admin.archiveConfirmSingle', { name: user.name }))
    if (!confirmed) {
      return
    }

    await archiveAdminUser(user.id)
    if (query.userId === user.id) {
      updateUrl({ user: null })
    }
    void context.refreshDirectory()
    refreshUsers()
  }

  const handleRowSelection = (userId: string, checked: boolean) => {
    setSelectedRowIds((prev) => {
      if (checked) {
        return Array.from(new Set([...prev, userId]))
      }

      return prev.filter((item) => item !== userId)
    })
  }

  const handleToggleAllVisible = (checked: boolean) => {
    setSelectedRowIds((prev) => {
      if (checked) {
        return Array.from(new Set([...prev, ...visibleUserIds]))
      }

      return prev.filter((item) => !visibleUserIds.includes(item))
    })
  }

  const handleRowPrimaryAction = (user: AdminUserRecord) => {
    if (interactionMode === 'select') {
      handleRowSelection(user.id, !selectedRowIds.includes(user.id))
      return
    }

    handleOpenDrawer(user.id)
  }

  const handleTagMembershipChange = async (tagTypeKey: string, nextIds: string[]) => {
    if (!drawerUser) {
      return
    }

    const previousUser = drawerUser
    const nextUser = buildTagMemberships(drawerUser, tagTypeKey, nextIds, tagTypes, tagEntitiesByType)
    setTagSaveKey(tagTypeKey)
    patchUserRecord(drawerUser.id, () => nextUser)

    try {
      await setAdminUserTags(drawerUser.id, tagTypeKey, nextIds)
      void context.refreshDirectory()
      refreshUsers()
    } catch (error) {
      patchUserRecord(drawerUser.id, () => previousUser)
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setTagSaveKey('')
    }
  }

  const handleProfileSave = async () => {
    if (!drawerUser || isUploadingAvatar) {
      return
    }

    setIsSavingProfile(true)

    try {
      const avatarUploaded = await uploadPendingAvatarFile()
      if (!avatarUploaded) {
        return
      }

      await updateAdminUserProfile(drawerUser.id, {
        first_name: profileDraft.firstName.trim(),
        last_name: profileDraft.lastName.trim(),
        email: profileDraft.email.trim(),
        title: profileDraft.title.trim(),
        department: profileDraft.department.trim(),
        status: drawerUser.status,
      })

      if (profileDraft.appRole !== drawerUser.appRole) {
        await setAdminUserRole(drawerUser.id, profileDraft.appRole)
      }

      addToast('success', t('admin.profileSaved'))
      void context.refreshDirectory()
      refreshUsers()
      updateUrl({ user: null })
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setIsSavingProfile(false)
    }
  }

  const uploadPendingAvatarFile = async (): Promise<boolean> => {
    if (!drawerUser || !avatarFile) {
      return true
    }

    setIsUploadingAvatar(true)

    try {
      const uploaded = await uploadAdminUserAvatar(drawerUser.id, avatarFile)
      patchUserRecord(drawerUser.id, (current) => ({
        ...current,
        avatarFileId: uploaded.fileId,
        avatarFilenameDownload: uploaded.filenameDownload,
        avatarUrl: uploaded.assetUrl,
      }))
      setAvatarFile(null)
      setAvatarPreviewUrl('')
      addToast('success', t('admin.profilePictureSaved'))
      void context.refreshDirectory()
      refreshUsers()
      return true
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
      return false
    } finally {
      setIsUploadingAvatar(false)
    }
  }

  const handleAvatarDelete = async () => {
    if (!drawerUser || !drawerUser.avatarUrl) {
      return
    }

    const previousUser = drawerUser
    setIsDeletingAvatar(true)
    patchUserRecord(drawerUser.id, (current) => ({
      ...current,
      avatarFileId: '',
      avatarFilenameDownload: '',
      avatarUrl: '',
    }))

    try {
      await deleteAdminUserAvatar(drawerUser.id)
      addToast('success', t('admin.avatarDeleted'))
      void context.refreshDirectory()
      refreshUsers()
    } catch (error) {
      patchUserRecord(drawerUser.id, () => previousUser)
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setIsDeletingAvatar(false)
    }
  }

  const handleOpenActivityModal = async (page: number) => {
    if (!drawerUser) {
      return
    }

    setIsActivityModalOpen(true)
    setIsActivityModalLoading(true)

    try {
      const fullPage = await getAdminUserActivity(drawerUser.id, {
        includeRelatedInstances: true,
        page,
        perPage: 25,
      })
      setActivityModalPage(fullPage)
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setIsActivityModalLoading(false)
    }
  }

  const handleBulkArchive = async () => {
    if (selectedRowIds.length === 0) {
      return
    }

    const confirmed = window.confirm(t('admin.archiveConfirmBulk', { count: selectedRowIds.length }))
    if (!confirmed) {
      return
    }

    setIsBulkSubmitting(true)

    try {
      await archiveAdminUsers(selectedRowIds)
      setSelectedRowIds([])
      setIsBulkPanelOpen(false)
      addToast('success', t('admin.bulkArchiveSuccess'))
      void context.refreshDirectory()
      refreshUsers()
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setIsBulkSubmitting(false)
    }
  }

  const handleBulkStatusToggle = async () => {
    if (selectedRowIds.length === 0) {
      return
    }

    setIsBulkSubmitting(true)

    try {
      await toggleAdminUsersStatus(selectedRowIds)
      addToast('success', t('admin.bulkStatusSuccess'))
      void context.refreshDirectory()
      refreshUsers()
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setIsBulkSubmitting(false)
    }
  }

  const handleBulkTagUpdate = async (operation: 'add' | 'remove') => {
    if (selectedRowIds.length === 0 || !bulkTagTypeKey || bulkTagIds.length === 0) {
      return
    }

    setIsBulkSubmitting(true)

    try {
      await bulkAssignAdminTags({
        userIds: selectedRowIds,
        tagTypeKey: bulkTagTypeKey,
        tagIds: bulkTagIds,
        operation,
      })
      setIsBulkPanelOpen(false)
      setBulkTagIds([])
      addToast('success', t(operation === 'add' ? 'admin.bulkTagsAddSuccess' : 'admin.bulkTagsRemoveSuccess'))
      void context.refreshDirectory()
      refreshUsers()
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setIsBulkSubmitting(false)
    }
  }

  const handleTagEditorField = (tagTypeKey: string, field: keyof TagEditorDraft, value: string | boolean) => {
    setTagEditorDrafts((prev) => {
      const currentDraft = prev[tagTypeKey] ?? { ...EMPTY_TAG_EDITOR }
      const nextDraft = {
        ...currentDraft,
        [field]: value,
      }

      if (field === 'name' && typeof value === 'string') {
        nextDraft.slug = slugifyDisplayName(value, currentDraft.slug)
      }

      return {
        ...prev,
        [tagTypeKey]: nextDraft,
      }
    })
  }

  const handleStartTagCreate = (tagTypeKey: string) => {
    setTagEditorDrafts((prev) => ({
      ...prev,
      [tagTypeKey]: { ...EMPTY_TAG_EDITOR },
    }))
  }

  const handleEditTag = (tagTypeKey: string, entity: AdminTagEntity) => {
    setTagEditorDrafts((prev) => ({
      ...prev,
      [tagTypeKey]: {
        id: entity.id,
        name: entity.name,
        slug: entity.slug,
        description: entity.description,
        isActive: entity.isActive,
      },
    }))
  }

  const handleSaveTagEntity = async (tagTypeKey: string) => {
    const draft = tagEditorDrafts[tagTypeKey] ?? { ...EMPTY_TAG_EDITOR }
    if (!draft.name.trim()) {
      return
    }

    setTagSaveTypeKey(tagTypeKey)

    try {
      if (draft.id) {
        await updateAdminTagEntity(tagTypeKey, draft.id, {
          name: draft.name.trim(),
          slug: draft.slug.trim() || slugifyDisplayName(draft.name, ''),
          description: draft.description.trim(),
          isActive: draft.isActive,
        })
      } else {
        await createAdminTagEntity(tagTypeKey, {
          name: draft.name.trim(),
          slug: draft.slug.trim() || slugifyDisplayName(draft.name, ''),
          description: draft.description.trim(),
          isActive: draft.isActive,
        })
      }

      addToast('success', t('admin.catalogSaved'))
      handleStartTagCreate(tagTypeKey)
      refreshTags()
      refreshUsers()
      void context.refreshDirectory()
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setTagSaveTypeKey('')
    }
  }

  const handleDeleteTagEntity = async (tagTypeKey: string, entity: AdminTagEntity) => {
    const confirmed = window.confirm(t('admin.deleteTagConfirm', { name: entity.name }))
    if (!confirmed) {
      return
    }

    setTagDeleteKey(`${tagTypeKey}:${entity.id}`)

    try {
      await deleteAdminTagEntity(tagTypeKey, entity.id)
      addToast('success', t('admin.tagDeleted'))
      refreshTags()
      refreshUsers()
      void context.refreshDirectory()
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setTagDeleteKey('')
    }
  }

  const totalPages = query.perPage === 'all'
    ? 1
    : Math.max(1, Math.ceil(usersPage.total / Math.max(1, usersPage.perPage)))
  const paginationItems = buildPageItems(usersPage.page, totalPages)

  if (isBootLoading) {
    return <div className="text-muted">{t('common.loading')}</div>
  }

  return (
    <div className="admin-workspace">
      <div className="admin-workspace__layout">
        <aside className={`admin-workspace__sidebar ${sidebarOpen ? 'is-open' : ''}`}>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm admin-workspace__sidebar-toggle d-lg-none"
            onClick={() => setSidebarOpen((prev) => !prev)}
          >
            ☰
          </button>

          <nav className="admin-workspace__sidebar-nav" aria-label={t('navbar.admin')}>
            <small className="admin-workspace__eyebrow">{t('admin.userGroupLabel')}</small>
            <button
              type="button"
              className={`admin-workspace__sidebar-link ${query.section === 'users' ? 'is-active' : ''}`}
              onClick={() => {
                updateUrl({ section: 'users', page: 1 })
                setSidebarOpen(false)
              }}
            >
              {t('admin.usersSection')}
            </button>
            <button
              type="button"
              className={`admin-workspace__sidebar-link ${query.section === 'tags' ? 'is-active' : ''}`}
              onClick={() => {
                updateUrl({ section: 'tags', user: null })
                setSidebarOpen(false)
              }}
            >
              {t('admin.tagsSection')}
            </button>
            {(canManageAudit || canManageSso) && <small className="admin-workspace__eyebrow mt-3">{t('admin.ssoGroupLabel')}</small>}
            {canManageAudit && <button
              type="button"
              className={`admin-workspace__sidebar-link ${query.section === 'login-audit' ? 'is-active' : ''}`}
              onClick={() => {
                updateUrl({ section: 'login-audit' })
                setSidebarOpen(false)
              }}
            >
              {t('admin.loginAuditSection')}
            </button>}
            {canManageSso && (
              <button
                type="button"
                className={`admin-workspace__sidebar-link ${query.section === 'saml' ? 'is-active' : ''}`}
                onClick={() => {
                  updateUrl({ section: 'saml' })
                  setSidebarOpen(false)
                }}
              >
                {t('admin.samlSection')}
              </button>
            )}
          </nav>
        </aside>

        <div className="admin-workspace__main">
          {query.section === 'users' ? (
            <Fragment>
              {selectedRowIds.length > 0 ? (
                <div className="card admin-workspace__bulk-shell">
                  <div className="card-body admin-workspace__bulk-bar">
                    <div className="admin-workspace__bulk-copy">
                      <strong>{t('admin.bulkSelected', { count: selectedRowIds.length })}</strong>
                    </div>
                    <div className="admin-workspace__bulk-actions">
                      <button
                        type="button"
                        className="btn btn-outline-secondary btn-sm"
                        onClick={() => setIsBulkPanelOpen((prev) => !prev)}
                      >
                        {t('admin.bulkTagEdit')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline-secondary btn-sm"
                        disabled={isBulkSubmitting}
                        onClick={() => {
                          void handleBulkStatusToggle()
                        }}
                      >
                        {t('admin.bulkToggleStatus')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline-danger btn-sm"
                        disabled={isBulkSubmitting}
                        onClick={() => {
                          void handleBulkArchive()
                        }}
                      >
                        {t('common.delete')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-link btn-sm"
                        onClick={() => {
                          setSelectedRowIds([])
                          setIsBulkPanelOpen(false)
                        }}
                      >
                        ×
                      </button>
                    </div>
                  </div>

                  {isBulkPanelOpen && (
                    <div className="card-body pt-0">
                      <div className="admin-workspace__bulk-panel">
                        <AppSelect
                          ariaLabel={t('admin.bulkTagTypeLabel')}
                          value={bulkTagTypeKey}
                          options={tagTypes.map((tagType) => ({
                            value: tagType.key,
                            label: tagType.pluralLabel,
                          }))}
                          placeholder={t('admin.bulkTagTypeLabel')}
                          onChange={(value) => {
                            setBulkTagTypeKey(value)
                            setBulkTagIds([])
                          }}
                        />
                        <AppMultiSelect
                          ariaLabel={t('admin.bulkTagValueLabel')}
                          value={bulkTagIds}
                          options={(tagEntitiesByType[bulkTagTypeKey] ?? [])
                            .filter((entity) => entity.isActive)
                            .map((entity) => ({
                              value: entity.id,
                              label: entity.name,
                              description: entity.description,
                            }))}
                          placeholder={t('admin.bulkTagValueLabel')}
                          onChange={setBulkTagIds}
                        />
                        <div className="admin-workspace__tag-editor-actions">
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={isBulkSubmitting || !bulkTagTypeKey || bulkTagIds.length === 0}
                            onClick={() => {
                              void handleBulkTagUpdate('add')
                            }}
                          >
                            {t('admin.bulkApplyTagsAdd')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-danger"
                            disabled={isBulkSubmitting || !bulkTagTypeKey || bulkTagIds.length === 0}
                            onClick={() => {
                              void handleBulkTagUpdate('remove')
                            }}
                          >
                            {t('admin.bulkApplyTagsRemove')}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="card admin-workspace__filters-shell">
                  <div className="card-body">
                    <div className="admin-workspace__filters">
                      <div className="admin-workspace__filter admin-workspace__filter--wide">
                        <label className="form-label">{t('common.search')}</label>
                        <input
                          className="form-control"
                          value={query.search}
                          placeholder={t('admin.userSearchPlaceholder')}
                          onChange={(event) => {
                            updateUrl({
                              search: event.target.value,
                              page: 1,
                            })
                          }}
                        />
                      </div>
                      <div className="admin-workspace__filter">
                        <label className="form-label">{t('admin.organizationFilterLabel')}</label>
                        <AppMultiSelect
                          ariaLabel={t('admin.organizationFilterLabel')}
                          value={query.departmentIds}
                          options={departmentOptions}
                          placeholder={t('admin.organizationFilterPlaceholder')}
                          onChange={(value) => {
                            updateUrl({
                              department: value,
                              page: 1,
                            })
                          }}
                        />
                      </div>
                      <div className="admin-workspace__filter">
                        <label className="form-label">{t('common.status')}</label>
                        <AppSelect
                          ariaLabel={t('common.status')}
                          value={query.status}
                          options={[
                            { value: 'all', label: t('admin.filterAll') },
                            { value: 'active', label: t('common.active') },
                            { value: 'inactive', label: t('common.inactive') },
                          ]}
                          onChange={(value) => {
                            updateUrl({
                              status: value as 'all' | 'active' | 'inactive',
                              page: 1,
                            })
                          }}
                        />
                      </div>
                      <div className="admin-workspace__filter">
                        <label className="form-label">{t('admin.projectFilterLabel')}</label>
                        <AppMultiSelect
                          ariaLabel={t('admin.projectFilterLabel')}
                          value={query.projectIds}
                          options={projectOptions}
                          placeholder={t('admin.projectFilterPlaceholder')}
                          onChange={(value) => {
                            updateUrl({
                              project: value,
                              page: 1,
                            })
                          }}
                        />
                      </div>
                    </div>

                    {hasActiveFilters && (
                      <div className="admin-workspace__filter-actions">
                        <button
                          type="button"
                          className="btn btn-link btn-sm px-0"
                          onClick={() => {
                            updateUrl({
                              search: '',
                              status: 'all',
                              department: [],
                              project: [],
                              page: 1,
                            })
                          }}
                        >
                          {t('tasks.clearFilters')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="admin-workspace__table-toolbar">
                <div className="admin-workspace__table-toolbar-main">
                  <div className="theme-toggle" role="group" aria-label={t('admin.interactionModeLabel')}>
                    <button
                      type="button"
                      className={`theme-toggle__button ${interactionMode === 'open' ? 'is-active' : ''}`}
                      onClick={() => setInteractionMode('open')}
                    >
                      {t('admin.interactionModeOpen')}
                    </button>
                    <button
                      type="button"
                      className={`theme-toggle__button ${interactionMode === 'select' ? 'is-active' : ''}`}
                      onClick={() => setInteractionMode('select')}
                    >
                      {t('admin.interactionModeSelect')}
                    </button>
                  </div>
                  <div className="text-muted">
                    {t('admin.userCountToolbar', {
                      shown: usersPage.items.length,
                      total: usersPage.total,
                    })}
                  </div>
                </div>
                <div className="admin-workspace__page-size-pills" role="group" aria-label={t('admin.pageSizeLabel')}>
                  {ROWS_PER_PAGE_OPTIONS.map((value) => (
                    <button
                      key={String(value)}
                      type="button"
                      className={`admin-workspace__page-size-pill ${query.perPage === value ? 'is-active' : ''}`}
                      onClick={() => updateUrl({ perPage: value, page: 1 })}
                    >
                      {value === 'all' ? t('admin.pageSizeAll') : value}
                    </button>
                  ))}
                </div>
              </div>

              <div className="card admin-workspace__table-card">
                <div className="table-responsive">
                  <table className="table table-hover align-middle mb-0">
                    <thead className="app-table-head">
                      <tr>
                        <th className="admin-workspace__checkbox-col">
                          <input
                            ref={headerCheckboxRef}
                            type="checkbox"
                            className="form-check-input"
                            checked={allVisibleSelected}
                            onChange={(event) => handleToggleAllVisible(event.target.checked)}
                          />
                        </th>
                        {[
                          { key: 'name', label: t('admin.userColumn') },
                          { key: 'title', label: t('common.title') },
                          { key: 'department', label: t('admin.organizationColumn') },
                          { key: 'status', label: t('common.status') },
                        ].map((column) => {
                          const isActive = query.sortBy === column.key
                          const nextDir: SortDirection = isActive && query.sortDir === 'asc' ? 'desc' : 'asc'

                          return (
                            <th key={column.key}>
                              <button
                                type="button"
                                className={`admin-workspace__sort-button ${isActive ? 'is-active' : ''}`}
                                onClick={() => updateUrl({
                                  sortBy: column.key,
                                  sortDir: nextDir,
                                  page: 1,
                                })}
                              >
                                <span>{column.label}</span>
                                <span aria-hidden="true">
                                  {isActive ? (query.sortDir === 'asc' ? '↑' : '↓') : '↕'}
                                </span>
                              </button>
                            </th>
                          )
                        })}
                        <th>{t('admin.tagsColumn')}</th>
                        <th className="text-end">{t('common.actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {isUsersLoading ? (
                        <tr>
                          <td colSpan={7} className="text-center text-muted py-5">{t('common.loading')}</td>
                        </tr>
                      ) : usersPage.items.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-5">
                            <div className="admin-workspace__empty-state">
                              <h5>{hasActiveFilters ? t('admin.noSearchResultsTitle') : t('admin.noUsersTitle')}</h5>
                              <p className="text-muted mb-3">
                                {hasActiveFilters ? t('admin.noSearchResultsDescription') : t('admin.noUsersDescription')}
                              </p>
                              {hasActiveFilters && (
                                <button
                                  type="button"
                                  className="btn btn-outline-secondary"
                                  onClick={() => {
                                    updateUrl({
                                      search: '',
                                      status: 'all',
                                      department: [],
                                      project: [],
                                      page: 1,
                                    })
                                  }}
                                >
                                  {t('tasks.clearFilters')}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ) : (
                        usersPage.items.map((user) => {
                          const visibleTags = user.tags.slice(0, 3)
                          const hiddenTagCount = Math.max(0, user.tags.length - visibleTags.length)

                          return (
                            <tr
                              key={user.id}
                              className={`admin-workspace__table-row ${interactionMode === 'select' ? 'is-selection-mode' : ''} ${selectedRowIds.includes(user.id) ? 'is-selected' : ''}`}
                              tabIndex={0}
                              onClick={(event) => {
                                const target = event.target as HTMLElement
                                if (target.closest('button, input, label, a')) {
                                  return
                                }

                                handleRowPrimaryAction(user)
                              }}
                              onKeyDown={(event) => {
                                if (event.key !== 'Enter' && event.key !== ' ') {
                                  return
                                }

                                event.preventDefault()
                                handleRowPrimaryAction(user)
                              }}
                            >
                              <td className="admin-workspace__checkbox-col">
                                <input
                                  type="checkbox"
                                  className="form-check-input"
                                  checked={selectedRowIds.includes(user.id)}
                                  onChange={(event) => handleRowSelection(user.id, event.target.checked)}
                                  onClick={(event) => event.stopPropagation()}
                                />
                              </td>
                              <td>
                                <div className="admin-workspace__user-cell">
                                  <div className="admin-workspace__avatar">
                                    {user.avatarUrl ? (
                                      <img src={user.avatarUrl} alt={user.name} className="admin-workspace__avatar-image" />
                                    ) : (
                                      <span>{getUserInitials(user)}</span>
                                    )}
                                  </div>
                                  <div>
                                    <div className="fw-semibold">{user.name}</div>
                                    <small className="text-muted">{user.email}</small>
                                  </div>
                                </div>
                              </td>
                              <td>{user.title || '—'}</td>
                              <td>{user.department || user.legacyDepartment || '—'}</td>
                              <td>
                                <StatusBadge tone={user.status === 'active' ? 'success' : 'neutral'}>
                                  {t(getStatusLabelKey(user.status))}
                                </StatusBadge>
                              </td>
                              <td>
                                <div className="admin-workspace__tag-badges">
                                  {visibleTags.map((tag) => (
                                    <span key={`${user.id}-${tag.typeKey}-${tag.id}`} className="admin-workspace__tag-pill">
                                      {tag.name}
                                    </span>
                                  ))}
                                  {hiddenTagCount > 0 && (
                                    <span className="admin-workspace__tag-pill admin-workspace__tag-pill--more">
                                      {t('admin.moreTags', { count: hiddenTagCount })}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="text-end">
                                <ActionMenu
                                  isOpen={openMenuUserId === user.id}
                                  onClose={() => setOpenMenuUserId('')}
                                  onToggle={() => setOpenMenuUserId((prev) => (prev === user.id ? '' : user.id))}
                                >
                                  <button
                                    type="button"
                                    className="admin-workspace__menu-item"
                                    onClick={() => handleOpenDrawer(user.id)}
                                  >
                                    {t('admin.viewProfile')}
                                  </button>
                                  <button
                                    type="button"
                                    className="admin-workspace__menu-item"
                                    onClick={() => {
                                      void handleStatusToggle(user).catch((error: unknown) => {
                                        addToast('error', error instanceof Error ? error.message : String(error))
                                      })
                                      setOpenMenuUserId('')
                                    }}
                                  >
                                    {t('admin.toggleStatusAction')}
                                  </button>
                                  <button
                                    type="button"
                                    className="admin-workspace__menu-item"
                                    onClick={() => handleOpenDrawer(user.id, true)}
                                  >
                                    {t('admin.manageTagsAction')}
                                  </button>
                                  <button
                                    type="button"
                                    className="admin-workspace__menu-item is-danger"
                                    onClick={() => {
                                      void handleArchiveUser(user).catch((error: unknown) => {
                                        addToast('error', error instanceof Error ? error.message : String(error))
                                      })
                                      setOpenMenuUserId('')
                                    }}
                                  >
                                    {t('common.delete')}
                                  </button>
                                </ActionMenu>
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="admin-workspace__pagination">
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  disabled={usersPage.page <= 1 || query.perPage === 'all'}
                  onClick={() => updateUrl({ page: Math.max(1, usersPage.page - 1) })}
                >
                  {t('admin.previousPage')}
                </button>
                <div className="admin-workspace__pagination-pages">
                  {paginationItems.map((item, index) => item === 'ellipsis' ? (
                    <span key={`ellipsis-${index}`} className="admin-workspace__pagination-ellipsis">…</span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      className={`admin-workspace__pagination-page ${item === usersPage.page ? 'is-active' : ''}`}
                      onClick={() => updateUrl({ page: item })}
                    >
                      {item}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  disabled={usersPage.page >= totalPages || query.perPage === 'all'}
                  onClick={() => updateUrl({ page: Math.min(totalPages, usersPage.page + 1) })}
                >
                  {t('admin.nextPage')}
                </button>
                <div className="text-muted">
                  {t('admin.pageIndicator', { page: usersPage.page, total: totalPages })}
                </div>
              </div>
            </Fragment>
          ) : query.section === 'tags' ? (
            <div className="card admin-workspace__tags-shell">
              <div className="card-body">
                <div className="theme-toggle admin-workspace__tag-tabs" role="tablist" aria-label={t('admin.tagsSection')}>
                  {tagTypes.map((tagType) => (
                    <button
                      key={tagType.key}
                      type="button"
                      className={`theme-toggle__button ${activeTagTypeKey === tagType.key ? 'is-active' : ''}`}
                      onClick={() => setActiveTagTypeKey(tagType.key)}
                    >
                      {tagType.pluralLabel}
                    </button>
                  ))}
                </div>

                {activeTagType && (
                  <Fragment>
                    <div className="admin-workspace__tag-editor">
                      <div className="admin-workspace__tag-editor-header">
                        <h5 className="mb-0">{activeTagType.pluralLabel}</h5>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleStartTagCreate(activeTagType.key)}
                        >
                          {t('admin.addTagCta', { label: activeTagType.label })}
                        </button>
                      </div>

                      <div className="admin-workspace__tag-editor-grid">
                        <input
                          className="form-control"
                          value={tagEditorDrafts[activeTagType.key]?.name ?? ''}
                          placeholder={t('common.name')}
                          onChange={(event) => handleTagEditorField(activeTagType.key, 'name', event.target.value)}
                        />
                        <input
                          className="form-control"
                          value={tagEditorDrafts[activeTagType.key]?.slug ?? ''}
                          placeholder={t('admin.slug')}
                          onChange={(event) => handleTagEditorField(activeTagType.key, 'slug', event.target.value)}
                        />
                        <input
                          className="form-control"
                          value={tagEditorDrafts[activeTagType.key]?.description ?? ''}
                          placeholder={t('common.description')}
                          onChange={(event) => handleTagEditorField(activeTagType.key, 'description', event.target.value)}
                        />
                        <AppSelect
                          ariaLabel={t('common.status')}
                          value={tagEditorDrafts[activeTagType.key]?.isActive === false ? 'inactive' : 'active'}
                          options={[
                            { value: 'active', label: t('common.active') },
                            { value: 'inactive', label: t('common.inactive') },
                          ]}
                          onChange={(value) => handleTagEditorField(activeTagType.key, 'isActive', value === 'active')}
                        />
                        <div className="admin-workspace__tag-editor-actions">
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={tagSaveTypeKey === activeTagType.key}
                            onClick={() => {
                              void handleSaveTagEntity(activeTagType.key)
                            }}
                          >
                            {tagSaveTypeKey === activeTagType.key ? t('common.saving') : t('common.save')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-secondary"
                            onClick={() => handleStartTagCreate(activeTagType.key)}
                          >
                            {t('common.cancel')}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="table-responsive mt-4">
                      <table className="table table-hover align-middle mb-0">
                        <thead className="app-table-head">
                          <tr>
                            <th>{t('common.name')}</th>
                            <th>{t('admin.slug')}</th>
                            <th>{t('common.description')}</th>
                            <th>{t('admin.tagMemberCount')}</th>
                            <th>{t('common.actions')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {isTagListLoading ? (
                            <tr>
                              <td colSpan={5} className="text-center text-muted py-5">{t('common.loading')}</td>
                            </tr>
                          ) : (tagEntitiesByType[activeTagType.key] ?? []).length === 0 ? (
                            <tr>
                              <td colSpan={5} className="text-center text-muted py-5">{t('common.empty')}</td>
                            </tr>
                          ) : (
                            (tagEntitiesByType[activeTagType.key] ?? []).map((entity) => (
                              <tr key={entity.id}>
                                <td>{entity.name}</td>
                                <td><code>{entity.slug}</code></td>
                                <td>{entity.description || '—'}</td>
                                <td>
                                  <StatusBadge tone="neutral">{entity.memberCount}</StatusBadge>
                                </td>
                                <td>
                                  <div className="d-flex gap-2">
                                    <button
                                      type="button"
                                      className="btn btn-outline-secondary btn-sm"
                                      onClick={() => handleEditTag(activeTagType.key, entity)}
                                    >
                                      {t('common.edit')}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-outline-danger btn-sm"
                                      disabled={tagDeleteKey === `${activeTagType.key}:${entity.id}`}
                                      onClick={() => {
                                        void handleDeleteTagEntity(activeTagType.key, entity)
                                      }}
                                    >
                                      {t('common.delete')}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </Fragment>
                )}
              </div>
            </div>
          ) : query.section === 'login-audit' && canManageAudit ? (
            <LoginAuditSection />
          ) : query.section === 'saml' && canManageSso ? (
            <AdminSsoSection />
          ) : (
            <div className="alert alert-danger" role="alert">{t('capability.deniedTitle')}</div>
          )}
        </div>
      </div>

      {query.userId && (
        <Fragment>
          <div className="modal d-block app-directory-modal-shell" tabIndex={-1} role="dialog" aria-modal="true">
            <div className="modal-dialog modal-xl modal-dialog-scrollable app-admin-user-modal__dialog" role="document">
              <div className="modal-content app-directory-modal app-admin-user-modal">
                {isDrawerLoading || !drawerUser ? (
                  <div className="modal-body">
                    <div className="admin-workspace__profile-modal-loading text-muted">{t('common.loading')}</div>
                  </div>
                ) : (
                  <Fragment>
                    <div className="modal-header app-admin-user-modal__header">
                      <div className="admin-workspace__profile-modal-user">
                        <div className="admin-workspace__avatar admin-workspace__avatar--lg">
                          {previewAvatarUrl ? (
                            <img src={previewAvatarUrl} alt={drawerUser.name} className="admin-workspace__avatar-image" />
                          ) : (
                            <span>{getUserInitials(drawerUser)}</span>
                          )}
                        </div>
                        <div>
                          <h3 className="h5 mb-1">{drawerUser.name}</h3>
                          <p className="text-muted mb-0">{drawerUser.email}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-close"
                        aria-label={t('common.close')}
                        onClick={() => updateUrl({ user: null })}
                      />
                    </div>

                    <div className="modal-body app-admin-user-modal__body">
                      <section className="admin-workspace__section-card">
                        <div className="admin-workspace__section-head">
                          <div>
                            <h6 className="mb-1">{t('admin.profilePicture')}</h6>
                            <p className="text-muted mb-0">{t('admin.profilePictureHelp')}</p>
                          </div>
                        </div>
                        <div className="admin-workspace__avatar-panel">
                          <input
                            type="file"
                            className="form-control"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(event) => {
                              const nextFile = event.target.files?.[0] ?? null
                              setAvatarFile(nextFile)
                              setAvatarPreviewUrl((prev) => {
                                if (prev.startsWith('blob:')) {
                                  URL.revokeObjectURL(prev)
                                }

                                return nextFile ? URL.createObjectURL(nextFile) : ''
                              })
                              event.target.value = ''
                            }}
                          />
                          <div className="admin-workspace__avatar-actions">
                            {avatarFile && (
                              <div className="text-muted small w-100">
                                {t('admin.avatarSelectedFile')}: {avatarFile.name}
                              </div>
                            )}
                            <button
                              type="button"
                              className="btn btn-outline-danger"
                              disabled={!drawerUser.avatarUrl || isDeletingAvatar}
                              onClick={() => {
                                void handleAvatarDelete()
                              }}
                            >
                              {t('admin.deleteAvatar')}
                            </button>
                          </div>
                        </div>
                      </section>

                      <section className="admin-workspace__section-card">
                        <div className="admin-workspace__section-head">
                          <div>
                            <h6 className="mb-1">{t('admin.personalDataSection')}</h6>
                            <p className="text-muted mb-0">{t('admin.personalDataHelp')}</p>
                          </div>
                        </div>

                        <div className="admin-workspace__form-grid">
                          <div>
                            <label className="form-label">{t('admin.lastName')}</label>
                            <input
                              className="form-control"
                              value={profileDraft.lastName}
                              onChange={(event) => setProfileDraft((prev) => ({ ...prev, lastName: event.target.value }))}
                            />
                          </div>
                          <div>
                            <label className="form-label">{t('admin.firstName')}</label>
                            <input
                              className="form-control"
                              value={profileDraft.firstName}
                              onChange={(event) => setProfileDraft((prev) => ({ ...prev, firstName: event.target.value }))}
                            />
                          </div>
                          <div>
                            <label className="form-label">{t('common.email')}</label>
                            <input
                              className="form-control"
                              value={profileDraft.email}
                              disabled={drawerUser.isRoleLocked}
                              onChange={(event) => setProfileDraft((prev) => ({ ...prev, email: event.target.value }))}
                            />
                          </div>
                          <div>
                            <label className="form-label">{t('common.title')}</label>
                            <input
                              className="form-control"
                              value={profileDraft.title}
                              onChange={(event) => setProfileDraft((prev) => ({ ...prev, title: event.target.value }))}
                            />
                          </div>
                          <div>
                            <label className="form-label">{t('admin.legacyDepartment')}</label>
                            <input
                              className="form-control"
                              value={profileDraft.department}
                              onChange={(event) => setProfileDraft((prev) => ({ ...prev, department: event.target.value }))}
                            />
                          </div>
                          <div>
                            <label className="form-label">{t('common.status')}</label>
                            <AppSelect
                              ariaLabel={t('common.status')}
                              value={drawerUser.status}
                              disabled={isOwnAccount || (drawerUser.isRoleLocked && drawerUser.status === 'active')}
                              options={[
                                { value: 'active', label: t('common.active') },
                                { value: 'suspended', label: t('admin.statusSuspended') },
                                { value: 'archived', label: t('admin.statusArchived') },
                              ]}
                              onChange={(value) => {
                                void handleSetExplicitStatus(drawerUser, value).catch((error: unknown) => {
                                  addToast('error', error instanceof Error ? error.message : String(error))
                                })
                              }}
                            />
                          </div>
                        </div>

                        <div className="mt-3">
                          <label className="form-label">{t('admin.roleLabel')}</label>
                          <AppSelect
                            ariaLabel={t('admin.roleLabel')}
                            value={profileDraft.appRole}
                            disabled={drawerUser.isRoleLocked || isOwnAccount}
                            options={[
                              { value: 'user', label: t('admin.roleUser') },
                              { value: 'editor', label: t('admin.roleEditor') },
                              { value: 'admin', label: t('admin.roleAdmin') },
                              // Shown, never offered: the superadmin comes from configuration.
                              ...(drawerUser.appRole === 'superadmin'
                                ? [{ value: 'superadmin', label: t('admin.roleSuperadmin') }]
                                : []),
                            ]}
                            onChange={(value) => setProfileDraft((prev) => ({ ...prev, appRole: value as AppRole }))}
                          />
                          {(drawerUser.isRoleLocked || isOwnAccount) && (
                            <div className="form-text">
                              {t(drawerUser.appRole === 'superadmin'
                                ? 'admin.roleSuperadminHint'
                                : drawerUser.isRoleLocked ? 'admin.roleLockedHint' : 'admin.roleOwnHint')}
                            </div>
                          )}
                        </div>
                      </section>

                      <div ref={drawerTagSectionRef} className="admin-workspace__profile-modal-sections">
                        {tagTypes.map((tagType) => (
                          <TagGroupSection
                            key={tagType.key}
                            tagType={tagType}
                            options={tagEntitiesByType[tagType.key] ?? []}
                            selectedIds={(drawerUser.tagMemberships[tagType.key] ?? []).map((tag) => tag.id)}
                            isSaving={tagSaveKey === tagType.key}
                            onChange={(nextIds) => {
                              void handleTagMembershipChange(tagType.key, nextIds)
                            }}
                          />
                        ))}
                      </div>

                      <section className="admin-workspace__section-card">
                        <div className="admin-workspace__section-head">
                          <div>
                            <h6 className="mb-1">{t('admin.activityTitle')}</h6>
                            <p className="text-muted mb-0">{t('admin.activityPreviewHelp')}</p>
                          </div>
                          <button
                            type="button"
                            className="btn btn-link btn-sm"
                            onClick={() => {
                              void handleOpenActivityModal(1)
                            }}
                          >
                            {t('admin.viewAllActivity')}
                          </button>
                        </div>
                        <ActivityTable rows={activityPreview.items} locale={locale} emptyLabel={t('admin.noAuditRows')} />
                      </section>
                    </div>

                    <div className="modal-footer app-admin-user-modal__footer">
                      <button
                        type="button"
                        className="btn btn-outline-secondary"
                        onClick={() => updateUrl({ user: null })}
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={isSavingProfile || isUploadingAvatar}
                        onClick={() => {
                          void handleProfileSave()
                        }}
                      >
                        {isSavingProfile ? t('common.saving') : t('admin.saveProfile')}
                      </button>
                    </div>
                  </Fragment>
                )}
              </div>
            </div>
          </div>
          <div className="modal-backdrop fade show" onClick={() => updateUrl({ user: null })} />
        </Fragment>
      )}

      {isActivityModalOpen && (
        <div className="admin-workspace__modal-backdrop" onClick={() => setIsActivityModalOpen(false)}>
          <div
            className="admin-workspace__modal card"
            role="dialog"
            aria-modal="true"
            aria-label={t('admin.activityTitle')}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="card-header d-flex justify-content-between align-items-center">
              <div>
                <h5 className="mb-0">{t('admin.activityTitle')}</h5>
                <small className="text-muted">{drawerUser?.name}</small>
              </div>
              <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setIsActivityModalOpen(false)}>
                {t('common.close')}
              </button>
            </div>
            <div className="card-body">
              {isActivityModalLoading ? (
                <div className="text-muted">{t('common.loading')}</div>
              ) : (
                <ActivityTable rows={activityModalPage.items} locale={locale} emptyLabel={t('admin.noAuditRows')} />
              )}
            </div>
            <div className="card-footer d-flex justify-content-between align-items-center">
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                disabled={activityModalPage.page <= 1 || isActivityModalLoading}
                onClick={() => {
                  void handleOpenActivityModal(Math.max(1, activityModalPage.page - 1))
                }}
              >
                {t('admin.previousPage')}
              </button>
              <span className="text-muted">
                {t('admin.pageIndicator', {
                  page: activityModalPage.page,
                  total: Math.max(1, Math.ceil(activityModalPage.total / Math.max(1, activityModalPage.perPage))),
                })}
              </span>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                disabled={
                  isActivityModalLoading
                  || activityModalPage.page >= Math.max(1, Math.ceil(activityModalPage.total / Math.max(1, activityModalPage.perPage)))
                }
                onClick={() => {
                  void handleOpenActivityModal(activityModalPage.page + 1)
                }}
              >
                {t('admin.nextPage')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const AdminUsers: FC = () => {
  const context = useContext(UserContext)
  const { t } = useI18n()

  if (!context) {
    return <div className="alert alert-danger">{t('errors.contextNotAvailable')}</div>
  }

  return <AdminUsersContent context={context} />
}

export default AdminUsers
