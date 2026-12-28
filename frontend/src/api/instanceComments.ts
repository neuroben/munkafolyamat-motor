import { gatewayData, gatewayFetch, jsonHeaders } from './httpClient'
import { throwApiError } from '../utils/apiError'

export interface InstanceComment {
  id: number
  instanceId: string
  authorUserId: string
  body: string
  createdAt: string
}

interface InstanceCommentResponse {
  id?: unknown
  instanceId?: unknown
  authorUserId?: unknown
  body?: unknown
  createdAt?: unknown
}

const normalizeComment = (record: InstanceCommentResponse): InstanceComment => ({
  id: typeof record.id === 'number' ? record.id : Number(record.id ?? NaN),
  instanceId: typeof record.instanceId === 'string' ? record.instanceId : '',
  authorUserId: typeof record.authorUserId === 'string' ? record.authorUserId : '',
  body: typeof record.body === 'string' ? record.body : '',
  createdAt: typeof record.createdAt === 'string' ? record.createdAt : '',
})

const commentsPath = (instanceId: string): string =>
  `/workflow-instances/${encodeURIComponent(instanceId)}/comments`

export const getInstanceComments = async (instanceId: string): Promise<InstanceComment[]> => {
  const records = await gatewayData<InstanceCommentResponse[]>(
    commentsPath(instanceId),
    'Failed to load instance comments',
    { method: 'GET' },
  )
  return (Array.isArray(records) ? records : []).map(normalizeComment)
}

export const postInstanceComment = async (instanceId: string, body: string): Promise<InstanceComment> => {
  const response = await gatewayFetch(commentsPath(instanceId), {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ body }),
  })
  if (!response.ok) {
    await throwApiError(response, 'Failed to save instance comment')
  }
  const payload = (await response.json()) as { data?: InstanceCommentResponse }
  return normalizeComment(payload.data ?? {})
}
