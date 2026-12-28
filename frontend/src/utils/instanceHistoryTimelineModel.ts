import { readObjectFields } from './conditionalGroup'
import type { StatusTone } from '../types'
import { formatDateTime } from './formatDateTime'

export interface HistoryTimelineChangedField {
  key: string
  label: string
  value: HistoryTimelineValue
}

export type HistoryTimelineValue =
  | { kind: 'scalar'; text: string }
  | { kind: 'chips'; values: string[] }
  | { kind: 'object'; fields: HistoryTimelineChangedField[] }
  | { kind: 'list'; items: HistoryTimelineValue[] }
  | { kind: 'files'; added: string[]; removed: string[] }

/** What happened, as opposed to the state the request is in. */
export interface HistoryTimelineEvent {
  label: string
  tone: StatusTone
}

export interface HistoryTimelineItem {
  id: string
  timestampLabel: string
  userLabel: string
  statusFromLabel: string
  statusToLabel: string
  hasStatusChange: boolean
  changedFields: HistoryTimelineChangedField[]
  comment: string
  assignmentLabel: string
  event: HistoryTimelineEvent | null
  jumpEvent: HistoryTimelineEvent | null
}

type TranslateFn = (key: string, params?: Record<string, string | number>) => string

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const formatTimestamp = (value: unknown, locale: string): string => {
  if (typeof value !== 'string') {
    return 'N/A'
  }

  return formatDateTime(value, locale)
}

const valueToDisplay = (value: unknown, schema: Record<string, unknown>, t: TranslateFn, locale: string): string => {
  if (typeof value === 'string') {
    if (schema.format === 'date' || schema.format === 'date-time') {
      const date = new Date(value)
      if (!Number.isNaN(date.getTime())) {
        return schema.format === 'date' ? date.toLocaleDateString(locale) : date.toLocaleString(locale)
      }
    }
    return value
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return typeof value === 'boolean' ? t(value ? 'common.yes' : 'common.no') : String(value)
  }

  if (value === null) {
    return t('instanceHistory.emptyValue')
  }

  return t('instanceHistory.emptyValue')
}

const readWorkflowFilename = (value: Record<string, unknown>): string => {
  if (typeof value.fileId !== 'string') return ''
  return typeof value.filenameDownload === 'string' && value.filenameDownload.trim()
    ? value.filenameDownload.trim()
    : value.fileId
}

const resolveSchemaAtPath = (schema: Record<string, unknown>, fieldPath: string): Record<string, unknown> => {
  let current: unknown = schema
  for (const segment of fieldPath.split('.').filter(Boolean)) {
    const node = isPlainObject(current) ? current : {}
    current = /^\d+$/.test(segment) ? node.items : readObjectFields(node)[segment]
  }
  return isPlainObject(current) ? current : {}
}

/** The value without the field at the path; undefined when nothing else is left. */
const omitAtPath = (value: unknown, [segment, ...rest]: string[]): unknown => {
  if (segment === undefined) return undefined

  if (Array.isArray(value)) {
    const items = value.map((item, index) => (String(index) === segment ? omitAtPath(item, rest) ?? {} : item))
    return items.some((item) => !isPlainObject(item) || Object.keys(item).length > 0) ? items : undefined
  }
  if (!isPlainObject(value) || !(segment in value)) return value

  const { [segment]: current, ...others } = value
  const remaining = omitAtPath(current, rest)
  if (remaining !== undefined) return { ...value, [segment]: remaining }
  return Object.keys(others).length > 0 ? others : undefined
}

const buildValue = (value: unknown, schemaValue: unknown, t: TranslateFn, locale: string): HistoryTimelineValue => {
  const schema = isPlainObject(schemaValue) ? schemaValue : {}
  if (Array.isArray(value)) {
    const itemSchema = schema.items
    if (value.every((item) => !isPlainObject(item) && !Array.isArray(item))) {
      return { kind: 'chips', values: value.map((item) => valueToDisplay(item, isPlainObject(itemSchema) ? itemSchema : {}, t, locale)) }
    }
    return { kind: 'list', items: value.map((item) => buildValue(item, itemSchema, t, locale)) }
  }
  if (isPlainObject(value)) {
    const workflowFilename = readWorkflowFilename(value)
    if (workflowFilename) return { kind: 'scalar', text: workflowFilename }
    if (typeof value.workflowFileAction === 'string' && Array.isArray(value.filenames)) {
      const filenames = value.filenames.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      return {
        kind: 'files',
        added: value.workflowFileAction === 'uploaded' ? filenames : [],
        removed: value.workflowFileAction === 'uploaded' ? [] : filenames,
      }
    }
    return {
      kind: 'object',
      fields: buildChangedFields(value, schema, t, locale),
    }
  }
  return { kind: 'scalar', text: valueToDisplay(value, schema, t, locale) }
}

const buildChangedFields = (
  value: Record<string, unknown>,
  schema: Record<string, unknown>,
  t: TranslateFn,
  locale: string,
  parentKey = '',
): HistoryTimelineChangedField[] => {
  if (typeof value.workflowFileAction === 'string' && Array.isArray(value.filenames)) {
    const filenames = value.filenames.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    return [{
      key: parentKey,
      label: parentKey,
      value: {
        kind: 'files',
        added: value.workflowFileAction === 'uploaded' ? filenames : [],
        removed: value.workflowFileAction === 'uploaded' ? [] : filenames,
      },
    }]
  }

  const properties = readObjectFields(schema)
  const restrictToSchema = Object.keys(properties).length > 0
  return Object.entries(value).flatMap(([key, fieldValue]) => {
    if (restrictToSchema && !(key in properties)) return []
    const fullKey = parentKey ? `${parentKey}.${key}` : key
    const fieldSchema = isPlainObject(properties[key]) ? properties[key] as Record<string, unknown> : {}
    const label = typeof fieldSchema.title === 'string' && fieldSchema.title.trim() ? fieldSchema.title.trim() : key
    return [{ key: fullKey, label, value: buildValue(fieldValue, fieldSchema, t, locale) }]
  })
}

const valueToText = (value: HistoryTimelineValue): string => {
  if (value.kind === 'scalar') return value.text
  if (value.kind === 'chips') return value.values.join(', ')
  if (value.kind === 'files') return [...value.added, ...value.removed].join(', ')
  if (value.kind === 'list') return value.items.map(valueToText).join(', ')
  return value.fields.map((field) => `${field.label}: ${valueToText(field.value)}`).join(', ')
}

/** One-line text of a field's value, formatted like in the history. */
export const formatFieldValue = (
  schema: Record<string, unknown>,
  fieldPath: string,
  value: unknown,
  t: TranslateFn,
  locale: string,
): string =>
  valueToText(buildValue(value, resolveSchemaAtPath(schema, fieldPath), t, locale)) || t('instanceHistory.emptyValue')

const readIndex = (value: unknown): number | null => {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : null
}

const readLabel = (value: unknown): string => {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : ''
}

const fallbackStateLabel = (index: number | null, t: TranslateFn): string => {
  if (index === null) {
    return '-'
  }

  return t('instanceHistory.stateFallback', { index })
}

const resolveStateLabel = (
  index: number | null,
  explicitLabel: string,
  t: TranslateFn,
  resolveByIndex?: (stateIndex: number) => string
): string => {
  if (explicitLabel.length > 0) {
    return explicitLabel
  }

  if (index !== null && resolveByIndex) {
    const resolved = resolveByIndex(index)
    if (resolved.trim().length > 0) {
      return resolved.trim()
    }
  }

  return fallbackStateLabel(index, t)
}

const resolveEvent = (
  entry: Record<string, unknown>,
  fromStateIndex: number | null,
  toStateIndex: number | null,
  hasChanges: boolean,
  t: TranslateFn,
): HistoryTimelineEvent | null => {
  if (entry.instanceClosed === true) {
    return { label: t('instanceHistory.closedState'), tone: 'success' }
  }

  const isKnownMove = fromStateIndex !== null && toStateIndex !== null
  if (entry.decision === 'rejected' || (isKnownMove && toStateIndex < fromStateIndex)) {
    return { label: t('instanceHistory.transitionRejected'), tone: 'danger' }
  }

  // With several approvers one decision may leave the request in the same state.
  if (entry.decision === 'approved') {
    return { label: t('instanceHistory.transitionAccepted'), tone: 'success' }
  }

  if (isKnownMove && toStateIndex > fromStateIndex) {
    return fromStateIndex === 0
      ? { label: t('instanceHistory.transitionSubmitted'), tone: 'info' }
      : { label: t('instanceHistory.transitionAccepted'), tone: 'success' }
  }

  return hasChanges ? { label: t('instanceHistory.transitionSaved'), tone: 'neutral' } : null
}

export const buildInstanceHistoryTimelineModel = (
  entries: Array<Record<string, unknown>>,
  formatUserLabel: (value: unknown) => string,
  t: TranslateFn,
  locale: string,
  resolveByIndex?: (stateIndex: number) => string,
  schema: Record<string, unknown> = {},
): HistoryTimelineItem[] => {
  const sortedEntries = [...entries].sort((left, right) => {
    const leftTime = typeof left.timestamp === 'string' ? Date.parse(left.timestamp) : Number.NaN
    const rightTime = typeof right.timestamp === 'string' ? Date.parse(right.timestamp) : Number.NaN

    if (!Number.isNaN(leftTime) && !Number.isNaN(rightTime)) {
      return rightTime - leftTime
    }

    return 0
  })

  return sortedEntries.map((entry, index) => {
    const fromStateIndex = readIndex(entry.fromStateIndex ?? entry.stateIndex ?? entry.state_index)
    const toStateIndex = readIndex(entry.toStateIndex ?? entry.to_state_index ?? entry.stateIndex ?? entry.state_index)
    const hasStatusChange = fromStateIndex !== null && toStateIndex !== null && fromStateIndex !== toStateIndex
    const explicitFromLabel = readLabel(entry.fromStateName ?? entry.from_state_name)
    const explicitToLabel = readLabel(entry.toStateName ?? entry.to_state_name)

    const changedFieldsRaw = isPlainObject(entry.changedFields)
      ? entry.changedFields
      : isPlainObject(entry.formData)
        ? entry.formData
        : {}

    const visibleRootProperties = readObjectFields(schema)
    const fileChanges = Array.isArray(entry.fileChanges)
      ? entry.fileChanges.filter(isPlainObject).flatMap((change) => {
          const fieldPath = typeof change.fieldPath === 'string' ? change.fieldPath : ''
          const topLevelKey = fieldPath.split('.')[0] ?? ''
          if (Object.keys(visibleRootProperties).length > 0 && !(topLevelKey in visibleRootProperties)) return []
          const fieldSchema = resolveSchemaAtPath(schema, fieldPath)
          return [{
          key: fieldPath,
          label: typeof fieldSchema.title === 'string' && fieldSchema.title.trim()
            ? fieldSchema.title.trim()
            : fieldPath || t('instanceHistory.filesChanged'),
          value: {
            kind: 'files' as const,
            added: Array.isArray(change.added) ? change.added.filter((item): item is string => typeof item === 'string') : [],
            removed: Array.isArray(change.removed) ? change.removed.filter((item): item is string => typeof item === 'string') : [],
          },
        }]
      })
      : []
    // A file field would otherwise render twice: once as its full value
    // from changedFields and once as the added/removed diff from
    // fileChanges. Keep only the diff, which carries the actual action.
    const otherChanges = fileChanges.reduce<unknown>(
      (value, change) => omitAtPath(value, change.key.split('.').filter(Boolean)),
      changedFieldsRaw,
    )
    const changedFields = buildChangedFields(isPlainObject(otherChanges) ? otherChanges : {}, schema, t, locale)
    const comment = typeof entry.comment === 'string' && entry.comment.trim().length > 0
      ? entry.comment.trim()
      : ''
    const targetAssignmentSourceLabel = readLabel(entry.targetAssignmentSourceLabel ?? entry.target_assignment_source_label)
    const targetAssignmentType = readLabel(entry.targetAssignmentType ?? entry.target_assignment_type)
    const assignmentLabel =
      targetAssignmentSourceLabel.length > 0
        ? targetAssignmentType.length > 0
          ? `${targetAssignmentSourceLabel} (${targetAssignmentType})`
          : targetAssignmentSourceLabel
        : ''
    const isClosedEvent = entry.instanceClosed === true
    const hasChanges = changedFields.length > 0 || fileChanges.length > 0
    const statusFromLabel = resolveStateLabel(fromStateIndex, explicitFromLabel, t, resolveByIndex)
    const statusToLabel = isClosedEvent
      ? t('instanceHistory.closedState')
      : resolveStateLabel(toStateIndex, explicitToLabel, t, resolveByIndex)

    return {
      id: `${String(entry.timestamp ?? index)}-${index}`,
      timestampLabel: formatTimestamp(entry.timestamp, locale),
      userLabel: formatUserLabel(entry.user),
      statusFromLabel,
      statusToLabel,
      hasStatusChange: isClosedEvent || hasStatusChange,
      changedFields: [...changedFields, ...fileChanges],
      comment,
      assignmentLabel,
      event: resolveEvent(entry, fromStateIndex, toStateIndex, hasChanges, t),
      jumpEvent: entry.statusJump === true
        ? { label: t('instanceHistory.transitionJumped'), tone: 'warning' }
        : null,
    }
  })
}
