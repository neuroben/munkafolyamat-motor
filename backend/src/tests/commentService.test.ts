import { describe, expect, it, vi } from 'vitest'
import { AppError } from '../shared/errors.js'
import { CommentService } from '../modules/comments/commentService.js'
import type { DirectusApiClient } from '../modules/directus/directusApiClient.js'
import type { WorkflowInstanceService } from '../modules/workflow/workflowInstanceService.js'

const openView = { instance: { id: 'instance-1', is_closed: false } }
const closedView = { instance: { id: 'instance-1', is_closed: true } }

const createWorkflowInstanceService = (view: unknown = openView, error?: Error) => {
  const getAccessibleInstanceView = vi.fn(async () => {
    if (error) {
      throw error
    }
    return view
  })
  return {
    getAccessibleInstanceView,
    service: { getAccessibleInstanceView } as unknown as WorkflowInstanceService,
  }
}

const createApiClient = (overrides: {
  readJsonImpl?: (path: string) => Promise<unknown>
  requestImpl?: (path: string, options?: { body?: string }) => Promise<unknown>
} = {}) => {
  const readJson = vi.fn(async (path: string) => {
    if (overrides.readJsonImpl) {
      return overrides.readJsonImpl(path)
    }
    return { data: [] }
  })
  const request = vi.fn(async (path: string, options?: { body?: string }) => {
    if (overrides.requestImpl) {
      return overrides.requestImpl(path, options)
    }
    return {
      ok: true,
      json: async () => ({
        data: {
          id: 3,
          instance_id: 'instance-1',
          author_user_id: 'user-anna',
          body: 'hello',
          date_created: '2026-09-06T12:00:00.000Z',
        },
      }),
    }
  })
  return { readJson, request, apiClient: { readJson, request } as unknown as DirectusApiClient }
}

describe('CommentService', () => {
  it('lists comments in instance order after the access gate', async () => {
    const { service } = createWorkflowInstanceService()
    const { readJson, apiClient } = createApiClient({
      readJsonImpl: async () => ({
        data: [
          { id: 1, instance_id: 'instance-1', author_user_id: 'user-a', body: 'first', date_created: '2026-09-06T10:00:00' },
          { id: 2, instance_id: 'instance-1', author_user_id: 'user-b', body: 'second', date_created: '2026-09-06T11:00:00.000Z' },
        ],
      }),
    })
    const comments = new CommentService(apiClient, service)

    const result = await comments.listComments('instance-1', 'user-a')

    expect(service.getAccessibleInstanceView).toHaveBeenCalledWith('instance-1', 'user-a', { recordSeen: false })
    expect(readJson).toHaveBeenCalledWith(
      '/items/instance_comment',
      expect.objectContaining({
        query: expect.objectContaining({
          'filter[instance_id][_eq]': 'instance-1',
          sort: 'date_created,id',
        }),
      }),
      'Failed to load instance comments',
    )
    expect(result.map((comment) => comment.body)).toEqual(['first', 'second'])
    expect(result[0]?.createdAt).toBe('2026-09-06T10:00:00Z')
  })

  it('propagates the access gate denial without touching Directus items', async () => {
    const gateError = new AppError(403, 'WORKFLOW_ACCESS_DENIED', 'No access.')
    const { service } = createWorkflowInstanceService(openView, gateError)
    const { readJson, apiClient } = createApiClient()
    const comments = new CommentService(apiClient, service)

    await expect(comments.listComments('instance-1', 'user-stranger')).rejects.toMatchObject({
      code: 'WORKFLOW_ACCESS_DENIED',
    })
    expect(readJson).not.toHaveBeenCalled()
  })

  it('posts a trimmed comment and returns the created row', async () => {
    const { service } = createWorkflowInstanceService()
    const { request, apiClient } = createApiClient()
    const comments = new CommentService(apiClient, service)

    const created = await comments.postComment('instance-1', 'user-anna', '  hello  ')

    expect(request).toHaveBeenCalledTimes(1)
    const [path, options] = request.mock.calls[0] as [string, { body?: string }]
    expect(path).toBe('/items/instance_comment')
    expect(JSON.parse(options.body ?? '{}')).toMatchObject({
      instance_id: 'instance-1',
      author_user_id: 'user-anna',
      body: 'hello',
    })
    expect(created).toMatchObject({ id: 3, instanceId: 'instance-1', body: 'hello' })
  })

  it('rejects empty and oversized bodies before the gate', async () => {
    const { service } = createWorkflowInstanceService()
    const { request, apiClient } = createApiClient()
    const comments = new CommentService(apiClient, service)

    await expect(comments.postComment('instance-1', 'user-anna', '   ')).rejects.toMatchObject({
      code: 'COMMENT_BODY_REQUIRED',
    })
    await expect(comments.postComment('instance-1', 'user-anna', 'x'.repeat(2001))).rejects.toMatchObject({
      code: 'COMMENT_BODY_TOO_LONG',
    })
    expect(service.getAccessibleInstanceView).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
  })

  it('blocks posting on closed instances', async () => {
    const { service } = createWorkflowInstanceService(closedView)
    const { request, apiClient } = createApiClient()
    const comments = new CommentService(apiClient, service)

    await expect(comments.postComment('instance-1', 'user-anna', 'late note')).rejects.toMatchObject({
      code: 'COMMENT_INSTANCE_CLOSED',
    })
    expect(request).not.toHaveBeenCalled()
  })
})
