import { describe, expect, it, vi } from 'vitest'
import type { DirectusApiClient } from '../modules/directus/directusApiClient.js'
import type { DirectusFilesClient } from '../modules/directus/directusFilesClient.js'
import { AppError } from '../shared/errors.js'
import { WorkflowFileService } from '../modules/workflow/workflowFileService.js'
import type { TemplateDraftPayload, WorkflowAccessContext } from '../modules/workflow/types.js'
import type { WorkflowInstanceService } from '../modules/workflow/workflowInstanceService.js'

const createDraftPayload = (): TemplateDraftPayload => ({
  roles: [],
  states: [],
  schema_json: {
    type: 'object',
    properties: {
      'diak-lista': {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            'diak-cv': {
              type: 'array',
              items: {
                type: 'object',
              },
            },
          },
        },
      },
    },
  },
  ui_schema_json: {
    'diak-lista': {
      items: {
        'diak-cv': {
          'ui:field': 'workflow-files',
          'ui:options': {
            allowedMimeTypes: ['application/pdf'],
          },
        },
      },
    },
  },
  field_rules: [],
  role_transition_settings: [],
})

const createAccessContext = (): WorkflowAccessContext => ({
  currentStepIndex: 0,
  assignedRoles: ['beado'],
  effectiveRoles: ['beado'],
  activeRoleName: 'beado',
  activeRoleNames: ['beado'],
  stateOwnerRoleNames: ['beado'],
  completionPolicy: { mode: 'all-of' },
  approvedRoleNames: [],
  pendingRoleNames: ['beado'],
  permissionMap: {
    'diak-lista': 'write',
  },
  writableFieldKeys: ['diak-lista'],
  visibleFieldKeys: ['diak-lista'],
  canOpenForm: true,
  noAccessReason: null,
  isCreator: true,
  isAssignedToCurrentStep: true,
  canSaveDraft: true,
  canStart: true,
  canTransition: false,
})

const createMocks = () => {
  const getAccessibleInstanceView = vi.fn(async () => ({
    instance: { id: 'instance-1' },
    template: { id: 'template-1', title: 'Test', description: '' },
    rawSchemaVersion: { id: 'version-1', versionNumber: 1 },
    draftPayload: createDraftPayload(),
    formData: {
      'diak-lista': [
        {
          'diak-cv': [],
        },
      ],
    },
    accessContext: createAccessContext(),
    schemaForRender: {},
    uiSchemaForRender: {},
  }))

  const saveDraft = vi.fn(async (_instanceId: string, _userId: string, formData: Record<string, unknown>) => ({
    formData,
  }))

  const workflowInstanceService = {
    getAccessibleInstanceView,
    saveDraft,
  } as unknown as WorkflowInstanceService

  const filesClient = {
    ensureFolderId: vi.fn(async () => 'folder-1'),
    uploadFile: vi.fn(async () => ({
      fileId: 'file-1',
      filenameDownload: 'cv.pdf',
    })),
    updateFileMetadata: vi.fn(async () => {}),
    deleteFile: vi.fn(async () => {}),
  } as unknown as DirectusFilesClient

  const directusApiClient = {
    readJson: vi.fn(async () => ({
      data: {
        id: 'file-1',
        filename_download: 'cv.pdf',
        type: 'application/pdf',
        filesize: 1234,
        created_on: '2026-06-03T09:00:00.000Z',
        uploaded_by: 'user-1',
        metadata: {
          workflow: {
            instanceId: 'instance-1',
            fieldPath: 'diak-lista.0.diak-cv',
            uploadedBy: 'user-1',
            status: 'staged',
            expiresAt: '2026-06-04T09:00:00.000Z',
          },
        },
      },
    })),
  } as unknown as DirectusApiClient

  const createService = () =>
    new WorkflowFileService(workflowInstanceService, filesClient, directusApiClient, 'workflow-attachments')

  return { workflowInstanceService, filesClient, directusApiClient, createService, getAccessibleInstanceView, saveDraft }
}

describe('WorkflowFileService', () => {
  it('allows uploads to nested workflow file fields when the parent top-level field is writable', async () => {
    const { filesClient, createService, saveDraft } = createMocks()
    const service = createService()

    const file = new File(['resume'], 'cv.pdf', { type: 'application/pdf' })
    const result = await service.uploadFilesToField('instance-1', 'user-1', 'diak-lista.0.diak-cv', [file])

    expect(filesClient.updateFileMetadata).toHaveBeenCalledWith('file-1', {
      metadata: {
        workflow: {
          instanceId: 'instance-1',
          fieldPath: 'diak-lista.0.diak-cv',
          uploadedBy: 'user-1',
          status: 'staged',
          expiresAt: expect.any(String),
        },
      },
    })
    expect(result.files[0]).toMatchObject({ fileId: 'file-1', filenameDownload: 'cv.pdf', staged: true })
    expect(saveDraft).not.toHaveBeenCalled()
  })

  it('does not persist unrelated form changes during upload', async () => {
    const { createService, getAccessibleInstanceView, saveDraft } = createMocks()
    getAccessibleInstanceView.mockResolvedValueOnce({
      instance: { id: 'instance-1' },
      template: { id: 'template-1', title: 'Test', description: '' },
      rawSchemaVersion: { id: 'version-1', versionNumber: 1 },
      draftPayload: createDraftPayload(),
      formData: {
        title: 'Saved title',
        tags: ['saved'],
        details: { note: 'Saved note' },
        'diak-lista': [{
          'diak-cv': [{
            fileId: 'file-0',
            filenameDownload: 'existing.pdf',
          }],
        }],
      },
      accessContext: createAccessContext(),
      schemaForRender: {},
      uiSchemaForRender: {},
    } as any)

    const file = new File(['resume'], 'cv.pdf', { type: 'application/pdf' })
    await createService().uploadFilesToField(
      'instance-1',
      'user-1',
      'diak-lista.0.diak-cv',
      [file],
    )

    expect(saveDraft).not.toHaveBeenCalled()
  })

  it('discards an owned staged file without saving the instance', async () => {
    const { createService, filesClient, getAccessibleInstanceView, saveDraft } = createMocks()
    getAccessibleInstanceView.mockResolvedValueOnce({
      instance: { id: 'instance-1' },
      template: { id: 'template-1', title: 'Test', description: '' },
      rawSchemaVersion: { id: 'version-1', versionNumber: 1 },
      draftPayload: createDraftPayload(),
      formData: {
        'diak-lista': [{ 'diak-cv': [{ fileId: 'file-1', filenameDownload: 'cv.pdf' }] }],
      },
      accessContext: createAccessContext(),
      schemaForRender: {},
      uiSchemaForRender: {},
    } as any)

    await createService().discardStagedFile('instance-1', 'user-1', 'diak-lista.0.diak-cv', 'file-1')

    expect(saveDraft).not.toHaveBeenCalled()
    expect(filesClient.deleteFile).toHaveBeenCalledWith('file-1')
  })

  it('cleans up only expired staged files', async () => {
    const { createService, filesClient, directusApiClient } = createMocks()
    vi.mocked(directusApiClient.readJson).mockImplementation(async (path: string) => {
      if (path === '/folders') {
        return { data: [{ id: 'subfolder-1' }] }
      }

      return {
        data: [
          { id: 'expired', folder: 'subfolder-1', metadata: { workflow: { status: 'staged', expiresAt: '2020-01-01T00:00:00.000Z' } } },
          { id: 'committed', folder: 'subfolder-1', metadata: { workflow: { status: 'committed', expiresAt: '2020-01-01T00:00:00.000Z' } } },
          { id: 'future', folder: 'subfolder-1', metadata: { workflow: { status: 'staged', expiresAt: '2999-01-01T00:00:00.000Z' } } },
        ],
      }
    })

    await expect(createService().cleanupExpiredStagedFiles()).resolves.toBe(1)
    expect(filesClient.deleteFile).toHaveBeenCalledTimes(1)
    expect(filesClient.deleteFile).toHaveBeenCalledWith('expired')
  })

  it('uploads into a per-instance subfolder named after the form id', async () => {
    const { createService, filesClient } = createMocks()
    const service = createService()

    const file = new File(['resume'], 'cv.pdf', { type: 'application/pdf' })
    await service.uploadFilesToField('instance-1', 'user-1', 'diak-lista.0.diak-cv', [file])

    expect(filesClient.ensureFolderId).toHaveBeenCalledWith('workflow-attachments')
    expect(filesClient.ensureFolderId).toHaveBeenCalledWith('instance-1', 'folder-1')
    expect(filesClient.uploadFile).toHaveBeenCalledWith('folder-1', file)
  })

  it('moves legacy flat files into instance subfolders during cleanup', async () => {
    const { createService, filesClient, directusApiClient } = createMocks()
    vi.mocked(directusApiClient.readJson).mockImplementation(async (path: string) => {
      if (path === '/folders') {
        return { data: [] }
      }

      return {
        data: [
          {
            id: 'legacy',
            folder: 'folder-1',
            metadata: { workflow: { instanceId: 'instance-9', status: 'committed', expiresAt: '' } },
          },
          { id: 'foreign', folder: 'folder-1', metadata: null },
        ],
      }
    })

    await expect(createService().cleanupExpiredStagedFiles()).resolves.toBe(0)
    expect(filesClient.ensureFolderId).toHaveBeenCalledWith('instance-9', 'folder-1')
    expect(filesClient.updateFileMetadata).toHaveBeenCalledWith('legacy', { folder: 'folder-1' })
    expect(filesClient.deleteFile).not.toHaveBeenCalled()
  })

  it('rejects upload when the file type is not in the allowed MIME list', async () => {
    const { createService } = createMocks()
    const service = createService()

    const file = new File(['hello'], 'note.txt', { type: 'text/plain' })
    await expect(
      service.uploadFilesToField('instance-1', 'user-1', 'diak-lista.0.diak-cv', [file]),
    ).rejects.toThrow(AppError)

    await expect(
      service.uploadFilesToField('instance-1', 'user-1', 'diak-lista.0.diak-cv', [file]),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'UNSUPPORTED_FILE',
    })
  })

  it('rejects upload when user lacks write permission on the top-level field', async () => {
    const { createService, getAccessibleInstanceView } = createMocks()
    getAccessibleInstanceView.mockResolvedValueOnce({
      instance: { id: 'instance-1' },
      template: { id: 'template-1', title: 'Test', description: '' },
      rawSchemaVersion: { id: 'version-1', versionNumber: 1 },
      draftPayload: createDraftPayload(),
      formData: { 'diak-lista': [{ 'diak-cv': [] }] },
      accessContext: { ...createAccessContext(), writableFieldKeys: [], permissionMap: { 'diak-lista': 'read' } },
      schemaForRender: {},
      uiSchemaForRender: {},
    })

    const service = createService()
    const file = new File(['resume'], 'cv.pdf', { type: 'application/pdf' })

    await expect(
      service.uploadFilesToField('instance-1', 'user-1', 'diak-lista.0.diak-cv', [file]),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'WORKFLOW_PERMISSION_DENIED',
    })
  })

  it('rejects upload of an empty file', async () => {
    const { createService } = createMocks()
    const service = createService()

    const file = new File([], 'empty.pdf', { type: 'application/pdf' })
    await expect(
      service.uploadFilesToField('instance-1', 'user-1', 'diak-lista.0.diak-cv', [file]),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'EMPTY_FILE',
    })
  })

  it('rejects upload when the file array is empty', async () => {
    const { createService } = createMocks()
    const service = createService()

    await expect(
      service.uploadFilesToField('instance-1', 'user-1', 'diak-lista.0.diak-cv', []),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'MISSING_FILE',
    })
  })

  it('rolls back uploaded files when metadata loading fails', async () => {
    const { createService, filesClient, directusApiClient } = createMocks()
    vi.mocked(directusApiClient.readJson).mockRejectedValueOnce(new Error('Metadata failed'))

    const service = createService()
    const file = new File(['resume'], 'cv.pdf', { type: 'application/pdf' })

    await expect(
      service.uploadFilesToField('instance-1', 'user-1', 'diak-lista.0.diak-cv', [file]),
    ).rejects.toThrow('Metadata failed')

    expect(filesClient.deleteFile).toHaveBeenCalledWith('file-1')
  })

  it('allows file download when user has read permission and file belongs to the field', async () => {
    const { createService, getAccessibleInstanceView, directusApiClient } = createMocks()
    getAccessibleInstanceView.mockResolvedValueOnce({
      instance: { id: 'instance-1' },
      template: { id: 'template-1', title: 'Test', description: '' },
      rawSchemaVersion: { id: 'version-1', versionNumber: 1 },
      draftPayload: createDraftPayload(),
      formData: {
        'diak-lista': [
          {
            'diak-cv': [
              {
                fileId: 'file-1',
                filenameDownload: 'cv.pdf',
                assetUrl: '/api/workflow-instances/instance-1/fields/diak-lista.0.diak-cv/files/file-1/cv.pdf',
                mimeType: 'application/pdf',
                size: 1234,
                uploadedAt: '2026-06-03T09:00:00.000Z',
                uploadedBy: 'user-1',
              },
            ],
          },
        ],
      },
      accessContext: { ...createAccessContext(), permissionMap: { 'diak-lista': 'read' } },
      schemaForRender: {},
      uiSchemaForRender: {},
    } as any)

    const service = createService()
    const result = await service.authorizeFileDownload('instance-1', 'user-1', 'diak-lista.0.diak-cv', 'file-1')

    expect(result).toMatchObject({
      upstreamPath: expect.stringContaining('/assets/file-1/'),
    })
  })

  it('uses the inline asset URL for previews', async () => {
    const { createService, getAccessibleInstanceView } = createMocks()
    getAccessibleInstanceView.mockResolvedValueOnce({
      instance: { id: 'instance-1' }, template: {}, rawSchemaVersion: {}, draftPayload: createDraftPayload(),
      formData: { 'diak-lista': [{ 'diak-cv': [{ fileId: 'file-1', filenameDownload: 'cv.pdf' }] }] },
      accessContext: { ...createAccessContext(), permissionMap: { 'diak-lista': 'read' } }, schemaForRender: {}, uiSchemaForRender: {},
    } as any)

    await expect(createService().authorizeFileDownload('instance-1', 'user-1', 'diak-lista.0.diak-cv', 'file-1', true))
      .resolves.toMatchObject({ upstreamPath: expect.not.stringContaining('?download') })
  })

  it('rejects file download when user lacks permission on the field', async () => {
    const { createService, getAccessibleInstanceView } = createMocks()
    getAccessibleInstanceView.mockResolvedValueOnce({
      instance: { id: 'instance-1' },
      template: { id: 'template-1', title: 'Test', description: '' },
      rawSchemaVersion: { id: 'version-1', versionNumber: 1 },
      draftPayload: createDraftPayload(),
      formData: { 'diak-lista': [{ 'diak-cv': [] }] },
      accessContext: { ...createAccessContext(), permissionMap: { 'diak-lista': 'hidden' } },
      schemaForRender: {},
      uiSchemaForRender: {},
    })

    const service = createService()
    await expect(
      service.authorizeFileDownload('instance-1', 'user-1', 'diak-lista.0.diak-cv', 'file-1'),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'WORKFLOW_PERMISSION_DENIED',
    })
  })

  it('rejects file download when the file is not in the field entries', async () => {
    const { createService, getAccessibleInstanceView, directusApiClient } = createMocks()
    getAccessibleInstanceView.mockResolvedValueOnce({
      instance: { id: 'instance-1' },
      template: { id: 'template-1', title: 'Test', description: '' },
      rawSchemaVersion: { id: 'version-1', versionNumber: 1 },
      draftPayload: createDraftPayload(),
      formData: {
        'diak-lista': [
          {
            'diak-cv': [
              {
                fileId: 'file-1',
                filenameDownload: 'cv.pdf',
                assetUrl: '/api/workflow-instances/instance-1/fields/diak-lista.0.diak-cv/files/file-1/cv.pdf',
                mimeType: 'application/pdf',
                size: 1234,
                uploadedAt: '2026-06-03T09:00:00.000Z',
                uploadedBy: 'user-1',
              },
            ],
          },
        ],
      },
      accessContext: { ...createAccessContext(), permissionMap: { 'diak-lista': 'read' } },
      schemaForRender: {},
      uiSchemaForRender: {},
    } as any)
    directusApiClient.readJson = vi.fn(async () => ({
      data: {
        id: 'file-999',
        filename_download: 'other.pdf',
        type: 'application/pdf',
        filesize: 999,
        created_on: '2026-06-03T09:00:00.000Z',
        uploaded_by: 'user-1',
        metadata: {
          workflow: {
            instanceId: 'instance-1',
            fieldPath: 'diak-lista.0.diak-cv',
            uploadedBy: 'user-1',
          },
        },
      },
    })) as unknown as typeof directusApiClient.readJson

    const service = createService()
    await expect(
      service.authorizeFileDownload('instance-1', 'user-1', 'diak-lista.0.diak-cv', 'file-999'),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'WORKFLOW_FILE_NOT_FOUND',
    })
  })
})
