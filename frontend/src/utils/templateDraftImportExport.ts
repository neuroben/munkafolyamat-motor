import {
  RoleAssignmentSelection,
  StateCompletionPolicy,
  TemplateDraftPayload,
  TemplateRoleSlot,
  TemplateStateSlot,
  TemplateFieldRule,
} from '../types'
import { normalizeTemplateDraftPayloadForEditing } from './templateWorkflowUtils'

const isFieldPermission = (value: unknown): value is 'hidden' | 'read' | 'write' => {
  return value === 'hidden' || value === 'read' || value === 'write'
}

interface BuildTemplateDraftPayloadParams {
  roleSlots: TemplateRoleSlot[]
  stateSlots: TemplateStateSlot[]
  schemaText: string
  uiSchemaText: string
  defaultAssignments?: Record<string, RoleAssignmentSelection>
}

interface ParsedTemplateDraftData {
  payload: TemplateDraftPayload
  roleSlots: TemplateRoleSlot[]
  stateSlots: TemplateStateSlot[]
  schemaText: string
  uiSchemaText: string
  importWarnings: {
    submitterReplaced: boolean
    droppedRuleCount: number
    droppedTerminalCount: number
    droppedDefaultCount: number
  }
}

const BASE_ROLE_NAME = 'beado'
const BASE_ROLE_LABEL = 'Beadó'

const normalizeCardinality = (value: unknown): 'single' | 'multi' => {
  if (value === 'single') {
    return 'single'
  }

  if (value === 'multi' || value === 'multiple') {
    return 'multi'
  }

  throw new Error('Invalid role cardinality value. Use "single" or "multi".')
}

const normalizeRoleSlots = (slots: TemplateRoleSlot[]): TemplateRoleSlot[] => {
  const normalized = slots.map((slot, index) =>
    index === 0
      ? {
          name: BASE_ROLE_NAME,
          label: BASE_ROLE_LABEL,
          cardinality: 'single' as const,
          required: false
        }
      : {
          name: slot.name.trim(),
          label: slot.label.trim(),
          cardinality: slot.cardinality,
          required: slot.required
        }
  )

  if (normalized.length === 0) {
    return [{ name: BASE_ROLE_NAME, label: BASE_ROLE_LABEL, cardinality: 'single', required: false }]
  }

  return normalized
}

/**
 * More approvals than owners could never be collected. The editor keeps the
 * number while the owners are being replaced, so it is only lowered here.
 */
const limitThresholdToOwners = (state: TemplateStateSlot): TemplateStateSlot =>
  state.completionPolicy?.mode === 'at-least'
    ? {
        ...state,
        completionPolicy: {
          mode: 'at-least',
          threshold: Math.max(1, Math.min(state.completionPolicy.threshold ?? 1, state.ownerRoleNames?.length ?? 1)),
        },
      }
    : state

export const buildTemplateDraftPayload = ({
  roleSlots,
  stateSlots,
  schemaText,
  uiSchemaText,
  defaultAssignments,
}: BuildTemplateDraftPayloadParams): TemplateDraftPayload => {
  const parsedSchema = JSON.parse(schemaText) as Record<string, unknown>
  const parsedUiSchema = JSON.parse(uiSchemaText) as Record<string, unknown>
  const normalizedRoles = normalizeRoleSlots(roleSlots)
  return normalizeTemplateDraftPayloadForEditing({
    roles: normalizedRoles.map((slot) => ({
      roleName: slot.name.trim(),
      displayName: slot.label.trim(),
      cardinality: slot.cardinality,
      required: slot.required
    })),
    schema_json: parsedSchema,
    ui_schema_json: parsedUiSchema,
    states: stateSlots.map(limitThresholdToOwners),
    ...(defaultAssignments && Object.keys(defaultAssignments).length > 0 ? { defaultAssignments } : {}),
  })
}

export const copyTemplateDraftPayloadToClipboard = async (payload: TemplateDraftPayload): Promise<void> => {
  const text = JSON.stringify(payload, null, 2)

  if (!navigator.clipboard?.writeText) {
    throw new Error('Clipboard API is not available in this browser context.')
  }

  await navigator.clipboard.writeText(text)
}

const normalizeImportedCompletionPolicy = (value: unknown): StateCompletionPolicy => {
  const policy = (typeof value === 'object' && value !== null ? value : {}) as {
    mode?: unknown
    threshold?: unknown
  }
  const mode = policy.mode === 'any-of' || policy.mode === 'at-least' || policy.mode === 'all-of'
    ? policy.mode
    : 'all-of'

  if (mode !== 'at-least') {
    return { mode }
  }

  const threshold = Number(policy.threshold)
  return { mode, threshold: Number.isFinite(threshold) ? Math.max(1, Math.floor(threshold)) : 1 }
}

export const parseTemplateDraftImport = (rawText: string): ParsedTemplateDraftData => {
  const parsed = JSON.parse(rawText) as Record<string, unknown>

  const rawRoles = Array.isArray(parsed.roles) ? parsed.roles : []
  const rawStates = Array.isArray(parsed.states) ? parsed.states : []
  const rawRules = Array.isArray(parsed.field_rules) ? parsed.field_rules : []
  const { defaults: importedDefaults, droppedDefaultCount } = normalizeImportedDefaultAssignments(parsed.defaultAssignments)

  const firstRawRole = rawRoles[0] as Record<string, unknown> | undefined
  const submitterReplaced = typeof firstRawRole === 'object' && firstRawRole !== null
    && (typeof firstRawRole.roleName === 'string' ? firstRawRole.roleName.trim() : '') !== BASE_ROLE_NAME
  const droppedTerminalCount = rawStates.filter((item) => {
    const state = item as Record<string, unknown>
    return state.isTerminal === true
  }).length

  const parsedRoleSlots: TemplateRoleSlot[] = rawRoles.map((item, index) => {
    const role = item as Record<string, unknown>
    const roleName = typeof role.roleName === 'string' ? role.roleName.trim() : ''
    const displayName = typeof role.displayName === 'string' ? role.displayName.trim() : ''

    if (!roleName) {
      throw new Error(`Role #${index + 1}: roleName is required.`)
    }

    if (!displayName) {
      throw new Error(`Role #${index + 1}: displayName is required.`)
    }

    return {
      name: roleName,
      label: displayName,
      cardinality: normalizeCardinality(role.cardinality),
      required: Boolean(role.required)
    }
  })

  const roleSlots = normalizeRoleSlots(parsedRoleSlots)

  const parsedStateSlots: TemplateStateSlot[] = rawStates.map((item, index) => {
    const state = item as Record<string, unknown>
    const name = typeof state.name === 'string' ? state.name.trim() : ''
    const ownerRoleName = typeof state.ownerRoleName === 'string' ? state.ownerRoleName.trim() : ''
    const ownerRoleNames = Array.isArray(state.ownerRoleNames)
      ? state.ownerRoleNames
        .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
        .map((entry) => entry.trim())
      : []

    if (!name) {
      throw new Error(`State #${index}: name is required.`)
    }

    return {
      index,
      name,
      actor: '',
      ownerRoleName,
      ownerRoleNames,
      completionPolicy: normalizeImportedCompletionPolicy(state.completionPolicy),
      isTerminal: state.isTerminal === true
    }
  })

  const schema_json = parsed.schema_json
  const ui_schema_json = parsed.ui_schema_json

  if (!schema_json || typeof schema_json !== 'object' || Array.isArray(schema_json)) {
    throw new Error('schema_json must be a JSON object.')
  }

  if (!ui_schema_json || typeof ui_schema_json !== 'object' || Array.isArray(ui_schema_json)) {
    throw new Error('ui_schema_json must be a JSON object.')
  }

  const payload = normalizeTemplateDraftPayloadForEditing({
    roles: roleSlots.map((slot) => ({
      roleName: slot.name,
      displayName: slot.label,
      cardinality: slot.cardinality,
      required: slot.required
    })),
    schema_json: schema_json as Record<string, unknown>,
    ui_schema_json: ui_schema_json as Record<string, unknown>,
    states: parsedStateSlots,
    ...(Object.keys(importedDefaults).length > 0 ? { defaultAssignments: importedDefaults } : {}),
    field_rules: rawRules
      .map((item) => item as Record<string, unknown>)
      .map((rule): TemplateFieldRule | null => {
        const roleName = typeof rule.roleName === 'string' ? rule.roleName : ''
        const stateIndex = typeof rule.stateIndex === 'number' ? rule.stateIndex : Number.NaN
        const fieldKey = typeof rule.fieldKey === 'string' ? rule.fieldKey : ''
        const permission = rule.permission

        if (!roleName || Number.isNaN(stateIndex) || !fieldKey || !isFieldPermission(permission)) {
          return null
        }

        return {
          roleName,
          stateIndex,
          fieldKey,
          permission
        }
      })
      .filter((rule): rule is TemplateFieldRule => rule !== null)
  })

  return {
    payload,
    roleSlots,
    stateSlots: payload.states,
    schemaText: JSON.stringify(payload.schema_json),
    uiSchemaText: JSON.stringify(payload.ui_schema_json),
    importWarnings: {
      submitterReplaced,
      droppedRuleCount: rawRules.length - (payload.field_rules?.length ?? 0),
      droppedTerminalCount,
      droppedDefaultCount,
    },
  }
}

const ASSIGNMENT_TYPES = new Set(['user', 'group', 'department', 'project'])
const ASSIGNMENT_KINDS = new Set(['group', 'department', 'project'])

const isImportedAssignmentSelection = (value: unknown): value is RoleAssignmentSelection => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const entry = value as Record<string, unknown>
  if (!ASSIGNMENT_TYPES.has(entry.type as string)) {
    return false
  }
  if (typeof entry.sourceId !== 'string' || !entry.sourceId.trim()) {
    return false
  }
  if (typeof entry.sourceLabel !== 'string' || !entry.sourceLabel.trim()) {
    return false
  }
  if (entry.sourceKind !== undefined && !ASSIGNMENT_KINDS.has(entry.sourceKind as string)) {
    return false
  }
  if (!Array.isArray(entry.actorIds) || entry.actorIds.length === 0) {
    return false
  }

  return entry.actorIds.every((id) => typeof id === 'string' && id.trim().length > 0)
}

const normalizeImportedDefaultAssignments = (value: unknown): {
  defaults: Record<string, RoleAssignmentSelection>
  droppedDefaultCount: number
} => {
  const defaults: Record<string, RoleAssignmentSelection> = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { defaults, droppedDefaultCount: 0 }
  }

  let droppedDefaultCount = 0
  for (const [roleName, selection] of Object.entries(value as Record<string, unknown>)) {
    if (!roleName.trim() || !isImportedAssignmentSelection(selection)) {
      droppedDefaultCount += 1
      continue
    }
    defaults[roleName] = selection
  }

  return { defaults, droppedDefaultCount }
}

