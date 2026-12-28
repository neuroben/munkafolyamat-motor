import { readConditionalGroup } from './conditionalGroups.js'

type SchemaNode = Record<string, unknown>

interface ChangedFieldKey {
  title: string
  previousKey: string
  nextKey: string
}

const toNode = (value: unknown): SchemaNode =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as SchemaNode : {}

/** Fields of an object, of a conditional group, or of the items of a list. */
const readFields = (node: SchemaNode): Map<string, SchemaNode> => {
  const properties = { ...readConditionalGroup(node)?.fields, ...toNode(node.properties ?? toNode(node.items).properties) }
  return new Map(Object.entries(properties).map(([key, field]) => [key, toNode(field)]))
}

const readTitle = (field: SchemaNode): string => (typeof field.title === 'string' ? field.title.trim() : '')

/**
 * Finds a saved field that got a new key. Permission rules and stored answers
 * refer to the key, so it must not follow a renamed field. The schema has no
 * marker for a changed key: it looks like a removed and an added field with the
 * same title and type.
 */
export const findChangedFieldKey = (previousSchema: unknown, nextSchema: unknown): ChangedFieldKey | null => {
  const previousFields = readFields(toNode(previousSchema))
  const nextFields = readFields(toNode(nextSchema))
  const addedFields = [...nextFields].filter(([key]) => !previousFields.has(key))

  for (const [previousKey, previousField] of previousFields) {
    const nextField = nextFields.get(previousKey)
    if (nextField) {
      const nested = findChangedFieldKey(previousField, nextField)
      if (nested) return nested
      continue
    }

    const title = readTitle(previousField)
    const replacement = title && addedFields.find(([, field]) =>
      readTitle(field) === title && field.type === previousField.type && field.format === previousField.format)
    if (replacement) {
      return { title, previousKey, nextKey: replacement[0] }
    }
  }

  return null
}
