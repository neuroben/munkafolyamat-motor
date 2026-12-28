import type { ChangedFieldSinceSeen } from '../types'

export const CHANGED_FIELD_CLASS = 'fw-changed-field'

const isUiSchemaNode = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const readClassList = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return value.split(/\s+/).map((item) => item.trim()).filter(Boolean)
  }

  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean)
  }

  return []
}

/**
 * Marks changed fields in an RJSF uiSchema with a highlight class and a
 * helper note. Unknown keys are ignored so a stale payload can never
 * break rendering.
 */
export const applyChangedHighlights = (
  uiSchema: Record<string, unknown>,
  fields: ChangedFieldSinceSeen[],
  note: string,
): Record<string, unknown> => {
  if (fields.length === 0) {
    return uiSchema
  }

  const next: Record<string, unknown> = { ...uiSchema }

  for (const field of fields) {
    if (!field.key || !(field.key in next)) {
      continue
    }

    const node = isUiSchemaNode(next[field.key]) ? { ...(next[field.key] as Record<string, unknown>) } : {}
    const classList = readClassList(node['ui:classNames'])
    if (!classList.includes(CHANGED_FIELD_CLASS)) {
      classList.push(CHANGED_FIELD_CLASS)
    }
    node['ui:classNames'] = classList

    if (node['ui:help'] === undefined || node['ui:help'] === null) {
      node['ui:help'] = note
    }

    next[field.key] = node
  }

  return next
}
