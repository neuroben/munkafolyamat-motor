import type { FormInput } from '../vendor/react-json-schema-form-builder/src/formBuilder/types'
import { WORKFLOW_FILES_UI_FIELD } from '../types'
import WorkflowFilesCardBody from './WorkflowFilesCardBody'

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

export const workflowFilesFormInput: Record<string, FormInput> = {
  workflowFiles: {
    displayName: 'File Upload',
    matchIf: [
      {
        types: ['array'],
        field: WORKFLOW_FILES_UI_FIELD,
      },
    ],
    possibleOptions: ['allowedMimeTypes', 'maxFileSize'],
    defaultDataSchema: {
      default: [] as unknown as string,
      items: FILE_ITEM_SCHEMA,
    },
    defaultUiSchema: {
      'ui:field': WORKFLOW_FILES_UI_FIELD,
      'ui:options': {
        allowedMimeTypes: [],
      },
    },
    type: 'array',
    cardBody: WorkflowFilesCardBody,
  },
}
