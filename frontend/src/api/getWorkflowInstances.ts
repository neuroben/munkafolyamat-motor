import { PaginatedInstances, WorkflowInstanceViewResponse } from '../types'
import { ApiError, throwApiError } from '../utils/apiError'
import { gatewayFetch } from './httpClient'

interface FetchInstancesParams {
  limit?: number
  offset?: number
}

const instancesCache = new Map<string, PaginatedInstances>()
const instancesFlight = new Map<string, Promise<PaginatedInstances>>()
let cacheGeneration = 0

const buildCacheKey = (params: FetchInstancesParams): string =>
  `limit=${params.limit ?? 50}&offset=${params.offset ?? 0}`

const buildInstancesQuery = (params: FetchInstancesParams): string => {
  const query = new URLSearchParams()
  query.set('limit', String(params.limit ?? 50))
  query.set('offset', String(params.offset ?? 0))
  return query.toString()
}

export const getWorkflowInstances = async (params: FetchInstancesParams = {}): Promise<PaginatedInstances> => {
  const cacheKey = buildCacheKey(params)
  const cached = instancesCache.get(cacheKey)
  if (cached) {
    return cached
  }

  const inFlight = instancesFlight.get(cacheKey)
  if (inFlight) {
    return inFlight
  }

  const generation = cacheGeneration
  const promise = (async () => {
    const response = await gatewayFetch(`/workflow-instances/mine?${buildInstancesQuery(params)}`, {
      method: 'GET',
    })

    if (!response.ok) {
      await throwApiError(response, 'Workflow instances fetch failed')
    }

    const result = (await response.json()) as PaginatedInstances
    if (generation === cacheGeneration) instancesCache.set(cacheKey, result)
    return result
  })().finally(() => {
    if (generation === cacheGeneration) instancesFlight.delete(cacheKey)
  })

  instancesFlight.set(cacheKey, promise)
  return promise
}

export const invalidateInstancesCache = () => {
  cacheGeneration += 1
  instancesCache.clear()
  instancesFlight.clear()
}

/** Load all authorized summaries in bounded requests before task grouping/filtering. */
export const getAllWorkflowInstances = async (): Promise<PaginatedInstances['data']> => {
  const generation = cacheGeneration
  const instances = new Map<string, PaginatedInstances['data'][number]>()
  let offset = 0
  let total = 0
  do {
    const result = await getWorkflowInstances({ limit: 200, offset })
    if (generation !== cacheGeneration) throw new Error('Workflow summary collection was invalidated.')
    if (result.data.length === 0 && offset < result.total) {
      throw new Error('Workflow summary pagination returned an incomplete collection.')
    }
    for (const instance of result.data) instances.set(instance.id, instance)
    offset += result.data.length
    total = result.total
  } while (offset < total)
  return [...instances.values()]
}

const readInstanceView = async (response: Response, fallbackMessage: string): Promise<WorkflowInstanceViewResponse> => {
  if (!response.ok) {
    await throwApiError(response, fallbackMessage)
  }

  const payload = (await response.json()) as { data?: WorkflowInstanceViewResponse }
  if (!payload.data) {
    throw new ApiError(response.status, 'API_ERROR', `${fallbackMessage}: missing response payload.`, null)
  }

  return payload.data
}

export const getWorkflowInstance = async (id: string): Promise<WorkflowInstanceViewResponse> => {
  const response = await gatewayFetch(`/workflow-instances/${encodeURIComponent(id)}`, {
    method: 'GET',
  })

  return readInstanceView(response, 'Workflow instance fetch failed')
}

export const getWorkflowInstancePrint = async (id: string): Promise<WorkflowInstanceViewResponse> => {
  const response = await gatewayFetch(`/workflow-instances/${encodeURIComponent(id)}/print`, {
    method: 'GET',
  })

  return readInstanceView(response, 'Workflow print fetch failed')
}
