import type { TemplateDraftPayload } from './types.js'

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export interface ConditionalGroup {
  switchKey: string
  fields: Record<string, unknown>
  requiredKeys: string[]
}

export interface ConditionalGroupField {
  groupKey: string
  /** `group.field`, the way the errors name the field. */
  path: string
  definition: unknown
  value: unknown
  isRequired: boolean
}

/**
 * A conditional group is one field of the form: an object with a single
 * checkbox, whose other fields only exist while the checkbox is ticked.
 * Permission rules treat the group as a whole.
 */
export const readConditionalGroup = (definition: unknown): ConditionalGroup | null => {
  if (!isPlainObject(definition) || definition.type !== 'object') return null

  const ownFields = isPlainObject(definition.properties) ? Object.entries(definition.properties) : []
  if (ownFields.length !== 1) return null

  const [switchKey, switchDefinition] = ownFields[0]!
  if (!isPlainObject(switchDefinition) || switchDefinition.type !== 'boolean') return null

  const dependency = isPlainObject(definition.dependencies) ? definition.dependencies[switchKey] : undefined
  const branches = isPlainObject(dependency) && Array.isArray(dependency.oneOf) ? dependency.oneOf : []

  for (const branch of branches) {
    if (!isPlainObject(branch) || !isPlainObject(branch.properties)) continue

    const { [switchKey]: condition, ...fields } = branch.properties
    if (isPlainObject(condition) && Array.isArray(condition.enum) && condition.enum.length === 1 && condition.enum[0] === true) {
      const required = Array.isArray(branch.required) ? branch.required : []
      return { switchKey, fields, requiredKeys: required.filter((key): key is string => typeof key === 'string') }
    }
  }

  return null
}

const readGroups = (draftPayload: TemplateDraftPayload): Array<[string, ConditionalGroup]> => {
  const schema = draftPayload.schema_json
  const properties = isPlainObject(schema) && isPlainObject(schema.properties) ? schema.properties : {}

  return Object.entries(properties).flatMap(([key, definition]) => {
    const group = readConditionalGroup(definition)
    return group ? [[key, group] as [string, ConditionalGroup]] : []
  })
}

/** The fields of the groups that are switched on in the given data. */
export const listActiveGroupFields = (
  draftPayload: TemplateDraftPayload,
  formData: Record<string, unknown>,
): ConditionalGroupField[] =>
  readGroups(draftPayload).flatMap(([groupKey, group]) => {
    const groupData = formData[groupKey]
    if (!isPlainObject(groupData) || groupData[group.switchKey] !== true) return []

    return Object.entries(group.fields).map(([key, definition]) => ({
      groupKey,
      path: `${groupKey}.${key}`,
      definition,
      value: groupData[key],
      isRequired: group.requiredKeys.includes(key),
    }))
  })

/**
 * Removes the answers of groups that are switched off. The form keeps them, so
 * that switching back restores them, but they must not be stored: nobody would
 * see them on the form.
 */
export const dropInactiveGroupValues = (
  draftPayload: TemplateDraftPayload,
  formData: Record<string, unknown>,
  writableFieldKeys: string[],
): Record<string, unknown> => {
  const result = { ...formData }

  for (const [groupKey, { switchKey, fields }] of readGroups(draftPayload)) {
    const groupData = result[groupKey]
    if (!writableFieldKeys.includes(groupKey) || !isPlainObject(groupData) || groupData[switchKey] === true) continue

    result[groupKey] = Object.fromEntries(Object.entries(groupData).filter(([key]) => !Object.hasOwn(fields, key)))
  }

  return result
}
