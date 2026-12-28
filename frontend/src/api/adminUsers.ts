import {
  AdminActivityRowsPage,
  AdminBulkTagAssignmentPayload,
  AdminTagEntity,
  AdminTagEntityPayload,
  AdminTagType,
  AdminUserListQuery,
  AdminUserProfilePayload,
  AdminUserRecord,
  AppRole,
  PaginatedAdminUsers,
} from '../types'
import { throwApiError } from '../utils/apiError'
import { gatewayData, gatewayFetch, jsonHeaders } from './httpClient'

interface UploadAdminUserAvatarResponse {
  fileId: string
  filenameDownload: string
  assetUrl: string
}

const readJsonData = async <T>(response: Response, fallbackMessage: string): Promise<T> => {
  if (!response.ok) {
    await throwApiError(response, fallbackMessage)
  }

  const payload = (await response.json()) as { data?: T }
  return payload.data as T
}

const readQueryIds = (values: string[] | undefined): string[] =>
  Array.from(new Set((values ?? []).map((item) => item.trim()).filter(Boolean)))

const adminPath = (path: string): string => `/admin${path.startsWith('/') ? path : `/${path}`}`

export const getAdminTagTypes = async (): Promise<AdminTagType[]> => {
  const response = await gatewayFetch(adminPath('/tag-types'), { method: 'GET' })
  return readJsonData<AdminTagType[]>(response, 'Failed to load admin tag types')
}

export const getAdminUsersPage = async (query: AdminUserListQuery = {}): Promise<PaginatedAdminUsers> => {
  const params = new URLSearchParams()

  if (query.search?.trim()) {
    params.set('search', query.search.trim())
  }

  if (query.status && query.status !== 'all') {
    params.set('status', query.status)
  }

  const departmentIds = readQueryIds(query.departmentIds)
  if (departmentIds.length > 0) {
    params.set('department', departmentIds.join(','))
  }

  const projectIds = readQueryIds(query.projectIds)
  if (projectIds.length > 0) {
    params.set('project', projectIds.join(','))
  }

  if (query.page && query.page > 1) {
    params.set('page', String(query.page))
  }

  if (query.perPage) {
    params.set('perPage', query.perPage === 'all' ? 'all' : String(query.perPage))
  }

  if (query.sortBy?.trim()) {
    params.set('sortBy', query.sortBy.trim())
  }

  if (query.sortDir?.trim()) {
    params.set('sortDir', query.sortDir.trim())
  }

  const suffix = params.size > 0 ? `?${params.toString()}` : ''
  return gatewayData<PaginatedAdminUsers>(adminPath(`/users${suffix}`), 'Failed to load admin users', {
    method: 'GET',
  })
}

export const getAdminUser = async (userId: string): Promise<AdminUserRecord> =>
  gatewayData<AdminUserRecord>(adminPath(`/users/${encodeURIComponent(userId)}`), 'Failed to load admin user', {
    method: 'GET',
  })

export const updateAdminUserProfile = async (userId: string, payload: AdminUserProfilePayload): Promise<void> => {
  const response = await gatewayFetch(adminPath(`/users/${encodeURIComponent(userId)}/profile`), {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    await throwApiError(response, 'Failed to save admin user profile')
  }
}

export const setAdminUserRole = async (userId: string, role: AppRole): Promise<void> => {
  const response = await gatewayFetch(adminPath(`/users/${encodeURIComponent(userId)}/role`), {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ role }),
  })

  if (!response.ok) {
    await throwApiError(response, 'Failed to update admin user role')
  }
}

export const setAdminUserStatus = async (userId: string, status: string): Promise<void> => {
  const response = await gatewayFetch(adminPath(`/users/${encodeURIComponent(userId)}/status`), {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ status }),
  })

  if (!response.ok) {
    await throwApiError(response, 'Failed to update admin user status')
  }
}

export const toggleAdminUserStatus = async (userId: string): Promise<void> => {
  const response = await gatewayFetch(adminPath(`/users/${encodeURIComponent(userId)}/status-toggle`), {
    method: 'PATCH',
  })

  if (!response.ok) {
    await throwApiError(response, 'Failed to toggle admin user status')
  }
}

export const archiveAdminUser = async (userId: string): Promise<void> => {
  const response = await gatewayFetch(adminPath(`/users/${encodeURIComponent(userId)}/archive`), {
    method: 'PATCH',
  })

  if (!response.ok) {
    await throwApiError(response, 'Failed to archive admin user')
  }
}

export const archiveAdminUsers = async (userIds: string[]): Promise<void> => {
  const response = await gatewayFetch(adminPath('/users/bulk/archive'), {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ userIds }),
  })

  if (!response.ok) {
    await throwApiError(response, 'Failed to archive selected users')
  }
}

export const toggleAdminUsersStatus = async (userIds: string[]): Promise<void> => {
  const response = await gatewayFetch(adminPath('/users/bulk/status-toggle'), {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ userIds }),
  })

  if (!response.ok) {
    await throwApiError(response, 'Failed to toggle selected users')
  }
}

export const uploadAdminUserAvatar = async (
  userId: string,
  file: File,
): Promise<UploadAdminUserAvatarResponse> => {
  const formData = new FormData()
  formData.set('file', file)

  const response = await gatewayFetch(adminPath(`/users/${encodeURIComponent(userId)}/avatar`), {
    method: 'POST',
    body: formData,
  })

  if (!response.ok) {
    await throwApiError(response, 'Failed to upload admin user avatar')
  }

  return (await response.json()) as UploadAdminUserAvatarResponse
}

export const deleteAdminUserAvatar = async (userId: string): Promise<void> => {
  const response = await gatewayFetch(adminPath(`/users/${encodeURIComponent(userId)}/avatar`), {
    method: 'DELETE',
  })

  if (!response.ok) {
    await throwApiError(response, 'Failed to delete admin user avatar')
  }
}

export const setAdminUserTags = async (userId: string, tagTypeKey: string, targetIds: string[]): Promise<void> => {
  const response = await gatewayFetch(
    adminPath(`/users/${encodeURIComponent(userId)}/tags/${encodeURIComponent(tagTypeKey)}`),
    {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({ targetIds }),
    },
  )

  if (!response.ok) {
    await throwApiError(response, 'Failed to update admin user tags')
  }
}

export const bulkAssignAdminTags = async (payload: AdminBulkTagAssignmentPayload): Promise<void> => {
  const response = await gatewayFetch(adminPath('/users/bulk/tag-assign'), {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    await throwApiError(response, 'Failed to assign tags to selected users')
  }
}

export const getAdminTagEntities = async (tagTypeKey: string): Promise<AdminTagEntity[]> => {
  const response = await gatewayFetch(adminPath(`/tags/${encodeURIComponent(tagTypeKey)}`), {
    method: 'GET',
  })
  return readJsonData<AdminTagEntity[]>(response, 'Failed to load admin tags')
}

export const createAdminTagEntity = async (
  tagTypeKey: string,
  payload: AdminTagEntityPayload,
): Promise<AdminTagEntity> =>
  gatewayData<AdminTagEntity>(adminPath(`/tags/${encodeURIComponent(tagTypeKey)}`), 'Failed to create admin tag', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(payload),
  })

export const updateAdminTagEntity = async (
  tagTypeKey: string,
  tagId: string,
  payload: AdminTagEntityPayload,
): Promise<AdminTagEntity> =>
  gatewayData<AdminTagEntity>(
    adminPath(`/tags/${encodeURIComponent(tagTypeKey)}/${encodeURIComponent(tagId)}`),
    'Failed to update admin tag',
    {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify(payload),
    },
  )

export const deleteAdminTagEntity = async (tagTypeKey: string, tagId: string): Promise<void> => {
  const response = await gatewayFetch(
    adminPath(`/tags/${encodeURIComponent(tagTypeKey)}/${encodeURIComponent(tagId)}`),
    {
      method: 'DELETE',
    },
  )

  if (!response.ok) {
    await throwApiError(response, 'Failed to archive admin tag')
  }
}

export const getAdminUserActivity = async (
  userId: string,
  options: {
    includeRelatedInstances?: boolean
    page?: number
    perPage?: number
  } = {},
): Promise<AdminActivityRowsPage> => {
  const params = new URLSearchParams()

  if (options.includeRelatedInstances) {
    params.set('includeRelated', '1')
  }

  if (options.page && options.page > 1) {
    params.set('page', String(options.page))
  }

  if (options.perPage && options.perPage > 0) {
    params.set('perPage', String(options.perPage))
  }

  const suffix = params.size > 0 ? `?${params.toString()}` : ''
  return gatewayData<AdminActivityRowsPage>(
    adminPath(`/users/${encodeURIComponent(userId)}/activity${suffix}`),
    'Failed to load admin activity',
    { method: 'GET' },
  )
}
