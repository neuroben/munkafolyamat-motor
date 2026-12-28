import { AppError } from '../../shared/errors.js'
import type { DirectusFilesClient } from '../directus/directusFilesClient.js'
import type { DirectusUsersClient } from '../directus/directusUsersClient.js'

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const ALLOWED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp'])

// The file id only busts the browser cache when the picture changes. The
// server always resolves the file from the user record, never from this value.
export const buildUserAvatarUrl = (userId: string, fileId: string): string =>
  `/api/users/${encodeURIComponent(userId)}/avatar?v=${encodeURIComponent(fileId)}`

const isAllowedImageFile = (file: File): boolean => {
  const fileType = file.type.trim().toLowerCase()
  if (ALLOWED_IMAGE_TYPES.has(fileType)) {
    return true
  }

  const lastDotIndex = file.name.lastIndexOf('.')
  if (lastDotIndex < 0 || lastDotIndex === file.name.length - 1) {
    return false
  }

  return ALLOWED_IMAGE_EXTENSIONS.has(file.name.slice(lastDotIndex + 1).toLowerCase())
}

export interface AvatarUploadResult {
  fileId: string
  filenameDownload: string
  assetUrl: string
}

export class AvatarService {
  constructor(
    private readonly usersClient: DirectusUsersClient,
    private readonly filesClient: DirectusFilesClient,
    private readonly folderName: string,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  async uploadUserAvatar(userId: string, file: File): Promise<AvatarUploadResult> {
    if (file.size <= 0) {
      throw new AppError(400, 'EMPTY_FILE', 'Uploaded file is empty.')
    }

    if (!isAllowedImageFile(file)) {
      throw new AppError(400, 'UNSUPPORTED_FILE', 'Only JPG, PNG, and WebP profile pictures are allowed.')
    }

    const previousAvatarFileId = await this.usersClient.getUserAvatarFileId(userId)
    const folderId = await this.filesClient.ensureFolderId(this.folderName)
    let uploadedFileId = ''

    try {
      const uploadedFile = await this.filesClient.uploadFile(folderId, file)
      uploadedFileId = uploadedFile.fileId

      await this.usersClient.patchUserAvatar(userId, uploadedFile.fileId)

      if (previousAvatarFileId && previousAvatarFileId !== uploadedFile.fileId) {
        try {
          await this.filesClient.deleteFile(previousAvatarFileId)
        } catch (cleanupError) {
          this.logger.warn(
            `[proxy] Failed to delete previous avatar file ${previousAvatarFileId}: ${
              cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
            }`,
          )
        }
      }

      return {
        fileId: uploadedFile.fileId,
        filenameDownload: uploadedFile.filenameDownload,
        assetUrl: buildUserAvatarUrl(userId, uploadedFile.fileId),
      }
    } catch (error) {
      if (uploadedFileId) {
        try {
          await this.filesClient.deleteFile(uploadedFileId)
        } catch (cleanupError) {
          this.logger.warn(
            `[proxy] Failed to rollback avatar upload ${uploadedFileId}: ${
              cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
            }`,
          )
        }
      }

      throw error
    }
  }
}
