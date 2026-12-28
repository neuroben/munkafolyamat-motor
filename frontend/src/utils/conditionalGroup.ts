type SchemaNode = Record<string, unknown>

export interface ConditionalGroup {
  switchKey: string
  switchTitle: string
  fields: SchemaNode
  requiredKeys: string[]
}

/** Key of the checkbox inside a group. It is fixed, so renaming the checkbox is safe. */
export const CONDITIONAL_SWITCH_KEY = 'enabled'

const isPlainObject = (value: unknown): value is SchemaNode =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * A conditional group is one field of the form: an object with a single
 * checkbox, whose other fields only exist while the checkbox is ticked. The
 * server recognises it by the same shape (`conditionalGroups.ts`).
 */
export const readConditionalGroup = (definition: unknown): ConditionalGroup | null => {
  if (!isPlainObject(definition) || definition.type !== 'object') return null

  const ownFields = isPlainObject(definition.properties) ? Object.entries(definition.properties) : []
  if (ownFields.length !== 1) return null

  const [switchKey, switchDefinition] = ownFields[0]
  if (!isPlainObject(switchDefinition) || switchDefinition.type !== 'boolean') return null

  const dependency = isPlainObject(definition.dependencies) ? definition.dependencies[switchKey] : undefined
  const branches = isPlainObject(dependency) && Array.isArray(dependency.oneOf) ? dependency.oneOf : []

  for (const branch of branches) {
    if (!isPlainObject(branch) || !isPlainObject(branch.properties)) continue

    const { [switchKey]: condition, ...fields } = branch.properties
    if (isPlainObject(condition) && Array.isArray(condition.enum) && condition.enum.length === 1 && condition.enum[0] === true) {
      return {
        switchKey,
        switchTitle: typeof switchDefinition.title === 'string' ? switchDefinition.title : '',
        fields,
        requiredKeys: Array.isArray(branch.required)
          ? branch.required.filter((key): key is string => typeof key === 'string')
          : [],
      }
    }
  }

  return null
}

export const buildConditionalGroup = ({
  switchKey,
  switchTitle,
  fields,
  requiredKeys,
}: ConditionalGroup): { type: 'object'; properties: SchemaNode; dependencies: SchemaNode } => ({
  type: 'object',
  properties: { [switchKey]: { type: 'boolean', title: switchTitle } },
  dependencies: {
    [switchKey]: {
      oneOf: [
        { properties: { [switchKey]: { enum: [true] }, ...fields }, required: requiredKeys },
        { properties: { [switchKey]: { enum: [false] } } },
      ],
    },
  },
})

/** Fields of an object, including the ones of a conditional group. */
export const readObjectFields = (definition: unknown): SchemaNode => {
  const properties = isPlainObject(definition) && isPlainObject(definition.properties) ? definition.properties : {}
  return { ...properties, ...readConditionalGroup(definition)?.fields }
}

/** Fields that belong to the given value: a group that is switched off only has its checkbox. */
export const readActiveFields = (definition: unknown, value: unknown): SchemaNode => {
  const group = readConditionalGroup(definition)
  const isActive = !group || (isPlainObject(value) && value[group.switchKey] === true)
  const properties = isPlainObject(definition) && isPlainObject(definition.properties) ? definition.properties : {}
  return isActive ? readObjectFields(definition) : properties
}

/** Label of a field that the server names as `field` or `group.field`. */
export const getFieldLabelByPath = (schema: unknown, path: string): string => {
  const readTitle = (field: unknown): string =>
    isPlainObject(field) && typeof field.title === 'string' ? field.title.trim() : ''

  const fields = readObjectFields(schema)
  if (path in fields) return readTitle(fields[path]) || path

  const [groupKey, ...rest] = path.split('.')
  const nested = readObjectFields(fields[groupKey])[rest.join('.')]
  return nested === undefined
    ? path
    : `${readTitle(fields[groupKey]) || groupKey} / ${readTitle(nested) || rest.join('.')}`
}
