import { afterEach, describe, expect, it, vi } from 'vitest'
import { getInstanceComments, postInstanceComment } from './instanceComments'

type MockFetchResponse = {
  ok: boolean
  status?: number
  json: () => Promise<unknown>
}

const createJsonResponse = (data: unknown, ok = true, status = 200): MockFetchResponse => ({
  ok,
  status,
  json: async () => data,
})

describe('instanceComments api', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('loads comments through the gateway endpoint', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/workflow-instances/instance-1/comments')
      expect(init).toEqual(expect.objectContaining({ method: 'GET' }))

      return createJsonResponse({
        data: [
          { id: 1, instanceId: 'instance-1', authorUserId: 'user-a', body: 'first', createdAt: '2026-09-06T10:00:00.000Z' },
        ],
      })
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await getInstanceComments('instance-1')

    expect(result).toEqual([
      { id: 1, instanceId: 'instance-1', authorUserId: 'user-a', body: 'first', createdAt: '2026-09-06T10:00:00.000Z' },
    ])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('normalizes missing fields to empty values', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => createJsonResponse({ data: [{}] })),
    )

    const result = await getInstanceComments('instance-1')

    expect(result).toEqual([
      { id: NaN, instanceId: '', authorUserId: '', body: '', createdAt: '' },
    ])
  })

  it('posts a comment with a POST contract', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/workflow-instances/instance-1/comments')
      expect(init).toEqual(expect.objectContaining({ method: 'POST' }))
      expect(JSON.parse(String(init?.body))).toEqual({ body: 'hello' })

      return createJsonResponse(
        {
          data: { id: 3, instanceId: 'instance-1', authorUserId: 'user-a', body: 'hello', createdAt: '2026-09-06T12:00:00.000Z' },
        },
        true,
        201,
      )
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await postInstanceComment('instance-1', 'hello')

    expect(result.body).toBe('hello')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
