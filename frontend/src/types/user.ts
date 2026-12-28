export type DirectoryAssignmentType = 'user' | 'group' | 'department' | 'project'

export type DirectoryGroupKind = 'group' | 'department' | 'project'

export interface DirectoryTagRef {
  id: string
  name: string
  slug: string
  description?: string
  kind: DirectoryGroupKind
}

export interface User {
  id: string
  firstName: string
  lastName: string
  name: string
  email: string
  title: string
  role: string
  isActive: boolean
  department: string
  legacyDepartment?: string
  avatarFileId?: string
  avatarFilenameDownload?: string
  avatarUrl?: string
  workflowGroups: DirectoryTagRef[]
  workflowDepartments: DirectoryTagRef[]
  workflowProjects: DirectoryTagRef[]
}

export interface UserGroup {
  id: string
  name: string
  slug: string
  description: string
  isActive: boolean
}

export interface DepartmentTag {
  id: string
  name: string
  slug: string
  description: string
  isActive: boolean
}

export interface ProjectTag {
  id: string
  name: string
  slug: string
  description: string
  isActive: boolean
}

export interface DirectoryAssignmentTarget {
  id: string
  type: Exclude<DirectoryAssignmentType, 'user'>
  name: string
  slug: string
  description: string
  memberIds: string[]
  memberCount: number
  previewMembers: string[]
}

export interface RoleAssignmentSelection {
  type: DirectoryAssignmentType
  sourceId: string
  sourceLabel: string
  sourceKind?: DirectoryGroupKind
  actorIds: string[]
}

export interface AssignmentPreset {
  id: number
  ownerUserId: string
  templateId: string
  name: string
  isPublic: boolean
  assignments: Record<string, RoleAssignmentSelection>
  dateCreated: string
  dateUpdated: string
}

export type Capability = 'templates:edit' | 'users:manage' | 'settings:manage' | 'sso:manage' | 'login-audit:manage'

export interface UserContextType {
  currentUser: User | null
  currentUserId: string | null
  capabilities: Capability[]
  refreshDirectory: () => Promise<void>
  isLoading: boolean
}
