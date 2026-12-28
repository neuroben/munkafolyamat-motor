import { AppError } from '../../shared/errors.js'
import type {
  FieldPermission,
  InstanceActorState,
  InstanceRoleAssignmentSource,
  NoAccessReason,
  StateApproval,
  StateCompletionMode,
  TemplateDraftPayload,
  TemplateFieldRule,
  TemplateStateCompletionPolicy,
  TemplateStateSlot,
  WorkflowAccessContext,
} from './types.js'
import { listActiveGroupFields } from './conditionalGroups.js'
import { getTopLevelWorkflowFieldKey } from './workflowFileFields.js'

type InstanceData = Record<string, unknown>

export const SYSTEM_CLOSED_STATE_ID = '__system_closed__'

const PERMISSION_PRIORITY: Record<FieldPermission, number> = {
  hidden: 0,
  read: 1,
  write: 2,
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const mergeFormData = (
  base: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> => {
  const result: Record<string, unknown> = { ...base }

  for (const [key, patchValue] of Object.entries(patch)) {
    if (isPlainObject(patchValue) && isPlainObject(result[key])) {
      result[key] = mergeFormData(result[key] as Record<string, unknown>, patchValue)
      continue
    }

    result[key] = patchValue
  }

  return result
}

export const getInstanceHistoryEntries = (instance: InstanceData | null): Array<Record<string, unknown>> => {
  if (!instance) {
    return []
  }

  const legacyEntries = Array.isArray(instance.state_history) ? instance.state_history : []
  const currentEntries = Array.isArray(instance.instance_history) ? instance.instance_history : []
  if (legacyEntries.length === 0 && currentEntries.length === 0) {
    return []
  }

  // Both history columns can exist (dual-column migration): merge them
  // instead of silently dropping one side.
  return mergeHistoryEntries(legacyEntries, currentEntries)
}

/**
 * Merges legacy (`state_history`) and current (`instance_history`) entries,
 * legacy first, with exact-duplicate elimination (migration copies).
 */
export const mergeHistoryEntries = (legacyEntries: unknown, currentEntries: unknown): Array<Record<string, unknown>> => {
  const asRecords = (value: unknown): Array<Record<string, unknown>> =>
    Array.isArray(value)
      ? value.filter((entry): entry is Record<string, unknown> => isPlainObject(entry))
      : []

  const seen = new Set<string>()
  const merged: Array<Record<string, unknown>> = []
  for (const entry of [...asRecords(legacyEntries), ...asRecords(currentEntries)]) {
    const key = JSON.stringify(entry)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    merged.push(entry)
  }

  return merged
}

export const getHistoryFieldName = (instance: InstanceData): 'instance_history' | 'state_history' =>
  'instance_history' in instance ? 'instance_history' : 'state_history'

export const getLatestFormDataUpToState = (instance: InstanceData | null): Record<string, unknown> => {
  if (!instance) {
    return {}
  }

  const history = getInstanceHistoryEntries(instance)
  let mergedData: Record<string, unknown> = {}

  for (const entry of history) {
    const entryFormData = entry.formData
    if (isPlainObject(entryFormData)) {
      mergedData = { ...entryFormData }
      continue
    }

    const changedFields = entry.changedFields
    if (isPlainObject(changedFields)) {
      mergedData = mergeFormData(mergedData, changedFields)
    }
  }

  return mergedData
}

export const getCurrentStepIndex = (instanceData: InstanceData | null): number => {
  const rawIndex = instanceData?.current_step_index
  return typeof rawIndex === 'number' ? rawIndex : Number(rawIndex ?? 0)
}

export const normalizeWorkflowInstanceClosedFlag = (value: unknown): boolean => {
  return value === true
}

export const isWorkflowInstanceClosed = (instanceData: InstanceData | null | undefined): boolean =>
  normalizeWorkflowInstanceClosedFlag(instanceData?.is_closed)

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

type ParticipantKind = InstanceRoleAssignmentSource['type']

/** One participant as it appears in `instance.participant_refs`. */
export const formatParticipantRef = (kind: ParticipantKind, id: string): string => `|${kind}:${id}|`

/**
 * Everyone who may have a role in the instance, as text the database can
 * search: `|user:<id>|group:<id>|`. The case list uses it to load only the
 * instances that may concern a user. It names every possible participant,
 * also those who left a group since, so it never decides about access.
 * `backend/schema/backfill.sql` fills the same value for older instances.
 */
export const buildParticipantRefs = (actors: unknown): string => {
  const refs = new Set<string>()
  for (const state of getInstanceActorStates({ actors }, null)) {
    const userIds = [...toActorIdList(state.actor), ...Object.values(state.roleActors ?? {}).flat()]
    userIds.forEach((userId) => refs.add(`user:${userId.trim()}`))
    Object.values(state.roleAssignmentSources ?? {}).forEach(({ type, sourceId }) => {
      if (sourceId) refs.add(`${type}:${sourceId}`)
    })
  }
  return `|${Array.from(refs, (ref) => `${ref}|`).join('')}`
}

export const resolveInstanceCreatorId = (instanceData: InstanceData | null | undefined): string => {
  if (!instanceData) {
    return ''
  }

  return readIdValue(instanceData.created_by) || readIdValue(instanceData.user_created)
}

const readWorkflowRoleName = (role: Partial<{ name: string; roleName: string }>): string => {
  if (typeof role.name === 'string' && role.name.trim().length > 0) {
    return role.name.trim()
  }

  if (typeof role.roleName === 'string' && role.roleName.trim().length > 0) {
    return role.roleName.trim()
  }

  return ''
}

const readWorkflowRoleLabel = (role: Partial<{ label: string; displayName: string; roleName: string; name: string }>): string => {
  if (typeof role.label === 'string' && role.label.trim().length > 0) {
    return role.label.trim()
  }

  if (typeof role.displayName === 'string' && role.displayName.trim().length > 0) {
    return role.displayName.trim()
  }

  return readWorkflowRoleName(role)
}

const slugifyDisplayName = (value: string, fallback = ''): string => {
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')

  return normalized || fallback
}

export const getSubmitterRoleName = (roles: Array<Partial<{ name: string; roleName: string; label: string; displayName: string }>>): string => {
  const explicitSubmitter = roles.find(
    (role) =>
      slugifyDisplayName(readWorkflowRoleName(role), '') === 'beado'
      || slugifyDisplayName(readWorkflowRoleLabel(role), '') === 'beado',
  )

  if (explicitSubmitter) {
    const roleName = readWorkflowRoleName(explicitSubmitter)
    if (roleName) {
      return roleName
    }
  }

  const firstRoleName = readWorkflowRoleName(roles[0] ?? {})
  return firstRoleName || 'beado'
}

const getRoleMatchTokens = (role: Partial<{ name: string; roleName: string; label: string; displayName: string }>): string[] =>
  Array.from(
    new Set(
      `${readWorkflowRoleName(role)} ${readWorkflowRoleLabel(role)}`
        .split(/\s+/)
        .flatMap((part) => slugifyDisplayName(part, '').split('-'))
        .map((token) => token.trim())
        .filter(Boolean),
    ),
  )

const getStateMatchTokens = (state: Pick<TemplateStateSlot, 'name'>): string[] =>
  Array.from(
    new Set(
      slugifyDisplayName(state.name ?? '', '')
        .split('-')
        .map((token) => token.trim())
        .filter(Boolean),
    ),
  )

const scoreRoleMatch = (stateTokens: string[], roleTokens: string[]): number => {
  let score = 0

  for (const stateToken of stateTokens) {
    for (const roleToken of roleTokens) {
      if (stateToken === roleToken) {
        score += 3
        continue
      }

      if (stateToken.startsWith(roleToken) || roleToken.startsWith(stateToken)) {
        score += 2
        continue
      }

      if (stateToken.includes(roleToken) || roleToken.includes(stateToken)) {
        score += 1
      }
    }
  }

  return score
}

const resolveLegacyOwnerRoleName = (
  state: TemplateStateSlot,
  stateIndex: number,
  roles: Array<Partial<{ name: string; roleName: string; label: string; displayName: string }>>,
): string => {
  if (stateIndex <= 0 || roles.length === 0) {
    return stateIndex === 0 ? getSubmitterRoleName(roles) : ''
  }

  const stateTokens = getStateMatchTokens(state)
  let bestMatch: { roleName: string; score: number } | null = null

  for (const role of roles) {
    const roleName = readWorkflowRoleName(role)
    if (!roleName || roleName === getSubmitterRoleName(roles)) {
      continue
    }

    const score = scoreRoleMatch(stateTokens, getRoleMatchTokens(role))
    if (score <= 0) {
      continue
    }

    if (!bestMatch || score > bestMatch.score) {
      bestMatch = { roleName, score }
    }
  }

  if (bestMatch) {
    return bestMatch.roleName
  }

  const indexedRole = readWorkflowRoleName(roles[stateIndex] ?? {})
  return indexedRole || ''
}

export const normalizeTemplateStateSlots = (
  slots: TemplateStateSlot[],
  roles: Array<Partial<{ name: string; roleName: string; label: string; displayName: string }>>,
  baseStateName = 'Draft',
): TemplateStateSlot[] => {
  const safeSlots = Array.isArray(slots) ? slots : []

  const normalized = safeSlots.map((slot, index) => {
    const explicitOwnerRoleName =
      typeof slot.ownerRoleName === 'string' && slot.ownerRoleName.trim().length > 0
        ? slot.ownerRoleName.trim()
        : ''
    const explicitOwnerNames = Array.isArray(slot.ownerRoleNames)
      ? slot.ownerRoleNames
        .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
        .map((name) => name.trim())
      : []
    const inferredTerminal =
      slot.isTerminal === true || (index === safeSlots.length - 1 && index > 0 && !explicitOwnerRoleName && explicitOwnerNames.length === 0 && index >= roles.length)
    const ownerRoleName =
      index === 0
        ? getSubmitterRoleName(roles)
        : inferredTerminal
          ? ''
          : explicitOwnerRoleName
            || explicitOwnerNames[0]
            || resolveLegacyOwnerRoleName(slot, index, roles)

    return {
      index,
      name: index === 0 ? (slot.name?.trim() ? slot.name.trim() : baseStateName) : slot.name?.trim() ?? '',
      actor: typeof slot.actor === 'string' ? slot.actor : '',
      ownerRoleName,
      isTerminal: inferredTerminal,
      ownerRoleNames: normalizeStateOwnerRoleNames(slot, ownerRoleName, inferredTerminal),
      completionPolicy: normalizeStateCompletionPolicy(slot.completionPolicy),
    }
  })

  if (normalized.length === 0) {
    return [
      {
        index: 0,
        name: baseStateName,
        actor: '',
        ownerRoleName: getSubmitterRoleName(roles),
        isTerminal: false,
        ownerRoleNames: [getSubmitterRoleName(roles)].filter(Boolean),
        completionPolicy: { mode: 'all-of' },
      },
    ]
  }

  return normalized
}

const normalizeStateOwnerRoleNames = (
  slot: Pick<TemplateStateSlot, 'ownerRoleNames' | 'ownerRoleName'>,
  fallbackOwnerRoleName: string,
  isTerminal: boolean,
): string[] => {
  if (isTerminal) {
    return []
  }

  const explicitList = Array.isArray(slot.ownerRoleNames)
    ? slot.ownerRoleNames
      .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
      .map((name) => name.trim())
    : []

  const names = explicitList.length > 0
    ? explicitList
    : (fallbackOwnerRoleName ? [fallbackOwnerRoleName] : [])

  return Array.from(new Set(names))
}

const normalizeStateCompletionPolicy = (
  policy: TemplateStateSlot['completionPolicy'],
): TemplateStateCompletionPolicy => {
  const mode: StateCompletionMode =
    policy?.mode === 'any-of' || policy?.mode === 'at-least' || policy?.mode === 'all-of'
      ? policy.mode
      : 'all-of'

  if (mode !== 'at-least') {
    return { mode }
  }

  const threshold = Number(policy?.threshold)
  return {
    mode,
    threshold: Number.isFinite(threshold) ? Math.max(1, Math.floor(threshold)) : 1,
  }
}

/**
 * Reads recorded approvals from the instance record (`actors.approvals`).
 * Tolerant: legacy instances without the field read as "no approvals".
 */
export const getInstanceStateApprovals = (instanceData: InstanceData | null): StateApproval[] => {
  const actorsRaw = instanceData?.actors as { approvals?: unknown } | undefined
  if (!Array.isArray(actorsRaw?.approvals)) {
    return []
  }

  return (actorsRaw.approvals as unknown[]).filter((entry): entry is StateApproval => {
    if (typeof entry !== 'object' || entry === null) {
      return false
    }

    const approval = entry as Record<string, unknown>
    return Number.isInteger(approval.stateIndex)
      && typeof approval.roleName === 'string' && approval.roleName.trim().length > 0
      && typeof approval.userId === 'string' && approval.userId.trim().length > 0
  })
}

export const getStateApprovalsForIndex = (instanceData: InstanceData | null, stateIndex: number): StateApproval[] =>
  getInstanceStateApprovals(instanceData).filter((approval) => approval.stateIndex === stateIndex)

/**
 * Approvals that stay valid when the workflow (re-)enters `targetStateIndex`:
 * only those of earlier states. The target and everything after it must be
 * decided again.
 */
export const getApprovalsBeforeState = (instanceData: InstanceData | null, targetStateIndex: number): StateApproval[] =>
  getInstanceStateApprovals(instanceData).filter((approval) => approval.stateIndex < targetStateIndex)

/**
 * Evaluates a state's completion policy against its recorded approvals.
 * Single-owner states behave exactly like the legacy linear model.
 */
export const isStateCompletionSatisfied = (
  ownerRoleNames: string[],
  completionPolicy: TemplateStateCompletionPolicy | null | undefined,
  approvals: StateApproval[],
): boolean => {
  if (ownerRoleNames.length === 0) {
    return true
  }

  const approvedRoles = new Set(approvals.map((approval) => approval.roleName))
  const mode = completionPolicy?.mode ?? 'all-of'

  if (mode === 'any-of') {
    return ownerRoleNames.some((roleName) => approvedRoles.has(roleName))
  }

  if (mode === 'at-least') {
    const threshold = Math.min(
      Math.max(1, Math.floor(Number(completionPolicy?.threshold) || 1)),
      ownerRoleNames.length,
    )
    return ownerRoleNames.filter((roleName) => approvedRoles.has(roleName)).length >= threshold
  }

  return ownerRoleNames.every((roleName) => approvedRoles.has(roleName))
}

export const normalizeTemplateDraftPayload = (payload: TemplateDraftPayload): TemplateDraftPayload => {
  const roles = Array.isArray(payload.roles) ? payload.roles : []
  const { transitions: _legacyTransitions, ...rest } = payload as TemplateDraftPayload & { transitions?: unknown }

  return {
    ...rest,
    states: normalizeTemplateStateSlots(payload.states ?? [], roles),
  }
}

export const normalizeTemplateDraftPayloadForSave = (payload: TemplateDraftPayload): TemplateDraftPayload => {
  const roles = Array.isArray(payload.roles) ? payload.roles : []
  const { transitions: _legacyTransitions, ...rest } = payload as TemplateDraftPayload & { transitions?: unknown }
  const stateIndexMap = new Map<number, number>()
  const businessStateInputs = (payload.states ?? [])
    .flatMap((state, index) => {
      if (state.isTerminal === true) return []
      stateIndexMap.set(index, stateIndexMap.size)
      return [state]
    })
  const states = normalizeTemplateStateSlots(businessStateInputs, roles)
    .map((state, index) => {
      const { isTerminal: _legacyTerminal, ...businessState } = state
      return { ...businessState, index }
    })
  const fieldRules = payload.field_rules
    ?.flatMap((rule) => {
      const stateIndex = stateIndexMap.get(rule.stateIndex)
      return stateIndex === undefined ? [] : [{ ...rule, stateIndex }]
    })

  return {
    ...rest,
    states,
    ...(fieldRules ? { field_rules: fieldRules } : {}),
  }
}

export const getTopLevelSchemaFieldKeys = (payload: TemplateDraftPayload): string[] => {
  const rawProperties =
    payload.schema_json &&
    typeof payload.schema_json === 'object' &&
    'properties' in payload.schema_json &&
    payload.schema_json.properties &&
    typeof payload.schema_json.properties === 'object'
      ? (payload.schema_json.properties as Record<string, unknown>)
      : {}

  return Object.keys(rawProperties)
}

const isFieldPermission = (value: unknown): value is FieldPermission =>
  value === 'hidden' || value === 'read' || value === 'write'

const createRuleKey = (roleName: string, stateIndex: number, fieldKey: string): string =>
  `${roleName}::${stateIndex}::${fieldKey}`

export const normalizeFieldRules = (payload: TemplateDraftPayload): TemplateFieldRule[] => {
  const fieldKeys = getTopLevelSchemaFieldKeys(payload)
  const ruleMap: Record<string, FieldPermission> = {}

  // Fail-closed default: every role x state x field starts as hidden.
  // Only explicit, valid rules can open up visibility. (Previously this
  // seeded 'write', which granted full access on any template without a
  // permission schema or with a typo'd rule.)
  payload.roles.forEach((role) => {
    payload.states.forEach((state) => {
      fieldKeys.forEach((fieldKey) => {
        ruleMap[createRuleKey(role.roleName, state.index, fieldKey)] = 'hidden'
      })
    })
  })

  for (const rule of payload.field_rules ?? []) {
    if (!rule.roleName || !Number.isFinite(Number(rule.stateIndex)) || !fieldKeys.includes(rule.fieldKey) || !isFieldPermission(rule.permission)) {
      continue
    }

    const key = createRuleKey(rule.roleName.trim(), Number(rule.stateIndex), rule.fieldKey.trim())
    if (key in ruleMap) {
      ruleMap[key] = rule.permission
    }
  }

  return payload.roles.flatMap((role) =>
    payload.states.flatMap((state) =>
      fieldKeys.map((fieldKey) => ({
        roleName: role.roleName,
        stateIndex: state.index,
        fieldKey,
        permission: ruleMap[createRuleKey(role.roleName, state.index, fieldKey)] ?? 'hidden',
      })),
    ),
  )
}

export const getInstanceActorStates = (
  instanceData: InstanceData | null,
  draftPayload?: TemplateDraftPayload | null,
): InstanceActorState[] => {
  const actorsRaw = instanceData?.actors as { states?: unknown } | undefined
  const rawActorStates = Array.isArray(actorsRaw?.states)
    ? (actorsRaw.states as Array<Record<string, unknown>>)
    : []

  const actorStateByIndex = new Map<number, InstanceActorState>()

  rawActorStates.forEach((state, fallbackIndex) => {
    const index = Number.isFinite(Number(state.index)) ? Number(state.index) : fallbackIndex
    const ownerRoleName = typeof state.ownerRoleName === 'string' ? state.ownerRoleName.trim() : ''
    actorStateByIndex.set(index, {
      index,
      name: typeof state.name === 'string' && state.name.trim().length > 0 ? state.name.trim() : '',
      actor: Array.isArray(state.actor)
        ? state.actor.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : typeof state.actor === 'string'
          ? state.actor
          : '',
      ownerRoleName,
      isTerminal: state.isTerminal === true,
      ownerRoleNames: readStringArray(state.ownerRoleNames, ownerRoleName),
      completionPolicy: normalizeStateCompletionPolicy(
        isPlainObject(state.completionPolicy)
          ? state.completionPolicy as unknown as TemplateStateSlot['completionPolicy']
          : undefined,
      ),
      roleActors: readRoleActors(state.roleActors),
      roleAssignmentSources: readRoleAssignmentSources(state.roleAssignmentSources),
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
    })
  })

  const templateStates = Array.isArray(draftPayload?.states) ? draftPayload.states : []
  templateStates.forEach((state, fallbackIndex) => {
    const index = Number.isFinite(Number(state.index)) ? Number(state.index) : fallbackIndex
    const existing = actorStateByIndex.get(index)
    const templateOwnerRoleName = typeof state.ownerRoleName === 'string' ? state.ownerRoleName.trim() : ''

    actorStateByIndex.set(index, {
      index,
      name: existing?.name || (typeof state.name === 'string' ? state.name.trim() : ''),
      actor: existing?.actor ?? '',
      ownerRoleName: existing?.ownerRoleName || templateOwnerRoleName,
      isTerminal: existing?.isTerminal === true || state.isTerminal === true,
      ownerRoleNames: existing?.ownerRoleNames?.length
        ? existing.ownerRoleNames
        : normalizeStateOwnerRoleNames(
          { ownerRoleNames: state.ownerRoleNames, ownerRoleName: templateOwnerRoleName },
          templateOwnerRoleName,
          state.isTerminal === true,
        ),
      completionPolicy: existing?.completionPolicy ?? normalizeStateCompletionPolicy(state.completionPolicy),
      roleActors: existing?.roleActors,
      roleAssignmentSources: existing?.roleAssignmentSources,
      assignmentType: existing?.assignmentType,
      assignmentSourceId: existing?.assignmentSourceId,
      assignmentSourceLabel: existing?.assignmentSourceLabel,
      assignmentSourceKind: existing?.assignmentSourceKind,
    })
  })

  return Array.from(actorStateByIndex.values()).sort((left, right) => left.index - right.index)
}

const readStringArray = (value: unknown, fallbackSingle: string): string[] => {
  const names = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim())
    : []
  const merged = names.length > 0 ? names : (fallbackSingle ? [fallbackSingle] : [])
  return Array.from(new Set(merged))
}

const readRoleActors = (value: unknown): Record<string, string[]> | undefined => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined
  }

  const roleActors: Record<string, string[]> = {}
  for (const [roleName, actorValue] of Object.entries(value as Record<string, unknown>)) {
    const ids = toActorIdList(actorValue)
    if (roleName.trim() && ids.length > 0) {
      roleActors[roleName.trim()] = Array.from(new Set(ids))
    }
  }

  return Object.keys(roleActors).length > 0 ? roleActors : undefined
}

const readRoleAssignmentSources = (value: unknown): Record<string, InstanceRoleAssignmentSource> | undefined => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined
  }

  const sources: Record<string, InstanceRoleAssignmentSource> = {}
  for (const [roleName, sourceValue] of Object.entries(value as Record<string, unknown>)) {
    if (!roleName.trim() || typeof sourceValue !== 'object' || sourceValue === null || Array.isArray(sourceValue)) {
      continue
    }

    const source = sourceValue as Record<string, unknown>
    const type = source.type
    if (type !== 'user' && type !== 'group' && type !== 'department' && type !== 'project') {
      continue
    }

    sources[roleName.trim()] = {
      type,
      ...(typeof source.sourceId === 'string' && source.sourceId.trim() ? { sourceId: source.sourceId.trim() } : {}),
      ...(typeof source.sourceLabel === 'string' && source.sourceLabel.trim() ? { sourceLabel: source.sourceLabel.trim() } : {}),
      ...(source.sourceKind === 'group' || source.sourceKind === 'department' || source.sourceKind === 'project'
        ? { sourceKind: source.sourceKind }
        : {}),
    }
  }

  return Object.keys(sources).length > 0 ? sources : undefined
}

export const findInstanceActorState = (
  instanceData: InstanceData | null,
  stateIndex: number,
  draftPayload?: TemplateDraftPayload | null,
): InstanceActorState | null =>
  getInstanceActorStates(instanceData, draftPayload).find((state) => state.index === stateIndex) ?? null

/**
 * Live-resolved tag membership per owner role name, injected by the service
 * layer (which owns directory I/O). This module stays pure/sync: every
 * function treats this parameter as an already-resolved fact.
 *
 * Semantics per role:
 * - entry present -> the live member list wins (empty = fail-closed deny,
 *   e.g. deleted tag, evacuated group, or unreachable directory);
 * - entry absent -> the stored snapshot (`roleActors`) stays authoritative,
 *   which covers named-user assignments and legacy instances.
 */
export type LiveRoleActors = ReadonlyMap<string, readonly string[]>

/**
 * Effective actor ids of one owner role: live tag membership first,
 * stored snapshot otherwise. Legacy states without `roleActors` share the
 * flat `actor` list across all owners (unchanged behavior).
 */
export const getEffectiveRoleActorIds = (
  state: InstanceActorState | null,
  roleName: string,
  liveRoleActors?: LiveRoleActors,
): string[] => {
  if (!state) {
    return []
  }

  const live = liveRoleActors?.get(roleName)
  if (live !== undefined) {
    return [...live]
  }

  const snapshot = state.roleActors?.[roleName]
  if (snapshot !== undefined) {
    return [...snapshot]
  }

  if (!state.roleActors) {
    return toActorIdList(state.actor)
  }

  return []
}

/**
 * Owner roles of a state that contain the user. Parallel states resolve
 * through per-role actor lists; legacy single-owner states fall back to
 * the flat actor list. Pass `liveRoleActors` to resolve tag-sourced roles
 * against current directory membership instead of the creation snapshot.
 */
export const resolveUserRolesAtState = (
  state: InstanceActorState | null,
  userId: string,
  liveRoleActors?: LiveRoleActors,
): string[] => {
  if (!state) {
    return []
  }

  const owners = state.ownerRoleNames?.length
    ? state.ownerRoleNames
    : (state.ownerRoleName ? [state.ownerRoleName] : [])
  if (owners.length === 0) {
    return []
  }

  return owners.filter((roleName) => getEffectiveRoleActorIds(state, roleName, liveRoleActors).includes(userId))
}

const mergePermission = (currentPermission: FieldPermission | undefined, nextPermission: FieldPermission): FieldPermission => {
  if (!currentPermission) {
    return nextPermission
  }

  return PERMISSION_PRIORITY[nextPermission] > PERMISSION_PRIORITY[currentPermission] ? nextPermission : currentPermission
}

export const buildWorkflowAccessContext = (
  draftPayload: TemplateDraftPayload,
  instanceData: InstanceData,
  currentUserId: string,
  liveRoleActors?: LiveRoleActors,
): WorkflowAccessContext => {
  const normalizedPayload = normalizeTemplateDraftPayload(draftPayload)
  const currentStepIndex = getCurrentStepIndex(instanceData)
  const normalizedRules = normalizeFieldRules(normalizedPayload)
  const actorStates = getInstanceActorStates(instanceData, normalizedPayload)
  const activeState = findInstanceActorState(instanceData, currentStepIndex, normalizedPayload)
  // Closed instances are always read with last-business-state permissions,
  // even when a legacy terminal state row exists (it carries no rules and
  // would otherwise resolve to an empty permission map).
  const permissionStateIndex =
    isWorkflowInstanceClosed(instanceData)
      ? getLastBusinessState(instanceData, normalizedPayload)?.index ?? currentStepIndex
      : currentStepIndex
  const isCreator = resolveInstanceCreatorId(instanceData) === currentUserId
  const assignedRoles = new Set<string>()

  if (isCreator) {
    assignedRoles.add(getSubmitterRoleName(normalizedPayload.roles))
  }

  actorStates.forEach((state) => {
    resolveUserRolesAtState(state, currentUserId, liveRoleActors).forEach((roleName) => assignedRoles.add(roleName))
  })

  // Approval bookkeeping reads the permission state's rows (for closed
  // instances: the last business state), not necessarily the live step.
  const permissionState = findInstanceActorState(instanceData, permissionStateIndex, normalizedPayload)
  const stateOwnerRoleNames = permissionState?.ownerRoleNames?.length
    ? permissionState.ownerRoleNames
    : (permissionState?.ownerRoleName ? [permissionState.ownerRoleName] : [])
  const completionPolicy = permissionState?.completionPolicy ?? null
  const stateApprovals = getStateApprovalsForIndex(instanceData, permissionStateIndex)
  const approvedRoleNames = stateOwnerRoleNames.filter((roleName) =>
    stateApprovals.some((approval) => approval.roleName === roleName),
  )
  const pendingRoleNames = stateOwnerRoleNames.filter((roleName) => !approvedRoleNames.includes(roleName))

  const isAssignedToCurrentStepBeforeInitiatorRule = Boolean(
    activeState
    && (activeState.ownerRoleNames?.length
      ? activeState.ownerRoleNames
      : (activeState.ownerRoleName ? [activeState.ownerRoleName] : [])
    ).some((roleName) => getEffectiveRoleActorIds(activeState, roleName, liveRoleActors).includes(currentUserId)),
  )
  const activeRoleNamesBeforeInitiatorRule = resolveUserRolesAtState(activeState, currentUserId, liveRoleActors)
    .filter((roleName) => {
      const currentOwners = activeState?.ownerRoleNames?.length
        ? activeState.ownerRoleNames
        : (activeState?.ownerRoleName ? [activeState.ownerRoleName] : [])
      return currentOwners.includes(roleName)
    })
  // The initiator may never occupy a downstream seat, even when live tag
  // membership would now include them (mirrors the creation-time
  // WORKFLOW_SELF_APPROVAL_FORBIDDEN rule). Read access is preserved;
  // every mutating right below is stripped.
  const initiatorDownstream = isCreator && currentStepIndex > 0
  const isAssignedToCurrentStep = isAssignedToCurrentStepBeforeInitiatorRule && !initiatorDownstream
  const activeRoleNames = initiatorDownstream ? [] : activeRoleNamesBeforeInitiatorRule
  const activeRoleName = activeRoleNames[0] ?? ''
  const effectiveRoles = activeRoleNames.length > 0
    ? activeRoleNames
    : Array.from(assignedRoles)

  const permissionMap: Record<string, FieldPermission> = {}
  normalizedRules.forEach((rule) => {
    if (rule.stateIndex !== permissionStateIndex || !effectiveRoles.includes(rule.roleName)) {
      return
    }

    permissionMap[rule.fieldKey] = mergePermission(permissionMap[rule.fieldKey], rule.permission)
  })

  const visibleFieldKeys = Object.entries(permissionMap)
    .filter(([, permission]) => permission === 'write' || permission === 'read')
    .map(([fieldKey]) => fieldKey)
  const writableFieldKeys = Object.entries(permissionMap)
    .filter(([, permission]) => permission === 'write')
    .map(([fieldKey]) => fieldKey)

  let noAccessReason: NoAccessReason | null = null
  if (assignedRoles.size === 0) {
    noAccessReason = 'not_assigned'
  } else if (visibleFieldKeys.length === 0) {
    noAccessReason = 'no_visible_fields'
  }

  return {
    currentStepIndex,
    assignedRoles: Array.from(assignedRoles),
    effectiveRoles,
    activeRoleName,
    activeRoleNames,
    stateOwnerRoleNames,
    completionPolicy,
    approvedRoleNames,
    pendingRoleNames,
    permissionMap,
    writableFieldKeys,
    visibleFieldKeys,
    canOpenForm: noAccessReason === null,
    noAccessReason,
    isCreator,
    isAssignedToCurrentStep,
    canSaveDraft: noAccessReason === null && writableFieldKeys.length > 0 && !isWorkflowInstanceClosed(instanceData) && !initiatorDownstream,
    canStart: currentStepIndex === 0 && (isCreator || isAssignedToCurrentStep) && !isWorkflowInstanceClosed(instanceData),
    // Parallel states: the caller may transition while holding at least one
    // still-pending owner role of the current state.
    canTransition: currentStepIndex > 0
      && !isWorkflowInstanceClosed(instanceData)
      && activeRoleNames.some((roleName) => pendingRoleNames.includes(roleName)),
  }
}

export const filterSchemaForAccess = (
  draftPayload: TemplateDraftPayload,
  accessContext: WorkflowAccessContext,
): Record<string, unknown> => {
  const rawSchema = isPlainObject(draftPayload.schema_json) ? draftPayload.schema_json : {}
  const rawProperties =
    rawSchema.properties && isPlainObject(rawSchema.properties)
      ? (rawSchema.properties as Record<string, unknown>)
      : {}
  const visibleSet = new Set(accessContext.visibleFieldKeys)
  const filteredProperties = Object.fromEntries(
    Object.entries(rawProperties).filter(([fieldKey]) => visibleSet.has(fieldKey)),
  )
  const required = Array.isArray(rawSchema.required)
    ? rawSchema.required.filter((fieldKey): fieldKey is string => typeof fieldKey === 'string' && visibleSet.has(fieldKey))
    : []

  return {
    ...rawSchema,
    properties: filteredProperties,
    required,
  }
}

export const filterUiSchemaForAccess = (
  draftPayload: TemplateDraftPayload,
  accessContext: WorkflowAccessContext,
): Record<string, unknown> => {
  const baseUiSchema = isPlainObject(draftPayload.ui_schema_json) ? draftPayload.ui_schema_json : {}
  const result: Record<string, unknown> = { ...baseUiSchema }
  const schemaFieldKeys = getTopLevelSchemaFieldKeys(draftPayload)
  const visibleKeys = accessContext.visibleFieldKeys

  schemaFieldKeys.forEach((fieldKey) => {
    const permission = accessContext.permissionMap[fieldKey]
    if (!permission) {
      delete result[fieldKey]
      return
    }

    const existing = isPlainObject(result[fieldKey]) ? (result[fieldKey] as Record<string, unknown>) : {}
    if (permission === 'read') {
      result[fieldKey] = {
        ...existing,
        'ui:readonly': true,
        'ui:disabled': true,
      }
      return
    }

    const { ['ui:readonly']: _readonly, ['ui:disabled']: _disabled, ...rest } = existing
    result[fieldKey] = rest
  })

  result['ui:order'] = visibleKeys
  return result
}

export const filterFormDataForAccess = (
  formData: Record<string, unknown>,
  accessContext: Pick<WorkflowAccessContext, 'visibleFieldKeys'>,
): Record<string, unknown> => {
  const visibleSet = new Set(accessContext.visibleFieldKeys)
  return Object.fromEntries(Object.entries(formData).filter(([fieldKey]) => visibleSet.has(fieldKey)))
}

export const filterHistoryEntriesForAccess = (
  entries: unknown,
  accessContext: Pick<WorkflowAccessContext, 'visibleFieldKeys'>,
): Array<Record<string, unknown>> => {
  if (!Array.isArray(entries)) {
    return []
  }

  const visibleSet = new Set(accessContext.visibleFieldKeys)
  const pickVisible = (value: unknown): unknown => {
    if (!isPlainObject(value)) {
      return value
    }

    return Object.fromEntries(Object.entries(value).filter(([fieldKey]) => visibleSet.has(fieldKey)))
  }

  // File names belong to their field: `rows.0.cv` is as hidden as `rows`.
  const pickVisibleFileChanges = (value: unknown): unknown[] =>
    Array.isArray(value)
      ? value.filter((change) =>
        isPlainObject(change)
        && typeof change.fieldPath === 'string'
        && visibleSet.has(getTopLevelWorkflowFieldKey(change.fieldPath)))
      : []

  return entries.map((entry) => {
    if (!isPlainObject(entry)) {
      return entry as Record<string, unknown>
    }

    const { fileChanges, ...rest } = entry
    const visibleFileChanges = pickVisibleFileChanges(fileChanges)

    return {
      ...rest,
      changedFields: pickVisible(entry.changedFields) ?? {},
      formData: entry.formData === undefined ? undefined : pickVisible(entry.formData),
      ...(visibleFileChanges.length > 0 ? { fileChanges: visibleFileChanges } : {}),
    }
  })
}

export const getNextDynamicStateIndex = (
  instanceData: InstanceData,
  draftPayload: TemplateDraftPayload,
  fromStateIndex: number,
): number | null => {
  const nextState = getInstanceActorStates(instanceData, draftPayload)
    .find((state) => state.index > fromStateIndex && state.isTerminal !== true)

  return typeof nextState?.index === 'number' ? nextState.index : null
}

export const getLastBusinessState = (
  instanceData: InstanceData,
  draftPayload: TemplateDraftPayload,
): InstanceActorState | null =>
  getInstanceActorStates(instanceData, draftPayload)
    .filter((state) => state.isTerminal !== true)
    .at(-1) ?? null

export const getRuntimeClosedState = (
  instanceData: InstanceData,
  draftPayload: TemplateDraftPayload,
): { id: typeof SYSTEM_CLOSED_STATE_ID; index: number } => {
  const lastBusinessState = getLastBusinessState(instanceData, draftPayload)
  const legacyTerminalState = getInstanceActorStates(instanceData, draftPayload)
    .find((state) => state.isTerminal === true && state.index > (lastBusinessState?.index ?? -1))

  return {
    id: SYSTEM_CLOSED_STATE_ID,
    index: legacyTerminalState?.index ?? (lastBusinessState?.index ?? 0) + 1,
  }
}

/**
 * Rejects corrupt step indexes (NaN, non-integer, unknown state) before any
 * state-machine decision runs. Without this, garbage in `current_step_index`
 * silently disables every comparison and bricks the instance.
 */
export const assertValidWorkflowStepIndex = (
  instanceData: InstanceData,
  draftPayload: TemplateDraftPayload,
): void => {
  const stepIndex = getCurrentStepIndex(instanceData)
  if (!Number.isInteger(stepIndex)) {
    throw new AppError(500, 'WORKFLOW_DATA_INVALID', 'Workflow instance has an invalid step index.')
  }

  const knownIndexes = new Set(getInstanceActorStates(instanceData, draftPayload).map((state) => state.index))
  if (!knownIndexes.has(stepIndex) && stepIndex !== getRuntimeClosedState(instanceData, draftPayload).index) {
    throw new AppError(500, 'WORKFLOW_DATA_INVALID', `Workflow step ${stepIndex} does not exist.`)
  }
}

const isEmptyWorkflowValue = (value: unknown): boolean => {
  if (value === undefined || value === null) {
    return true
  }

  if (typeof value === 'string') {
    return value.trim().length === 0
  }

  if (Array.isArray(value)) {
    return value.length === 0
  }

  return false
}

const workflowValueMatchesType = (value: unknown, type: string): boolean => {
  switch (type) {
    case 'string':
      return typeof value === 'string'
    case 'boolean':
      return typeof value === 'boolean'
    case 'array':
      return Array.isArray(value)
    case 'object':
      return isPlainObject(value)
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value)
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    default:
      return true
  }
}

const readSchemaProperties = (draftPayload: TemplateDraftPayload): Record<string, unknown> => {
  const rawSchema = isPlainObject(draftPayload.schema_json) ? draftPayload.schema_json : {}
  const rawProperties = (rawSchema as { properties?: unknown }).properties
  return isPlainObject(rawProperties) ? rawProperties : {}
}

export const findMissingRequiredFieldKeys = (
  draftPayload: TemplateDraftPayload,
  formData: Record<string, unknown>,
): string[] => {
  const rawSchema = isPlainObject(draftPayload.schema_json) ? draftPayload.schema_json : {}
  const required = Array.isArray((rawSchema as { required?: unknown }).required)
    ? ((rawSchema as { required: unknown[] }).required.filter((key): key is string => typeof key === 'string'))
    : []
  const properties = readSchemaProperties(draftPayload)

  return [
    ...required.filter((fieldKey) => fieldKey in properties && isEmptyWorkflowValue(formData[fieldKey])),
    ...listActiveGroupFields(draftPayload, formData)
      .filter((field) => field.isRequired && isEmptyWorkflowValue(field.value))
      .map((field) => field.path),
  ]
}

export const findMistypedWorkflowFieldKeys = (
  draftPayload: TemplateDraftPayload,
  formData: Record<string, unknown>,
): string[] => {
  const fields = [
    ...Object.entries(readSchemaProperties(draftPayload)).map(([fieldKey, definition]) => ({
      path: fieldKey,
      definition,
      value: formData[fieldKey],
    })),
    ...listActiveGroupFields(draftPayload, formData),
  ]

  return fields
    .filter(({ definition, value }) => {
      const type = isPlainObject(definition) ? definition.type : undefined
      return typeof type === 'string' && !isEmptyWorkflowValue(value) && !workflowValueMatchesType(value, type)
    })
    .map(({ path }) => path)
}

/**
 * Fields whose answer can be expected by the time the workflow enters
 * `targetStateIndex`: a responsible role could write them in an earlier state.
 * A later role's field is not due yet, otherwise its empty value would block an
 * approver who can neither fill it in nor hand the case over.
 * On closing, every field that anyone may write is due.
 */
export const getDueFieldKeys = (
  draftPayload: TemplateDraftPayload,
  targetStateIndex: number,
  isClosing = false,
): string[] => {
  const payload = normalizeTemplateDraftPayload(draftPayload)
  const submitterRoleName = getSubmitterRoleName(payload.roles)
  const isResponsible = (roleName: string, stateIndex: number): boolean => {
    if (stateIndex === 0 && roleName === submitterRoleName) return true

    const state = payload.states.find((candidate) => candidate.index === stateIndex)
    return state?.ownerRoleNames?.length
      ? state.ownerRoleNames.includes(roleName)
      : state?.ownerRoleName === roleName
  }

  const dueRules = normalizeFieldRules(payload).filter((rule) =>
    rule.permission === 'write'
    && (isClosing || (rule.stateIndex < targetStateIndex && isResponsible(rule.roleName, rule.stateIndex))),
  )
  return Array.from(new Set(dueRules.map((rule) => rule.fieldKey)))
}

export interface WorkflowProblem {
  code: 'NO_DECISION_STEP' | 'STEP_NOT_VISIBLE' | 'SUBMITTER_DECIDES' | 'REQUIRED_FIELD_UNREACHABLE'
  /** Names of the steps or titles of the fields concerned. */
  names: string[]
}

/**
 * Why a case of this template could never be started or finished. Such a
 * template can still be saved, because the permissions are set after the
 * first save, but no case may be started from it.
 */
export const findWorkflowProblems = (draftPayload: TemplateDraftPayload): WorkflowProblem[] => {
  const payload = normalizeTemplateDraftPayload(draftPayload)
  const rules = normalizeFieldRules(payload)
  const submitterRoleName = getSubmitterRoleName(payload.roles)
  const steps = payload.states.filter((state) => !state.isTerminal).map((state) => ({
    index: state.index,
    name: state.name?.trim() || String(state.index),
    completionPolicy: state.completionPolicy,
    owners: state.index === 0
      ? [submitterRoleName]
      : state.ownerRoleNames?.length ? state.ownerRoleNames : [state.ownerRoleName ?? ''],
  }))

  const canBeCompleted = (step: (typeof steps)[number]): boolean => {
    const seeingRoles = step.owners.filter((roleName) =>
      rules.some((rule) => rule.stateIndex === step.index && rule.roleName === roleName && rule.permission !== 'hidden'),
    )
    return isStateCompletionSatisfied(
      step.owners,
      step.completionPolicy,
      seeingRoles.map((roleName) => ({ stateIndex: step.index, roleName, userId: '', decidedAt: '' })),
    )
  }
  // The submitter is read-only after the submission, and a role without a step has no members.
  const canBeFilledIn = (rule: TemplateFieldRule): boolean => rule.roleName === submitterRoleName
    ? rule.stateIndex === 0
    : steps.some((step) => step.owners.includes(rule.roleName))

  const laterSteps = steps.filter((step) => step.index > 0)
  const properties = readSchemaProperties(payload)
  const unreachableFields = findMissingRequiredFieldKeys(payload, {}).filter((fieldKey) => {
    const writeRules = rules.filter((rule) => rule.fieldKey === fieldKey && rule.permission === 'write')
    return writeRules.length > 0 && !writeRules.some(canBeFilledIn)
  })
  const readTitle = (fieldKey: string): string => {
    const definition = properties[fieldKey]
    return isPlainObject(definition) && typeof definition.title === 'string' && definition.title.trim() ? definition.title.trim() : fieldKey
  }

  const problems: WorkflowProblem[] = [
    { code: 'STEP_NOT_VISIBLE', names: steps.filter((step) => !canBeCompleted(step)).map((step) => step.name) },
    { code: 'SUBMITTER_DECIDES', names: laterSteps.filter((step) => step.owners.includes(submitterRoleName)).map((step) => step.name) },
    { code: 'REQUIRED_FIELD_UNREACHABLE', names: unreachableFields.map(readTitle) },
  ]
  return [
    ...(laterSteps.length === 0 ? [{ code: 'NO_DECISION_STEP' as const, names: [] }] : []),
    ...problems.filter((problem) => problem.names.length > 0),
  ]
}

/**
 * Forward transitions (start/approve/close-approve) require a complete,
 * well-typed form. Drafts stay unvalidated (work in progress); reject stays
 * unvalidated (sending back for rework with incomplete data is the point).
 * `onlyFieldKeys` narrows the check to the given fields: required fields that
 * a later role fills in are still legitimately empty.
 */
export const assertApprovableWorkflowFormData = (
  draftPayload: TemplateDraftPayload,
  formData: Record<string, unknown>,
  onlyFieldKeys?: string[],
): void => {
  // The fields of a conditional group are named `group.field`.
  const isChecked = (path: string): boolean =>
    !onlyFieldKeys || onlyFieldKeys.some((fieldKey) => path === fieldKey || path.startsWith(`${fieldKey}.`))
  const missingFieldKeys = findMissingRequiredFieldKeys(draftPayload, formData).filter(isChecked)
  if (missingFieldKeys.length > 0) {
    throw new AppError(400, 'WORKFLOW_REQUIRED_FIELDS_MISSING', `Required fields are empty: ${missingFieldKeys.join(', ')}.`, {
      missingFieldKeys,
    })
  }

  const mistypedFieldKeys = findMistypedWorkflowFieldKeys(draftPayload, formData).filter(isChecked)
  if (mistypedFieldKeys.length > 0) {
    throw new AppError(400, 'WORKFLOW_FIELD_TYPE_INVALID', `Fields have an invalid type: ${mistypedFieldKeys.join(', ')}.`, {
      invalidFieldKeys: mistypedFieldKeys,
    })
  }
}

export const buildChangedFields = (
  previousValue: Record<string, unknown>,
  nextValue: Record<string, unknown>,
): Record<string, unknown> => {
  const changed: Record<string, unknown> = {}
  const keys = new Set([...Object.keys(previousValue), ...Object.keys(nextValue)])

  keys.forEach((key) => {
    const prev = previousValue[key]
    const next = nextValue[key]

    if (isPlainObject(prev) && isPlainObject(next)) {
      const nested = buildChangedFields(prev, next)
      if (Object.keys(nested).length > 0) {
        changed[key] = nested
      }
      return
    }

    if (JSON.stringify(prev) !== JSON.stringify(next)) {
      changed[key] = typeof next === 'undefined' ? null : next
    }
  })

  return changed
}

/**
 * Clients only ever see (and submit) visible fields. A non-writable key that
 * is absent from the submission therefore means "unchanged", not "deleted":
 * it is completed from the stored base. Present-but-different non-writable
 * keys are still rejected by assertNoDisallowedFieldChanges; absent writable
 * keys keep the existing full-replacement (deletion) semantics.
 */
export const completeUnchangedFields = (
  baseValue: Record<string, unknown>,
  submittedValue: Record<string, unknown>,
  writableFieldKeys: string[],
): Record<string, unknown> => {
  const writableSet = new Set(writableFieldKeys)
  const completed = { ...submittedValue }

  for (const [fieldKey, baseFieldValue] of Object.entries(baseValue)) {
    if (!(fieldKey in completed) && !writableSet.has(fieldKey)) {
      completed[fieldKey] = baseFieldValue
    }
  }

  return completed
}

export const assertNoDisallowedFieldChanges = (  previousValue: Record<string, unknown>,
  nextValue: Record<string, unknown>,
  writableFieldKeys: string[],
): void => {
  const writableSet = new Set(writableFieldKeys)
  const changedFields = buildChangedFields(previousValue, nextValue)
  const disallowedKeys = Object.keys(changedFields).filter((fieldKey) => !writableSet.has(fieldKey))

  if (disallowedKeys.length > 0) {
    throw new AppError(403, 'WORKFLOW_PERMISSION_DENIED', 'Attempted to modify non-writable fields.', {
      disallowedFieldKeys: disallowedKeys,
    })
  }
}

export const createNoAccessError = (reason: NoAccessReason): AppError =>
  new AppError(403, 'WORKFLOW_ACCESS_DENIED', 'You do not have access to this form.', {
    noAccessReason: reason,
  })
