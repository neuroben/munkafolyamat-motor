import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  bulkAssignAdminTags,
  deleteAdminUserAvatar,
  getAdminUserActivity,
  getAdminUsersPage,
  setAdminUserTags,
} from './adminUsers'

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

describe('adminUsers api', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('serializes the paginated admin users query into the backend contract', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe(
        '/api/admin/users?search=primus&status=active&department=1%2C2&project=7&page=3&perPage=50&sortBy=email&sortDir=desc',
      )

      return createJsonResponse({
        data: {
          items: [],
          total: 0,
          page: 3,
          perPage: 50,
        },
      })
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await getAdminUsersPage({
      search: 'primus',
      status: 'active',
      departmentIds: ['1', '2', '2'],
      projectIds: ['7'],
      page: 3,
      perPage: 50,
      sortBy: 'email',
      sortDir: 'desc',
    })

    expect(result.page).toBe(3)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('updates user tags through the dynamic tag type endpoint', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/admin/users/user-12/tags/department')
      expect(init).toEqual(
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ targetIds: ['10', '11'] }),
        }),
      )

      return createJsonResponse({ success: true })
    })

    vi.stubGlobal('fetch', fetchMock)

    await setAdminUserTags('user-12', 'department', ['10', '11'])

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('posts bulk tag assignments with the selected users and tag ids', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/admin/users/bulk/tag-assign')
      expect(init).toEqual(
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            userIds: ['u-1', 'u-2'],
            tagTypeKey: 'project',
            tagIds: ['p-3'],
          }),
        }),
      )

      return createJsonResponse({ success: true })
    })

    vi.stubGlobal('fetch', fetchMock)

    await bulkAssignAdminTags({
      userIds: ['u-1', 'u-2'],
      tagTypeKey: 'project',
      tagIds: ['p-3'],
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('posts bulk tag removals with the remove operation', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/admin/users/bulk/tag-assign')
      expect(init).toEqual(
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            userIds: ['u-3'],
            tagTypeKey: 'department',
            tagIds: ['d-9', 'd-10'],
            operation: 'remove',
          }),
        }),
      )

      return createJsonResponse({ success: true })
    })

    vi.stubGlobal('fetch', fetchMock)

    await bulkAssignAdminTags({
      userIds: ['u-3'],
      tagTypeKey: 'department',
      tagIds: ['d-9', 'd-10'],
      operation: 'remove',
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('calls the avatar delete endpoint without sending a json body', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/admin/users/user-77/avatar')
      expect(init).toEqual(expect.objectContaining({ method: 'DELETE' }))
      expect(init?.headers).toBeUndefined()

      return createJsonResponse({ success: true })
    })

    vi.stubGlobal('fetch', fetchMock)

    await deleteAdminUserAvatar('user-77')

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('loads paginated activity rows with the includeRelated query flag', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe('/api/admin/users/user-9/activity?includeRelated=1&page=2&perPage=25')

      return createJsonResponse({
        data: {
          items: [],
          total: 31,
          page: 2,
          perPage: 25,
        },
      })
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await getAdminUserActivity('user-9', {
      includeRelatedInstances: true,
      page: 2,
      perPage: 25,
    })

    expect(result.total).toBe(31)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
