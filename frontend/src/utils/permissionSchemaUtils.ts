import {
  TemplateDraftPayload,
  TemplateFieldRule,
  TemplatePermissionSchema,
  TemplateRoleTransitionSetting,
} from '../types'
import { buildNormalizedFieldRules, buildRuleMap } from './templateRulesUtils'
import { getSubmitterRoleName, normalizeTemplateDraftPayload } from './templateWorkflowUtils'

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const normalizeFieldRules = (value: unknown): TemplateFieldRule[] => {
  if (!Array.isArray(value)) {
    return []
  }

  return value
    .map((item) => item as Record<string, unknown>)
    .map((rule): TemplateFieldRule | null => {
      const roleName = typeof rule.roleName === 'string' ? rule.roleName.trim() : ''
      const stateIndex = Number(rule.stateIndex)
      const fieldKey = typeof rule.fieldKey === 'string' ? rule.fieldKey.trim() : ''
      const permission = rule.permission

      if (!roleName || !Number.isFinite(stateIndex) || !fieldKey) {
        return null
      }

      if (permission !== 'hidden' && permission !== 'read' && permission !== 'write') {
        return null
      }

      return {
        roleName,
        stateIndex,
        fieldKey,
        permission,
      }
    })
    .filter((rule): rule is TemplateFieldRule => rule !== null)
}

const buildRoleTransitionSettingMap = (
  rawSettings: unknown,
  payload: Pick<TemplateDraftPayload, 'roles'>
): Map<string, boolean> => {
  const roleNames = new Set(payload.roles.map((role) => role.roleName))
  const submitterRoleName = getSubmitterRoleName(payload.roles)
  const settingMap = new Map<string, boolean>()

  if (!Array.isArray(rawSettings)) {
    return settingMap
  }

  rawSettings.forEach((item) => {
    if (!isPlainObject(item)) {
      return
    }

    const roleName = typeof item.roleName === 'string' ? item.roleName.trim() : ''
    if (!roleName || roleName === submitterRoleName || !roleNames.has(roleName)) {
      return
    }

    settingMap.set(roleName, item.allowStatusJump === true)
  })

  return settingMap
}

export const buildNormalizedRoleTransitionSettings = (
  payload: Pick<TemplateDraftPayload, 'roles'>,
  rawSettings: unknown
): TemplateRoleTransitionSetting[] => {
  const submitterRoleName = getSubmitterRoleName(payload.roles)
  const settingMap = buildRoleTransitionSettingMap(rawSettings, payload)

  return payload.roles
    .filter((role) => role.roleName !== submitterRoleName)
    .map((role) => ({
      roleName: role.roleName,
      allowStatusJump: settingMap.get(role.roleName) === true,
    }))
}

export const buildRoleTransitionMap = (
  payload: Pick<TemplateDraftPayload, 'roles'>,
  rawSettings: unknown
): Record<string, boolean> => {
  return buildNormalizedRoleTransitionSettings(payload, rawSettings).reduce<Record<string, boolean>>((acc, setting) => {
    acc[setting.roleName] = setting.allowStatusJump
    return acc
  }, {})
}

export const isRoleStatusJumpEnabled = (
  payload: Pick<TemplateDraftPayload, 'roles' | 'role_transition_settings'> | null | undefined,
  roleName: string
): boolean => {
  if (!payload || !roleName.trim()) {
    return false
  }

  const settings = buildNormalizedRoleTransitionSettings(payload, payload.role_transition_settings)
  return settings.some((setting) => setting.roleName === roleName.trim() && setting.allowStatusJump)
}

export const buildPermissionSchema = (
  templateId: string,
  payload: TemplateDraftPayload
): TemplatePermissionSchema => {
  const normalizedPayload = normalizeTemplateDraftPayload({
    roles: payload.roles,
    schema_json: payload.schema_json,
    ui_schema_json: payload.ui_schema_json,
    states: payload.states,
    field_rules: normalizeFieldRules(payload.field_rules),
    role_transition_settings: Array.isArray(payload.role_transition_settings) ? payload.role_transition_settings : [],
  })
  const normalizedFieldRules = buildNormalizedFieldRules(
    normalizedPayload,
    buildRuleMap(normalizedPayload)
  )

  return {
    template_id: templateId,
    field_rules: normalizedFieldRules,
    role_transition_settings: buildNormalizedRoleTransitionSettings(payload, payload.role_transition_settings),
  }
}

export const readPermissionSchema = (
  rawSchemaVersion: Record<string, unknown>,
  payload?: TemplateDraftPayload
): TemplatePermissionSchema | null => {
  const rawPermissionSchema =
    rawSchemaVersion?.permission_schema && typeof rawSchemaVersion.permission_schema === 'object'
      ? (rawSchemaVersion.permission_schema as Record<string, unknown>)
      : null

  if (!rawPermissionSchema) {
    return null
  }

  if (!payload) {
    return {
      template_id: typeof rawPermissionSchema.template_id === 'string' ? rawPermissionSchema.template_id : '',
      field_rules: normalizeFieldRules(rawPermissionSchema.field_rules),
      role_transition_settings: [],
    }
  }
  const normalizedPayload = normalizeTemplateDraftPayload({
    ...payload,
    schema_json: payload.schema_json,
    ui_schema_json: payload.ui_schema_json,
    states: payload.states,
    field_rules: normalizeFieldRules(rawPermissionSchema.field_rules),
    role_transition_settings: Array.isArray(rawPermissionSchema.role_transition_settings)
      ? rawPermissionSchema.role_transition_settings as TemplateRoleTransitionSetting[]
      : [],
  })

  return {
    template_id: typeof rawPermissionSchema.template_id === 'string' ? rawPermissionSchema.template_id : '',
    field_rules: buildNormalizedFieldRules(
      normalizedPayload,
      buildRuleMap(normalizedPayload)
    ),
    role_transition_settings: buildNormalizedRoleTransitionSettings(payload, rawPermissionSchema.role_transition_settings),
  }
}

export const stripPermissionDataFromPayload = (
  payload: TemplateDraftPayload
): Omit<TemplateDraftPayload, 'field_rules' | 'role_transition_settings'> => {
  const { field_rules: _fieldRules, role_transition_settings: _roleTransitionSettings, ...rest } = payload
  return rest
}

export interface PermissionSchemaReconciliation {
  schema: TemplatePermissionSchema | null
  droppedRuleCount: number
  droppedSettingCount: number
}

export const readTopLevelFieldKeys = (payload: Pick<TemplateDraftPayload, 'schema_json'>): Set<string> => {
  const rawSchema = payload.schema_json && typeof payload.schema_json === 'object'
    ? (payload.schema_json as { properties?: unknown }).properties
    : null
  if (!rawSchema || typeof rawSchema !== 'object' || Array.isArray(rawSchema)) {
    return new Set()
  }

  return new Set(Object.keys(rawSchema as Record<string, unknown>))
}

/**
 * Reconciles a stored permission schema with a changed draft (H2): roles
 * renamed or deleted, states added/removed/reordered, fields changed.
 * States are matched by name (indexes shift on reorder/delete); rules that
 * no longer resolve to a known role/state/field are dropped and counted so
 * the UI can warn. Without this, builder saves after a role rename fail at
 * the backend with TEMPLATE_PERMISSION_SCHEMA_INVALID.
 */
export const reconcilePermissionSchemaForPayload = (
  permissionSchema: TemplatePermissionSchema | null,
  oldPayload: TemplateDraftPayload | null,
  newPayload: TemplateDraftPayload,
): PermissionSchemaReconciliation => {
  if (!permissionSchema) {
    return { schema: null, droppedRuleCount: 0, droppedSettingCount: 0 }
  }

  const oldStateNameByIndex = new Map<number, string>(
    (oldPayload?.states ?? []).map((state) => [state.index, state.name.trim()]),
  )
  const newStateIndexByName = new Map<string, number>(
    newPayload.states.map((state) => [state.name.trim(), state.index]),
  )
  const newRoleNames = new Set(newPayload.roles.map((role) => role.roleName))
  const newFieldKeys = readTopLevelFieldKeys(newPayload)
  const submitterRoleName = getSubmitterRoleName(newPayload.roles)

  let droppedRuleCount = 0
  const keptRules: TemplateFieldRule[] = []
  for (const rule of permissionSchema.field_rules ?? []) {
    const trimmedRole = rule.roleName.trim()
    const trimmedField = rule.fieldKey.trim()
    const oldStateName = oldStateNameByIndex.get(rule.stateIndex)
      ?? newPayload.states.find((state) => state.index === rule.stateIndex)?.name.trim()
    const newStateIndex = oldStateName === undefined ? undefined : newStateIndexByName.get(oldStateName)

    if (
      !newRoleNames.has(trimmedRole)
      || newStateIndex === undefined
      || !newFieldKeys.has(trimmedField)
      || (rule.permission !== 'hidden' && rule.permission !== 'read' && rule.permission !== 'write')
    ) {
      droppedRuleCount += 1
      continue
    }

    keptRules.push({ roleName: trimmedRole, stateIndex: newStateIndex, fieldKey: trimmedField, permission: rule.permission })
  }

  let droppedSettingCount = 0
  const keptSettings = (permissionSchema.role_transition_settings ?? []).filter((setting) => {
    const trimmedRole = setting.roleName.trim()
    if (!newRoleNames.has(trimmedRole) || trimmedRole === submitterRoleName || typeof setting.allowStatusJump !== 'boolean') {
      droppedSettingCount += 1
      return false
    }

    return true
  })

  return {
    schema: {
      template_id: permissionSchema.template_id,
      field_rules: keptRules,
      role_transition_settings: keptSettings,
    },
    droppedRuleCount,
    droppedSettingCount,
  }
}

export const mergePayloadWithPermissionRules = (
  rawSchemaVersion: Record<string, unknown>,
  rawPayload: TemplateDraftPayload
): TemplateDraftPayload => {
  const loadedPermissionSchema = readPermissionSchema(rawSchemaVersion, rawPayload)
  const normalizedPayload = normalizeTemplateDraftPayload(rawPayload)
  const loadedFieldRules =
    loadedPermissionSchema?.field_rules
    ?? buildNormalizedFieldRules(
      normalizedPayload,
      buildRuleMap({
        ...normalizedPayload,
        field_rules: normalizeFieldRules(rawPayload.field_rules),
      })
    )
  const loadedRoleTransitionSettings =
    loadedPermissionSchema?.role_transition_settings
    ?? buildNormalizedRoleTransitionSettings(rawPayload, rawPayload.role_transition_settings)

  return normalizeTemplateDraftPayload({
    ...rawPayload,
    field_rules: loadedFieldRules,
    role_transition_settings: loadedRoleTransitionSettings,
  })
}
