import { WorkflowInstanceViewResponse, WorkflowTransitionResponse } from '../types'
import { ApiError, throwApiError } from '../utils/apiError'
import { gatewayFetch } from './httpClient'
import { invalidateInstancesCache } from './getWorkflowInstances'

const readWorkflowViewPayload = async (response: Response, fallbackMessage: string): Promise<WorkflowInstanceViewResponse> => {
  if (!response.ok) {
    await throwApiError(response, fallbackMessage)
  }

  const payload = (await response.json()) as { data?: WorkflowInstanceViewResponse }
  if (!payload.data) {
    throw new ApiError(response.status, 'API_ERROR', `${fallbackMessage}: missing response payload.`, null)
  }

  return payload.data
}

/**
 * `expectedDateUpdated` is the `date_updated` of the loaded instance (null when
 * it was never modified): the server refuses the write if it changed since.
 */
export const saveWorkflowInstanceDraft = async (
  id: string,
  formData: Record<string, unknown>,
  expectedDateUpdated: string | null
): Promise<WorkflowInstanceViewResponse> => {
  const response = await gatewayFetch(`/workflow-instances/${encodeURIComponent(id)}/draft`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ formData, expectedDateUpdated }),
  })

  const view = await readWorkflowViewPayload(response, 'Workflow draft save failed')
  invalidateInstancesCache()
  return view
}

export const transitionWorkflowInstance = async (
  id: string,
  action: string,
  options: {
    formData?: Record<string, unknown>
    targetStateIndex?: number
    comment?: string
    roleName?: string
    expectedDateUpdated: string | null
  }
): Promise<WorkflowTransitionResponse> => {
  const response = await gatewayFetch(
    `/workflow-instances/${encodeURIComponent(id)}/transitions/${encodeURIComponent(action)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(options),
    }
  )

  if (!response.ok) {
    await throwApiError(response, 'Workflow transition failed')
  }

  const payload = (await response.json()) as { data?: WorkflowTransitionResponse }
  if (!payload.data) {
    throw new ApiError(response.status, 'API_ERROR', 'Workflow transition failed: missing response payload.', null)
  }

  invalidateInstancesCache()
  return payload.data
}
