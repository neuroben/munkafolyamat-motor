import { describe, expect, it, vi } from 'vitest'
import { AvatarService } from '../modules/admin-users/avatarService.js'
import type { DirectusFilesClient } from '../modules/directus/directusFilesClient.js'
import type { DirectusUsersClient } from '../modules/directus/directusUsersClient.js'

describe('AvatarService', () => {
  it('rejects empty files', async () => {
    const service = new AvatarService(
      {
        getUserAvatarFileId: vi.fn(),
        patchUserAvatar: vi.fn(),
      } as unknown as DirectusUsersClient,
      {
        ensureFolderId: vi.fn(),
        uploadFile: vi.fn(),
        deleteFile: vi.fn(),
      } as unknown as DirectusFilesClient,
      'profilepictures',
    )

    await expect(service.uploadUserAvatar('user-1', new File([], 'avatar.png', { type: 'image/png' }))).rejects.toMatchObject({
      statusCode: 400,
      code: 'EMPTY_FILE',
    })
  })

  it('uploads avatar and cleans up previous file on success', async () => {
    const usersClient = {
      getUserAvatarFileId: vi.fn(async () => 'old-file'),
      patchUserAvatar: vi.fn(async () => {}),
    } as unknown as DirectusUsersClient
    const filesClient = {
      ensureFolderId: vi.fn(async () => 'folder-1'),
      uploadFile: vi.fn(async () => ({
        fileId: 'new-file',
        filenameDownload: 'avatar.png',
      })),
      deleteFile: vi.fn(async () => {}),
    } as unknown as DirectusFilesClient

    const service = new AvatarService(usersClient, filesClient, 'profilepictures')
    const file = new File([new Uint8Array([1, 2, 3])], 'avatar.png', { type: 'image/png' })

    await expect(service.uploadUserAvatar('user-1', file)).resolves.toEqual({
      fileId: 'new-file',
      filenameDownload: 'avatar.png',
      assetUrl: '/api/users/user-1/avatar?v=new-file',
    })

    expect(filesClient.deleteFile).toHaveBeenCalledWith('old-file')
  })

  it('rolls back uploaded file when avatar patch fails', async () => {
    const usersClient = {
      getUserAvatarFileId: vi.fn(async () => ''),
      patchUserAvatar: vi.fn(async () => {
        throw new Error('patch failed')
      }),
    } as unknown as DirectusUsersClient
    const filesClient = {
      ensureFolderId: vi.fn(async () => 'folder-1'),
      uploadFile: vi.fn(async () => ({
        fileId: 'new-file',
        filenameDownload: 'avatar.png',
      })),
      deleteFile: vi.fn(async () => {}),
    } as unknown as DirectusFilesClient

    const service = new AvatarService(usersClient, filesClient, 'profilepictures')
    const file = new File([new Uint8Array([1, 2, 3])], 'avatar.png', { type: 'image/png' })

    await expect(service.uploadUserAvatar('user-1', file)).rejects.toThrow('patch failed')
    expect(filesClient.deleteFile).toHaveBeenCalledWith('new-file')
  })
})
