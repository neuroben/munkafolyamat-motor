import { ChangeEvent, useId, useMemo, useRef, useState } from 'react'
import { Button, Modal } from 'react-bootstrap'
import { useI18n } from '../i18n/useI18n'
import type { WorkflowFileEntry, WorkflowFilesFieldUiOptions } from '../types'
import StatusBadge from './StatusBadge'

interface WorkflowFilesFormContext {
  instanceId?: string | null
  isBusy?: boolean
  onUploadFiles?: (fieldKey: string, files: File[]) => Promise<void>
  onDeleteFile?: (fieldKey: string, fileId: string) => Promise<void>
  onRestoreFile?: (fieldKey: string, fileId: string) => void
  removedFiles?: Record<string, WorkflowFileEntry[]>
}

interface WorkflowFilesFieldProps {
  idSchema?: { $id?: string }
  fieldPathId?: {
    path?: Array<string | number>
  }
  name?: string
  required?: boolean
  schema?: { title?: string; description?: string }
  formData?: unknown
  uiSchema?: Record<string, unknown>
  disabled?: boolean
  readonly?: boolean
  formContext?: WorkflowFilesFormContext
  registry?: {
    formContext?: WorkflowFilesFormContext
  }
}

interface PendingUpload {
  key: string
  name: string
  size: number
  mimeType: string
}

const stringifyFieldPath = (path: Array<string | number>): string =>
  path.map((segment) => String(segment)).join('.')

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const normalizeWorkflowFileEntries = (value: unknown): WorkflowFileEntry[] => {
  if (!Array.isArray(value)) {
    return []
  }

  return value
    .map((item) => (isPlainObject(item) ? item : null))
    .filter((item): item is Record<string, unknown> => item !== null)
    .map((item) => ({
      fileId: typeof item.fileId === 'string' ? item.fileId.trim() : '',
      filenameDownload: typeof item.filenameDownload === 'string' ? item.filenameDownload.trim() : '',
      assetUrl: typeof item.assetUrl === 'string' ? item.assetUrl.trim() : '',
      mimeType: typeof item.mimeType === 'string' ? item.mimeType.trim() : '',
      size: Number.isFinite(Number(item.size)) ? Number(item.size) : 0,
      uploadedAt: typeof item.uploadedAt === 'string' ? item.uploadedAt.trim() : '',
      uploadedBy: typeof item.uploadedBy === 'string' ? item.uploadedBy.trim() : '',
      staged: item.staged === true,
    }))
    .filter((item) => item.fileId.length > 0)
}

const readAllowedMimeTypes = (uiSchema: Record<string, unknown> | undefined): string[] => {
  const options = isPlainObject(uiSchema?.['ui:options'])
    ? (uiSchema?.['ui:options'] as WorkflowFilesFieldUiOptions)
    : {}

  return Array.isArray(options.allowedMimeTypes)
    ? options.allowedMimeTypes
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim().toLowerCase())
    : []
}

const readMaxFileSizeMb = (uiSchema: Record<string, unknown> | undefined): number => {
  const options = isPlainObject(uiSchema?.['ui:options'])
    ? (uiSchema?.['ui:options'] as WorkflowFilesFieldUiOptions)
    : {}
  const raw = options.maxFileSize

  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0
}

// Mirrors the backend gate so rejectable files never start an upload.
const isMimeTypeAllowed = (mimeType: string, allowedMimeTypes: string[]): boolean => {
  const normalizedMimeType = mimeType.trim().toLowerCase()
  if (!normalizedMimeType) {
    return allowedMimeTypes.length === 0
  }

  if (allowedMimeTypes.length === 0 || allowedMimeTypes.includes('*/*')) {
    return true
  }

  return allowedMimeTypes.some((allowedMimeType) => {
    if (allowedMimeType === normalizedMimeType) {
      return true
    }

    const [allowedType, allowedSubtype] = allowedMimeType.split('/')
    const [mimeTypeType, mimeTypeSubtype] = normalizedMimeType.split('/')
    if (!allowedType || !allowedSubtype || !mimeTypeType || !mimeTypeSubtype) {
      return false
    }

    return allowedType === mimeTypeType && allowedSubtype === '*'
  })
}

const resolveFieldKey = (props: WorkflowFilesFieldProps): string => {
  if (Array.isArray(props.fieldPathId?.path) && props.fieldPathId.path.length > 0) {
    return stringifyFieldPath(props.fieldPathId.path)
  }

  if (typeof props.name === 'string' && props.name.trim().length > 0) {
    return props.name.trim()
  }

  const fallbackId = props.idSchema?.$id ?? ''
  return fallbackId.startsWith('root_') ? fallbackId.slice(5) : fallbackId
}

const formatFileSize = (size: number, locale: string): string => {
  if (!Number.isFinite(size) || size <= 0) {
    return '0 B'
  }

  const units = ['B', 'KB', 'MB', 'GB']
  let value = size
  let unitIndex = 0

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }

  return `${new Intl.NumberFormat(locale === 'hu' ? 'hu-HU' : 'en-US', {
    maximumFractionDigits: value >= 10 ? 0 : 1,
  }).format(value)} ${units[unitIndex]}`
}

export default function WorkflowFilesField(props: WorkflowFilesFieldProps) {
  const { locale, t } = useI18n()
  const titleId = useId()
  const [isUploading, setIsUploading] = useState(false)
  const [pendingUploads, setPendingUploads] = useState<PendingUpload[]>([])
  const uploadKeyRef = useRef(0)
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null)
  const [fileToDelete, setFileToDelete] = useState<WorkflowFileEntry | null>(null)
  const [previewFile, setPreviewFile] = useState<WorkflowFileEntry | null>(null)
  const entries = useMemo(() => normalizeWorkflowFileEntries(props.formData), [props.formData])
  const allowedMimeTypes = useMemo(() => readAllowedMimeTypes(props.uiSchema), [props.uiSchema])
  const maxFileSizeMb = useMemo(() => readMaxFileSizeMb(props.uiSchema), [props.uiSchema])
  const [validationError, setValidationError] = useState<string>('')
  const fieldKey = resolveFieldKey(props)
  const formContext = props.registry?.formContext ?? props.formContext
  const removedEntries = formContext?.removedFiles?.[fieldKey] ?? []
  const visibleEntries = [...entries, ...removedEntries]
  const uploadEnabled =
    !props.disabled &&
    !props.readonly &&
    !formContext?.isBusy &&
    Boolean(formContext?.instanceId) &&
    typeof formContext?.onUploadFiles === 'function'
  const deleteEnabled = uploadEnabled && typeof formContext?.onDeleteFile === 'function'

  const acceptValue = allowedMimeTypes.join(',')
  const helperText = allowedMimeTypes.length > 0 ? allowedMimeTypes.join(', ') : t('workflowFiles.allowedAll')
  const isPreviewable = (entry: WorkflowFileEntry): boolean =>
    entry.mimeType === 'application/pdf' || /^image\/(gif|jpeg|png|webp)$/i.test(entry.mimeType)
  // Raster previews are downscaled server-side so image-heavy forms do not
  // pull full originals into the modal (gif stays original to keep animation).
  const isPreviewImage = (entry: WorkflowFileEntry): boolean =>
    /^image\/(jpeg|png|webp)$/i.test(entry.mimeType || '')
  const previewUrl = previewFile?.assetUrl
    ? `${previewFile.assetUrl}${previewFile.assetUrl.includes('?') ? '&' : '?'}preview=1${isPreviewImage(previewFile) ? '&width=1280&quality=80' : ''}`
    : ''

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const selectedFiles = Array.from(event.target.files ?? [])
    event.target.value = ''
    setValidationError('')

    if (!uploadEnabled || !fieldKey || selectedFiles.length === 0 || !formContext?.onUploadFiles) {
      return
    }

    // Client-side gate mirroring the backend: reject the whole batch before
    // any upload starts so users get an instant message instead of a failed
    // round-trip per file.
    const rejected = selectedFiles.find((file) =>
      (maxFileSizeMb > 0 && file.size > maxFileSizeMb * 1024 * 1024)
      || !isMimeTypeAllowed(file.type, allowedMimeTypes),
    )
    if (rejected) {
      const tooLarge = maxFileSizeMb > 0 && rejected.size > maxFileSizeMb * 1024 * 1024
      setValidationError(
        tooLarge
          ? `${rejected.name}: ${t('workflowFiles.fileTooLarge', { maxSize: maxFileSizeMb })}`
          : `${rejected.name}: ${t('workflowFiles.fileTypeNotAllowed')}`,
      )
      return
    }

    // Show placeholder cards immediately so the uploader sees progress
    // while the request is in flight. They are replaced by the real
    // entries once formData updates, or removed on failure.
    const batch = selectedFiles.map((file) => {
      uploadKeyRef.current += 1
      return {
        key: `pending-upload-${uploadKeyRef.current}`,
        name: file.name,
        size: file.size,
        mimeType: file.type,
      }
    })
    setPendingUploads(batch)
    setIsUploading(true)

    try {
      await formContext.onUploadFiles(fieldKey, selectedFiles)
    } catch {
      // FormViewer handles the toast; we only prevent an unhandled promise here.
    } finally {
      setPendingUploads([])
      setIsUploading(false)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!fileToDelete || !deleteEnabled || !fieldKey || !formContext?.onDeleteFile) {
      return
    }

    setDeletingFileId(fileToDelete.fileId)
    try {
      await formContext.onDeleteFile(fieldKey, fileToDelete.fileId)
      setFileToDelete(null)
    } catch {
      // FormViewer handles the toast; keep the confirmation open for retry.
    } finally {
      setDeletingFileId(null)
    }
  }

  return (
    <div className="d-flex flex-column gap-3">
      {/* The form shows no label for custom fields. */}
      <div>
        <div id={titleId}>{props.schema?.title || props.name}{props.required ? '*' : ''}</div>
        {props.schema?.description && <div className="small text-muted">{props.schema.description}</div>}
      </div>
      <div className="small text-muted">
        <strong>{t('workflowFiles.allowedLabel')}:</strong> {helperText}
      </div>
      {validationError ? (
        <div className="alert alert-danger mb-0" role="alert">{validationError}</div>
      ) : null}

      {visibleEntries.length === 0 && pendingUploads.length === 0 ? (
        <div className="alert alert-light border mb-0">{t('workflowFiles.empty')}</div>
      ) : (
        <div className="list-group">
          {visibleEntries.map((entry) => {
            const isRemoved = removedEntries.some((item) => item.fileId === entry.fileId)
            return (
            <div key={entry.fileId} className={`list-group-item d-flex justify-content-between align-items-start gap-3 ${isRemoved ? 'workflow-file--removed' : ''}`}>
              <div className="min-w-0">
                <div className="d-flex flex-wrap align-items-center gap-2">
                  <span className="fw-semibold text-break">{entry.filenameDownload || entry.fileId}</span>
                  {entry.staged && <StatusBadge tone="warning">{t('workflowFiles.pendingUpload')}</StatusBadge>}
                  {isRemoved && <StatusBadge tone="danger">{t('workflowFiles.pendingRemoval')}</StatusBadge>}
                </div>
                <div className="small text-muted text-break">
                  {[entry.mimeType, formatFileSize(entry.size, locale)].filter(Boolean).join(' • ')}
                </div>
              </div>
              <div className="d-flex flex-shrink-0 gap-2">
                {entry.assetUrl && isPreviewable(entry) ? (
                  <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setPreviewFile(entry)}>
                    {t('workflowFiles.preview')}
                  </button>
                ) : null}
                {entry.assetUrl ? (
                  <a className="btn btn-sm btn-outline-secondary" href={entry.assetUrl}>
                    {t('workflowFiles.download')}
                  </a>
                ) : null}
                {isRemoved && formContext?.onRestoreFile ? (
                  <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => formContext.onRestoreFile?.(fieldKey, entry.fileId)}>
                    {t('workflowFiles.restore')}
                  </button>
                ) : deleteEnabled ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger"
                    aria-label={t('workflowFiles.delete')}
                    onClick={() => setFileToDelete(entry)}
                    disabled={deletingFileId !== null}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            </div>
            )})}
          {pendingUploads.map((pending) => (
            <div key={pending.key} className="list-group-item d-flex justify-content-between align-items-center gap-3">
              <div className="d-flex align-items-center gap-2 min-w-0">
                <span className="spinner-border spinner-border-sm text-primary flex-shrink-0" role="status" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="fw-semibold text-break">{pending.name}</div>
                  <div className="small text-muted text-break">
                    {[pending.mimeType, formatFileSize(pending.size, locale)].filter(Boolean).join(' • ')}
                  </div>
                </div>
              </div>
              <StatusBadge tone="info">{t('workflowFiles.uploadingFile')}</StatusBadge>
            </div>
          ))}
        </div>
      )}

      {uploadEnabled ? (
        <div className="d-flex flex-column gap-2">
          <input
            type="file"
            className="form-control"
            aria-labelledby={titleId}
            multiple
            accept={acceptValue || undefined}
            onChange={(event) => {
              void handleFileChange(event)
            }}
            disabled={isUploading}
          />
          <div className="small text-muted" role="status">
            {isUploading ? t('workflowFiles.uploading') : t('workflowFiles.browse')}
          </div>
        </div>
      ) : (
        <div className="small text-muted">
          {formContext?.instanceId ? t('workflowFiles.readOnly') : t('workflowFiles.previewDisabled')}
        </div>
      )}

      <Modal show={previewFile !== null} onHide={() => setPreviewFile(null)} size="xl" centered>
        <Modal.Header closeButton><Modal.Title>{previewFile?.filenameDownload}</Modal.Title></Modal.Header>
        <Modal.Body className="p-0">
          {previewFile?.mimeType === 'application/pdf' ? (
            <iframe title={previewFile.filenameDownload} src={previewUrl} className="w-100 border-0" style={{ height: '75vh' }} />
          ) : previewFile ? (
            <img src={previewUrl} alt={previewFile.filenameDownload} className="d-block mw-100 mx-auto" style={{ maxHeight: '75vh' }} />
          ) : null}
        </Modal.Body>
      </Modal>

      <Modal show={fileToDelete !== null} onHide={() => !deletingFileId && setFileToDelete(null)} centered>
        <Modal.Header closeButton={!deletingFileId}><Modal.Title>{t('workflowFiles.deleteConfirmTitle')}</Modal.Title></Modal.Header>
        <Modal.Body>{t('workflowFiles.deleteConfirmText', { filename: fileToDelete?.filenameDownload ?? '' })}</Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setFileToDelete(null)} disabled={deletingFileId !== null}>{t('common.cancel')}</Button>
          <Button variant="danger" onClick={() => void handleDelete()} disabled={deletingFileId !== null}>
            {deletingFileId ? t('workflowFiles.deleting') : t('workflowFiles.delete')}
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  )
}
