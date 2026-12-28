import { describe, expect, it, vi } from 'vitest'
import type { DirectusApiClient } from '../modules/directus/directusApiClient.js'
import { TemplateReadService } from '../modules/workflow/templateReadService.js'
import { AppError } from '../shared/errors.js'

const storedTemplate = {
  id: 'template-1',
  title: 'Beszerzés',
  description: 'Leírás',
  user_created: 'user-1',
  date_created: '2026-11-07T10:00:00.000Z',
  raw_schema_version: {
    id: 'version-1',
    version_number: 3,
    template_raw_schema: {
      roles: [{ roleName: 'beado' }],
      states: [{ index: 0 }],
      defaultAssignments: { beado: { type: 'user' } },
      field_rules: [{ roleName: 'beado', permission: 'write' }],
      role_transition_settings: [{ roleName: 'beado', allowStatusJump: true }],
    },
    permission_schema: {
      field_rules: [{ roleName: 'beado', permission: 'write' }],
    },
  },
}

const createService = (readJson: (...args: never[]) => unknown) =>
  new TemplateReadService({ readJson } as unknown as DirectusApiClient)

describe('TemplateReadService', () => {
  it('lists templates with a fixed field list', async () => {
    const readJson = vi.fn(async () => ({ data: [storedTemplate], meta: { filter_count: 41 } }))

    const templates = await createService(readJson).listTemplates()

    expect(templates).toEqual({ data: [{
      id: 'template-1',
      title: 'Beszerzés',
      description: 'Leírás',
      user_created: 'user-1',
      date_created: '2026-11-07T10:00:00.000Z',
    }], total: 41, page: 1, perPage: 20 })
    expect(readJson).toHaveBeenCalledWith(
      '/items/template',
      { query: { fields: 'id,title,description,user_created,date_created', limit: 20, offset: 0, sort: 'title,id', meta: 'filter_count' } },
      expect.any(String),
    )
  })

  it('applies a fixed title/description search before pagination and uses the filtered total', async () => {
    const readJson = vi.fn(async () => ({ data: [storedTemplate], meta: { filter_count: 21 } }))
    const result = await createService(readJson).listTemplates({ page: 2, search: ' Beszerzés ' })
    expect(result).toMatchObject({ total: 21, page: 2, perPage: 20 })
    expect(readJson).toHaveBeenCalledWith('/items/template', { query: expect.objectContaining({
      limit: 20, offset: 20, filter: JSON.stringify({ _or: [
        { title: { _icontains: 'Beszerzés' } }, { description: { _icontains: 'Beszerzés' } },
      ] }),
    }) }, expect.any(String))
  })

  it('bounds page sizes and handles an empty last page', async () => {
    const readJson = vi.fn(async () => ({ data: [], meta: { filter_count: 0 } }))
    expect(await createService(readJson).listTemplates({ page: -1, perPage: 9999 })).toEqual({ data: [], total: 0, page: 1, perPage: 100 })
    expect(readJson).toHaveBeenCalledWith('/items/template', { query: expect.objectContaining({ limit: 100, offset: 0 }) }, expect.any(String))
  })

  it('leaves permission data out of the template users can read', async () => {
    const template = await createService(vi.fn(async () => ({ data: storedTemplate }))).getTemplate('template-1')
    const version = template.raw_schema_version

    expect(version).not.toHaveProperty('permission_schema')
    expect(version?.template_raw_schema).toEqual({
      roles: [{ roleName: 'beado' }],
      states: [{ index: 0 }],
      defaultAssignments: { beado: { type: 'user' } },
    })
    expect(JSON.stringify(template)).not.toContain('allowStatusJump')
    expect(JSON.stringify(template)).not.toContain('field_rules')
  })

  it('keeps the permission data for editors', async () => {
    const template = await createService(vi.fn(async () => ({ data: storedTemplate }))).getTemplateForEditing('template-1')

    expect(template.raw_schema_version?.permission_schema).toEqual(storedTemplate.raw_schema_version.permission_schema)
    expect(template.raw_schema_version?.template_raw_schema).toEqual(storedTemplate.raw_schema_version.template_raw_schema)
  })

  it('handles a template without an active version', async () => {
    const template = await createService(vi.fn(async () => ({
      data: { ...storedTemplate, raw_schema_version: null },
    }))).getTemplate('template-1')

    expect(template.raw_schema_version).toBeNull()
  })

  it.each([400, 403, 404])('answers 404 when Directus answers %s', async (status) => {
    const service = createService(vi.fn(async () => {
      throw new AppError(status, 'DIRECTUS_REQUEST_FAILED', 'failed')
    }))

    await expect(service.getTemplate('unknown')).rejects.toMatchObject({
      statusCode: 404,
      code: 'WORKFLOW_TEMPLATE_NOT_FOUND',
    })
  })

  it('does not hide a Directus outage', async () => {
    const service = createService(vi.fn(async () => {
      throw new AppError(502, 'DIRECTUS_REQUEST_FAILED', 'failed')
    }))

    await expect(service.getTemplate('template-1')).rejects.toMatchObject({ statusCode: 502 })
  })
})
