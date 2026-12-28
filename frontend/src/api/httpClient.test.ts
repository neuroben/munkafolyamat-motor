import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../utils/apiError'
import { gatewayData, gatewayFetch } from './httpClient'

describe('httpClient', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sends gateway requests with the session cookie', async () => {
    let calledUrl: unknown
    let calledInit: unknown
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calledUrl = input
      calledInit = init
      return new Response(JSON.stringify({ data: [] }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    await gatewayFetch('/directory/users', { method: 'GET' })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(calledUrl)).toBe('/api/directory/users')
    expect(calledInit).toEqual(expect.objectContaining({ credentials: 'include' }))
  })

  it('surfaces backend failures as ApiError with code', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: 'WORKFLOW_ACCESS_DENIED', message: 'No access' }), {
          status: 403,
        }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const failure = await gatewayData('/workflow-instances/x', 'Fetch failed').catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(ApiError)
    expect((failure as ApiError).statusCode).toBe(403)
    expect((failure as ApiError).code).toBe('WORKFLOW_ACCESS_DENIED')
  })
})
