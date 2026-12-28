import { afterEach, describe, expect, it, vi } from 'vitest'
import { RoleAssignmentSelection } from '../types'
import {
  createAssignmentPreset,
  deleteAssignmentPreset,
  listAssignmentPresets,
  updateAssignmentPreset,
} from './assignmentPresets'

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

const selection: RoleAssignmentSelection = {
  type: 'user',
  sourceId: 'user-anna',
  sourceLabel: 'Anna Kovács',
  actorIds: ['user-anna'],
}

describe('assignmentPresets api', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists presets for a template through the gateway endpoint', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/assignment-presets?templateId=template-1')
      expect(init).toEqual(expect.objectContaining({ method: 'GET' }))

      return createJsonResponse({ data: [] })
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await listAssignmentPresets('template-1')

    expect(result).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('creates presets with the gateway contract', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/assignment-presets')
      expect(init).toEqual(expect.objectContaining({ method: 'POST' }))
      expect(JSON.parse(String(init?.body ?? '{}'))).toMatchObject({
        templateId: 'template-1',
        name: 'Standard',
        isPublic: true,
      })

      return createJsonResponse({
        data: {
          id: 3,
          ownerUserId: 'user-anna',
          templateId: 'template-1',
          name: 'Standard',
          isPublic: true,
          assignments: { vezeto: selection },
          dateCreated: '',
          dateUpdated: '',
        },
      })
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await createAssignmentPreset({
      templateId: 'template-1',
      name: 'Standard',
      isPublic: true,
      assignments: { vezeto: selection },
    })

    expect(result).toMatchObject({ id: 3, name: 'Standard', isPublic: true })
  })

  it('updates and deletes presets by id', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (init?.method === 'PATCH') {
        expect(url).toBe('/api/assignment-presets/9')
        expect(JSON.parse(String(init?.body ?? '{}'))).toMatchObject({ isPublic: false })
        return createJsonResponse({
          data: {
            id: 9,
            ownerUserId: 'user-anna',
            templateId: 'template-1',
            name: 'Standard',
            isPublic: false,
            assignments: {},
            dateCreated: '',
            dateUpdated: '',
          },
        })
      }

      expect(url).toBe('/api/assignment-presets/9')
      expect(init).toEqual(expect.objectContaining({ method: 'DELETE' }))
      return createJsonResponse({ data: { deleted: 9 } })
    })

    vi.stubGlobal('fetch', fetchMock)

    const updated = await updateAssignmentPreset(9, { isPublic: false })
    expect(updated.isPublic).toBe(false)

    const deleted = await deleteAssignmentPreset(9)
    expect(deleted).toEqual({ deleted: 9 })
  })
})
