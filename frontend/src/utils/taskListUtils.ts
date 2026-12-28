import { searchDirectoryUsersSync, USERS_ARRAY } from '../api/getUsers'
import { FormInstance, FormState, ParticipationView, TaskDatePresetFilter, TaskFilters } from '../types'
import { slugifyDisplayName } from './slugify'
import {
  normalizeWorkflowInstanceClosedFlag,
  readIdValue,
  resolveInstanceCreatorId,
  toActorIdList,
} from './workflowInstanceUtils'

interface FilterTaskInstancesParams {
  currentUserId?: string
  filters: TaskFilters
  titleByTemplateId: Map<string, string>
}

export const normalizeId = (value: string | undefined): string => (value ?? '').trim().toLowerCase()

const normalizeSearchText = (value: string): string =>
  slugifyDisplayName(value, '')
    .replace(/-/g, ' ')
    .trim()

const getActiveState = (instance: FormInstance) =>
  instance.actors.states.find((stateItem) => stateItem.index === instance.currentStepIndex)

const isResolvedFromGroupAssignment = (
  assignmentType: FormInstance['actors']['states'][number]['assignmentType']
): boolean =>
  assignmentType === 'group' || assignmentType === 'department' || assignmentType === 'project'

const getResolvedTitle = (instance: FormInstance, titleByTemplateId: Map<string, string>): string =>
  instance.templateTitle ?? titleByTemplateId.get(instance.templateId) ?? instance.templateId

const getUpdatedTimestamp = (instance: FormInstance): string => instance.dateUpdated ?? instance.dateCreated

const startOfLocalDay = (date: Date): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0).getTime()

const endOfLocalDay = (date: Date): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999).getTime()

const addDays = (date: Date, days: number): Date => {
  const nextDate = new Date(date)
  nextDate.setDate(nextDate.getDate() + days)
  return nextDate
}

const createDayBoundary = (value: string, boundary: 'start' | 'end'): number | null => {
  const trimmedValue = value.trim()
  if (!trimmedValue) {
    return null
  }

  const date = new Date(
    boundary === 'start'
      ? `${trimmedValue}T00:00:00`
      : `${trimmedValue}T23:59:59.999`
  )
  const timestamp = date.getTime()
  return Number.isNaN(timestamp) ? null : timestamp
}

const resolvePresetDateRange = (
  preset: TaskDatePresetFilter,
  now = new Date()
): { fromTimestamp: number | null; toTimestamp: number | null } => {
  const todayStart = startOfLocalDay(now)
  const todayEnd = endOfLocalDay(now)

  if (preset === 'today') {
    return { fromTimestamp: todayStart, toTimestamp: todayEnd }
  }

  if (preset === 'last7') {
    return {
      fromTimestamp: startOfLocalDay(addDays(now, -6)),
      toTimestamp: todayEnd,
    }
  }

  if (preset === 'last30') {
    return {
      fromTimestamp: startOfLocalDay(addDays(now, -29)),
      toTimestamp: todayEnd,
    }
  }

  if (preset === 'thisMonth') {
    return {
      fromTimestamp: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime(),
      toTimestamp: todayEnd,
    }
  }

  return { fromTimestamp: null, toTimestamp: null }
}

const resolveDateRange = (filters: TaskFilters): { fromTimestamp: number | null; toTimestamp: number | null } => {
  if (filters.datePreset === 'custom') {
    return {
      fromTimestamp: createDayBoundary(filters.dateFrom, 'start'),
      toTimestamp: createDayBoundary(filters.dateTo, 'end'),
    }
  }

  return resolvePresetDateRange(filters.datePreset)
}

const matchesSelectedDateFilter = (instance: FormInstance, filters: TaskFilters): boolean => {
  const value = filters.dateField === 'created'
    ? instance.dateCreated
    : getUpdatedTimestamp(instance)

  const timestamp = Date.parse(value ?? '')
  if (Number.isNaN(timestamp)) {
    return false
  }

  const { fromTimestamp, toTimestamp } = resolveDateRange(filters)
  if (fromTimestamp !== null && timestamp < fromTimestamp) {
    return false
  }

  if (toTimestamp !== null && timestamp > toTimestamp) {
    return false
  }

  return true
}

const matchesTitleQuery = (
  instance: FormInstance,
  titleByTemplateId: Map<string, string>,
  titleQuery: string
): boolean => {
  const normalizedQuery = normalizeSearchText(titleQuery)
  if (!normalizedQuery) {
    return true
  }

  return normalizeSearchText(getResolvedTitle(instance, titleByTemplateId)).includes(normalizedQuery)
}

const matchesStatusFilter = (instance: FormInstance, status: TaskFilters['status']): boolean => {
  if (status === 'all') {
    return true
  }

  return status === 'open' ? !instance.isClosed : instance.isClosed
}

const getOtherActorIds = (instance: FormInstance, currentUserId?: string): string[] => {
  const currentId = normalizeId(currentUserId)
  const actorIds = new Set<string>()

  instance.actors.states.forEach((state) => {
    toActorIdList(state.actor).forEach((actorId) => {
      const normalizedActorId = normalizeId(actorId)
      if (!normalizedActorId || normalizedActorId === currentId) {
        return
      }

      actorIds.add(normalizedActorId)
    })
  })

  return Array.from(actorIds)
}

const matchesActorQuery = (
  instance: FormInstance,
  actorQuery: string,
  currentUserId?: string
): boolean => {
  const trimmedQuery = actorQuery.trim()
  if (!trimmedQuery) {
    return true
  }

  const otherActorIds = getOtherActorIds(instance, currentUserId)
  if (otherActorIds.length === 0) {
    return false
  }

  const matchingActorIds = new Set(
    searchDirectoryUsersSync(trimmedQuery, Math.max(USERS_ARRAY.length, 25)).map((user) => normalizeId(user.id))
  )

  return otherActorIds.some((actorId) => matchingActorIds.has(actorId))
}

const isCurrentUserOnActiveState = (instance: FormInstance, currentUserId?: string): boolean => {
  const currentId = normalizeId(currentUserId)
  if (!currentId || instance.isClosed) {
    return false
  }

  const activeState = getActiveState(instance)
  if (!activeState) {
    return false
  }

  return toActorIdList(activeState.actor)
    .map((actorId) => normalizeId(actorId))
    .includes(currentId)
}

const getActorStatesForUser = (instance: FormInstance, currentUserId?: string) => {
  const currentId = normalizeId(currentUserId)
  if (!currentId) {
    return []
  }

  return instance.actors.states.filter((state) =>
    toActorIdList(state.actor)
      .map((actorId) => normalizeId(actorId))
      .includes(currentId)
  )
}

export const mapInstanceState = (instance: FormInstance): FormState => {
  if (instance.isClosed) {
    return 'Closed'
  }

  if (instance.currentStepIndex <= 0) {
    return 'Draft'
  }

  return 'Submitted'
}

export const mapRawInstance = (raw: Record<string, unknown>): FormInstance => {
  const rawActors = typeof raw.actors === 'object' && raw.actors !== null
    ? raw.actors as { states?: unknown }
    : undefined
  const rawStates = Array.isArray(rawActors?.states)
    ? rawActors.states as Array<Record<string, unknown>>
    : []

  return {
    id: String(raw.id ?? ''),
    templateId:
      (typeof raw.templateId === 'string' && raw.templateId.trim())
      || readIdValue(raw.template_id),
    templateTitle: typeof raw.templateTitle === 'string'
      ? raw.templateTitle
      : typeof raw.template_id === 'object' && raw.template_id !== null && typeof (raw.template_id as { title?: unknown }).title === 'string'
        ? String((raw.template_id as { title: string }).title)
        : undefined,
    templateRawSchemaVersionId:
      (typeof raw.templateRawSchemaVersionId === 'string' && raw.templateRawSchemaVersionId.trim())
      || readIdValue(raw.template_raw_schema_version_id),
    createdBy:
      (typeof raw.createdBy === 'string' && raw.createdBy.trim())
      || resolveInstanceCreatorId(raw),
    dateCreated: String(raw.dateCreated ?? raw.date_created ?? ''),
    dateUpdated:
      typeof raw.dateUpdated === 'string'
        ? raw.dateUpdated
        : typeof raw.date_updated === 'string'
          ? raw.date_updated
          : undefined,
    currentStepIndex: Number(raw.currentStepIndex ?? raw.current_step_index ?? 0),
    isClosed: normalizeWorkflowInstanceClosedFlag(raw.isClosed ?? raw.is_closed),
    actors: {
      states: rawStates.map((state, stateIndex) => ({
        index: Number.isFinite(Number(state.index)) ? Number(state.index) : stateIndex,
        name: typeof state.name === 'string' ? state.name : `State ${stateIndex}`,
        ownerRoleName: typeof state.ownerRoleName === 'string' ? state.ownerRoleName.trim() : undefined,
        isTerminal: state.isTerminal === true,
        assignmentType:
          state.assignmentType === 'user' || state.assignmentType === 'group' || state.assignmentType === 'department' || state.assignmentType === 'project'
            ? state.assignmentType
            : undefined,
        assignmentSourceId: typeof state.assignmentSourceId === 'string' ? state.assignmentSourceId.trim() : undefined,
        assignmentSourceLabel: typeof state.assignmentSourceLabel === 'string' ? state.assignmentSourceLabel.trim() : undefined,
        assignmentSourceKind:
          state.assignmentSourceKind === 'group' || state.assignmentSourceKind === 'department' || state.assignmentSourceKind === 'project'
            ? state.assignmentSourceKind
            : undefined,
        actor: Array.isArray(state.actor)
          ? state.actor.filter((item): item is string => typeof item === 'string')
          : typeof state.actor === 'string'
            ? state.actor
            : ''
      }))
    }
  }
}

export const filterTaskInstances = (
  instances: FormInstance[],
  { currentUserId, filters, titleByTemplateId }: FilterTaskInstancesParams
): FormInstance[] => {
  return instances.filter((instance) => (
    matchesTitleQuery(instance, titleByTemplateId, filters.titleQuery)
    && matchesStatusFilter(instance, filters.status)
    && matchesSelectedDateFilter(instance, filters)
    && matchesActorQuery(instance, filters.actorQuery, currentUserId)
  ))
}

export const selectStartedByMe = (instances: FormInstance[], currentUserId?: string): FormInstance[] => {
  if (!currentUserId) {
    return []
  }

  const currentId = normalizeId(currentUserId)
  return instances.filter((instance) => normalizeId(instance.createdBy) === currentId)
}

export const selectNeedsMyAction = (instances: FormInstance[], currentUserId?: string): FormInstance[] => {
  if (!currentUserId) {
    return []
  }

  const currentId = normalizeId(currentUserId)

  return instances.filter((instance) => {
    if (instance.isClosed) {
      return false
    }

    const activeState = getActiveState(instance)
    if (!activeState) {
      return false
    }

    if (isResolvedFromGroupAssignment(activeState.assignmentType)) {
      return false
    }

    const assignedActorIds = toActorIdList(activeState.actor).map((id) => normalizeId(id))
    return assignedActorIds.includes(currentId)
  })
}

export const selectNeedsMyGroupAction = (instances: FormInstance[], currentUserId?: string): FormInstance[] => {
  if (!currentUserId) {
    return []
  }

  const currentId = normalizeId(currentUserId)

  return instances.filter((instance) => {
    if (instance.isClosed) {
      return false
    }

    const activeState = getActiveState(instance)
    if (!activeState || !isResolvedFromGroupAssignment(activeState.assignmentType)) {
      return false
    }

    const assignedActorIds = toActorIdList(activeState.actor).map((id) => normalizeId(id))
    return assignedActorIds.includes(currentId)
  })
}

export const selectParticipationInstances = (
  instances: FormInstance[],
  currentUserId: string | undefined,
  participationView: ParticipationView
): FormInstance[] => {
  if (!currentUserId) {
    return []
  }

  return instances.filter((instance) => {
    const actorStates = getActorStatesForUser(instance, currentUserId)
    if (actorStates.length === 0 || isCurrentUserOnActiveState(instance, currentUserId)) {
      return false
    }

    return participationView === 'ahead'
      ? actorStates.some((state) => state.index > instance.currentStepIndex)
      : actorStates.some((state) => state.index < instance.currentStepIndex)
  })
}

export const getTaskInstanceTitle = (
  instance: FormInstance,
  titleByTemplateId: Map<string, string>
): string => getResolvedTitle(instance, titleByTemplateId)

export const getTaskInstanceUpdatedAt = (instance: FormInstance): string => getUpdatedTimestamp(instance)
