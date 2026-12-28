import { RJSFSchema } from '@rjsf/utils'
import { FieldPermission, TemplateDraftPayload, TemplateVersion } from '../types'
import { getSubmitterRoleName } from './templateWorkflowUtils'
import {
  findInstanceActorState,
  getInstanceActorStates,
  isWorkflowInstanceClosed,
  resolveInstanceCreatorId,
  toActorIdList,
} from './workflowInstanceUtils'

type InstanceData = Record<string, unknown>

export const getCurrentStepIndex = (instanceData: InstanceData | null): number => {
  const rawIndex = instanceData?.current_step_index
  return typeof rawIndex === 'number' ? rawIndex : Number(rawIndex ?? 0)
}

export const resolveCurrentRoleName = (
  draftPayload: TemplateDraftPayload | null,
  instanceData: InstanceData | null,
  currentUserId?: string
): string => {
  if (!draftPayload || !instanceData || !currentUserId) {
    return ''
  }

  const currentStepIndex = getCurrentStepIndex(instanceData)
  const activeState = findInstanceActorState(instanceData, currentStepIndex, draftPayload)
  const resolveRoleNameFromState = (stateIndex: number, ownerRoleName?: string): string => {
    const normalizedOwnerRoleName = typeof ownerRoleName === 'string' ? ownerRoleName.trim() : ''
    if (normalizedOwnerRoleName) {
      return normalizedOwnerRoleName
    }

    const indexedRoleName = draftPayload.roles[stateIndex]?.roleName
    return typeof indexedRoleName === 'string' ? indexedRoleName.trim() : ''
  }

  if (activeState && toActorIdList(activeState.actor).includes(currentUserId)) {
    return resolveRoleNameFromState(currentStepIndex, activeState.ownerRoleName)
  }

  if (resolveInstanceCreatorId(instanceData) === currentUserId) {
    return getSubmitterRoleName(draftPayload.roles)
  }

  const assignedState = getInstanceActorStates(instanceData, draftPayload).find((state) =>
    toActorIdList(state.actor).includes(currentUserId)
  )

  if (assignedState) {
    return resolveRoleNameFromState(assignedState.index, assignedState.ownerRoleName)
  }

  return ''
}

export const buildPermissionMapForContext = (
  draftPayload: TemplateDraftPayload | null,
  instanceData: InstanceData | null,
  currentUserId?: string
): Record<string, FieldPermission> => {
  if (!draftPayload || !instanceData) {
    return {}
  }

  const rules = Array.isArray(draftPayload.field_rules) ? draftPayload.field_rules : []
  const roleName = resolveCurrentRoleName(draftPayload, instanceData, currentUserId)
  const stateIndex = getCurrentStepIndex(instanceData)

  if (!roleName) {
    return {}
  }

  const permissionMap: Record<string, FieldPermission> = {}
  for (const rule of rules) {
    if (rule.roleName === roleName && rule.stateIndex === stateIndex) {
      permissionMap[rule.fieldKey] = rule.permission
    }
  }

  return permissionMap
}

export const buildSchemaForContext = (
  activeVersion: TemplateVersion | null,
  draftPayload: TemplateDraftPayload | null,
  instanceData: InstanceData | null,
  currentUserId?: string
): RJSFSchema => {
  if (!activeVersion?.schema_json || !draftPayload || !instanceData) {
    return (activeVersion?.schema_json ?? {}) as RJSFSchema
  }

  const baseSchema = activeVersion.schema_json as RJSFSchema
  const rawProperties = (baseSchema.properties ?? {}) as Record<string, unknown>
  const permissionMap = buildPermissionMapForContext(draftPayload, instanceData, currentUserId)
  const visibleKeys = Object.keys(rawProperties).filter(
    (fieldKey) => permissionMap[fieldKey] === 'write' || permissionMap[fieldKey] === 'read'
  )

  const filteredProperties = visibleKeys.reduce<Record<string, unknown>>((acc, key) => {
    acc[key] = rawProperties[key]
    return acc
  }, {})

  const baseRequired = Array.isArray(baseSchema.required) ? baseSchema.required : []

  return {
    ...baseSchema,
    properties: filteredProperties as RJSFSchema['properties'],
    required: baseRequired.filter((fieldKey) => visibleKeys.includes(fieldKey)),
  }
}

export const buildUiSchemaForContext = (
  activeVersion: TemplateVersion | null,
  draftPayload: TemplateDraftPayload | null,
  instanceData: InstanceData | null,
  currentUserId?: string
): Record<string, unknown> => {
  const baseUiSchema = (activeVersion?.ui_schema_json ?? {}) as Record<string, unknown>
  if (!draftPayload || !instanceData || !activeVersion) {
    return baseUiSchema
  }

  const permissionMap = buildPermissionMapForContext(draftPayload, instanceData, currentUserId)
  const result: Record<string, unknown> = { ...baseUiSchema }

  const schemaProperties = ((activeVersion.schema_json as RJSFSchema).properties ?? {}) as Record<string, unknown>
  const visibleKeys = Object.keys(schemaProperties).filter(
    (fieldKey) => permissionMap[fieldKey] === 'write' || permissionMap[fieldKey] === 'read'
  )

  for (const fieldKey of Object.keys(schemaProperties)) {
    const permission = permissionMap[fieldKey]
    if (!permission) {
      delete result[fieldKey]
      continue
    }

    const existing = (result[fieldKey] as Record<string, unknown> | undefined) ?? {}
    if (permission === 'read') {
      result[fieldKey] = {
        ...existing,
        'ui:readonly': true,
        'ui:disabled': true,
      }
    } else {
      const { ['ui:readonly']: _readonly, ['ui:disabled']: _disabled, ...rest } = existing
      result[fieldKey] = rest
    }
  }

  result['ui:order'] = visibleKeys
  return result
}

export const shouldShowStartButton = (resolvedInstanceId: string | null, instanceData: InstanceData | null): boolean => {
  return Boolean(resolvedInstanceId) && getCurrentStepIndex(instanceData) === 0
}

export const isCurrentUserCreator = (instanceData: InstanceData | null, currentUserId?: string): boolean => {
  if (!instanceData || !currentUserId) {
    return false
  }

  const creatorId = resolveInstanceCreatorId(instanceData)
  return creatorId === currentUserId
}

export const isCurrentUserAssignedToCurrentStep = (instanceData: InstanceData | null, currentUserId?: string): boolean => {
  if (!instanceData || !currentUserId) {
    return false
  }

  if (isWorkflowInstanceClosed(instanceData)) {
    return false
  }

  const currentStepIndex = getCurrentStepIndex(instanceData)
  if (currentStepIndex < 0) {
    return false
  }

  const activeState = findInstanceActorState(instanceData, currentStepIndex)
  if (!activeState) {
    return false
  }

  return toActorIdList(activeState.actor).includes(currentUserId)
}

export const shouldShowStartAction = (
  resolvedInstanceId: string | null,
  instanceData: InstanceData | null,
  currentUserId?: string
): boolean => {
  return resolvedInstanceId !== null
    && getCurrentStepIndex(instanceData) === 0
    && isCurrentUserCreator(instanceData, currentUserId)
    && !isWorkflowInstanceClosed(instanceData)
}

export const shouldShowAcceptRejectActions = (
  resolvedInstanceId: string | null,
  instanceData: InstanceData | null,
  currentUserId?: string
): boolean => {
  return resolvedInstanceId !== null
    && getCurrentStepIndex(instanceData) > 0
    && isCurrentUserAssignedToCurrentStep(instanceData, currentUserId)
}
