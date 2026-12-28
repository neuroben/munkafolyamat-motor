import type { WorkflowFileEntry } from '../types'
import { ApiError, throwApiError } from '../utils/apiError'
import { gatewayFetch } from './httpClient'

const readUploadPayload = async (response: Response, fallbackMessage: string): Promise<WorkflowFileEntry[]> => {
  if (!response.ok) {
    await throwApiError(response, fallbackMessage)
  }

  const payload = (await response.json()) as { data?: { files?: WorkflowFileEntry[] } }
  if (!Array.isArray(payload.data?.files)) {
    throw new ApiError(response.status, 'API_ERROR', `${fallbackMessage}: missing response payload.`, null)
  }

  return payload.data.files
}

export const uploadWorkflowFieldFiles = async (
  instanceId: string,
  fieldKey: string,
  files: File[],
): Promise<WorkflowFileEntry[]> => {
  const payload = new FormData()
  files.forEach((file) => {
    payload.append('files', file)
  })

  const response = await gatewayFetch(
    `/workflow-instances/${encodeURIComponent(instanceId)}/fields/${encodeURIComponent(fieldKey)}/files`,
    {
      method: 'POST',
      body: payload,
    }
  )

  return readUploadPayload(response, 'Workflow file upload failed')
}

export const deleteWorkflowFieldFile = async (
  instanceId: string,
  fieldKey: string,
  fileId: string,
): Promise<void> => {
  const response = await gatewayFetch(
    `/workflow-instances/${encodeURIComponent(instanceId)}/fields/${encodeURIComponent(fieldKey)}/files/${encodeURIComponent(fileId)}`,
    { method: 'DELETE' },
  )

  if (!response.ok) {
    await throwApiError(response, 'Workflow staged file discard failed')
  }
}
