import { Template, TemplateDraftPayload, TemplateVersion } from '../types'
import { readIdValue, toActorIdList } from './workflowInstanceUtils'

export interface InstanceDisplayItem {
  key: string
  value: string
  multiline?: boolean
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const mergeFormData = (
  base: Record<string, unknown>,
  patch: Record<string, unknown>
): Record<string, unknown> => {
  const result: Record<string, unknown> = { ...base }

  for (const [key, patchValue] of Object.entries(patch)) {
    if (isPlainObject(patchValue) && isPlainObject(result[key])) {
      result[key] = mergeFormData(result[key] as Record<string, unknown>, patchValue)
      continue
    }

    result[key] = patchValue
  }

  return result
}

export const getInstanceHistoryEntries = (instance: Record<string, unknown> | null): Array<Record<string, unknown>> => {
  if (!instance) {
    return []
  }

  if (Array.isArray(instance.instance_history)) {
    return instance.instance_history as Array<Record<string, unknown>>
  }

  if (Array.isArray(instance.state_history)) {
    return instance.state_history as Array<Record<string, unknown>>
  }

  return []
}

export const getLatestFormDataUpToState = (instance: Record<string, unknown> | null): Record<string, unknown> => {
  if (!instance) {
    return {}
  }

  const history = getInstanceHistoryEntries(instance)
  let mergedData: Record<string, unknown> = {}

  for (const entry of history) {
    const changedFields = entry.changedFields
    if (isPlainObject(changedFields)) {
      mergedData = mergeFormData(mergedData, changedFields)
      continue
    }

    const entryFormData = entry.formData
    if (isPlainObject(entryFormData)) {
      mergedData = { ...(entryFormData as Record<string, unknown>) }
    }
  }

  return mergedData
}

export const resolveTemplateIdFromInstance = (instanceResponse: Record<string, unknown>): string => {
  const rawTemplateField = instanceResponse?.template_id ?? instanceResponse?.template

  return readIdValue(rawTemplateField)
}

export const resolveRawSchemaVersionId = (templateResponse: Record<string, unknown>): string => {
  const rawSchemaVersionField = templateResponse?.raw_schema_version

  if (typeof rawSchemaVersionField === 'string') {
    return rawSchemaVersionField
  }

  if (typeof rawSchemaVersionField === 'object' && rawSchemaVersionField !== null) {
    return String((rawSchemaVersionField as { id?: unknown }).id ?? '')
  }

  return ''
}

export const mapTemplateAndVersion = (
  templateResponse: Record<string, unknown>,
  rawSchemaVersion: Record<string, unknown>,
  resolvedTemplateId: string,
  rawSchemaVersionId: string,
  payloadWithRules: TemplateDraftPayload
): { template: Template; activeVersion: TemplateVersion } => {
  const mappedRoles = (payloadWithRules.roles ?? []).map((role) => ({
    name: role.roleName,
    label: role.displayName,
    cardinality: role.cardinality,
    required: role.required
  }))

  const mappedStates = (payloadWithRules.states ?? []).map((state) => ({
    index: Number(state.index ?? 0),
    name: String(state.name ?? ''),
    actor: String(state.actor ?? ''),
    ownerRoleName: typeof state.ownerRoleName === 'string' ? state.ownerRoleName : undefined,
    isTerminal: state.isTerminal === true,
  }))

  const activeVersion: TemplateVersion = {
    id: String(rawSchemaVersion?.id ?? rawSchemaVersionId),
    templateId: String(templateResponse?.id ?? resolvedTemplateId),
    version: Number(rawSchemaVersion?.version_number ?? 0),
    schema_json: payloadWithRules.schema_json ?? {},
    ui_schema_json: payloadWithRules.ui_schema_json ?? {},
    roles_json: mappedRoles,
    states_json: mappedStates,
    user_created: String(rawSchemaVersion?.user_created ?? templateResponse?.user_created ?? 'unknown'),
    date_created: String(rawSchemaVersion?.date_created ?? templateResponse?.date_created ?? new Date().toISOString()),
    notes: 'Loaded from raw schema version'
  }

  const template: Template = {
    id: String(templateResponse?.id ?? resolvedTemplateId),
    title: String(templateResponse?.title ?? 'Untitled Template'),
    description: String(templateResponse?.description ?? ''),
    templateVersion: activeVersion,
    user_created: String(templateResponse?.user_created ?? 'unknown'),
    date_created: String(templateResponse?.date_created ?? new Date().toISOString()),
    date_updated: typeof templateResponse?.date_updated === 'string' ? templateResponse.date_updated : undefined
  }

  return { template, activeVersion }
}

export const buildInstanceDisplayItems = (
  instanceData: Record<string, unknown> | null,
  formatUserSummaryById: (userId: string) => string
): InstanceDisplayItem[] => {
  if (!instanceData) {
    return []
  }

  return Object.entries(instanceData)
    .filter(([key, value]) => {
      if (key === 'state_history' || key === 'instance_history') {
        return false
      }

      return value !== null && value !== undefined && String(value).trim() !== ''
    })
    .map(([key, value]) => {
      if (key === 'actors' && typeof value === 'object' && value !== null) {
        const actorsValue = value as { states?: unknown }
        const states = Array.isArray(actorsValue.states)
          ? (actorsValue.states as Array<Record<string, unknown>>)
          : []

        if (states.length === 0) {
          return { key, value: '-' }
        }

        const lines = states.map((state, index) => {
          const stateName = typeof state.name === 'string' ? state.name : `State ${index}`
          const ownerRoleName = typeof state.ownerRoleName === 'string' ? state.ownerRoleName.trim() : ''
          const assignmentType =
            state.assignmentType === 'user' || state.assignmentType === 'group' || state.assignmentType === 'department' || state.assignmentType === 'project'
              ? state.assignmentType
              : ''
          const assignmentSourceLabel = typeof state.assignmentSourceLabel === 'string' ? state.assignmentSourceLabel.trim() : ''
          const actorIds = toActorIdList(state.actor)
          const actorDisplay = actorIds.length > 0
            ? actorIds.map((actorId) => formatUserSummaryById(actorId)).join(', ')
            : '-'
          const stateSuffix = ownerRoleName ? ` [${ownerRoleName}]` : ''
          const assignmentPrefix =
            assignmentType && assignmentType !== 'user' && assignmentSourceLabel
              ? `${assignmentSourceLabel} (${assignmentType}) -> `
              : ''
          return `${stateName}${stateSuffix}: ${assignmentPrefix}${actorDisplay}`
        })

        return { key, value: lines.join('\n'), multiline: true }
      }

      if (typeof value === 'object') {
        return { key, value: JSON.stringify(value, null, 2), multiline: true }
      }

      return { key, value: String(value) }
    })
}
