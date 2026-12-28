import { assertDirectusOk, DirectusApiClient, isDirectusNotFound } from './directusApiClient.js'

interface DirectusUserResponse {
  data?: {
    id?: string
    status?: string
    avatar?: string | { id?: string }
  }
}

export class DirectusUsersClient {
  constructor(private readonly apiClient: DirectusApiClient) {}

  /** A deleted user counts as inactive; Directus outages are thrown. */
  async isUserActive(userId: string): Promise<boolean> {
    try {
      const payload = await this.apiClient.readJson<DirectusUserResponse>(
        `/users/${encodeURIComponent(userId)}`,
        {
          query: { fields: 'id,status' },
        },
        'Failed to load Directus user status',
      )

      return payload.data?.status === 'active'
    } catch (error) {
      if (isDirectusNotFound(error)) {
        return false
      }

      throw error
    }
  }

  async findUserByEmail(email: string): Promise<{ id: string; status: string } | null> {
    const payload = await this.apiClient.readJson<{ data?: Array<{ id?: string; status?: string }> }>(
      '/users',
      {
        query: { 'filter[email][_eq]': email.trim().toLowerCase(), fields: 'id,status', limit: 1 },
      },
      'Failed to look up Directus user',
    )

    const user = payload.data?.[0]
    return user?.id ? { id: user.id, status: user.status ?? '' } : null
  }

  async getUserAvatarFileId(userId: string): Promise<string> {
    const payload = await this.apiClient.readJson<DirectusUserResponse>(
      `/users/${encodeURIComponent(userId)}`,
      {
        query: { fields: 'id,avatar' },
      },
      'Failed to load Directus user avatar',
    )

    const avatarValue = payload.data?.avatar
    if (typeof avatarValue === 'string') {
      return avatarValue.trim()
    }

    if (avatarValue && typeof avatarValue === 'object') {
      return avatarValue.id?.trim() ?? ''
    }

    return ''
  }

  async patchUserAvatar(userId: string, fileId: string): Promise<void> {
    const response = await this.apiClient.request(`/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ avatar: fileId }),
    })

    await assertDirectusOk(response, 'Failed to update Directus user avatar')
  }
}
