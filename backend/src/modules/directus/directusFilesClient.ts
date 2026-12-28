import { assertDirectusOk, DirectusApiClient } from './directusApiClient.js'

interface DirectusFolderListResponse {
  data?: Array<{ id?: string }>
}

interface DirectusCreateFolderResponse {
  data?: { id?: string }
}

interface DirectusUploadFileResponse {
  data?: {
    id?: string
    filename_download?: string
  }
}

export class DirectusFilesClient {
  private readonly folderCache = new Map<string, { folderId: string; expiresAt: number }>()

  constructor(
    private readonly apiClient: DirectusApiClient,
    private readonly folderCacheTtlMs = 10 * 60 * 1000,
  ) {}

  async ensureFolderId(folderName: string, parentFolderId?: string): Promise<string> {
    const normalizedName = folderName.trim()
    const normalizedParent = parentFolderId?.trim() ?? ''
    if (!normalizedName) {
      throw new Error('Directus folder name is required.')
    }

    const cacheKey = normalizedParent
      ? `${normalizedParent}/${normalizedName.toLowerCase()}`
      : normalizedName.toLowerCase()
    const cached = this.folderCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now() && cached.folderId) {
      return cached.folderId
    }

    const listQuery: Record<string, string | number> = {
      'filter[name][_eq]': normalizedName,
      fields: 'id,name',
      limit: 1,
    }
    if (normalizedParent) {
      listQuery['filter[parent][_eq]'] = normalizedParent
    }

    const listPayload = await this.apiClient.readJson<DirectusFolderListResponse>(
      '/folders',
      {
        query: listQuery,
      },
      'Failed to load Directus folders',
    )

    const existingFolderId = listPayload.data?.[0]?.id?.trim() ?? ''
    if (existingFolderId) {
      this.folderCache.set(cacheKey, { folderId: existingFolderId, expiresAt: Date.now() + this.folderCacheTtlMs })
      return existingFolderId
    }

    const createPayload = await this.apiClient.readJson<DirectusCreateFolderResponse>(
      '/folders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          normalizedParent ? { name: normalizedName, parent: normalizedParent } : { name: normalizedName },
        ),
      },
      'Failed to create Directus folder',
    )

    const createdFolderId = createPayload.data?.id?.trim() ?? ''
    if (!createdFolderId) {
      throw new Error('Directus folder create did not return an id.')
    }

    this.folderCache.set(cacheKey, { folderId: createdFolderId, expiresAt: Date.now() + this.folderCacheTtlMs })
    return createdFolderId
  }

  async uploadFile(folderId: string, file: File): Promise<{ fileId: string; filenameDownload: string }> {
    const originalFilename = file.name.trim() || 'profile-picture'
    const fileTitle = originalFilename.includes('.')
      ? originalFilename.slice(0, originalFilename.lastIndexOf('.')) || originalFilename
      : originalFilename

    const formData = new FormData()
    formData.set('folder', folderId)
    formData.set('filename_download', originalFilename)
    formData.set('title', fileTitle)
    formData.set('file', file, originalFilename)

    const payload = await this.apiClient.readJson<DirectusUploadFileResponse>(
      '/files',
      {
        method: 'POST',
        body: formData,
      },
      'Failed to upload avatar file',
    )

    const fileId = payload.data?.id?.trim() ?? ''
    if (!fileId) {
      throw new Error('Directus file upload did not return an id.')
    }

    return {
      fileId,
      filenameDownload: payload.data?.filename_download?.trim() || originalFilename,
    }
  }

  async deleteFile(fileId: string): Promise<void> {
    const response = await this.apiClient.request(`/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
    })

    await assertDirectusOk(response, 'Failed to delete previous avatar file')
  }

  async updateFileMetadata(fileId: string, payload: Record<string, unknown>): Promise<void> {
    const response = await this.apiClient.request(`/files/${encodeURIComponent(fileId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })

    await assertDirectusOk(response, 'Failed to update file metadata')
  }
}
