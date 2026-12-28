import type { DirectoryAssignmentType, TemplateDraftPayload } from '../types'

export interface RoleRecipients {
  roleNames: string[]
  actorIds: string[]
  /** Group, department or project the people come from; empty for named users. */
  sourceLabel: string
  sourceType?: DirectoryAssignmentType
}

export interface InstanceActorState {
  index: number
  name: string
  actor: string | string[]
  ownerRoleName: string
  /** All responsible roles; a parallel step has several. */
  ownerRoleNames: string[]
  isTerminal: boolean
  assignmentType?: 'user' | 'group' | 'department' | 'project'
  assignmentSourceId?: string
  assignmentSourceLabel?: string
  assignmentSourceKind?: 'group' | 'department' | 'project'
  recipients: RoleRecipients[]
}

const readRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}

const readAssignmentType = (value: unknown): DirectoryAssignmentType | undefined =>
  value === 'user' || value === 'group' || value === 'department' || value === 'project' ? value : undefined

/** Who gets the step, separately for each responsible role when the request stores it that way. */
const readRecipients = (state: Record<string, unknown>): RoleRecipients[] => {
  const roleNames = readOwnerRoleNames(state)
  const roleActors = readRecord(state.roleActors)
  const sources = readRecord(state.roleAssignmentSources)
  const createEntry = (names: string[], actors: unknown, type: unknown, label: unknown): RoleRecipients => {
    const sourceType = readAssignmentType(type)
    const isNamedGroup = sourceType !== undefined && sourceType !== 'user' && typeof label === 'string'
    return { roleNames: names, actorIds: toActorIdList(actors), sourceType, sourceLabel: isNamedGroup ? label.trim() : '' }
  }

  const byRole = roleNames
    .map((roleName) => {
      const source = readRecord(sources[roleName])
      return createEntry([roleName], roleActors[roleName], source.type, source.sourceLabel)
    })
    .filter((entry) => entry.actorIds.length > 0)
  if (byRole.length > 0) return byRole

  // Older requests only store the people of all roles together and the source of the first role.
  const hasOneRole = roleNames.length <= 1
  const shared = createEntry(
    roleNames,
    state.actor,
    hasOneRole ? state.assignmentType : undefined,
    hasOneRole ? state.assignmentSourceLabel : undefined,
  )
  return shared.actorIds.length > 0 ? [shared] : []
}

const readOwnerRoleNames = (state: { ownerRoleName?: unknown; ownerRoleNames?: unknown }): string[] => {
  const names = Array.isArray(state.ownerRoleNames) && state.ownerRoleNames.length > 0 ? state.ownerRoleNames : [state.ownerRoleName]
  return names.filter((name): name is string => typeof name === 'string' && name.trim().length > 0).map((name) => name.trim())
}

export const toActorIdList = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  }

  if (typeof value === 'string' && value.trim().length > 0) {
    return [value]
  }

  return []
}

export const readIdValue = (value: unknown): string => {
  if (typeof value === 'string') {
    return value
  }

  if (typeof value === 'object' && value !== null) {
    const nestedId = (value as { id?: unknown }).id
    return typeof nestedId === 'string' ? nestedId : ''
  }

  return ''
}

export const resolveInstanceCreatorId = (
  instanceData: Record<string, unknown> | null | undefined
): string => {
  if (!instanceData) {
    return ''
  }

  return readIdValue(instanceData.created_by) || readIdValue(instanceData.user_created)
}

export const normalizeWorkflowInstanceClosedFlag = (value: unknown): boolean => {
  return value === true
}

export const isWorkflowInstanceClosed = (
  instanceData: Record<string, unknown> | null | undefined
): boolean => normalizeWorkflowInstanceClosedFlag(instanceData?.is_closed ?? instanceData?.isClosed)

export const normalizeWorkflowInstanceRecord = (
  instanceData: Record<string, unknown> | null | undefined
): Record<string, unknown> | null => {
  if (!instanceData) {
    return null
  }

  return {
    ...instanceData,
    is_closed: isWorkflowInstanceClosed(instanceData),
  }
}

export const getInstanceActorStates = (
  instanceData: Record<string, unknown> | null,
  draftPayload?: TemplateDraftPayload | null
): InstanceActorState[] => {
  const actorsRaw = instanceData?.actors as { states?: unknown } | undefined
  const rawActorStates = Array.isArray(actorsRaw?.states)
    ? (actorsRaw.states as Array<Record<string, unknown>>)
    : []

  const actorStateByIndex = new Map<number, InstanceActorState>()

  rawActorStates.forEach((state, fallbackIndex) => {
    const index = Number.isFinite(Number(state.index)) ? Number(state.index) : fallbackIndex
    actorStateByIndex.set(index, {
      index,
      name: typeof state.name === 'string' && state.name.trim().length > 0 ? state.name.trim() : '',
      actor: Array.isArray(state.actor)
        ? state.actor.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : typeof state.actor === 'string'
          ? state.actor
          : '',
      ownerRoleName: typeof state.ownerRoleName === 'string' ? state.ownerRoleName.trim() : '',
      ownerRoleNames: readOwnerRoleNames(state),
      isTerminal: state.isTerminal === true,
      assignmentType:
        state.assignmentType === 'user' || state.assignmentType === 'group' || state.assignmentType === 'department' || state.assignmentType === 'project'
          ? state.assignmentType
          : undefined,
      assignmentSourceId: typeof state.assignmentSourceId === 'string' ? state.assignmentSourceId.trim() : '',
      assignmentSourceLabel: typeof state.assignmentSourceLabel === 'string' ? state.assignmentSourceLabel.trim() : '',
      assignmentSourceKind:
        state.assignmentSourceKind === 'group' || state.assignmentSourceKind === 'department' || state.assignmentSourceKind === 'project'
          ? state.assignmentSourceKind
          : undefined,
      recipients: readRecipients(state),
    })
  })

  const templateStates = Array.isArray(draftPayload?.states) ? draftPayload.states : []
  templateStates.forEach((state, fallbackIndex) => {
    const index = Number.isFinite(Number(state.index)) ? Number(state.index) : fallbackIndex
    const existing = actorStateByIndex.get(index)

    actorStateByIndex.set(index, {
      index,
      name: existing?.name || (typeof state.name === 'string' ? state.name.trim() : ''),
      actor: existing?.actor ?? '',
      ownerRoleName:
        existing?.ownerRoleName
        || (typeof state.ownerRoleName === 'string' ? state.ownerRoleName.trim() : ''),
      ownerRoleNames: existing?.ownerRoleNames.length ? existing.ownerRoleNames : readOwnerRoleNames(state),
      isTerminal: existing?.isTerminal === true || state.isTerminal === true,
      assignmentType: existing?.assignmentType,
      assignmentSourceId: existing?.assignmentSourceId,
      assignmentSourceLabel: existing?.assignmentSourceLabel,
      assignmentSourceKind: existing?.assignmentSourceKind,
      recipients: existing?.recipients ?? [],
    })
  })

  return Array.from(actorStateByIndex.values()).sort((left, right) => left.index - right.index)
}

export const findInstanceActorState = (
  instanceData: Record<string, unknown> | null,
  stateIndex: number,
  draftPayload?: TemplateDraftPayload | null
): InstanceActorState | null => {
  return getInstanceActorStates(instanceData, draftPayload).find((state) => state.index === stateIndex) ?? null
}

export const resolvePinnedRawSchemaVersionIdFromInstance = (instanceResponse: Record<string, unknown>): string => {
  const rawSchemaVersionField =
    instanceResponse?.template_raw_schema_version_id
    ?? instanceResponse?.template_raw_schema_version
    ?? instanceResponse?.raw_schema_version_id

  return readIdValue(rawSchemaVersionField)
}
