import { DirectusApiClient } from '../directus/directusApiClient.js'
import { getInstanceActorStates, getInstanceHistoryEntries, readIdValue, resolveInstanceCreatorId } from '../workflow/workflowAccess.js'

export interface AdminAuditRow {
  id: string
  instanceId: string
  templateId: string
  templateTitle: string
  templateVersionLabel: string
  timestamp: string
  eventType: string
  statusChangeText: string
  assignmentLabel: string
  changedFieldCount: number
  changedFields: Array<{ key: string; value: string }>
  comment: string
  userRoleLabel: string
  isOwnEvent: boolean
  isRelatedInstance: boolean
}

export interface AdminAuditRowsPage {
  items: AdminAuditRow[]
  total: number
  page: number
  perPage: number
}

interface AdminAuditQueryOptions {
  includeRelatedInstances?: boolean
  page?: number
  perPage?: number
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const normalizeString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : ''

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
  parentKey = '',
): Array<{ key: string; value: string }> =>
  Object.entries(value).flatMap(([key, fieldValue]) => {
    const fullKey = parentKey ? `${parentKey}.${key}` : key

    if (isPlainObject(fieldValue)) {
      return flattenChangedFields(fieldValue, fullKey)
    }

    return [{ key: fullKey, value: valueToDisplay(fieldValue) }]
  })

const readNumber = (value: unknown): number | null => {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : null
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

  if (fromIndex === null || toIndex === null || fromIndex === toIndex) {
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

const buildStatusChangeText = (entry: Record<string, unknown>): string => {
  const fromIndex = readNumber(entry.fromStateIndex ?? entry.stateIndex ?? entry.state_index)
  const toIndex = readNumber(entry.toStateIndex ?? entry.to_state_index ?? entry.stateIndex ?? entry.state_index)
  const fromLabel = normalizeString(entry.fromStateName ?? entry.from_state_name) || (fromIndex !== null ? `State ${fromIndex}` : '-')
  const toLabel = entry.instanceClosed === true
    ? 'Closed'
    : normalizeString(entry.toStateName ?? entry.to_state_name) || (toIndex !== null ? `State ${toIndex}` : '-')

  if (entry.instanceClosed === true) {
    return `${fromLabel} -> Closed`
  }

  if (fromIndex !== null && toIndex !== null && fromIndex !== toIndex) {
    return `${fromLabel} -> ${toLabel}`
  }

  return 'No status change'
}

const buildAssignmentLabel = (entry: Record<string, unknown>): string => {
  const sourceLabel = normalizeString(entry.targetAssignmentSourceLabel ?? entry.target_assignment_source_label)
  const sourceType = normalizeString(entry.targetAssignmentType ?? entry.target_assignment_type)

  if (!sourceLabel) {
    return ''
  }

  return sourceType ? `${sourceLabel} (${sourceType})` : sourceLabel
}

const buildVersionLabel = (rawSchemaVersionId: string, labels: Record<string, string>): string => {
  if (labels[rawSchemaVersionId]) {
    return labels[rawSchemaVersionId] ?? '-'
  }

  return rawSchemaVersionId ? rawSchemaVersionId.slice(0, 8) : '-'
}

const buildUserRoleLabel = (instance: Record<string, unknown>, userId: string): string => {
  const labels = new Set<string>()

  if (resolveInstanceCreatorId(instance) === userId) {
    labels.add('Submitter')
  }

  getInstanceActorStates(instance).forEach((state) => {
    const actorIds = Array.isArray(state.actor)
      ? state.actor
      : typeof state.actor === 'string' && state.actor.trim().length > 0
        ? [state.actor]
        : []

    if (actorIds.includes(userId)) {
      labels.add(state.ownerRoleName || state.name || `State ${state.index}`)
    }
  })

  return Array.from(labels).join(', ') || '-'
}

const buildTemplateTitleMap = (items: Array<Record<string, unknown>>): Record<string, string> =>
  items.reduce<Record<string, string>>((acc, item) => {
    const id = readIdValue(item.id) || String(item.id ?? '')
    if (id) {
      acc[id] = normalizeString(item.title) || id
    }
    return acc
  }, {})

const buildVersionLabelMap = (items: Array<Record<string, unknown>>): Record<string, string> =>
  items.reduce<Record<string, string>>((acc, item) => {
    const id = readIdValue(item.id) || String(item.id ?? '')
    const versionNumber = Number(item.version_number ?? 0)
    if (id) {
      acc[id] = Number.isFinite(versionNumber) && versionNumber > 0 ? `v${versionNumber}` : id.slice(0, 8)
    }
    return acc
  }, {})

export class AdminAuditService {
  constructor(private readonly directusApiClient: DirectusApiClient) {}

  async listRowsForUser(userId: string, options: AdminAuditQueryOptions = {}): Promise<AdminAuditRowsPage> {
    const [instances, templates, rawSchemaVersions] = await Promise.all([
      this.queryItems(
        'instance',
        'id,user_created,created_by,template_id,template_raw_schema_version_id,date_created,date_updated,current_step_index,actors,is_closed,closed_at,state_history',
      ),
      this.queryItems('template', 'id,title'),
      this.queryItems('template_raw_schema_version', 'id,version_number'),
    ])

    const rows = this.buildRows(
      userId.trim(),
      instances,
      buildTemplateTitleMap(templates),
      buildVersionLabelMap(rawSchemaVersions),
      options.includeRelatedInstances === true,
    )

    const total = rows.length
    const rawPerPage = Number(options.perPage ?? 10)
    const perPage = Number.isFinite(rawPerPage) && rawPerPage > 0 ? Math.min(Math.floor(rawPerPage), 100) : 10
    const page = Number.isFinite(Number(options.page)) && Number(options.page) > 0 ? Math.floor(Number(options.page)) : 1
    const offset = (page - 1) * perPage

    return {
      items: rows.slice(offset, offset + perPage),
      total,
      page,
      perPage,
    }
  }

  private buildRows(
    userId: string,
    instances: Array<Record<string, unknown>>,
    templateTitles: Record<string, string>,
    versionLabels: Record<string, string>,
    includeRelatedInstances: boolean,
  ): AdminAuditRow[] {
    const rows: AdminAuditRow[] = []

    instances.forEach((instance) => {
      const instanceId = normalizeString(instance.id) || String(instance.id ?? '')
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
          templateTitle: templateTitles[templateId] || templateId || 'Unknown template',
          templateVersionLabel: buildVersionLabel(rawSchemaVersionId, versionLabels),
          timestamp: normalizeString(entry.timestamp),
          eventType: buildEventType(entry),
          statusChangeText: buildStatusChangeText(entry),
          assignmentLabel: buildAssignmentLabel(entry),
          changedFieldCount: changedFields.length,
          changedFields,
          comment: normalizeString(entry.comment),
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

  private async queryItems(collection: string, fields: string): Promise<Array<Record<string, unknown>>> {
    const payload = await this.directusApiClient.readJson<{ data?: Array<Record<string, unknown>> }>(
      `/items/${collection}`,
      {
        query: {
          fields,
          limit: -1,
        },
      },
      `Failed to load ${collection}`,
    )

    return Array.isArray(payload.data) ? payload.data : []
  }
}
