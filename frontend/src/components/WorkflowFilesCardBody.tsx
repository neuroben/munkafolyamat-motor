import type { ChangeEvent } from 'react'
import { useI18n } from '../i18n/useI18n'
import { WORKFLOW_FILES_UI_FIELD } from '../types'
import type { CardComponent, CardComponentProps } from '../vendor/react-json-schema-form-builder/src/formBuilder/types'

const MIME_GROUP_OPTIONS = [
  { label: 'Images', mimeTypes: ['image/*'] },
  { label: 'PDF', mimeTypes: ['application/pdf'] },
  {
    label: 'Word',
    mimeTypes: [
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ],
  },
  {
    label: 'Excel',
    mimeTypes: [
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
  },
  {
    label: 'PowerPoint',
    mimeTypes: [
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ],
  },
  { label: 'Text', mimeTypes: ['text/plain'] },
  { label: 'CSV', mimeTypes: ['text/csv'] },
  { label: 'ZIP', mimeTypes: ['application/zip', 'application/x-zip-compressed'] },
]

const FILE_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    fileId: { type: 'string', title: 'File ID' },
    filenameDownload: { type: 'string', title: 'Filename' },
    assetUrl: { type: 'string', title: 'Asset URL' },
    mimeType: { type: 'string', title: 'MIME type' },
    size: { type: 'number', title: 'Size' },
    uploadedAt: { type: 'string', title: 'Uploaded at' },
    uploadedBy: { type: 'string', title: 'Uploaded by' },
  },
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const readAllowedMimeTypes = (parameters: CardComponentProps): string[] => {
  const uiOptions = isPlainObject(parameters['ui:options']) ? parameters['ui:options'] : {}
  const rawAllowedMimeTypes = uiOptions.allowedMimeTypes

  return Array.isArray(rawAllowedMimeTypes)
    ? rawAllowedMimeTypes.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : []
}

const readMaxFileSize = (parameters: CardComponentProps): number => {
  const uiOptions = isPlainObject(parameters['ui:options']) ? parameters['ui:options'] : {}
  const raw = uiOptions.maxFileSize
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0
}

const updateUiOption = (
  parameters: CardComponentProps,
  onChange: (next: CardComponentProps) => void,
  key: string,
  value: unknown,
): void => {
  const uiOptions = isPlainObject(parameters['ui:options']) ? parameters['ui:options'] : {}

  onChange({
    ...parameters,
    default: [] as unknown as string,
    items: FILE_ITEM_SCHEMA,
    'ui:field': WORKFLOW_FILES_UI_FIELD,
    'ui:options': {
      ...uiOptions,
      [key]: value,
    },
  })
}

const WorkflowFilesCardBody: CardComponent = ({ parameters, onChange }) => {
  const { t } = useI18n()
  const allowedMimeTypes = readAllowedMimeTypes(parameters)
  const maxFileSize = readMaxFileSize(parameters)

  return (
    <div className="d-flex flex-column gap-3">
      <div className="small text-muted">
        {t('workflowFiles.builderDescription')}
      </div>

      <div>
        <div className="form-label fw-semibold small">
          {t('workflowFiles.allowedFileTypes')}
        </div>
        <div className="d-flex flex-column gap-2">
          {MIME_GROUP_OPTIONS.map((option) => {
            const isChecked = option.mimeTypes.every((mimeType) => allowedMimeTypes.includes(mimeType))

            return (
              <label key={option.label} className="form-check-label d-flex align-items-center gap-2">
                <input
                  type="checkbox"
                  className="form-check-input mt-0"
                  checked={isChecked}
                  onChange={(event) => {
                    const nextMimeTypes = event.target.checked
                      ? Array.from(new Set([...allowedMimeTypes, ...option.mimeTypes]))
                      : allowedMimeTypes.filter((mimeType) => !option.mimeTypes.includes(mimeType))

                    updateUiOption(parameters, onChange, 'allowedMimeTypes', nextMimeTypes)
                  }}
                />
                <span>{option.label}</span>
              </label>
            )
          })}
        </div>
      </div>

      <div className="small text-muted">
        {allowedMimeTypes.length > 0
          ? allowedMimeTypes.join(', ')
          : t('workflowFiles.noneSelected')}
      </div>

      <div>
        <div className="form-label fw-semibold small">{t('workflowFiles.maxFileSize')}</div>
        <input
          type="number"
          className="form-control form-control-sm"
          min={0}
          step={1}
          value={maxFileSize || ''}
          placeholder="0"
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            const value = event.target.value === '' ? 0 : Number(event.target.value)
            updateUiOption(parameters, onChange, 'maxFileSize', Number.isFinite(value) && value > 0 ? value : 0)
          }}
        />
        <div className="small text-muted mt-1">{t('workflowFiles.maxFileSizeHelp')}</div>
      </div>
    </div>
  )
}

export default WorkflowFilesCardBody
