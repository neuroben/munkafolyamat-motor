import { AdminActivityRow } from '../types'
import { getInstanceHistoryEntries } from './formViewerUtils'
import { getInstanceActorStates, readIdValue, resolveInstanceCreatorId } from './workflowInstanceUtils'

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const valueToDisplay = (value: unknown): string => {
  if (typeof value === 'string') {
    return value
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }

  if (value === null) {
    return 'null'
  }

  if (Array.isArray(value) || isPlainObject(value)) {
    return JSON.stringify(value)
  }

  return 'undefined'
}

const flattenChangedFields = (
  value: Record<string, unknown>,
  parentKey = ''
): Array<{ key: string; value: string }> => {
  return Object.entries(value).flatMap(([key, fieldValue]) => {
    const fullKey = parentKey ? `${parentKey}.${key}` : key

    if (isPlainObject(fieldValue)) {
      return flattenChangedFields(fieldValue, fullKey)
    }

    return [{ key: fullKey, value: valueToDisplay(fieldValue) }]
  })
}

const readNumber = (value: unknown): number | null => {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : null
}

const readString = (value: unknown): string => {
  return typeof value === 'string' ? value.trim() : ''
}

const buildStatusChangeText = (entry: Record<string, unknown>): string => {
  const fromIndex = readNumber(entry.fromStateIndex ?? entry.stateIndex ?? entry.state_index)
  const toIndex = readNumber(entry.toStateIndex ?? entry.to_state_index ?? entry.stateIndex ?? entry.state_index)
  const fromLabel = readString(entry.fromStateName ?? entry.from_state_name) || (fromIndex !== null ? `${fromIndex}. állapot` : '-')
  const toLabel = entry.instanceClosed === true
    ? 'Lezárva'
    : readString(entry.toStateName ?? entry.to_state_name) || (toIndex !== null ? `${toIndex}. állapot` : '-')

  if (entry.instanceClosed === true) {
    return `${fromLabel} -> Lezárva`
  }

  if (fromIndex !== null && toIndex !== null && fromIndex !== toIndex) {
    return `${fromLabel} -> ${toLabel}`
  }

  return 'Nincs állapotváltás'
}

const buildEventType = (entry: Record<string, unknown>): string => {
  if (entry.instanceClosed === true) {
    return 'closed'
  }

  if (entry.statusJump === true) {
    return 'jumped'
  }

  const fromIndex = readNumber(entry.fromStateIndex ?? entry.stateIndex ?? entry.state_index)
  const toIndex = readNumber(entry.toStateIndex ?? entry.to_state_index ?? entry.stateIndex ?? entry.state_index)

  if (fromIndex === null || toIndex === null) {
    return 'saved'
  }

  if (fromIndex === toIndex) {
    return 'saved'
  }

  if (toIndex < fromIndex) {
    return 'rejected'
  }

  if (fromIndex === 0 && toIndex === 1) {
    return 'submitted'
  }

  return 'accepted'
}

const buildUserRoleLabel = (instance: Record<string, unknown>, userId: string): string => {
  const labels = new Set<string>()

  if (resolveInstanceCreatorId(instance) === userId) {
    labels.add('Beadó')
  }

  getInstanceActorStates(instance).forEach((state) => {
    const actorIds = Array.isArray(state.actor)
      ? state.actor
      : typeof state.actor === 'string' && state.actor.trim().length > 0
        ? [state.actor]
        : []

    if (actorIds.includes(userId)) {
      labels.add(state.ownerRoleName || state.name || `${state.index}. állapot`)
    }
  })

  return Array.from(labels).join(', ') || '-'
}

const buildAssignmentLabel = (entry: Record<string, unknown>): string => {
  const sourceLabel = readString(entry.targetAssignmentSourceLabel ?? entry.target_assignment_source_label)
  const sourceType = readString(entry.targetAssignmentType ?? entry.target_assignment_type)

  if (!sourceLabel) {
    return ''
  }

  return sourceType ? `${sourceLabel} (${sourceType})` : sourceLabel
}

const buildVersionLabel = (
  rawSchemaVersionId: string,
  rawSchemaVersionLabels: Record<string, string>
): string => {
  if (rawSchemaVersionLabels[rawSchemaVersionId]) {
    return rawSchemaVersionLabels[rawSchemaVersionId]
  }

  return rawSchemaVersionId ? rawSchemaVersionId.slice(0, 8) : '-'
}

export const buildAdminAuditRowsForUser = (
  userId: string,
  instances: Array<Record<string, unknown>>,
  templateTitles: Record<string, string>,
  rawSchemaVersionLabels: Record<string, string>,
  includeRelatedInstances: boolean
): AdminActivityRow[] => {
  const rows: AdminActivityRow[] = []

  instances.forEach((instance) => {
    const instanceId = typeof instance.id === 'string' ? instance.id : String(instance.id ?? '')
    const templateId = readIdValue(instance.template_id)
    const rawSchemaVersionId = readIdValue(instance.template_raw_schema_version_id)
    const isRelatedInstance =
      resolveInstanceCreatorId(instance) === userId
      || getInstanceActorStates(instance).some((state) => {
        const actorIds = Array.isArray(state.actor)
          ? state.actor
          : typeof state.actor === 'string' && state.actor.trim().length > 0
            ? [state.actor]
            : []

        return actorIds.includes(userId)
      })

    if (!isRelatedInstance) {
      return
    }

    const historyEntries = getInstanceHistoryEntries(instance)

    historyEntries.forEach((entry, index) => {
      const changedFieldsSource = isPlainObject(entry.changedFields)
        ? entry.changedFields
        : isPlainObject(entry.formData)
          ? entry.formData
          : {}
      const changedFields = flattenChangedFields(changedFieldsSource)
      const entryUserId = readIdValue(entry.user)
      const isOwnEvent = entryUserId === userId

      if (!includeRelatedInstances && !isOwnEvent) {
        return
      }

      rows.push({
        id: `${instanceId}-${String(entry.timestamp ?? index)}-${index}`,
        instanceId,
        templateId,
        templateTitle: templateTitles[templateId] || templateId || 'Ismeretlen sablon',
        templateVersionLabel: buildVersionLabel(rawSchemaVersionId, rawSchemaVersionLabels),
        timestamp: typeof entry.timestamp === 'string' ? entry.timestamp : '',
        eventType: buildEventType(entry),
        statusChangeText: buildStatusChangeText(entry),
        assignmentLabel: buildAssignmentLabel(entry),
        changedFieldCount: changedFields.length,
        changedFields,
        comment: readString(entry.comment),
        userRoleLabel: buildUserRoleLabel(instance, userId),
        isOwnEvent,
        isRelatedInstance,
      })
    })
  })

  return rows.sort((left, right) => {
    const leftTime = left.timestamp ? Date.parse(left.timestamp) : Number.NaN
    const rightTime = right.timestamp ? Date.parse(right.timestamp) : Number.NaN

    if (!Number.isNaN(leftTime) && !Number.isNaN(rightTime)) {
      return rightTime - leftTime
    }

    return right.instanceId.localeCompare(left.instanceId)
  })
}
