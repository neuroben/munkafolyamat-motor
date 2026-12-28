import { AppError } from '../../shared/errors.js'
import { mapWithConcurrencyLimit } from '../../shared/concurrency.js'
import { isAssignableRole, type AppRole } from '../auth-core/authorization.js'
import { isConfiguredAdminEmail, type DirectoryService } from '../directory/directoryService.js'
import { DirectusApiClient, assertDirectusOk } from '../directus/directusApiClient.js'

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

export type AdminTagTypeKey = 'group' | 'department' | 'project'

interface AdminTagTypeDefinition {
  key: AdminTagTypeKey
  label: string
  pluralLabel: string
  sortOrder: number
  collection: string
  membershipCollection: string
  membershipRelationField: string
}

export interface AdminTagType {
  key: AdminTagTypeKey
  label: string
  pluralLabel: string
  sortOrder: number
}

export interface AdminUserTagRef {
  id: string
  name: string
  slug: string
  description: string
  typeKey: AdminTagTypeKey
  typeLabel: string
}

export interface AdminUserListItem {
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

export interface AdminUsersListQuery {
  search?: string
  status?: string
  departmentIds?: string[]
  projectIds?: string[]
  page?: number
  perPage?: number
  sortBy?: string
  sortDir?: string
}

export interface PaginatedAdminUsers {
  items: AdminUserListItem[]
  total: number
  page: number
  perPage: number
}

export interface AdminTagEntity {
  id: string
  tagTypeKey: AdminTagTypeKey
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

const TAG_TYPE_DEFINITIONS: AdminTagTypeDefinition[] = [
  {
    key: 'group',
    label: 'Workflow csoport',
    pluralLabel: 'Workflow csoportok',
    sortOrder: 10,
    collection: 'user_group',
    membershipCollection: 'user_group_member',
    membershipRelationField: 'workflow_user_group_id',
  },
  {
    key: 'department',
    label: 'Szervezeti tag',
    pluralLabel: 'Szervezeti tagek',
    sortOrder: 20,
    collection: 'department',
    membershipCollection: 'department_member',
    membershipRelationField: 'workflow_department_id',
  },
  {
    key: 'project',
    label: 'Projekt tag',
    pluralLabel: 'Projekt tagek',
    sortOrder: 30,
    collection: 'project',
    membershipCollection: 'project_member',
    membershipRelationField: 'workflow_project_id',
  },
]

const DIRECTORY_TAG_FIELDS = 'id,name,slug,description,is_active'

const normalizeString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : ''

const normalizeRecordId = (value: unknown): string => {
  if (typeof value === 'string') {
    return value.trim()
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }

  if (typeof value === 'object' && value !== null) {
    return normalizeRecordId((value as { id?: unknown }).id)
  }

  return ''
}

const normalizeIds = (value: string[] | undefined): string[] =>
  Array.from(new Set((value ?? []).map((item) => item.trim()).filter(Boolean)))

const toSearchableText = (user: AdminUserListItem): string =>
  [
    user.name,
    user.email,
    user.title,
    user.department,
    ...user.tags.map((tag) => `${tag.name} ${tag.slug} ${tag.description}`),
  ]
    .join(' ')
    .toLowerCase()

const isInactiveStatus = (status: string): boolean => status !== 'active'

const toggledStatus = (user: DirectoryUser): string => (isInactiveStatus(user.status) ? 'active' : 'suspended')

export class AdminUsersService {
  constructor(
    private readonly directusApiClient: DirectusApiClient,
    private readonly directoryService: DirectoryService,
    private readonly onUserChanged: (userId: string) => void = () => {},
  ) {}

  listTagTypes(): AdminTagType[] {
    return TAG_TYPE_DEFINITIONS
      .map(({ key, label, pluralLabel, sortOrder }) => ({
        key,
        label,
        pluralLabel,
        sortOrder,
      }))
      .sort((left, right) => left.sortOrder - right.sortOrder)
  }

  async listUsers(query: AdminUsersListQuery = {}): Promise<PaginatedAdminUsers> {
    const allUsers = await this.directoryService.listUsers() as unknown as DirectoryUser[]
    const normalizedUsers = allUsers.map((user) => this.mapDirectoryUser(user))
    const departmentIds = new Set(normalizeIds(query.departmentIds))
    const projectIds = new Set(normalizeIds(query.projectIds))
    const normalizedSearch = normalizeString(query.search).toLowerCase()
    const normalizedStatus = normalizeString(query.status).toLowerCase()

    const filteredUsers = normalizedUsers.filter((user) => {
      if (normalizedStatus === 'active' && user.status !== 'active') {
        return false
      }

      if (normalizedStatus === 'inactive' && !isInactiveStatus(user.status)) {
        return false
      }

      if (departmentIds.size > 0 && !user.tagMemberships.department?.some((tag) => departmentIds.has(tag.id))) {
        return false
      }

      if (projectIds.size > 0 && !user.tagMemberships.project?.some((tag) => projectIds.has(tag.id))) {
        return false
      }

      if (!normalizedSearch) {
        return true
      }

      return toSearchableText(user).includes(normalizedSearch)
    })

    const sortBy = normalizeString(query.sortBy) || 'name'
    const sortDir = normalizeString(query.sortDir) === 'desc' ? 'desc' : 'asc'
    filteredUsers.sort((left, right) => this.compareUsers(left, right, sortBy, sortDir))

    const total = filteredUsers.length
    const rawPerPage = Number(query.perPage ?? 20)
    const perPage = Number.isFinite(rawPerPage) && rawPerPage > 0 ? Math.min(Math.floor(rawPerPage), 200) : 20
    const page = Number.isFinite(Number(query.page)) && Number(query.page) > 0 ? Math.floor(Number(query.page)) : 1

    const offset = (page - 1) * perPage
    return {
      items: filteredUsers.slice(offset, offset + perPage),
      total,
      page,
      perPage,
    }
  }

  async getUserById(userId: string): Promise<AdminUserListItem> {
    const normalizedUserId = userId.trim()
    if (!normalizedUserId) {
      throw new AppError(400, 'USER_ID_REQUIRED', 'User id is required.')
    }

    const users = await this.directoryService.listUsers() as unknown as DirectoryUser[]
    const user = users.find((entry) => entry.id === normalizedUserId)
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'The requested user was not found.')
    }

    return this.mapDirectoryUser(user)
  }

  async updateUserProfile(userId: string, payload: AdminUserProfilePayload): Promise<void> {
    const target = await this.loadUserForChange(userId)
    const email = normalizeString(payload.email)
    const status = normalizeString(payload.status) || 'active'
    this.assertEmailChangeAllowed(target, email)
    this.assertStatusChangeAllowed(target, status)

    await this.patchDirectusUser(target.id, {
      first_name: normalizeString(payload.first_name),
      last_name: normalizeString(payload.last_name),
      email,
      title: normalizeString(payload.title),
      department: normalizeString(payload.department),
      status,
    })
  }

  /**
   * The configured administrators are recognized by their e-mail address.
   * Moving an address away from such an account, or handing it to another one,
   * would therefore transfer the role, so neither is possible here.
   */
  private assertEmailChangeAllowed(target: DirectoryUser, email: string): void {
    if (email.toLowerCase() === normalizeString(target.email).toLowerCase()) {
      return
    }

    if (target.isRoleLocked) {
      throw new AppError(409, 'ROLE_LOCKED', 'The e-mail address of this administrator comes from the configuration and cannot be changed here.')
    }

    if (isConfiguredAdminEmail(email)) {
      throw new AppError(409, 'EMAIL_RESERVED', 'This e-mail address belongs to a configured administrator.')
    }
  }

  /** A locked account stays active: the API itself signs in with the superadmin. */
  private assertStatusChangeAllowed(target: DirectoryUser, status: string): void {
    if (target.isRoleLocked && status !== 'active' && status !== target.status) {
      throw new AppError(409, 'ROLE_LOCKED', 'This administrator account cannot be suspended or archived here.')
    }
  }

  private async loadUsersForChange(userIds: string[]): Promise<DirectoryUser[]> {
    this.directoryService.invalidateUsersCache()
    const users = await this.directoryService.listUsers() as unknown as DirectoryUser[]
    const usersById = new Map(users.map((user) => [user.id, user]))

    return userIds.map((userId) => {
      const user = usersById.get(userId)
      if (!user) {
        throw new AppError(404, 'USER_NOT_FOUND', 'The requested user was not found.')
      }
      return user
    })
  }

  private async loadUserForChange(userId: string): Promise<DirectoryUser> {
    const normalizedUserId = userId.trim()
    if (!normalizedUserId) {
      throw new AppError(400, 'USER_ID_REQUIRED', 'User id is required.')
    }

    const [user] = await this.loadUsersForChange([normalizedUserId])
    return user as DirectoryUser
  }

  /**
   * Own accounts cannot be changed, which also guarantees that an admin always
   * remains: the acting administrator keeps the role. The superadmin and the
   * allowlisted administrators get their role from configuration, not from
   * this field, and the superadmin role cannot be assigned.
   */
  async updateUserRole(actorUserId: string, userId: string, role: unknown): Promise<void> {
    if (!isAssignableRole(role)) {
      throw new AppError(400, 'ROLE_INVALID', 'Role must be user, editor or admin.')
    }

    const targetUserId = userId.trim()
    if (targetUserId === actorUserId) {
      throw new AppError(403, 'OWN_ROLE_LOCKED', 'You cannot change your own role.')
    }

    const target = await this.loadUserForChange(targetUserId)
    if (target.isRoleLocked) {
      throw new AppError(409, 'ROLE_LOCKED', 'This administrator role cannot be changed here.')
    }

    if (target.appRole === role) {
      return
    }

    await this.patchDirectusUser(targetUserId, { app_role: role })
    await this.recordRoleChange(actorUserId, targetUserId, target.appRole, role)
  }

  // The Directus activity log only shows the service account, so the acting
  // administrator is recorded here. The change itself is already saved.
  private async recordRoleChange(
    actorUserId: string,
    targetUserId: string,
    previousRole: AppRole,
    newRole: AppRole,
  ): Promise<void> {
    try {
      const response = await this.directusApiClient.request('/items/role_change_audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          occurred_at: new Date().toISOString(),
          actor_user_id: actorUserId,
          target_user_id: targetUserId,
          previous_role: previousRole,
          new_role: newRole,
        }),
      })
      await assertDirectusOk(response, 'Failed to record role change')
    } catch (error) {
      console.warn(
        `[admin-users] Role of ${targetUserId} changed to ${newRole} by ${actorUserId}, but the audit entry failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }
  }

  async updateUserStatus(userId: string, status: string): Promise<void> {
    const normalizedStatus = normalizeString(status) || 'active'
    await this.changeStatus([await this.loadUserForChange(userId)], () => normalizedStatus)
  }

  async toggleUserStatus(userId: string): Promise<void> {
    await this.changeStatus([await this.loadUserForChange(userId)], toggledStatus)
  }

  async archiveUser(userId: string): Promise<void> {
    await this.updateUserStatus(userId, 'archived')
  }

  async archiveUsers(userIds: string[]): Promise<void> {
    await this.changeStatus(await this.loadUsersForChange(normalizeIds(userIds)), () => 'archived')
  }

  async toggleUsersStatus(userIds: string[]): Promise<void> {
    await this.changeStatus(await this.loadUsersForChange(normalizeIds(userIds)), toggledStatus)
  }

  /** Checks every account before the first write, so a refused bulk change leaves nothing half done. */
  private async changeStatus(targets: DirectoryUser[], resolveStatus: (user: DirectoryUser) => string): Promise<void> {
    targets.forEach((target) => this.assertStatusChangeAllowed(target, resolveStatus(target)))
    await mapWithConcurrencyLimit(targets, 10, (target) =>
      this.patchDirectusUser(target.id, { status: resolveStatus(target) }))
  }

  async deleteUserAvatar(userId: string): Promise<void> {
    await this.patchDirectusUser(userId, { avatar: null })
  }

  async listTagEntities(tagTypeKey: string): Promise<AdminTagEntity[]> {
    const definition = this.getTagTypeDefinition(tagTypeKey)
    const [rawEntities, users] = await Promise.all([
      this.queryItems(definition.collection, DIRECTORY_TAG_FIELDS),
      this.directoryService.listUsers().then((items) => items as unknown as DirectoryUser[]),
    ])

    const memberCountByTagId = new Map<string, number>()
    users.forEach((user) => {
      const source =
        definition.key === 'group'
          ? user.workflowGroups
          : definition.key === 'department'
            ? user.workflowDepartments
            : user.workflowProjects

      source.forEach((tag) => {
        memberCountByTagId.set(tag.id, (memberCountByTagId.get(tag.id) ?? 0) + 1)
      })
    })

    return rawEntities
      .map((entity) => ({
        id: normalizeRecordId(entity.id),
        tagTypeKey: definition.key,
        name: normalizeString(entity.name),
        slug: normalizeString(entity.slug),
        description: normalizeString(entity.description),
        isActive: entity.is_active !== false,
        memberCount: memberCountByTagId.get(normalizeRecordId(entity.id)) ?? 0,
      }))
      .filter((entity) => entity.id && entity.name)
      .sort((left, right) => left.name.localeCompare(right.name, 'hu'))
  }

  async createTagEntity(tagTypeKey: string, payload: AdminTagEntityPayload): Promise<AdminTagEntity> {
    const definition = this.getTagTypeDefinition(tagTypeKey)
    const response = await this.directusApiClient.request(`/items/${definition.collection}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: normalizeString(payload.name),
        slug: normalizeString(payload.slug),
        description: normalizeString(payload.description),
        is_active: payload.isActive !== false,
      }),
    })

    await assertDirectusOk(response, 'Failed to create tag entity')
    const data = ((await response.json()) as { data?: Record<string, unknown> }).data ?? {}
    this.directoryService.invalidateUsersCache()

    return {
      id: normalizeRecordId(data.id),
      tagTypeKey: definition.key,
      name: normalizeString(data.name),
      slug: normalizeString(data.slug),
      description: normalizeString(data.description),
      isActive: data.is_active !== false,
      memberCount: 0,
    }
  }

  async updateTagEntity(tagTypeKey: string, tagId: string, payload: AdminTagEntityPayload): Promise<AdminTagEntity> {
    const definition = this.getTagTypeDefinition(tagTypeKey)
    const normalizedTagId = tagId.trim()
    if (!normalizedTagId) {
      throw new AppError(400, 'TAG_ID_REQUIRED', 'Tag id is required.')
    }

    const response = await this.directusApiClient.request(`/items/${definition.collection}/${encodeURIComponent(normalizedTagId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: normalizeString(payload.name),
        slug: normalizeString(payload.slug),
        description: normalizeString(payload.description),
        is_active: payload.isActive !== false,
      }),
    })

    await assertDirectusOk(response, 'Failed to update tag entity')
    const data = ((await response.json()) as { data?: Record<string, unknown> }).data ?? {}
    this.directoryService.invalidateUsersCache()

    return {
      id: normalizeRecordId(data.id),
      tagTypeKey: definition.key,
      name: normalizeString(data.name),
      slug: normalizeString(data.slug),
      description: normalizeString(data.description),
      isActive: data.is_active !== false,
      memberCount: 0,
    }
  }

  async archiveTagEntity(tagTypeKey: string, tagId: string): Promise<void> {
    const definition = this.getTagTypeDefinition(tagTypeKey)
    const normalizedTagId = tagId.trim()
    if (!normalizedTagId) {
      throw new AppError(400, 'TAG_ID_REQUIRED', 'Tag id is required.')
    }

    const response = await this.directusApiClient.request(`/items/${definition.collection}/${encodeURIComponent(normalizedTagId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: false }),
    })

    await assertDirectusOk(response, 'Failed to archive tag entity')
    this.directoryService.invalidateUsersCache()
  }

  async setUserTagAssignments(userId: string, tagTypeKey: string, targetIds: string[]): Promise<void> {
    const definition = this.getTagTypeDefinition(tagTypeKey)
    const normalizedUserId = userId.trim()
    if (!normalizedUserId) {
      throw new AppError(400, 'USER_ID_REQUIRED', 'User id is required.')
    }

    const existingItems = await this.queryItems(
      definition.membershipCollection,
      `id,${definition.membershipRelationField}`,
      {
        'filter[directus_user_id][_eq]': normalizedUserId,
        limit: -1,
      },
    )

    const existingByTargetId = new Map<string, string[]>()
    existingItems.forEach((item) => {
      const relationId = normalizeRecordId(item[definition.membershipRelationField])
      const membershipId = normalizeRecordId(item.id)
      if (!relationId || !membershipId) {
        return
      }

      const currentMembershipIds = existingByTargetId.get(relationId) ?? []
      currentMembershipIds.push(membershipId)
      existingByTargetId.set(relationId, currentMembershipIds)
    })

    const desiredIds = Array.from(new Set(targetIds.map((item) => item.trim()).filter(Boolean)))
    const desiredSet = new Set(desiredIds)

    const deletions = Array.from(existingByTargetId.entries())
      .filter(([targetId]) => !desiredSet.has(targetId))
      .flatMap(([, membershipIds]) => membershipIds)

    const creations = desiredIds
      .filter((targetId) => !existingByTargetId.has(targetId))

    await mapWithConcurrencyLimit(deletions, 10, (membershipId) =>
      this.directusApiClient.request(
        `/items/${definition.membershipCollection}/${encodeURIComponent(membershipId)}`,
        {
          method: 'DELETE',
        },
      ).then((response) => assertDirectusOk(response, 'Failed to delete tag membership')),
    )
    await mapWithConcurrencyLimit(creations, 10, (targetId) =>
      this.directusApiClient.request(`/items/${definition.membershipCollection}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          directus_user_id: normalizedUserId,
          [definition.membershipRelationField]: targetId,
        }),
      }).then((response) => assertDirectusOk(response, 'Failed to create tag membership')),
    )
    this.directoryService.invalidateUsersCache()
  }

  async assignTagsToUsers(userIds: string[], tagTypeKey: string, tagIds: string[]): Promise<void> {
    const normalizedTagIds = Array.from(new Set(tagIds.map((item) => item.trim()).filter(Boolean)))
    const normalizedUserIds = Array.from(new Set(userIds.map((item) => item.trim()).filter(Boolean)))
    // One directory scan instead of N: getUserById would reload the whole directory each time.
    const allUsers = await this.directoryService.listUsers() as unknown as DirectoryUser[]
    const usersById = new Map(allUsers.map((user) => [user.id, user]))
    const users = normalizedUserIds.map((userId) => {
      const user = usersById.get(userId)
      if (!user) {
        throw new AppError(404, 'USER_NOT_FOUND', 'The requested user was not found.')
      }
      return this.mapDirectoryUser(user)
    })

    await mapWithConcurrencyLimit(users, 10, (user) => {
      const currentIds = (user.tagMemberships[tagTypeKey] ?? []).map((tag) => tag.id)
      return this.setUserTagAssignments(user.id, tagTypeKey, [...currentIds, ...normalizedTagIds])
    })
  }

  async updateTagsForUsers(
    userIds: string[],
    tagTypeKey: string,
    tagIds: string[],
    operation: 'add' | 'remove' = 'add',
  ): Promise<void> {
    const normalizedTagIds = Array.from(new Set(tagIds.map((item) => item.trim()).filter(Boolean)))
    const normalizedUserIds = Array.from(new Set(userIds.map((item) => item.trim()).filter(Boolean)))
    const allUsers = await this.directoryService.listUsers() as unknown as DirectoryUser[]
    const usersById = new Map(allUsers.map((user) => [user.id, user]))
    const users = normalizedUserIds.map((userId) => {
      const user = usersById.get(userId)
      if (!user) {
        throw new AppError(404, 'USER_NOT_FOUND', 'The requested user was not found.')
      }
      return this.mapDirectoryUser(user)
    })

    await mapWithConcurrencyLimit(users, 10, (user) => {
      const currentIds = Array.from(new Set((user.tagMemberships[tagTypeKey] ?? []).map((tag) => tag.id)))
      const nextIds = operation === 'remove'
        ? currentIds.filter((tagId) => !normalizedTagIds.includes(tagId))
        : Array.from(new Set([...currentIds, ...normalizedTagIds]))

      return this.setUserTagAssignments(user.id, tagTypeKey, nextIds)
    })
  }

  private mapDirectoryUser(user: DirectoryUser): AdminUserListItem {
    const tagMemberships: Record<string, AdminUserTagRef[]> = {
      group: user.workflowGroups.map((tag) => this.mapDirectoryTag(tag, 'group')),
      department: user.workflowDepartments.map((tag) => this.mapDirectoryTag(tag, 'department')),
      project: user.workflowProjects.map((tag) => this.mapDirectoryTag(tag, 'project')),
    }

    const flattenedTags = Object.values(tagMemberships)
      .flat()
      .sort((left, right) => {
        if (left.typeKey !== right.typeKey) {
          return this.getTagTypeDefinition(left.typeKey).sortOrder - this.getTagTypeDefinition(right.typeKey).sortOrder
        }

        return left.name.localeCompare(right.name, 'hu')
      })

    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      name: user.name,
      email: user.email,
      title: user.title,
      role: user.role,
      status: user.status,
      isActive: user.isActive,
      appRole: user.appRole,
      isAdmin: user.isAdmin,
      isRoleLocked: user.isRoleLocked,
      department: user.department,
      legacyDepartment: user.legacyDepartment ?? '',
      avatarFileId: user.avatarFileId ?? '',
      avatarFilenameDownload: user.avatarFilenameDownload ?? '',
      avatarUrl: user.avatarUrl ?? '',
      tagMemberships,
      tags: flattenedTags,
    }
  }

  private mapDirectoryTag(tag: RawDirectoryTag, typeKey: AdminTagTypeKey): AdminUserTagRef {
    const definition = this.getTagTypeDefinition(typeKey)

    return {
      id: tag.id,
      name: tag.name,
      slug: tag.slug,
      description: normalizeString(tag.description),
      typeKey,
      typeLabel: definition.label,
    }
  }

  private getTagTypeDefinition(tagTypeKey: string): AdminTagTypeDefinition {
    const definition = TAG_TYPE_DEFINITIONS.find((entry) => entry.key === tagTypeKey)
    if (!definition) {
      throw new AppError(404, 'TAG_TYPE_NOT_FOUND', 'The requested tag type was not found.')
    }

    return definition
  }

  private compareUsers(left: AdminUserListItem, right: AdminUserListItem, sortBy: string, sortDir: 'asc' | 'desc'): number {
    const multiplier = sortDir === 'desc' ? -1 : 1
    const readComparable = (user: AdminUserListItem): string => {
      switch (sortBy) {
        case 'email':
          return user.email
        case 'title':
          return user.title
        case 'department':
          return user.department
        case 'status':
          return user.status
        case 'name':
        default:
          return user.name
      }
    }

    return readComparable(left).localeCompare(readComparable(right), 'hu') * multiplier
  }

  private async patchDirectusUser(userId: string, payload: Record<string, unknown>): Promise<void> {
    const normalizedUserId = userId.trim()
    if (!normalizedUserId) {
      throw new AppError(400, 'USER_ID_REQUIRED', 'User id is required.')
    }

    const response = await this.directusApiClient.request(`/users/${encodeURIComponent(normalizedUserId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    await assertDirectusOk(response, 'Failed to update admin user')
    this.directoryService.invalidateUsersCache()
    this.onUserChanged(normalizedUserId)
  }

  private async queryItems(
    collection: string,
    fields: string,
    query: Record<string, string | number | boolean | null | undefined> = {},
  ): Promise<Array<Record<string, unknown>>> {
    const payload = await this.directusApiClient.readJson<{ data?: Array<Record<string, unknown>> }>(
      `/items/${collection}`,
      {
        query: {
          fields,
          ...query,
        },
      },
      `Failed to load ${collection}`,
    )

    return Array.isArray(payload.data) ? payload.data : []
  }
}
