import { describe, expect, it, vi } from 'vitest'
import { AssignmentPresetService } from '../modules/assignments/assignmentPresetService.js'
import type { DirectusApiClient } from '../modules/directus/directusApiClient.js'

const templatePayload = {
  roles: [
    { roleName: 'beado', displayName: 'Beadó', cardinality: 'single', required: true },
    { roleName: 'vezeto', displayName: 'Vezető', cardinality: 'single', required: true },
  ],
  schema_json: { title: 'Demo' },
  ui_schema_json: {},
  states: [
    { index: 0, name: 'Draft', actor: 'beado', ownerRoleName: 'beado' },
    { index: 1, name: 'Approval', actor: 'vezeto', ownerRoleName: 'vezeto' },
  ],
}

const selection = {
  type: 'user',
  sourceId: 'user-anna',
  sourceLabel: 'Anna Kovács',
  actorIds: ['user-anna'],
}

const createApiClient = (overrides: {
  readJsonImpl?: (path: string) => Promise<unknown>
  requestImpl?: (path: string, options?: { body?: string }) => Promise<unknown>
} = {}) => {
  const readJson = vi.fn(async (path: string) => {
    if (overrides.readJsonImpl) {
      return overrides.readJsonImpl(path)
    }
    if (path.startsWith('/items/template/')) {
      return { data: { id: 'template-1', raw_schema_version: { template_raw_schema: templatePayload } } }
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
          owner_user_id: 'user-anna',
          template_id: 'template-1',
          name: 'Standard',
          is_public: false,
          assignments: { vezeto: selection },
          date_created: '2026-09-06T10:00:00.000Z',
          date_updated: '2026-09-06T10:00:00.000Z',
        },
      }),
    }
  })
  return { readJson, request, apiClient: { readJson, request } as unknown as DirectusApiClient }
}

describe('AssignmentPresetService', () => {
  it('lists own and public presets for a template', async () => {
    const { readJson, apiClient } = createApiClient()
    const service = new AssignmentPresetService(apiClient)

    const presets = await service.listPresets('user-anna', 'template-1')

    expect(presets).toHaveLength(0)
    const firstCall = readJson.mock.calls[0] as unknown as [string, { query?: Record<string, unknown> }]
    expect(firstCall[1]?.query).toMatchObject({
      'filter[template_id][_eq]': 'template-1',
      'filter[_or][0][owner_user_id][_eq]': 'user-anna',
      'filter[_or][1][is_public][_eq]': true,
    })
  })

  it('rejects listing without a template id', async () => {
    const { apiClient } = createApiClient()
    const service = new AssignmentPresetService(apiClient)

    await expect(service.listPresets('user-anna', '  ')).rejects.toMatchObject({
      code: 'PRESET_TEMPLATE_ID_REQUIRED',
    })
  })

  it('creates presets after validating roles against the template', async () => {
    const { request, apiClient } = createApiClient()
    const service = new AssignmentPresetService(apiClient)

    const preset = await service.createPreset('user-anna', {
      templateId: 'template-1',
      name: '  Standard  ',
      isPublic: true,
      assignments: { vezeto: selection },
    })

    expect(preset).toMatchObject({ id: 3, name: 'Standard', templateId: 'template-1' })
    const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body ?? '{}')) as Record<string, unknown>
    expect(body).toMatchObject({
      owner_user_id: 'user-anna',
      template_id: 'template-1',
      name: 'Standard',
      is_public: true,
    })
  })

  it('rejects unknown roles and malformed selections', async () => {
    const { apiClient } = createApiClient()
    const service = new AssignmentPresetService(apiClient)

    await expect(
      service.createPreset('user-anna', {
        templateId: 'template-1',
        name: 'Bad role',
        assignments: { ghost: selection },
      }),
    ).rejects.toMatchObject({ code: 'PRESET_ROLE_UNKNOWN' })

    await expect(
      service.createPreset('user-anna', {
        templateId: 'template-1',
        name: 'Bad selection',
        assignments: { vezeto: { type: 'user', sourceId: '', actorIds: [] } },
      }),
    ).rejects.toMatchObject({ code: 'PRESET_ASSIGNMENT_INVALID' })

    await expect(
      service.createPreset('user-anna', { templateId: 'template-1', name: 'Empty', assignments: {} }),
    ).rejects.toMatchObject({ code: 'PRESET_ASSIGNMENTS_REQUIRED' })
  })

  it('maps missing templates to a not-found error', async () => {
    const { apiClient } = createApiClient({
      readJsonImpl: async () => ({ data: null }),
    })
    const service = new AssignmentPresetService(apiClient)

    await expect(
      service.createPreset('user-anna', {
        templateId: 'missing',
        name: 'Standard',
        assignments: { vezeto: selection },
      }),
    ).rejects.toMatchObject({ code: 'WORKFLOW_TEMPLATE_NOT_FOUND' })
  })

  it('blocks updates and deletes from non-owners', async () => {
    const { apiClient } = createApiClient({
      readJsonImpl: async (path) => {
        if (path.startsWith('/items/template/')) {
          return { data: { id: 'template-1', raw_schema_version: { template_raw_schema: templatePayload } } }
        }
        return {
          data: {
            id: 9,
            owner_user_id: 'user-other',
            template_id: 'template-1',
            name: 'Other',
            is_public: false,
            assignments: { vezeto: selection },
            date_created: '',
            date_updated: '',
          },
        }
      },
    })
    const service = new AssignmentPresetService(apiClient)

    await expect(service.updatePreset(9, 'user-anna', false, { name: 'Hijack' })).rejects.toMatchObject({
      code: 'PRESET_FORBIDDEN',
    })
    await expect(service.deletePreset(9, 'user-anna', false)).rejects.toMatchObject({
      code: 'PRESET_FORBIDDEN',
    })
  })

  it('lets admins update foreign presets', async () => {
    const { request, apiClient } = createApiClient({
      readJsonImpl: async (path) => {
        if (path.startsWith('/items/template/')) {
          return { data: { id: 'template-1', raw_schema_version: { template_raw_schema: templatePayload } } }
        }
        return {
          data: {
            id: 9,
            owner_user_id: 'user-other',
            template_id: 'template-1',
            name: 'Other',
            is_public: false,
            assignments: { vezeto: selection },
            date_created: '',
            date_updated: '',
          },
        }
      },
    })
    const service = new AssignmentPresetService(apiClient)

    const updated = await service.updatePreset(9, 'user-admin', true, { isPublic: true })

    expect(updated.id).toBe(3)
    expect(request).toHaveBeenCalledWith(
      '/items/assignment_preset/9',
      expect.objectContaining({ method: 'PATCH' }),
    )
    const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body ?? '{}')) as Record<string, unknown>
    expect(body).toMatchObject({ is_public: true })
  })

  it('deletes own presets', async () => {
    const { request, apiClient } = createApiClient({
      readJsonImpl: async (path) => {
        if (path.startsWith('/items/template/')) {
          return { data: { id: 'template-1', raw_schema_version: { template_raw_schema: templatePayload } } }
        }
        return {
          data: {
            id: 9,
            owner_user_id: 'user-anna',
            template_id: 'template-1',
            name: 'Mine',
            is_public: false,
            assignments: { vezeto: selection },
            date_created: '',
            date_updated: '',
          },
        }
      },
      requestImpl: async () => ({ ok: true, json: async () => ({}) }),
    })
    const service = new AssignmentPresetService(apiClient)

    await service.deletePreset(9, 'user-anna', false)

    expect(request).toHaveBeenCalledWith(
      '/items/assignment_preset/9',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })
})
