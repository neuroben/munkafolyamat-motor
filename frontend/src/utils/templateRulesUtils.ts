import { FieldPermission, TemplateDraftPayload, TemplateFieldRule } from '../types'

export interface TopLevelSchemaField {
  key: string
  title: string
}

const PERMISSIONS: FieldPermission[] = ['hidden', 'read', 'write']

/** The server treats a field without a rule as hidden, so the editors must show the same. */
export const DEFAULT_FIELD_PERMISSION: FieldPermission = 'hidden'

export const isFieldPermission = (value: unknown): value is FieldPermission => {
  return typeof value === 'string' && PERMISSIONS.includes(value as FieldPermission)
}

export const getTopLevelSchemaFields = (payload: TemplateDraftPayload): TopLevelSchemaField[] => {
  const rawProperties =
    payload.schema_json &&
    typeof payload.schema_json === 'object' &&
    'properties' in payload.schema_json &&
    payload.schema_json.properties &&
    typeof payload.schema_json.properties === 'object'
      ? (payload.schema_json.properties as Record<string, unknown>)
      : {}

  return Object.entries(rawProperties).map(([key, rawValue]) => {
    const value = rawValue as Record<string, unknown>
    const title = typeof value?.title === 'string' && value.title.trim() ? value.title : key

    return {
      key,
      title
    }
  })
}

export const createRuleKey = (roleName: string, stateIndex: number, fieldKey: string): string => {
  return `${roleName}::${stateIndex}::${fieldKey}`
}

export const buildRuleMap = (
  payload: TemplateDraftPayload
): Record<string, FieldPermission> => {
  const ruleMap: Record<string, FieldPermission> = {}

  for (const role of payload.roles) {
    for (const state of payload.states) {
      for (const field of getTopLevelSchemaFields(payload)) {
        const key = createRuleKey(role.roleName, state.index, field.key)
        ruleMap[key] = DEFAULT_FIELD_PERMISSION
      }
    }
  }

  for (const rule of payload.field_rules ?? []) {
    const key = createRuleKey(rule.roleName, rule.stateIndex, rule.fieldKey)
    if (key in ruleMap && isFieldPermission(rule.permission)) {
      ruleMap[key] = rule.permission
    }
  }

  return ruleMap
}

export const buildNormalizedFieldRules = (
  payload: TemplateDraftPayload,
  ruleMap: Record<string, FieldPermission>
): TemplateFieldRule[] => {
  const rules: TemplateFieldRule[] = []

  for (const role of payload.roles) {
    for (const state of payload.states) {
      for (const field of getTopLevelSchemaFields(payload)) {
        const key = createRuleKey(role.roleName, state.index, field.key)
        const permission = ruleMap[key] ?? DEFAULT_FIELD_PERMISSION

        rules.push({
          roleName: role.roleName,
          stateIndex: state.index,
          fieldKey: field.key,
          permission
        })
      }
    }
  }

  return rules
}

/** Fields that no role can see in any step. */
export const countFieldsHiddenFromEveryone = (
  payload: TemplateDraftPayload,
  fieldRules: TemplateFieldRule[]
): number => {
  const visibleKeys = new Set(fieldRules.filter((rule) => rule.permission !== 'hidden').map((rule) => rule.fieldKey))
  return getTopLevelSchemaFields(payload).filter((field) => !visibleKeys.has(field.key)).length
}
