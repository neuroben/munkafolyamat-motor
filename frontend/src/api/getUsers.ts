import {
  DepartmentTag,
  DirectoryAssignmentTarget,
  DirectoryGroupKind,
  ProjectTag,
  User,
  UserGroup,
} from '../types'
import { slugifyDisplayName } from '../utils/slugify'
import { gatewayData } from './httpClient'

export const USERS_BY_ID: Record<string, User> = {}
export const USERS_ARRAY: User[] = []
export const USER_GROUPS_BY_ID: Record<string, UserGroup> = {}
export const USER_GROUPS_ARRAY: UserGroup[] = []
export const DEPARTMENTS_BY_ID: Record<string, DepartmentTag> = {}
export const DEPARTMENTS_ARRAY: DepartmentTag[] = []
export const PROJECTS_BY_ID: Record<string, ProjectTag> = {}
export const PROJECTS_ARRAY: ProjectTag[] = []

interface SearchIndexEntry {
  id: string
  normalizedText: string
  tokens: string[]
}

interface DirectoryTargetIndexEntry extends SearchIndexEntry {
  type: DirectoryGroupKind
}

const USER_SEARCH_INDEX: SearchIndexEntry[] = []
const DIRECTORY_TARGET_SEARCH_INDEX: DirectoryTargetIndexEntry[] = []

let loadUsersPromise: Promise<User[]> | null = null
let loadGroupsPromise: Promise<UserGroup[]> | null = null
let loadDepartmentsPromise: Promise<DepartmentTag[]> | null = null
let loadProjectsPromise: Promise<ProjectTag[]> | null = null
let loadDirectoryPromise: Promise<void> | null = null
let hasLoadedUsers = false
let hasLoadedGroups = false
let hasLoadedDepartments = false
let hasLoadedProjects = false


const normalizeSearchValue = (value: string): string => slugifyDisplayName(value, '').replace(/-/g, ' ').trim()

const tokenizeSearchValue = (value: string): string[] =>
  normalizeSearchValue(value)
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean)

const replaceRecordCache = <T extends { id: string }>(
  source: T[],
  byId: Record<string, T>,
  asArray: T[]
): void => {
  Object.keys(byId).forEach((key) => {
    delete byId[key]
  })

  asArray.length = 0
  source.forEach((item) => {
    byId[item.id] = item
    asArray.push(item)
  })
}

const buildUserSearchIndex = (users: User[]): void => {
  USER_SEARCH_INDEX.length = 0

  users.forEach((user) => {
    const searchParts = [
      user.name,
      user.email,
      user.role,
      user.department,
      user.legacyDepartment ?? '',
      ...user.workflowGroups.map((item) => `${item.name} ${item.slug} ${item.description ?? ''}`),
      ...user.workflowDepartments.map((item) => `${item.name} ${item.slug} ${item.description ?? ''}`),
      ...user.workflowProjects.map((item) => `${item.name} ${item.slug} ${item.description ?? ''}`),
    ]
    const normalizedText = normalizeSearchValue(searchParts.join(' '))

    USER_SEARCH_INDEX.push({
      id: user.id,
      normalizedText,
      tokens: tokenizeSearchValue(normalizedText),
    })
  })
}

const buildTargetSearchIndex = (): void => {
  DIRECTORY_TARGET_SEARCH_INDEX.length = 0

  const pushEntry = (
    type: DirectoryGroupKind,
    item: Pick<UserGroup | DepartmentTag | ProjectTag, 'id' | 'name' | 'slug' | 'description'>
  ): void => {
    const normalizedText = normalizeSearchValue([item.name, item.slug, item.description].join(' '))

    DIRECTORY_TARGET_SEARCH_INDEX.push({
      id: item.id,
      type,
      normalizedText,
      tokens: tokenizeSearchValue(normalizedText),
    })
  }

  USER_GROUPS_ARRAY.forEach((item) => pushEntry('group', item))
  DEPARTMENTS_ARRAY.forEach((item) => pushEntry('department', item))
  PROJECTS_ARRAY.forEach((item) => pushEntry('project', item))
}

const normalizeDirectoryCollectionItem = <T extends UserGroup | DepartmentTag | ProjectTag>(
  raw: Record<string, unknown>
): T | null => {
  const id = typeof raw.id === 'string' ? raw.id : String(raw.id ?? '')
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  const slug = typeof raw.slug === 'string' ? raw.slug.trim() : ''

  if (!id || !name) {
    return null
  }

  return {
    id,
    name,
    slug,
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    isActive: raw.is_active !== false,
  } as T
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const normalizeDirectoryTagRef = (
  raw: unknown,
  kind: DirectoryGroupKind
): User['workflowGroups'][number] | null => {
  if (!isPlainObject(raw)) {
    return null
  }

  const id = typeof raw.id === 'string' ? raw.id : String(raw.id ?? '')
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  const slug = typeof raw.slug === 'string' ? raw.slug.trim() : ''

  if (!id || !name) {
    return null
  }

  return {
    id,
    name,
    slug,
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    kind,
  }
}

const normalizeDirectoryUser = (raw: unknown): User | null => {
  if (!isPlainObject(raw)) {
    return null
  }

  const id = typeof raw.id === 'string' ? raw.id : String(raw.id ?? '')
  if (!id) {
    return null
  }

  return {
    id,
    firstName: typeof raw.firstName === 'string' ? raw.firstName : '',
    lastName: typeof raw.lastName === 'string' ? raw.lastName : '',
    name: typeof raw.name === 'string' && raw.name.trim().length > 0 ? raw.name : id,
    email: typeof raw.email === 'string' ? raw.email : '',
    title: typeof raw.title === 'string' && raw.title.trim().length > 0 ? raw.title : 'Employee',
    role: typeof raw.role === 'string' && raw.role.trim().length > 0 ? raw.role : 'Employee',
    isActive: raw.isActive !== false,
    department: typeof raw.department === 'string' && raw.department.trim().length > 0 ? raw.department : 'General',
    legacyDepartment: typeof raw.legacyDepartment === 'string' ? raw.legacyDepartment : '',
    avatarFileId: typeof raw.avatarFileId === 'string' ? raw.avatarFileId : '',
    avatarFilenameDownload:
      typeof raw.avatarFilenameDownload === 'string' ? raw.avatarFilenameDownload : '',
    avatarUrl: typeof raw.avatarUrl === 'string' ? raw.avatarUrl : '',
    workflowGroups: Array.isArray(raw.workflowGroups)
      ? raw.workflowGroups
          .map((item) => normalizeDirectoryTagRef(item, 'group'))
          .filter((item): item is NonNullable<typeof item> => item !== null)
      : [],
    workflowDepartments: Array.isArray(raw.workflowDepartments)
      ? raw.workflowDepartments
          .map((item) => normalizeDirectoryTagRef(item, 'department'))
          .filter((item): item is NonNullable<typeof item> => item !== null)
      : [],
    workflowProjects: Array.isArray(raw.workflowProjects)
      ? raw.workflowProjects
          .map((item) => normalizeDirectoryTagRef(item, 'project'))
          .filter((item): item is NonNullable<typeof item> => item !== null)
      : [],
  }
}

const fetchDirectoryUsers = async (): Promise<User[]> => {
  const users = await gatewayData<unknown[]>('/directory/users', 'Directory users fetch failed', {
    method: 'GET',
  })

  return Array.isArray(users)
    ? users
        .map((item) => normalizeDirectoryUser(item))
        .filter((item): item is User => item !== null)
    : []
}

const DIRECTORY_TAG_TYPES: Record<string, 'group' | 'department' | 'project'> = {
  user_group: 'group',
  department: 'department',
  project: 'project',
}

const queryItems = async (collection: string, fields: string): Promise<Array<Record<string, unknown>>> => {
  const tagType = DIRECTORY_TAG_TYPES[collection]
  if (!tagType) {
    throw new Error(`Unsupported directory collection: ${collection}`)
  }

  // Gateway pilot: tag lists come from the backend (ApiError),
  // and the fixed projection of the gateway covers the `fields` parameter.
  void fields
  const params = new URLSearchParams({ type: tagType })
  return gatewayData<Array<Record<string, unknown>>>(
    `/directory/tags?${params.toString()}`,
    `Directory ${collection} fetch failed`,
    { method: 'GET' },
  )
}

const scoreMatch = (entry: SearchIndexEntry, queryTokens: string[]): number => {
  if (queryTokens.length === 0) {
    return 0
  }

  let score = 0
  let matchedTokenCount = 0

  queryTokens.forEach((queryToken) => {
    if (!queryToken) {
      return
    }

    if (entry.tokens.includes(queryToken)) {
      score += 10
      matchedTokenCount += 1
      return
    }

    if (entry.tokens.some((token) => token.startsWith(queryToken))) {
      score += 7
      matchedTokenCount += 1
      return
    }

    if (entry.normalizedText.includes(queryToken)) {
      score += 3
      matchedTokenCount += 1
    }
  })

  if (matchedTokenCount === queryTokens.length) {
    score += 5
  }

  return score
}

const searchIndexedEntries = <T>(
  entries: SearchIndexEntry[],
  getItem: (entryId: string) => T | undefined,
  query: string,
  limit: number
): T[] => {
  const queryTokens = tokenizeSearchValue(query)
  if (queryTokens.length === 0) {
    return entries
      .slice()
      .sort((left, right) => left.normalizedText.localeCompare(right.normalizedText))
      .slice(0, limit)
      .map((entry) => getItem(entry.id))
      .filter((item): item is T => Boolean(item))
  }

  return entries
    .map((entry) => ({
      entry,
      score: scoreMatch(entry, queryTokens),
    }))
    .filter((item) => item.score > 0)
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score
      }

      return left.entry.normalizedText.localeCompare(right.entry.normalizedText)
    })
    .slice(0, limit)
    .map((item) => getItem(item.entry.id))
    .filter((item): item is T => Boolean(item))
}

const buildTargetMemberIds = (kind: DirectoryGroupKind, targetId: string): string[] => {
  const matchByKind = (user: User): boolean => {
    if (kind === 'group') {
      return user.workflowGroups.some((item) => item.id === targetId)
    }

    if (kind === 'department') {
      return user.workflowDepartments.some((item) => item.id === targetId)
    }

    return user.workflowProjects.some((item) => item.id === targetId)
  }

  return USERS_ARRAY.filter(matchByKind).map((user) => user.id)
}

const buildTargetPreviewMembers = (memberIds: string[], limit = 3): string[] =>
  memberIds
    .slice(0, limit)
    .map((memberId) => USERS_BY_ID[memberId]?.name ?? memberId)

export const loadUsers = async (): Promise<User[]> => {
  const normalizedUsers = await fetchDirectoryUsers()

  replaceRecordCache(normalizedUsers, USERS_BY_ID, USERS_ARRAY)
  buildUserSearchIndex(normalizedUsers)
  hasLoadedUsers = true
  return normalizedUsers
}

export const loadUserGroups = async (): Promise<UserGroup[]> => {
  const rawGroups = await queryItems('user_group', 'id,name,slug,description,is_active')
  const normalizedGroups = rawGroups
    .map((item) => normalizeDirectoryCollectionItem<UserGroup>(item))
    .filter((item): item is UserGroup => item !== null)

  replaceRecordCache(normalizedGroups, USER_GROUPS_BY_ID, USER_GROUPS_ARRAY)
  buildTargetSearchIndex()
  hasLoadedGroups = true
  return normalizedGroups
}

export const loadDepartments = async (): Promise<DepartmentTag[]> => {
  const rawDepartments = await queryItems('department', 'id,name,slug,description,is_active')
  const normalizedDepartments = rawDepartments
    .map((item) => normalizeDirectoryCollectionItem<DepartmentTag>(item))
    .filter((item): item is DepartmentTag => item !== null)

  replaceRecordCache(normalizedDepartments, DEPARTMENTS_BY_ID, DEPARTMENTS_ARRAY)
  buildTargetSearchIndex()
  hasLoadedDepartments = true
  return normalizedDepartments
}

export const loadProjects = async (): Promise<ProjectTag[]> => {
  const rawProjects = await queryItems('project', 'id,name,slug,description,is_active')
  const normalizedProjects = rawProjects
    .map((item) => normalizeDirectoryCollectionItem<ProjectTag>(item))
    .filter((item): item is ProjectTag => item !== null)

  replaceRecordCache(normalizedProjects, PROJECTS_BY_ID, PROJECTS_ARRAY)
  buildTargetSearchIndex()
  hasLoadedProjects = true
  return normalizedProjects
}

export const ensureUsersLoaded = async (): Promise<User[]> => {
  if (hasLoadedUsers) {
    return USERS_ARRAY
  }

  if (!loadUsersPromise) {
    loadUsersPromise = loadUsers().finally(() => {
      loadUsersPromise = null
    })
  }

  return loadUsersPromise
}

export const ensureUserGroupsLoaded = async (): Promise<UserGroup[]> => {
  if (hasLoadedGroups) {
    return USER_GROUPS_ARRAY
  }

  if (!loadGroupsPromise) {
    loadGroupsPromise = loadUserGroups().finally(() => {
      loadGroupsPromise = null
    })
  }

  return loadGroupsPromise
}

export const ensureDepartmentsLoaded = async (): Promise<DepartmentTag[]> => {
  if (hasLoadedDepartments) {
    return DEPARTMENTS_ARRAY
  }

  if (!loadDepartmentsPromise) {
    loadDepartmentsPromise = loadDepartments().finally(() => {
      loadDepartmentsPromise = null
    })
  }

  return loadDepartmentsPromise
}

export const ensureProjectsLoaded = async (): Promise<ProjectTag[]> => {
  if (hasLoadedProjects) {
    return PROJECTS_ARRAY
  }

  if (!loadProjectsPromise) {
    loadProjectsPromise = loadProjects().finally(() => {
      loadProjectsPromise = null
    })
  }

  return loadProjectsPromise
}

export const ensureDirectoryLoaded = async (): Promise<void> => {
  if (hasLoadedUsers && hasLoadedGroups && hasLoadedDepartments && hasLoadedProjects) {
    return
  }

  if (!loadDirectoryPromise) {
    loadDirectoryPromise = Promise.all([
      ensureUsersLoaded(),
      ensureUserGroupsLoaded(),
      ensureDepartmentsLoaded(),
      ensureProjectsLoaded(),
    ]).then(() => undefined).finally(() => {
      loadDirectoryPromise = null
    })
  }

  return loadDirectoryPromise
}

export const reloadDirectory = async (): Promise<void> => {
  await Promise.all([
    loadUsers(),
    loadUserGroups(),
    loadDepartments(),
    loadProjects(),
  ])
}

export const searchDirectoryUsersSync = (query: string, limit = 10): User[] => {
  return searchIndexedEntries(USER_SEARCH_INDEX, (entryId) => USERS_BY_ID[entryId], query, limit)
}

export const searchUsersByEmail = async (query: string, limit = 10): Promise<User[]> => {
  await ensureUsersLoaded()
  return searchDirectoryUsersSync(query, limit)
}

export const getDirectoryAssignmentTarget = (
  type: DirectoryGroupKind,
  id: string
): DirectoryAssignmentTarget | null => {
  const source =
    type === 'group'
      ? USER_GROUPS_BY_ID[id]
      : type === 'department'
        ? DEPARTMENTS_BY_ID[id]
        : PROJECTS_BY_ID[id]

  if (!source) {
    return null
  }

  const memberIds = buildTargetMemberIds(type, id)

  return {
    id: source.id,
    type,
    name: source.name,
    slug: source.slug,
    description: source.description,
    memberIds,
    memberCount: memberIds.length,
    previewMembers: buildTargetPreviewMembers(memberIds),
  }
}

export const searchDirectoryTargetsSync = (
  query: string,
  scope: 'all' | DirectoryGroupKind,
  limit = 12
): DirectoryAssignmentTarget[] => {
  const queryTokens = tokenizeSearchValue(query)
  const scopedEntries = DIRECTORY_TARGET_SEARCH_INDEX.filter((entry) => scope === 'all' || entry.type === scope)

  if (queryTokens.length === 0) {
    return scopedEntries
      .slice()
      .sort((left, right) => left.normalizedText.localeCompare(right.normalizedText))
      .slice(0, limit)
      .map((entry) => getDirectoryAssignmentTarget(entry.type, entry.id))
      .filter((item): item is DirectoryAssignmentTarget => item !== null)
  }

  return scopedEntries
    .map((entry) => ({
      entry,
      score: scoreMatch(entry, queryTokens),
    }))
    .filter((item) => item.score > 0)
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score
      }

      return left.entry.normalizedText.localeCompare(right.entry.normalizedText)
    })
    .slice(0, limit)
    .map((item) => getDirectoryAssignmentTarget(item.entry.type, item.entry.id))
    .filter((item): item is DirectoryAssignmentTarget => item !== null)
}

export const getDefaultUserId = (): string => USERS_ARRAY[0]?.id ?? ''
