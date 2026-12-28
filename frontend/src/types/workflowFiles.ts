export const WORKFLOW_FILES_UI_FIELD = 'workflow-files'

export interface WorkflowFileEntry {
  fileId: string
  filenameDownload: string
  assetUrl: string
  mimeType: string
  size: number
  uploadedAt: string
  uploadedBy: string
  staged?: boolean
}

export interface WorkflowFilesFieldUiOptions {
  allowedMimeTypes?: string[]
  maxFileSize?: number
}
