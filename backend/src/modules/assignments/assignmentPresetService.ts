import { AppError } from '../../shared/errors.js'
import { assertDirectusOk, type DirectusApiClient } from '../directus/directusApiClient.js'
import { normalizeTemplateDraftPayload } from '../workflow/workflowAccess.js'
import { isRoleAssignmentSelection, type RoleAssignmentSelection } from '../workflow/types.js'

export type AssignmentPresetMap = Record<string, RoleAssignmentSelection>

export interface AssignmentPreset {
  id: number
  ownerUserId: string
  templateId: string
  name: string
  isPublic: boolean
  assignments: AssignmentPresetMap
  dateCreated: string
  dateUpdated: string
}

export interface AssignmentPresetInput {
  templateId: unknown
  name: unknown
  isPublic?: unknown
  assignments: unknown
}

export interface AssignmentPresetPatch {
  name?: unknown
  isPublic?: unknown
  assignments?: unknown
}

interface AssignmentPresetRowsResponse {
  data?: Array<Record<string, unknown>>
  meta?: { filter_count?: number; total_count?: number }
}

interface AssignmentPresetRowResponse {
  data?: Record<string, unknown>
}

const COLLECTION = 'assignment_preset'

const PRESET_FIELDS = 'id,owner_user_id,template_id,name,is_public,assignments,date_created,date_updated'

const MAX_NAME_LENGTH = 255

const normalizeText = (value: unknown): string => (typeof value === 'string' ? value : '')

const toPreset = (record: Record<string, unknown>): AssignmentPreset => {
  const assignments = record.assignments
  const assignmentMap: AssignmentPresetMap = {}
  if (assignments && typeof assignments === 'object' && !Array.isArray(assignments)) {
    for (const [roleName, selection] of Object.entries(assignments as Record<string, unknown>)) {
      if (isRoleAssignmentSelection(selection)) {
        assignmentMap[roleName] = selection
      }
    }
  }

  return {
    id: typeof record.id === 'number' ? record.id : Number(record.id ?? 0),
    ownerUserId: normalizeText(record.owner_user_id),
    templateId: normalizeText(record.template_id),
    name: normalizeText(record.name),
    isPublic: record.is_public === true,
    assignments: assignmentMap,
    dateCreated: normalizeText(record.date_created),
    dateUpdated: normalizeText(record.date_updated),
  }
}

export class AssignmentPresetService {
  constructor(private readonly apiClient: DirectusApiClient) {}

  async listPresets(userId: string, templateId: string): Promise<AssignmentPreset[]> {
    const template = templateId.trim()
    if (!template) {
      throw new AppError(400, 'PRESET_TEMPLATE_ID_REQUIRED', 'A template id is required to list assignment presets.')
    }

    const payload = await this.apiClient.readJson<AssignmentPresetRowsResponse>(
      `/items/${COLLECTION}`,
      {
        query: {
          fields: PRESET_FIELDS,
          sort: 'name',
          limit: 200,
          'filter[template_id][_eq]': template,
          'filter[_or][0][owner_user_id][_eq]': userId,
          'filter[_or][1][is_public][_eq]': true,
        },
      },
      'Failed to list assignment presets',
    )

    return (payload.data ?? []).map((record) => toPreset(record))
  }

  async createPreset(ownerUserId: string, input: AssignmentPresetInput): Promise<AssignmentPreset> {
    const templateId = normalizeText(input.templateId).trim()
    if (!templateId) {
      throw new AppError(400, 'PRESET_TEMPLATE_ID_REQUIRED', 'A template id is required to save an assignment preset.')
    }
    const name = normalizeText(input.name).trim()
    if (!name) {
      throw new AppError(400, 'PRESET_NAME_REQUIRED', 'Assignment presets need a name.')
    }
    if (name.length > MAX_NAME_LENGTH) {
      throw new AppError(400, 'PRESET_NAME_TOO_LONG', `Preset names must be at most ${MAX_NAME_LENGTH} characters.`)
    }

    const roleNames = await this.resolveTemplateRoleNames(templateId)
    const assignments = this.validateAssignments(roleNames, input.assignments)

    const response = await this.apiClient.request(`/items/${COLLECTION}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        owner_user_id: ownerUserId,
        template_id: templateId,
        name,
        is_public: input.isPublic === true,
        assignments,
      }),
    })
    const created = await this.readRowResponse(response, 'Failed to save assignment preset')
    return toPreset(created)
  }

  async updatePreset(presetId: number, userId: string, isAdmin: boolean, patch: AssignmentPresetPatch): Promise<AssignmentPreset> {
    const row = await this.loadPreset(presetId)
    this.assertCanWrite(row, userId, isAdmin)

    const body: Record<string, unknown> = { date_updated: new Date().toISOString() }
    if (patch.name !== undefined) {
      const name = normalizeText(patch.name).trim()
      if (!name) {
        throw new AppError(400, 'PRESET_NAME_REQUIRED', 'Assignment presets need a name.')
      }
      if (name.length > MAX_NAME_LENGTH) {
        throw new AppError(400, 'PRESET_NAME_TOO_LONG', `Preset names must be at most ${MAX_NAME_LENGTH} characters.`)
      }
      body.name = name
    }
    if (patch.isPublic !== undefined) {
      body.is_public = patch.isPublic === true
    }
    if (patch.assignments !== undefined) {
      const roleNames = await this.resolveTemplateRoleNames(row.templateId)
      body.assignments = this.validateAssignments(roleNames, patch.assignments)
    }
    if (Object.keys(body).length === 1) {
      return row
    }

    const response = await this.apiClient.request(`/items/${COLLECTION}/${presetId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const updated = await this.readRowResponse(response, 'Failed to update assignment preset')
    return toPreset(updated)
  }

  async deletePreset(presetId: number, userId: string, isAdmin: boolean): Promise<void> {
    const row = await this.loadPreset(presetId)
    this.assertCanWrite(row, userId, isAdmin)

    const response = await this.apiClient.request(`/items/${COLLECTION}/${presetId}`, {
      method: 'DELETE',
    })
    await assertDirectusOk(response, 'Failed to delete assignment preset')
  }

  private assertCanWrite(row: AssignmentPreset, userId: string, isAdmin: boolean): void {
    if (row.ownerUserId !== userId && !isAdmin) {
      throw new AppError(403, 'PRESET_FORBIDDEN', 'Only the preset owner or an administrator can change this preset.')
    }
  }

  private async loadPreset(presetId: number): Promise<AssignmentPreset> {
    if (!Number.isInteger(presetId) || presetId <= 0) {
      throw new AppError(404, 'PRESET_NOT_FOUND', 'Assignment preset was not found.')
    }

    const payload = await this.apiClient.readJson<AssignmentPresetRowResponse>(
      `/items/${COLLECTION}/${presetId}`,
      { query: { fields: PRESET_FIELDS } },
      'Failed to load assignment preset',
    ).catch((error: unknown) => {
      if (error instanceof AppError && error.statusCode === 404) {
        throw new AppError(404, 'PRESET_NOT_FOUND', 'Assignment preset was not found.')
      }
      throw error
    })
    if (!payload.data || typeof payload.data !== 'object') {
      throw new AppError(404, 'PRESET_NOT_FOUND', 'Assignment preset was not found.')
    }

    return toPreset(payload.data)
  }

  private validateAssignments(roleNames: Set<string>, assignments: unknown): AssignmentPresetMap {
    if (!assignments || typeof assignments !== 'object' || Array.isArray(assignments)) {
      throw new AppError(400, 'PRESET_ASSIGNMENTS_REQUIRED', 'Assignment presets need at least one role assignment.')
    }

    const entries = Object.entries(assignments as Record<string, unknown>)
    if (entries.length === 0) {
      throw new AppError(400, 'PRESET_ASSIGNMENTS_REQUIRED', 'Assignment presets need at least one role assignment.')
    }

    const validated: AssignmentPresetMap = {}
    for (const [roleName, selection] of entries) {
      if (!roleNames.has(roleName)) {
        throw new AppError(400, 'PRESET_ROLE_UNKNOWN', `Assignment preset targets unknown role ${roleName}.`)
      }
      if (!isRoleAssignmentSelection(selection)) {
        throw new AppError(400, 'PRESET_ASSIGNMENT_INVALID', `Assignment preset entry for role ${roleName} is invalid.`)
      }
      validated[roleName] = selection
    }

    return validated
  }

  private async resolveTemplateRoleNames(templateId: string): Promise<Set<string>> {
    const payload = await this.apiClient.readJson<{ data?: Record<string, unknown> }>(
      `/items/template/${encodeURIComponent(templateId)}`,
      { query: { fields: 'id,raw_schema_version.template_raw_schema' } },
      'Workflow template fetch failed',
    ).catch((error: unknown) => {
      if (error instanceof AppError && error.statusCode === 404) {
        throw new AppError(404, 'WORKFLOW_TEMPLATE_NOT_FOUND', 'Workflow template was not found.')
      }
      throw error
    })
    const template = payload.data
    if (!template || typeof template !== 'object') {
      throw new AppError(404, 'WORKFLOW_TEMPLATE_NOT_FOUND', 'Workflow template was not found.')
    }

    const version = template.raw_schema_version as Record<string, unknown> | undefined
    const rawSchema = version?.template_raw_schema
    if (!rawSchema || typeof rawSchema !== 'object' || Array.isArray(rawSchema)) {
      throw new AppError(500, 'WORKFLOW_DATA_INVALID', 'Workflow template schema is invalid.')
    }

    const normalized = normalizeTemplateDraftPayload(rawSchema as Parameters<typeof normalizeTemplateDraftPayload>[0])
    return new Set(normalized.roles.map((role) => role.roleName?.trim() ?? '').filter(Boolean))
  }

  private async readRowResponse(response: Response, fallbackMessage: string): Promise<Record<string, unknown>> {
    await assertDirectusOk(response, fallbackMessage)
    const payload = (await response.json()) as AssignmentPresetRowResponse
    if (!payload.data || typeof payload.data !== 'object') {
      throw new AppError(500, 'WORKFLOW_DATA_INVALID', fallbackMessage)
    }
    return payload.data
  }
}
