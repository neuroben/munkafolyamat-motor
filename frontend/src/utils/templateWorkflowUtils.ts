import { StateCompletionMode, StateCompletionPolicy, TemplateDraftPayload, TemplateDraftRole, TemplateRoleSlot, TemplateStateSlot } from '../types'
import { slugifyDisplayName } from './slugify'

type WorkflowRoleLike = Partial<TemplateRoleSlot> & Partial<TemplateDraftRole>

const readWorkflowRoleName = (role: WorkflowRoleLike): string => {
  if (typeof role.name === 'string' && role.name.trim().length > 0) {
    return role.name.trim()
  }

  if (typeof role.roleName === 'string' && role.roleName.trim().length > 0) {
    return role.roleName.trim()
  }

  return ''
}

const readWorkflowRoleLabel = (role: WorkflowRoleLike): string => {
  if (typeof role.label === 'string' && role.label.trim().length > 0) {
    return role.label.trim()
  }

  if (typeof role.displayName === 'string' && role.displayName.trim().length > 0) {
    return role.displayName.trim()
  }

  return readWorkflowRoleName(role)
}

const getRoleMatchTokens = (role: WorkflowRoleLike): string[] => {
  return Array.from(
    new Set(
      `${readWorkflowRoleName(role)} ${readWorkflowRoleLabel(role)}`
        .split(/\s+/)
        .flatMap((part) => slugifyDisplayName(part, '').split('-'))
        .map((token) => token.trim())
        .filter(Boolean)
    )
  )
}

const getStateMatchTokens = (state: Pick<TemplateStateSlot, 'name'>): string[] => {
  return Array.from(
    new Set(
      slugifyDisplayName(state.name ?? '', '')
        .split('-')
        .map((token) => token.trim())
        .filter(Boolean)
    )
  )
}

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

export const getSubmitterRoleName = (roles: WorkflowRoleLike[]): string => {
  const explicitSubmitter = roles.find(
    (role) =>
      slugifyDisplayName(readWorkflowRoleName(role), '') === 'beado'
      || slugifyDisplayName(readWorkflowRoleLabel(role), '') === 'beado'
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

const resolveLegacyOwnerRoleName = (
  state: TemplateStateSlot,
  stateIndex: number,
  roles: WorkflowRoleLike[]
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

export const normalizeStateCompletionPolicy = (
  policy: TemplateStateSlot['completionPolicy']
): StateCompletionPolicy => {
  const mode: StateCompletionMode =
    policy?.mode === 'any-of' || policy?.mode === 'at-least' || policy?.mode === 'all-of'
      ? policy.mode
      : 'all-of'

  if (mode !== 'at-least') {
    return { mode }
  }

  const threshold = Number(policy?.threshold)
  return { mode, threshold: Number.isFinite(threshold) ? Math.max(1, Math.floor(threshold)) : 1 }
}

export const normalizeStateOwnerRoleNames = (
  slot: Pick<TemplateStateSlot, 'ownerRoleNames' | 'ownerRoleName'>,
  fallbackOwnerRoleName: string,
  isTerminal: boolean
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

export const normalizeTemplateStateSlots = (
  slots: TemplateStateSlot[],
  roles: WorkflowRoleLike[],
  baseStateName = 'Draft'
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
      },
    ]
  }

  return normalized
}

export const normalizeTemplateDraftPayload = (payload: TemplateDraftPayload): TemplateDraftPayload => {
  const roles = Array.isArray(payload.roles) ? payload.roles : []
  const { transitions: _legacyTransitions, ...rest } = payload as TemplateDraftPayload & { transitions?: unknown }

  return {
    ...rest,
    states: normalizeTemplateStateSlots(payload.states ?? [], roles),
  }
}

export const normalizeTemplateDraftPayloadForEditing = (payload: TemplateDraftPayload): TemplateDraftPayload => {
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

export const isKnownOwnerRoleName = (roleName: string, roles: WorkflowRoleLike[]): boolean => {
  const normalizedRoleName = roleName.trim()
  if (!normalizedRoleName) {
    return false
  }

  return roles.some((role) => readWorkflowRoleName(role) === normalizedRoleName)
}

export const getWorkflowRoleDisplayName = (roleName: string, roles: WorkflowRoleLike[]): string => {
  const normalizedRoleName = roleName.trim()
  if (!normalizedRoleName) {
    return ''
  }

  const matchingRole = roles.find((role) => readWorkflowRoleName(role) === normalizedRoleName)
  return matchingRole ? readWorkflowRoleLabel(matchingRole) : normalizedRoleName
}

export const findStateSlotByIndex = (
  payload: Pick<TemplateDraftPayload, 'states'> | null | undefined,
  stateIndex: number
): TemplateStateSlot | null => {
  if (!payload || !Array.isArray(payload.states)) {
    return null
  }

  return payload.states.find((state) => state.index === stateIndex) ?? null
}
