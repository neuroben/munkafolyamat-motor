import { AppError } from '../../shared/errors.js'
import type { DirectusApiClient } from '../directus/directusApiClient.js'
import type { DirectusFilesClient } from '../directus/directusFilesClient.js'
import type { WorkflowInstanceService } from './workflowInstanceService.js'
import {
  buildWorkflowFileAssetUrl,
  getTopLevelWorkflowFieldKey,
  getWorkflowFilesFieldConfig,
  getValueAtWorkflowFieldPath,
  isMimeTypeAllowed,
  listWorkflowFileFieldPaths,
  normalizeWorkflowFileEntries,
  readRelationId,
  readWorkflowFileMetadata,
  setValueAtWorkflowFieldPath,
  type WorkflowFileEntry,
} from './workflowFileFields.js'
import type { TemplateDraftPayload } from './types.js'

interface DirectusFileMetadataPayload {
  data?: {
    id?: string
    filename_download?: string
    type?: string
    filesize?: number
    created_on?: string
    uploaded_by?: string | { id?: string }
    metadata?: {
      workflow?: {
        instanceId?: string
        fieldPath?: string
        uploadedBy?: string
      }
    } | null
  }
}

export class WorkflowFileService {
  constructor(
    private readonly workflowInstanceService: WorkflowInstanceService,
    private readonly filesClient: DirectusFilesClient,
    private readonly directusApiClient: DirectusApiClient,
    private readonly folderName: string,
    private readonly stagingTtlSeconds = 60 * 60 * 24,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  async uploadFilesToField(
    instanceId: string,
    userId: string,
    fieldPath: string,
    files: File[],
  ): Promise<{ files: WorkflowFileEntry[] }> {
    if (files.length === 0) {
      throw new AppError(400, 'MISSING_FILE', 'At least one file must be uploaded.')
    }

    const view = await this.workflowInstanceService.getAccessibleInstanceView(instanceId, userId, { recordSeen: false })
    const topLevelFieldKey = getTopLevelWorkflowFieldKey(fieldPath)
    if (!view.accessContext.writableFieldKeys.includes(topLevelFieldKey)) {
      throw new AppError(403, 'WORKFLOW_PERMISSION_DENIED', 'You do not have permission to upload files to this field.')
    }

    const fieldConfig = getWorkflowFilesFieldConfig(view.draftPayload, fieldPath)
    if (!fieldConfig) {
      throw new AppError(400, 'WORKFLOW_FILE_FIELD_INVALID', 'The selected field is not a workflow file upload field.')
    }

    const folderId = await this.ensureInstanceFolderId(instanceId)
    const uploadedFileIds: string[] = []

    try {
      // Validate every file up front, without network calls,
      // so one invalid file does not leave a half-finished upload behind.
      for (const file of files) {
        if (file.size <= 0) {
          throw new AppError(400, 'EMPTY_FILE', 'Uploaded file is empty.')
        }

        if (fieldConfig.maxFileSize > 0 && file.size > fieldConfig.maxFileSize * 1024 * 1024) {
          throw new AppError(400, 'FILE_TOO_LARGE', `File exceeds the maximum allowed size of ${fieldConfig.maxFileSize} MB for field "${fieldPath}".`)
        }

        if (!isMimeTypeAllowed(file.type, fieldConfig.allowedMimeTypes)) {
          throw new AppError(400, 'UNSUPPORTED_FILE', `The uploaded file type is not allowed for field "${fieldPath}".`)
        }
      }

      // Uploads run in parallel, and so do the metadata updates.
      const uploaded = await Promise.all(
        files.map((file) => this.filesClient.uploadFile(folderId, file)),
      )
      uploaded.forEach((item) => uploadedFileIds.push(item.fileId))
      const stagedExpiresAt = new Date(Date.now() + this.stagingTtlSeconds * 1000).toISOString()
      await Promise.all(
        uploaded.map((item) =>
          this.filesClient.updateFileMetadata(item.fileId, {
            metadata: {
              workflow: {
                instanceId,
                fieldPath,
                uploadedBy: userId,
                status: 'staged',
                expiresAt: stagedExpiresAt,
              },
            },
          }),
        ),
      )

      return {
        files: await Promise.all(
          uploadedFileIds.map((fileId) => this.readWorkflowFileEntry(instanceId, fieldPath, fileId, true)),
        ),
      }
    } catch (error) {
      await Promise.all(
        uploadedFileIds.map(async (fileId) => {
          try {
            await this.filesClient.deleteFile(fileId)
          } catch (cleanupError) {
            this.logger.warn(
              `[workflow-files] Failed to rollback file upload ${fileId}: ${
                cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
              }`,
            )
          }
        }),
      )

      throw error
    }
  }

  async discardStagedFile(
    instanceId: string,
    userId: string,
    fieldPath: string,
    fileId: string,
  ): Promise<void> {
    const view = await this.workflowInstanceService.getAccessibleInstanceView(instanceId, userId, { recordSeen: false })
    const topLevelFieldKey = getTopLevelWorkflowFieldKey(fieldPath)
    if (!view.accessContext.writableFieldKeys.includes(topLevelFieldKey)) {
      throw new AppError(403, 'WORKFLOW_PERMISSION_DENIED', 'You do not have permission to delete files from this field.')
    }

    const fieldConfig = getWorkflowFilesFieldConfig(view.draftPayload, fieldPath)
    if (!fieldConfig) {
      throw new AppError(400, 'WORKFLOW_FILE_FIELD_INVALID', 'The selected field is not a workflow file upload field.')
    }

    const metadata = await this.readFileMetadata(fileId)
    const workflowMetadata = readWorkflowFileMetadata(metadata.metadata)
    if (
      workflowMetadata.instanceId !== instanceId
      || workflowMetadata.fieldPath !== fieldPath
      || workflowMetadata.uploadedBy !== userId
      || workflowMetadata.status !== 'staged'
    ) {
      throw new AppError(403, 'WORKFLOW_FILE_ACCESS_DENIED', 'The requested file does not belong to this workflow field.')
    }

    await this.filesClient.deleteFile(fileId)
  }

  async authorizeFileDownload(
    instanceId: string,
    userId: string,
    fieldPath: string,
    fileId: string,
    inline = false,
  ): Promise<{ upstreamPath: string }> {
    const view = await this.workflowInstanceService.getAccessibleInstanceView(instanceId, userId, { recordSeen: false })
    const topLevelFieldKey = getTopLevelWorkflowFieldKey(fieldPath)
    const fieldPermission = view.accessContext.permissionMap[topLevelFieldKey]
    if (fieldPermission !== 'read' && fieldPermission !== 'write') {
      throw new AppError(403, 'WORKFLOW_PERMISSION_DENIED', 'You do not have permission to access files from this field.')
    }

    const metadata = await this.readFileMetadata(fileId)
    const workflowMetadata = readWorkflowFileMetadata(metadata.metadata)
    if (workflowMetadata.instanceId !== instanceId || workflowMetadata.fieldPath !== fieldPath) {
      throw new AppError(403, 'WORKFLOW_FILE_ACCESS_DENIED', 'The requested file does not belong to this workflow field.')
    }
    const currentEntries = normalizeWorkflowFileEntries(getValueAtWorkflowFieldPath(view.formData, fieldPath))
    const isPersisted = currentEntries.some((entry) => entry.fileId === fileId)
    const isOwnedStaged = workflowMetadata.status === 'staged' && workflowMetadata.uploadedBy === userId
    if (!isPersisted && !isOwnedStaged) {
      throw new AppError(404, 'WORKFLOW_FILE_NOT_FOUND', 'The requested file does not belong to the selected form field.')
    }

    const slug = metadata.filename_download
      ? `/${encodeURIComponent(metadata.filename_download)}`
      : ''

    return {
      upstreamPath: `/assets/${encodeURIComponent(fileId)}${slug}${inline ? '' : '?download'}`,
    }
  }

  async deleteFilesForInstance(
    instanceId: string,
    draftPayload: TemplateDraftPayload,
    formData: Record<string, unknown>,
  ): Promise<void> {
    const fieldPaths = listWorkflowFileFieldPaths(draftPayload, formData)
    const fileIds = fieldPaths.flatMap((fieldPath) => {
      const entries = normalizeWorkflowFileEntries(getValueAtWorkflowFieldPath(formData, fieldPath))
      return entries.map((entry) => entry.fileId).filter(Boolean)
    })

    if (fileIds.length === 0) {
      return
    }

    const results = await Promise.allSettled(fileIds.map((fileId) => this.filesClient.deleteFile(fileId)))
    const failures = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (failures.length > 0) {
      this.logger.warn(
        `[workflow-files] Failed to delete ${failures.length}/${fileIds.length} files for instance ${instanceId}`,
      )
    }
  }

  async cleanupExpiredStagedFiles(): Promise<number> {
    const parentFolderId = await this.filesClient.ensureFolderId(this.folderName)
    const folderIds = await this.listWorkflowFolderIds(parentFolderId)
    const files = await this.listWorkflowFiles(folderIds)
    await this.moveLegacyFlatFiles(files, parentFolderId)
    const now = Date.now()
    const expiredIds = files.flatMap((file) => {
      const workflow = readWorkflowFileMetadata(file.metadata)
      const expiresAt = Date.parse(workflow.expiresAt)
      return file.id && workflow.status === 'staged' && Number.isFinite(expiresAt) && expiresAt <= now
        ? [file.id]
        : []
    })
    const results = await Promise.allSettled(expiredIds.map((fileId) => this.filesClient.deleteFile(fileId)))
    return results.filter((result) => result.status === 'fulfilled').length
  }

  /**
   * Every workflow file lives in a per-instance subfolder named after the
   * form instance id (single shared parent keeps the file manager tidy).
   */
  private async ensureInstanceFolderId(instanceId: string): Promise<string> {
    const parentFolderId = await this.filesClient.ensureFolderId(this.folderName)
    return this.filesClient.ensureFolderId(instanceId, parentFolderId)
  }

  private async listWorkflowFolderIds(parentFolderId: string): Promise<string[]> {
    const payload = await this.directusApiClient.readJson<{ data?: Array<{ id?: unknown }> }>(
      '/folders',
      {
        query: {
          'filter[parent][_eq]': parentFolderId,
          fields: 'id',
          limit: -1,
        },
      },
      'Failed to load workflow folders',
    )
    const childIds = (payload.data ?? [])
      .map((folder) => (typeof folder.id === 'string' ? folder.id.trim() : ''))
      .filter(Boolean)
    return [parentFolderId, ...childIds]
  }

  private async listWorkflowFiles(folderIds: string[]): Promise<Array<{ id: string; folder: string; metadata: unknown }>> {
    if (folderIds.length === 0) {
      return []
    }

    // Paged scan instead of a single limit:-1 query so large attachment
    // folders cannot exhaust memory in one response.
    const files: Array<{ id: string; folder: string; metadata: unknown }> = []
    const pageSize = 200
    let offset = 0

    for (;;) {
      const payload = await this.directusApiClient.readJson<{ data?: Array<{ id?: unknown; folder?: unknown; metadata?: unknown }> }>(
        '/files',
        {
          query: {
            'filter[folder][_in]': folderIds,
            fields: 'id,folder,metadata',
            limit: pageSize,
            offset,
          },
        },
        'Failed to load staged workflow files',
      )
      const page = payload.data ?? []
      for (const file of page) {
        const id = typeof file.id === 'string' ? file.id.trim() : ''
        if (!id) {
          continue
        }

        files.push({ id, folder: readRelationId(file.folder), metadata: file.metadata })
      }

      if (page.length < pageSize) {
        break
      }

      offset += pageSize
    }

    return files
  }

  /**
   * One-time structural migration, executed best-effort on every cleanup
   * pass: files uploaded before per-instance folders existed sit directly in
   * the shared parent. Anything carrying a workflow instance id is moved
   * into its instance subfolder; foreign files are left untouched.
   */
  private async moveLegacyFlatFiles(
    files: Array<{ id: string; folder: string; metadata: unknown }>,
    parentFolderId: string,
  ): Promise<void> {
    const byInstanceId = new Map<string, string[]>()
    for (const file of files) {
      if (file.folder !== parentFolderId) {
        continue
      }

      const instanceId = readWorkflowFileMetadata(file.metadata).instanceId
      if (!instanceId) {
        continue
      }

      const group = byInstanceId.get(instanceId) ?? []
      group.push(file.id)
      byInstanceId.set(instanceId, group)
    }

    if (byInstanceId.size === 0) {
      return
    }

    const results = await Promise.allSettled(
      Array.from(byInstanceId.entries()).map(async ([instanceId, fileIds]) => {
        const subfolderId = await this.ensureInstanceFolderId(instanceId)
        await Promise.all(
          fileIds.map((fileId) => this.filesClient.updateFileMetadata(fileId, { folder: subfolderId })),
        )
      }),
    )
    const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected')
    if (failures.length > 0) {
      this.logger.warn(
        `[workflow-files] Failed to move ${failures.length}/${byInstanceId.size} legacy file groups into instance folders.`,
      )
    }
  }

  async readWorkflowFileEntry(instanceId: string, fieldPath: string, fileId: string, staged = false): Promise<WorkflowFileEntry> {
    const metadata = await this.readFileMetadata(fileId)

    return {
      fileId,
      filenameDownload: metadata.filename_download?.trim() || 'file',
      assetUrl: buildWorkflowFileAssetUrl(
        instanceId,
        fieldPath,
        fileId,
        metadata.filename_download?.trim() || 'file',
        metadata.created_on?.trim() || fileId,
      ),
      mimeType: metadata.type?.trim() || '',
      size: Number.isFinite(Number(metadata.filesize)) ? Number(metadata.filesize) : 0,
      uploadedAt: typeof metadata.created_on === 'string' ? metadata.created_on : '',
      uploadedBy: readWorkflowFileMetadata(metadata.metadata).uploadedBy || readRelationId(metadata.uploaded_by),
      staged,
    }
  }

  private async readFileMetadata(fileId: string): Promise<NonNullable<DirectusFileMetadataPayload['data']>> {
    const payload = await this.directusApiClient.readJson<DirectusFileMetadataPayload>(
      `/files/${encodeURIComponent(fileId)}`,
      {
        query: {
          fields: [
            'id',
            'filename_download',
            'type',
            'filesize',
            'created_on',
            'uploaded_by',
            'metadata',
          ].join(','),
        },
      },
      'Failed to load workflow file metadata',
    )

    if (!payload.data?.id) {
      throw new AppError(404, 'WORKFLOW_FILE_NOT_FOUND', 'The requested workflow file was not found.')
    }

    return payload.data
  }
}
