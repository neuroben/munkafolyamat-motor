import { AppError } from '../../shared/errors.js'
import { buildUserAvatarUrl } from '../admin-users/avatarService.js'
import { normalizeAssignableRole, type AppRole } from '../auth-core/authorization.js'
import { DirectusApiClient } from '../directus/directusApiClient.js'

interface RawDirectusUser {
  id?: unknown
  first_name?: unknown
  last_name?: unknown
  email?: unknown
  title?: unknown
  status?: unknown
  department?: unknown
  role?: unknown
  app_role?: unknown
  avatar?: unknown
}

interface RawDirectusRole {
  id?: unknown
  parent?: unknown
  policies?: unknown
}

interface RawDirectoryTag {
  id: string
  name: string
  slug: string
  description?: string
  kind: 'group' | 'department' | 'project'
}

interface DirectoryUser {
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
  legacyDepartment?: string
  avatarFileId?: string
  avatarFilenameDownload?: string
  avatarUrl?: string
  workflowGroups: RawDirectoryTag[]
  workflowDepartments: RawDirectoryTag[]
  workflowProjects: RawDirectoryTag[]
}

export type PublicDirectoryUser = Pick<
  DirectoryUser,
  | 'id'
  | 'firstName'
  | 'lastName'
  | 'name'
  | 'email'
  | 'title'
  | 'role'
  | 'isActive'
  | 'department'
  | 'avatarUrl'
  | 'workflowGroups'
  | 'workflowDepartments'
  | 'workflowProjects'
>

/**
 * What every signed-in user may see about a colleague: enough to pick an
 * assignee and to show names on older instances, so inactive users stay listed
 * with `isActive: false`. Roles and the account status stay on /api/admin.
 */
export const toPublicDirectoryUser = (user: DirectoryUser): PublicDirectoryUser => ({
  id: user.id,
  firstName: user.firstName,
  lastName: user.lastName,
  name: user.name,
  email: user.email,
  title: user.title,
  role: user.role,
  isActive: user.isActive,
  department: user.department,
  avatarUrl: user.avatarUrl,
  workflowGroups: user.workflowGroups,
  workflowDepartments: user.workflowDepartments,
  workflowProjects: user.workflowProjects,
})

const USER_BASE_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'email',
  'title',
  'status',
  'department',
  'role',
  'app_role',
]

const USER_OPTIONAL_FIELD_VARIANTS = [
  [...USER_BASE_FIELDS, 'avatar.id', 'avatar.filename_download'],
  USER_BASE_FIELDS,
]

// Directus v12 removed the is_admin user flag: admin access lives on policies
// (directus_policies.admin_access), attached to roles through directus_access.
// Admin checks therefore resolve the user's role chain instead of reading a flag.
const ROLE_ADMIN_CHECK_FIELDS = 'id,parent,policies.policy.admin_access'
const MAX_ROLE_TREE_DEPTH = 10

export type DirectoryTagKind = 'group' | 'department' | 'project'

const TAG_COLLECTIONS: Record<DirectoryTagKind, string> = {
  group: 'user_group',
  department: 'department',
  project: 'project',
}

const TAG_LIST_FIELDS = 'id,name,slug,description,is_active'

const USER_GROUP_MEMBER_FIELDS = [
  'directus_user_id',
  'workflow_user_group_id.id',
  'workflow_user_group_id.name',
  'workflow_user_group_id.slug',
  'workflow_user_group_id.description',
].join(',')

const DEPARTMENT_MEMBER_FIELDS = [
  'directus_user_id',
  'workflow_department_id.id',
  'workflow_department_id.name',
  'workflow_department_id.slug',
  'workflow_department_id.description',
].join(',')

const PROJECT_MEMBER_FIELDS = [
  'directus_user_id',
  'workflow_project_id.id',
  'workflow_project_id.name',
  'workflow_project_id.slug',
  'workflow_project_id.description',
].join(',')

const TAG_MEMBER_JUNCTION: Record<DirectoryTagKind, { collection: string; tagKey: string }> = {
  group: { collection: 'user_group_member', tagKey: 'workflow_user_group_id' },
  department: { collection: 'department_member', tagKey: 'workflow_department_id' },
  project: { collection: 'project_member', tagKey: 'workflow_project_id' },
}

const normalizeString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : ''

const readRelationId = (value: unknown): string => {
  if (typeof value === 'string') {
    return value.trim()
  }

  // Junction collections (user_group, department, project) use integer
  // primary keys: Directus returns them as numbers, not strings.
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }

  if (typeof value === 'object' && value !== null) {
    const nestedId = (value as { id?: unknown }).id
    if (typeof nestedId === 'string') {
      return nestedId.trim()
    }
    if (typeof nestedId === 'number' && Number.isFinite(nestedId)) {
      return String(nestedId)
    }
  }

  return ''
}

const readRelationString = (value: unknown, key: string): string => {
  if (typeof value === 'object' && value !== null) {
    const nestedValue = (value as Record<string, unknown>)[key]
    return typeof nestedValue === 'string' ? nestedValue.trim() : ''
  }

  return ''
}

const normalizeStatus = (value: unknown): string => {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim()
  }

  return 'active'
}

const normalizeEmail = (value: string): string => value.trim().toLowerCase()

let cachedAllowlist: { raw: string; emails: string[] } | null = null

const getAdminAllowlistEmails = (): string[] => {
  const raw = String(process.env.ADMIN_ALLOWLIST_EMAILS ?? '')
  if (cachedAllowlist && cachedAllowlist.raw === raw) {
    return cachedAllowlist.emails
  }

  const emails = raw
    .split(',')
    .map((item) => normalizeEmail(item))
    .filter(Boolean)
  cachedAllowlist = { raw, emails }
  return emails
}

const isAdminEmail = (email: string): boolean =>
  Boolean(normalizeEmail(email)) && getAdminAllowlistEmails().includes(normalizeEmail(email))

const isSuperadminEmail = (email: string): boolean => {
  const superadminEmail = normalizeEmail(String(process.env.SUPERADMIN_EMAIL ?? ''))
  return Boolean(superadminEmail) && normalizeEmail(email) === superadminEmail
}

/** Whoever holds one of these addresses gets an administrator role. */
export const isConfiguredAdminEmail = (email: string): boolean => isSuperadminEmail(email) || isAdminEmail(email)

/**
 * The superadmin (SUPERADMIN_EMAIL or a Directus admin_access role) and the
 * ADMIN_ALLOWLIST_EMAILS administrators get their role from configuration, so
 * it cannot be changed in the application. Everyone else has the stored role.
 */
const resolveEffectiveRole = (
  email: string,
  hasDirectusAdminAccess: boolean,
  storedRole: unknown,
): { role: AppRole; isRoleLocked: boolean } => {
  if (hasDirectusAdminAccess || isSuperadminEmail(email)) {
    return { role: 'superadmin', isRoleLocked: true }
  }

  if (isAdminEmail(email)) {
    return { role: 'admin', isRoleLocked: true }
  }

  return { role: normalizeAssignableRole(storedRole), isRoleLocked: false }
}

const roleGrantsAdminAccess = (role: RawDirectusRole): boolean => {
  if (!Array.isArray(role.policies)) {
    return false
  }

  return role.policies.some((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      return false
    }

    const policy = (entry as { policy?: unknown }).policy
    return typeof policy === 'object'
      && policy !== null
      && (policy as { admin_access?: unknown }).admin_access === true
  })
}

const normalizeDirectoryTag = (raw: Record<string, unknown>, kind: RawDirectoryTag['kind']): RawDirectoryTag | null => {
  const relatedCollectionKey =
    kind === 'group'
      ? 'workflow_user_group_id'
      : kind === 'department'
        ? 'workflow_department_id'
        : 'workflow_project_id'

  const relatedValue = raw[relatedCollectionKey]
  const source = typeof relatedValue === 'object' && relatedValue !== null
    ? (relatedValue as Record<string, unknown>)
    : raw

  const id = typeof source.id === 'string' ? source.id : String(source.id ?? '')
  const name = normalizeString(source.name)
  const slug = normalizeString(source.slug)
  if (!id || !name) {
    return null
  }

  return {
    id,
    name,
    slug,
    description: normalizeString(source.description),
    kind,
  }
}

const extractRelationUserId = (raw: Record<string, unknown>): string => {
  const relation = raw.directus_user_id
  if (typeof relation === 'string') {
    return relation
  }

  if (typeof relation === 'number') {
    return String(relation)
  }

  if (typeof relation === 'object' && relation !== null) {
    const nestedId = (relation as Record<string, unknown>).id
    if (typeof nestedId === 'string') {
      return nestedId
    }
    if (typeof nestedId === 'number') {
      return String(nestedId)
    }
  }

  return ''
}

const buildDirectoryTagMap = (
  rawItems: Array<Record<string, unknown>>,
  kind: RawDirectoryTag['kind'],
): Map<string, RawDirectoryTag[]> => {
  const relationMap = new Map<string, RawDirectoryTag[]>()

  rawItems.forEach((rawItem) => {
    const userId = extractRelationUserId(rawItem)
    const normalizedTag = normalizeDirectoryTag(rawItem, kind)
    if (!userId || !normalizedTag) {
      return
    }

    const currentTags = relationMap.get(userId) ?? []
    if (!currentTags.some((tag) => tag.id === normalizedTag.id)) {
      currentTags.push(normalizedTag)
    }
    relationMap.set(userId, currentTags)
  })

  return relationMap
}

const dedupeRawUsers = (rawUsers: RawDirectusUser[]): RawDirectusUser[] => {
  const byId = new Map<string, RawDirectusUser>()
  rawUsers.forEach((rawUser) => {
    const userId = typeof rawUser.id === 'string' ? rawUser.id : String(rawUser.id ?? '')
    if (userId && !byId.has(userId)) {
      byId.set(userId, rawUser)
    }
  })

  return Array.from(byId.values())
}

export class DirectoryService {
  private usersCache: { users: DirectoryUser[]; expiresAt: number } | null = null

  constructor(
    private readonly directusApiClient: DirectusApiClient,
    private readonly usersCacheTtlMs = 45 * 1000,
  ) {}

  /**
   * The user's effective role for gateway authorization gates (see
   * resolveEffectiveRole). Fails closed to the lowest role.
   */
  async getUserRole(userId: string): Promise<AppRole> {
    const normalizedUserId = userId.trim()
    if (!normalizedUserId) {
      return 'user'
    }

    try {
      const payload = await this.directusApiClient.readJson<{ data?: RawDirectusUser }>(
        `/users/${encodeURIComponent(normalizedUserId)}`,
        {
          query: { fields: 'id,email,role,app_role' },
        },
        'Failed to load Directus user',
      )

      const rawUser = payload.data
      if (!rawUser) {
        return 'user'
      }

      const email = normalizeString(rawUser.email)
      if (isSuperadminEmail(email)) {
        return 'superadmin'
      }

      const roleId = readRelationId(rawUser.role)
      const hasDirectusAdminAccess = Boolean(roleId)
        && (await this.resolveRolesAdminAccess([roleId])).get(roleId) === true
      return resolveEffectiveRole(email, hasDirectusAdminAccess, rawUser.app_role).role
    } catch {
      return 'user'
    }
  }

  async isUserAdmin(userId: string): Promise<boolean> {
    const role = await this.getUserRole(userId)
    return role === 'admin' || role === 'superadmin'
  }

  /**
   * Resolves, for each given role id, whether the role or any role above it
   * in the hierarchy links to a policy with admin_access. Unknown roles
   * default to false. Roles are fetched in batches; one extra request per
   * hierarchy level is the worst case.
   */
  async resolveRolesAdminAccess(roleIds: string[]): Promise<Map<string, boolean>> {
    const verdicts = new Map<string, boolean>()
    const normalized = Array.from(new Set(roleIds.map((id) => id.trim()).filter(Boolean)))
    if (normalized.length === 0) {
      return verdicts
    }

    const parents = new Map<string, string>()
    const ownGrant = new Map<string, boolean>()
    const visited = new Set<string>()
    let queue = [...normalized]
    let depth = 0

    while (queue.length > 0 && depth < MAX_ROLE_TREE_DEPTH) {
      depth += 1
      const batch = queue.filter((id) => !visited.has(id))
      batch.forEach((id) => visited.add(id))
      queue = []
      if (batch.length === 0) {
        break
      }

      let roles: RawDirectusRole[]
      try {
        const payload = await this.directusApiClient.readJson<{ data?: RawDirectusRole[] }>(
          '/roles',
          {
            query: { fields: ROLE_ADMIN_CHECK_FIELDS, 'filter[id][_in]': batch },
          },
          'Failed to load Directus roles',
        )
        roles = Array.isArray(payload.data) ? payload.data : []
      } catch {
        break
      }

      for (const role of roles) {
        const roleId = readRelationId(role.id)
        if (!roleId) {
          continue
        }

        ownGrant.set(roleId, roleGrantsAdminAccess(role))
        const parentId = readRelationId(role.parent)
        if (parentId) {
          parents.set(roleId, parentId)
          if (!visited.has(parentId)) {
            queue.push(parentId)
          }
        }
      }
    }

    for (const roleId of normalized) {
      verdicts.set(roleId, this.chainGrantsAdminAccess(roleId, ownGrant, parents))
    }

    return verdicts
  }

  private chainGrantsAdminAccess(
    startRoleId: string,
    ownGrant: Map<string, boolean>,
    parents: Map<string, string>,
  ): boolean {
    let current: string | undefined = startRoleId
    const seen = new Set<string>()
    let depth = 0

    while (current && !seen.has(current) && depth < MAX_ROLE_TREE_DEPTH) {
      seen.add(current)
      depth += 1
      if (ownGrant.get(current) === true) {
        return true
      }

      current = parents.get(current)
    }

    return false
  }

  async listUsers(): Promise<DirectoryUser[]> {
    const cached = this.usersCache
    if (cached && cached.expiresAt > Date.now()) {
      return cached.users
    }

    const users = await this.loadDirectoryUsers()
    this.usersCache = { users, expiresAt: Date.now() + this.usersCacheTtlMs }
    return users
  }

  invalidateUsersCache(): void {
    this.usersCache = null
  }

  /**
   * Resolves the active member user ids of a group/department/project tag.
   * Returns null when the tag does not exist (unknown sourceId).
   */
  async resolveTagMemberUserIds(kind: DirectoryTagKind, tagId: string): Promise<string[] | null> {
    const normalizedTagId = tagId.trim()
    if (!normalizedTagId) {
      return null
    }

    const tags = await this.listTags(kind)
    const tag = tags.find((entry) => String((entry as { id?: unknown }).id ?? '') === normalizedTagId)
    if (!tag) {
      return null
    }
    // Deactivated tags resolve to nobody (fail-closed), matching the live
    // access path. Callers distinguish "unknown tag" (null) from "no
    // members" (empty) for precise creation-time errors.
    if ((tag as { is_active?: unknown }).is_active === false) {
      return []
    }

    const users = await this.listUsers()
    const memberIds = users
      .filter((user) => user.isActive && this.userHasTag(user, kind, normalizedTagId))
      .map((user) => user.id)
    return Array.from(new Set(memberIds))
  }

  /**
   * Batched live membership lookup for access checks: one junction query
   * per tag kind, filtered server-side to the referenced tag ids
   * (`_in`), returning active member user ids per tag. Unknown or deleted
   * tags simply yield no entry (callers treat that as fail-closed deny).
   * Deliberately uncached: access decisions must see joins/leaves
   * immediately. The result set stays small because only members of the
   * referenced tags are fetched (no full-directory load).
   */
  async resolveActiveMembersForTags(
    kind: DirectoryTagKind,
    tagIds: string[],
  ): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>()
    const wanted = Array.from(new Set(tagIds.map((id) => id.trim()).filter(Boolean)))
    if (wanted.length === 0) {
      return result
    }

    const config = TAG_MEMBER_JUNCTION[kind]
    const payload = await this.directusApiClient.readJson<{ data?: Array<Record<string, unknown>> }>(
      `/items/${config.collection}`,
      {
        query: {
          fields: ['directus_user_id.id', 'directus_user_id.status', `${config.tagKey}.id`].join(','),
          [`filter[${config.tagKey}][_in]`]: wanted,
          // Deactivated tags grant nothing: the membership rows stay, but
          // the tag itself is switched off (fail-closed).
          [`filter[${config.tagKey}][is_active][_eq]`]: true,
          limit: -1,
        },
      },
      `Failed to load ${config.collection} memberships`,
    )
    const rows = Array.isArray(payload.data) ? payload.data : []
    const membersByTag = new Map<string, Set<string>>()
    for (const row of rows) {
      const tagId = readRelationId(row[config.tagKey])
      if (!wanted.includes(tagId)) {
        continue
      }

      const userRef = row.directus_user_id
      const status = typeof userRef === 'object' && userRef !== null
        ? normalizeStatus((userRef as Record<string, unknown>).status)
        : 'active'
      if (status !== 'active') {
        continue
      }

      const userId = extractRelationUserId(row)
      if (!userId) {
        continue
      }

      const members = membersByTag.get(tagId) ?? new Set<string>()
      members.add(userId)
      membersByTag.set(tagId, members)
    }

    for (const [tagId, members] of membersByTag) {
      result.set(tagId, Array.from(members))
    }
    return result
  }

  /**
   * The active tags of one kind the user belongs to. Uncached for the same
   * reason as `resolveActiveMembersForTags`, and like there, a user who is
   * not active belongs to no tag.
   */
  async listActiveTagIdsForUser(kind: DirectoryTagKind, userId: string): Promise<string[]> {
    const config = TAG_MEMBER_JUNCTION[kind]
    const payload = await this.directusApiClient.readJson<{ data?: Array<Record<string, unknown>> }>(
      `/items/${config.collection}`,
      {
        query: {
          fields: `${config.tagKey}.id`,
          'filter[directus_user_id][id][_eq]': userId,
          'filter[directus_user_id][status][_eq]': 'active',
          [`filter[${config.tagKey}][is_active][_eq]`]: true,
          limit: -1,
        },
      },
      `Failed to load ${config.collection} memberships`,
    )
    const rows = Array.isArray(payload.data) ? payload.data : []
    return Array.from(new Set(rows.map((row) => readRelationId(row[config.tagKey])).filter(Boolean)))
  }

  /** Returns the subset of the given ids that belong to active directory users. */
  async resolveExistingActiveUserIds(userIds: string[]): Promise<Set<string>> {
    const wanted = new Set(userIds.map((id) => id.trim()).filter(Boolean))
    if (wanted.size === 0) {
      return new Set()
    }

    const users = await this.listUsers()
    const existing = new Set<string>()
    for (const user of users) {
      if (user.isActive && wanted.has(user.id)) {
        existing.add(user.id)
      }
    }
    return existing
  }

  private userHasTag(user: DirectoryUser, kind: DirectoryTagKind, tagId: string): boolean {
    const tags = kind === 'group'
      ? user.workflowGroups
      : kind === 'department'
        ? user.workflowDepartments
        : user.workflowProjects
    return tags.some((tag) => tag.id === tagId)
  }

  /** Lightweight tag list for the directory pickers (gateway pilot instead of the direct call). */
  async listTags(kind: DirectoryTagKind): Promise<Array<Record<string, unknown>>> {
    const collection = TAG_COLLECTIONS[kind]
    if (!collection) {
      throw new AppError(400, 'DIRECTORY_TAG_KIND_INVALID', 'Tag kind must be group, department or project.')
    }

    return this.queryItems(collection, TAG_LIST_FIELDS)
  }

  private async loadDirectoryUsers(): Promise<DirectoryUser[]> {
    const [rawUsersList, rawGroupMembers, rawDepartmentMembers, rawProjectMembers] = await Promise.all([
      this.loadUsersWithFallback(),
      this.queryItems('user_group_member', USER_GROUP_MEMBER_FIELDS),
      this.queryItems('department_member', DEPARTMENT_MEMBER_FIELDS),
      this.queryItems('project_member', PROJECT_MEMBER_FIELDS),
    ])

    const workflowGroupsByUserId = buildDirectoryTagMap(rawGroupMembers, 'group')
    const workflowDepartmentsByUserId = buildDirectoryTagMap(rawDepartmentMembers, 'department')
    const workflowProjectsByUserId = buildDirectoryTagMap(rawProjectMembers, 'project')

    const rawUsers = dedupeRawUsers(rawUsersList)
    const adminByRoleId = await this.resolveRolesAdminAccess(
      rawUsers.map((rawUser) => readRelationId(rawUser.role)),
    )

    return rawUsers
      .map((rawUser) => this.normalizeUser(rawUser, {
        workflowGroups: workflowGroupsByUserId.get(String(rawUser.id ?? '')) ?? [],
        workflowDepartments: workflowDepartmentsByUserId.get(String(rawUser.id ?? '')) ?? [],
        workflowProjects: workflowProjectsByUserId.get(String(rawUser.id ?? '')) ?? [],
      }, adminByRoleId.get(readRelationId(rawUser.role)) === true))
      .filter((user) => user.id.length > 0)
  }

  private async loadUsersWithFallback(): Promise<RawDirectusUser[]> {
    let lastError: unknown = null

    for (const fields of USER_OPTIONAL_FIELD_VARIANTS) {
      try {
        const payload = await this.directusApiClient.readJson<{ data?: RawDirectusUser[] }>(
          '/users',
          {
            query: {
              fields: fields.join(','),
              // See queryItems: without it Directus returns the first 100 users only.
              limit: -1,
            },
          },
          'Failed to load directory users',
        )

        return Array.isArray(payload.data) ? payload.data : []
      } catch (error) {
        lastError = error
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new AppError(502, 'DIRECTORY_USERS_LOAD_FAILED', 'Failed to load directory users.')
  }

  private async queryItems(collection: string, fields: string): Promise<Array<Record<string, unknown>>> {
    // Explicit limit:-1: the Directus default page (100) would otherwise silently
    // truncate the membership junction tables above 100 memberships.
    const payload = await this.directusApiClient.readJson<{ data?: Array<Record<string, unknown>> }>(
      `/items/${collection}`,
      {
        query: { fields, limit: -1 },
      },
      `Failed to load ${collection}`,
    )

    return Array.isArray(payload.data) ? payload.data : []
  }

  private normalizeUser(
    rawUser: RawDirectusUser,
    relations: {
      workflowGroups: RawDirectoryTag[]
      workflowDepartments: RawDirectoryTag[]
      workflowProjects: RawDirectoryTag[]
    },
    hasDirectusAdminAccess: boolean,
  ): DirectoryUser {
    const firstName = normalizeString(rawUser.first_name)
    const lastName = normalizeString(rawUser.last_name)
    const fullName = `${lastName} ${firstName}`.trim()
    const email = normalizeString(rawUser.email)
    const status = normalizeStatus(rawUser.status)
    const avatarFileId = readRelationId(rawUser.avatar)
    const avatarFilenameDownload = readRelationString(rawUser.avatar, 'filename_download')
    const legacyDepartment = normalizeString(rawUser.department)
    const visibleDepartment = relations.workflowDepartments.map((item) => item.name).join(', ') || legacyDepartment || 'General'
    const titleValue =
      typeof rawUser.title === 'object' && rawUser.title !== null
        ? normalizeString((rawUser.title as Record<string, unknown>).name)
        : normalizeString(rawUser.title)
    const { role: appRole, isRoleLocked } = resolveEffectiveRole(email, hasDirectusAdminAccess, rawUser.app_role)
    const id = typeof rawUser.id === 'string' ? rawUser.id : String(rawUser.id ?? '')

    return {
      id,
      firstName,
      lastName,
      name: fullName || email || 'Unknown User',
      email,
      title: titleValue || 'Employee',
      role: titleValue || 'Employee',
      status,
      isActive: status === 'active',
      appRole,
      isAdmin: appRole === 'admin' || appRole === 'superadmin',
      isRoleLocked,
      department: visibleDepartment,
      legacyDepartment,
      avatarFileId,
      avatarFilenameDownload,
      avatarUrl: avatarFileId ? buildUserAvatarUrl(id, avatarFileId) : '',
      workflowGroups: relations.workflowGroups,
      workflowDepartments: relations.workflowDepartments,
      workflowProjects: relations.workflowProjects,
    }
  }
}
