import { getFieldLabelByPath } from '../utils/conditionalGroup'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RJSFSchema } from '@rjsf/utils'
import { USERS_BY_ID } from '../api/getUsers'
import { getWorkflowTemplate } from '../api/getTemplates'
import { getWorkflowInstance, getWorkflowInstancePrint } from '../api/getWorkflowInstances'
import { saveWorkflowInstanceDraft, transitionWorkflowInstance } from '../api/updateWorkflowInstances'
import {
  ChangedSinceSeen,
  Template,
  TemplateDraftPayload,
  TemplateVersion,
  User,
  WorkflowAccessContext,
  WorkflowInstanceViewResponse,
  WorkflowNoAccessReason,
} from '../types'
import { ApiError } from '../utils/apiError'
import { applyChangedHighlights } from '../utils/changedFieldHighlights'
import {
  buildInstanceDisplayItems,
  getInstanceHistoryEntries,
  InstanceDisplayItem,
  mapTemplateAndVersion,
  resolveRawSchemaVersionId,
} from '../utils/formViewerUtils'
import {
  buildInstanceHistoryTimelineModel,
  formatFieldValue,
  HistoryTimelineItem,
} from '../utils/instanceHistoryTimelineModel'
import { carryOverUnsavedEdits, FieldValue } from '../utils/unsavedEdits'
import { isRoleStatusJumpEnabled, mergePayloadWithPermissionRules } from '../utils/permissionSchemaUtils'
import { getAssignmentTypeTranslationKey } from '../utils/assignmentTypeLabel'
import { getWorkflowRoleDisplayName } from '../utils/templateWorkflowUtils'
import {
  buildPermissionMapForContext,
  buildSchemaForContext,
  buildUiSchemaForContext,
  getCurrentStepIndex,
  resolveCurrentRoleName,
} from '../utils/formViewerPermissions'
import {
  getInstanceActorStates,
  isWorkflowInstanceClosed,
  normalizeWorkflowInstanceRecord,
  resolveInstanceCreatorId,
  toActorIdList,
} from '../utils/workflowInstanceUtils'

interface UseFormViewerPageHookParams {
  id?: string
  instanceId?: string
  currentUser?: User | null
  addToast: (type: 'success' | 'error', message: string) => void
  t: (key: string, params?: Record<string, string | number>) => string
  locale: string
  mode?: 'form' | 'print'
  /** Called when a save or a decision was refused because the form had changed. */
  onConcurrentModification?: () => void
}

/** What could not simply be merged after someone else changed the form. */
export interface EditConflicts {
  /** Changed on both sides: the user's version is on the form, `value` is the other one. */
  overlapping: Array<{ label: string; value: string }>
  /** Not writable any more: `value` is what the user typed. */
  dropped: Array<{ label: string; value: string }>
}

const NO_EDIT_CONFLICTS: EditConflicts = { overlapping: [], dropped: [] }

export interface SidebarTechnicalId {
  key: string
  label: string
  value: string
}

export interface SidebarFieldPermission {
  key: string
  label: string
  permission: 'hidden' | 'read' | 'write'
}

export interface SidebarParticipant {
  index: number
  name: string
  ownerRoleNames: string[]
  actorNames: string[]
}

export interface SidebarDetails {
  version: number | null
  stateName: string
  isClosed: boolean
  createdByName: string
  createdAt: string
  closedAt: string
  technicalIds: SidebarTechnicalId[]
  assignedRoles: string[]
  effectiveRoles: string[]
  activeRoleName: string
  fieldPermissions: SidebarFieldPermission[]
  participants: SidebarParticipant[]
}

interface UseFormViewerPageHookResult {
  template: Template | null
  activeVersion: TemplateVersion | null
  formData: Record<string, unknown>
  setFormData: (next: Record<string, unknown>) => void
  persistedFormData: Record<string, unknown>
  hasUnsavedChanges: boolean
  editConflicts: EditConflicts
  resolvedInstanceId: string | null
  currentStepIndex: number
  isCurrentStepLast: boolean
  isLoading: boolean
  isNoAccess: boolean
  noAccessReason: WorkflowNoAccessReason | null
  availableRejectTargets: Array<{ index: number; name: string }>
  forwardTransitionTargets: Array<{
    index: number
    name: string
    recipients: Array<{ roleNames: string[]; sourceLabel: string; actorNames: string[] }>
    ownerRoleName?: string
    assignmentType?: 'user' | 'group' | 'department' | 'project'
    assignmentSourceId?: string
    assignmentSourceLabel?: string
    assignmentSourceKind?: 'group' | 'department' | 'project'
  }>
  defaultForwardTargetIndex: number | null
  shouldPromptForForwardTarget: boolean
  schemaForRender: RJSFSchema
  uiSchemaForRender: Record<string, unknown>
  changedSinceSeen: ChangedSinceSeen
  showChangedHighlights: boolean
  setShowChangedHighlights: (next: boolean) => void
  isSaving: boolean
  isTransitioning: boolean
  showStartButton: boolean
  showAcceptRejectButtons: boolean
  showSaveButton: boolean
  approvalStatus: {
    isParallel: boolean
    myPendingRoles: string[]
    approvedRoleNames: string[]
    pendingRoleNames: string[]
    stateOwnerRoleNames: string[]
    roleDisplayName: (roleName: string) => string
  }
  onSave: () => Promise<void>
  onStart: () => Promise<boolean>
  onAccept: (roleName?: string) => Promise<boolean>
  onApproveToState: (targetStateIndex: number, roleName?: string) => Promise<boolean>
  onReject: (targetStateIndex: number, comment?: string) => Promise<boolean>
  onCloseAndApprove: (roleName?: string) => Promise<boolean>
  applyWorkflowView: (view: WorkflowInstanceViewResponse) => void
  historyEntries: Array<Record<string, unknown>>
  historyTimelineItems: HistoryTimelineItem[]
  instanceDisplayItems: InstanceDisplayItem[]
  sidebarDetails: SidebarDetails
  printContext: {
    templateTitle: string
    instanceId: string | null
    isInstanceClosed: boolean
    closedAt: string
    createdByLabel: string
    createdByEmail: string
    schema: RJSFSchema
    uiSchema: Record<string, unknown>
    formData: Record<string, unknown>
  }
}

const readSchemaProperties = (schema: unknown): Record<string, { title?: unknown }> => {
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
    return {}
  }

  const properties = (schema as Record<string, unknown>).properties
  if (typeof properties !== 'object' || properties === null || Array.isArray(properties)) {
    return {}
  }

  return properties as Record<string, { title?: unknown }>
}

const buildTemplateVersionFromView = (
  view: WorkflowInstanceViewResponse
): { template: Template; activeVersion: TemplateVersion } => {
  const mappedRoles = (view.draftPayload.roles ?? []).map((role) => ({
    name: role.roleName,
    label: role.displayName,
    cardinality: role.cardinality,
    required: role.required,
  }))

  const mappedStates = (view.draftPayload.states ?? []).map((state) => ({
    index: Number(state.index ?? 0),
    name: String(state.name ?? ''),
    actor: String(state.actor ?? ''),
    ownerRoleName: typeof state.ownerRoleName === 'string' ? state.ownerRoleName : undefined,
    isTerminal: state.isTerminal === true,
  }))

  const activeVersion: TemplateVersion = {
    id: view.rawSchemaVersion.id,
    templateId: view.template.id,
    version: Number(view.rawSchemaVersion.versionNumber ?? 0),
    schema_json: view.draftPayload.schema_json ?? {},
    ui_schema_json: view.draftPayload.ui_schema_json ?? {},
    roles_json: mappedRoles,
    states_json: mappedStates,
    user_created: String(view.instance.user_created ?? resolveInstanceCreatorId(view.instance)),
    date_created: String(view.instance.date_created ?? new Date().toISOString()),
    notes: 'Loaded from protected workflow instance view',
  }

  return {
    template: {
      id: view.template.id,
      title: view.template.title,
      description: view.template.description,
      templateVersion: activeVersion,
      user_created: String(view.instance.user_created ?? resolveInstanceCreatorId(view.instance)),
      date_created: String(view.instance.date_created ?? new Date().toISOString()),
      date_updated: typeof view.instance.date_updated === 'string' ? view.instance.date_updated : undefined,
    },
    activeVersion,
  }
}

export const useFormViewerPageHook = ({
  id,
  instanceId,
  currentUser,
  addToast,
  t,
  locale,
  mode = 'form',
  onConcurrentModification,
}: UseFormViewerPageHookParams): UseFormViewerPageHookResult => {
  const [template, setTemplate] = useState<Template | null>(null)
  const [activeVersion, setActiveVersion] = useState<TemplateVersion | null>(null)
  const [draftPayload, setDraftPayload] = useState<TemplateDraftPayload | null>(null)
  const [formData, setFormData] = useState<Record<string, unknown>>({})
  const [resolvedInstanceId, setResolvedInstanceId] = useState<string | null>(null)
  const [instanceData, setInstanceData] = useState<Record<string, unknown> | null>(null)
  const [accessContext, setAccessContext] = useState<WorkflowAccessContext | null>(null)
  const [schemaForRenderState, setSchemaForRenderState] = useState<RJSFSchema>({})
  const [uiSchemaForRenderState, setUiSchemaForRenderState] = useState<Record<string, unknown>>({})
  const [isSaving, setIsSaving] = useState<boolean>(false)
  const [isTransitioning, setIsTransitioning] = useState<boolean>(false)
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(id || instanceId))
  const [noAccessReason, setNoAccessReason] = useState<WorkflowNoAccessReason | null>(null)
  const [changedSinceSeen, setChangedSinceSeen] = useState<ChangedSinceSeen>({ seenAt: null, fields: [] })
  const [showChangedHighlights, setShowChangedHighlights] = useState<boolean>(true)
  const [editConflicts, setEditConflicts] = useState<EditConflicts>(NO_EDIT_CONFLICTS)
  const [reloadToken, setReloadToken] = useState<number>(0)
  const lastPersistedFormDataRef = useRef<Record<string, unknown>>({})

  const applyWorkflowView = useCallback((view: WorkflowInstanceViewResponse) => {
    const { template: resolvedTemplate, activeVersion: resolvedVersion } = buildTemplateVersionFromView(view)
    const normalizedInstance = normalizeWorkflowInstanceRecord(view.instance)

    setTemplate(resolvedTemplate)
    setActiveVersion(resolvedVersion)
    setDraftPayload(view.draftPayload)
    setInstanceData(normalizedInstance)
    setAccessContext(view.accessContext)
    setSchemaForRenderState(view.schemaForRender as RJSFSchema)
    setUiSchemaForRenderState(view.uiSchemaForRender)
    setFormData(view.formData)
    setNoAccessReason(null)
    setChangedSinceSeen(view.changedSinceSeen ?? { seenAt: null, fields: [] })
    setShowChangedHighlights(true)
    setEditConflicts(NO_EDIT_CONFLICTS)
    lastPersistedFormDataRef.current = view.formData
  }, [])

  const actorStates = useMemo(
    () => getInstanceActorStates(instanceData, draftPayload),
    [draftPayload, instanceData]
  )

  const instanceStates = useMemo<Array<{ index: number; name: string }>>(
    () => {
      const states = actorStates.map((state, fallbackIndex) => ({
        index: state.index,
        name: state.name || t('instanceHistory.stateFallback', { index: fallbackIndex }),
      }))
      const currentStepIndex = getCurrentStepIndex(instanceData)
      if (isWorkflowInstanceClosed(instanceData) && !states.some((state) => state.index === currentStepIndex)) {
        states.push({ index: currentStepIndex, name: t('formState.closed') })
      }
      return states
    },
    [actorStates, instanceData, t]
  )

  const dynamicStateIndexes = useMemo<number[]>(
    () => Array.from(new Set(instanceStates.map((state) => state.index))).sort((left, right) => left - right),
    [instanceStates]
  )

  const currentStepIndex = accessContext?.currentStepIndex ?? getCurrentStepIndex(instanceData)

  const getNextDynamicStateIndex = useCallback((fromStateIndex: number): number | null => {
    const nextState = actorStates.find((state) => state.index > fromStateIndex && state.isTerminal !== true)
    return typeof nextState?.index === 'number' ? nextState.index : null
  }, [actorStates])

  const nextDynamicStateIndex = getNextDynamicStateIndex(currentStepIndex)
  const isInstanceClosed = isWorkflowInstanceClosed(instanceData)
  const isCurrentStepLast = !isInstanceClosed && dynamicStateIndexes.length > 0 && nextDynamicStateIndex === null

  const availableRejectTargets = useMemo(
    () => actorStates.filter((state) => state.index < currentStepIndex && state.isTerminal !== true),
    [actorStates, currentStepIndex]
  )

  const stateNameByIndex = useMemo(
    () => new Map(instanceStates.map((state) => [state.index, state.name])),
    [instanceStates]
  )

  const fallbackRoleName = useMemo(
    () => resolveCurrentRoleName(draftPayload, instanceData, currentUser?.id),
    [currentUser?.id, draftPayload, instanceData]
  )

  const currentRoleName = accessContext?.activeRoleName || fallbackRoleName
  const currentRoleAllowsStatusJump = useMemo(
    () => isRoleStatusJumpEnabled(draftPayload, currentRoleName),
    [currentRoleName, draftPayload]
  )

  const formatUserSummaryById = useCallback((userId: string): string => {
    const user = USERS_BY_ID[userId]
    if (!user) {
      return userId
    }

    return `${user.name} | ${user.email} | ${user.role} | ${user.department}`
  }, [])

  const formatUserDisplayNameById = useCallback((userId: string): string => {
    if (!userId) {
      return t('common.noUser')
    }

    const user = USERS_BY_ID[userId]
    if (!user) {
      return userId
    }

    return user.email.trim().length > 0 ? `${user.name} (${user.email})` : user.name
  }, [t])

  const formatUserEmailById = useCallback((userId: string): string => {
    if (!userId) {
      return t('common.noUser')
    }

    const user = USERS_BY_ID[userId]
    if (!user) {
      return userId
    }

    return user.email.trim().length > 0 ? user.email : user.name
  }, [t])

  const getForwardTransitionTargets = useCallback((fromStateIndex: number) => {
    return actorStates
      .filter((state) => state.index > fromStateIndex)
      .filter((state) => state.isTerminal !== true && toActorIdList(state.actor).length > 0)
      .map((state) => {
        return {
          index: state.index,
          name: state.name || t('instanceHistory.stateFallback', { index: state.index }),
          recipients: state.recipients.map(({ roleNames, actorIds, sourceLabel, sourceType }) => ({
            roleNames,
            sourceLabel: sourceLabel && sourceType
              ? `${sourceLabel} (${t(getAssignmentTypeTranslationKey(sourceType)).toLocaleLowerCase(locale)})`
              : '',
            actorNames: actorIds.map((actorId) => formatUserDisplayNameById(actorId)),
          })),
          ownerRoleName: state.ownerRoleName,
          assignmentType: state.assignmentType,
          assignmentSourceId: state.assignmentSourceId,
          assignmentSourceLabel: state.assignmentSourceLabel,
          assignmentSourceKind: state.assignmentSourceKind,
        }
      })
  }, [actorStates, formatUserDisplayNameById, locale, t])

  const forwardTransitionTargets = useMemo(
    () => getForwardTransitionTargets(currentStepIndex),
    [currentStepIndex, getForwardTransitionTargets]
  )

  const defaultForwardTargetIndex = forwardTransitionTargets[0]?.index ?? null
  const shouldPromptForForwardTarget =
    currentRoleAllowsStatusJump
    && defaultForwardTargetIndex !== null
    && (forwardTransitionTargets.length > 1 || defaultForwardTargetIndex !== nextDynamicStateIndex)

  useEffect(() => {
    let isCancelled = false

    const loadTemplate = async (): Promise<void> => {
      if (!id && !instanceId) {
        setIsLoading(false)
        return
      }

      setIsLoading(true)

      try {
        if (instanceId) {
          const view = mode === 'print'
            ? await getWorkflowInstancePrint(instanceId)
            : await getWorkflowInstance(instanceId)

          if (isCancelled) {
            return
          }

          setResolvedInstanceId(instanceId)
          applyWorkflowView(view)
          return
        }

        if (!id) {
          return
        }

        const templateResponse = await getWorkflowTemplate(id)
        const rawSchemaVersionId = resolveRawSchemaVersionId(templateResponse)
        const rawSchemaVersion = templateResponse.raw_schema_version

        if (!rawSchemaVersion || !rawSchemaVersionId) {
          setTemplate(null)
          setActiveVersion(null)
          setDraftPayload(null)
          setAccessContext(null)
          return
        }

        const rawPayload = (rawSchemaVersion.template_raw_schema ?? {}) as unknown as TemplateDraftPayload
        const payloadWithRules = mergePayloadWithPermissionRules(rawSchemaVersion, rawPayload)

        if (isCancelled) {
          return
        }

        setResolvedInstanceId(null)
        setInstanceData(null)
        setAccessContext(null)
        setNoAccessReason(null)
        setDraftPayload(payloadWithRules)
        const mapped = mapTemplateAndVersion(
          templateResponse,
          rawSchemaVersion,
          id,
          rawSchemaVersionId,
          payloadWithRules
        )
        setTemplate(mapped.template)
        setActiveVersion(mapped.activeVersion)
        setFormData({})
        setSchemaForRenderState(buildSchemaForContext(mapped.activeVersion, payloadWithRules, null, currentUser?.id))
        setUiSchemaForRenderState(buildUiSchemaForContext(mapped.activeVersion, payloadWithRules, null, currentUser?.id))
        lastPersistedFormDataRef.current = {}
      } catch (error) {
        if (isCancelled) {
          return
        }

        if (error instanceof ApiError && error.statusCode === 403 && error.code === 'WORKFLOW_ACCESS_DENIED') {
          setTemplate(null)
          setActiveVersion(null)
          setDraftPayload(null)
          setInstanceData(null)
          setAccessContext(null)
          setSchemaForRenderState({})
          setUiSchemaForRenderState({})
          setFormData({})
          setResolvedInstanceId(instanceId ?? null)
          setNoAccessReason(
            error.details?.noAccessReason === 'not_assigned' || error.details?.noAccessReason === 'no_visible_fields'
              ? error.details.noAccessReason
              : 'not_assigned'
          )
          return
        }

        setResolvedInstanceId(null)
        setInstanceData(null)
        setDraftPayload(null)
        setTemplate(null)
        setActiveVersion(null)
        setAccessContext(null)
        setNoAccessReason(null)
        addToast(
          'error',
          t('formViewer.loadErrorPrefix', {
            message: error instanceof Error ? error.message : String(error),
          })
        )
      } finally {
        if (!isCancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadTemplate()

    return () => {
      isCancelled = true
    }
  }, [addToast, applyWorkflowView, currentUser?.id, id, instanceId, mode, reloadToken, t])

  // Loads the fresh state of a form that someone else changed meanwhile, and
  // puts what the user typed back onto it, for another look before sending.
  const reloadKeepingEdits = useCallback(async (): Promise<void> => {
    if (!resolvedInstanceId) return

    let view: WorkflowInstanceViewResponse
    try {
      view = await getWorkflowInstance(resolvedInstanceId)
    } catch {
      // The regular load reports the reason, for example lost access.
      setReloadToken((token) => token + 1)
      return
    }

    const { canSaveDraft, permissionMap } = view.accessContext
    const merged = carryOverUnsavedEdits(
      lastPersistedFormDataRef.current,
      formData,
      view.formData,
      (fieldKey) => canSaveDraft && permissionMap[fieldKey] === 'write',
    )
    const schema = view.draftPayload.schema_json ?? {}
    const describe = (fields: FieldValue[]) => fields.map(({ path, value }) => ({
      label: getFieldLabelByPath(schema, path),
      value: formatFieldValue(schema, path, value, t, locale),
    }))

    applyWorkflowView(view)
    setFormData(merged.formData)
    setEditConflicts({ overlapping: describe(merged.overlapping), dropped: describe(merged.dropped) })
  }, [applyWorkflowView, formData, locale, resolvedInstanceId, t])

  const handleMutationError = useCallback(async (error: unknown): Promise<void> => {
    if (error instanceof ApiError && error.statusCode === 409 && error.code === 'WORKFLOW_CONCURRENT_MODIFICATION') {
      await reloadKeepingEdits()
      onConcurrentModification?.()
      addToast('error', t('formViewer.concurrentModification'))
      return
    }

    // The server names the empty fields by key; show the labels of the form.
    if (error instanceof ApiError && error.code === 'WORKFLOW_REQUIRED_FIELDS_MISSING') {
      const missingFieldKeys = error.details?.missingFieldKeys
      if (Array.isArray(missingFieldKeys)) {
        const fields = missingFieldKeys.map((key) => getFieldLabelByPath(draftPayload?.schema_json, String(key)))
        addToast('error', t('formViewer.requiredFieldsMissing', { fields: fields.join(', ') }))
        return
      }
    }

    addToast('error', error instanceof Error ? error.message : String(error))
  }, [addToast, draftPayload, onConcurrentModification, reloadKeepingEdits, t])

  const loadedDateUpdated = typeof instanceData?.date_updated === 'string' ? instanceData.date_updated : null

  const transitionWithToast = useCallback(async (
    action: string,
    options: {
      successMessage: string
      targetStateIndex?: number
      comment?: string
      roleName?: string
    } = {
      successMessage: t('formViewer.saveSuccess'),
    }
  ): Promise<boolean> => {
    if (!resolvedInstanceId) {
      return false
    }

    const view = await transitionWorkflowInstance(resolvedInstanceId, action, {
      formData,
      targetStateIndex: options.targetStateIndex,
      comment: options.comment,
      roleName: options.roleName,
      expectedDateUpdated: loadedDateUpdated,
    })
    if ('noAccessReason' in view) {
      setNoAccessReason(view.noAccessReason)
      addToast('success', options.successMessage)
      return true
    }
    applyWorkflowView(view)
    addToast('success', options.successMessage)
    return true
  }, [addToast, applyWorkflowView, formData, loadedDateUpdated, resolvedInstanceId, t])

  const onSave = async (): Promise<void> => {
    if (!resolvedInstanceId) {
      addToast('error', t('formViewer.missingSaveData'))
      return
    }

    setIsSaving(true)
    try {
      const view = await saveWorkflowInstanceDraft(resolvedInstanceId, formData, loadedDateUpdated)
      applyWorkflowView(view)
      addToast('success', t('formViewer.saveSuccess'))
    } catch (error) {
      await handleMutationError(error)
    } finally {
      setIsSaving(false)
    }
  }

  const onStart = async (): Promise<boolean> => {
    if (!resolvedInstanceId) {
      addToast('error', t('formViewer.missingStartData'))
      return false
    }

    setIsTransitioning(true)
    try {
      return await transitionWithToast('start', {
        successMessage: t('formViewer.startSuccess'),
      })
    } catch (error) {
      await handleMutationError(error)
      return false
    } finally {
      setIsTransitioning(false)
    }
  }

  const onAccept = async (roleName?: string): Promise<boolean> => {
    if (!resolvedInstanceId || defaultForwardTargetIndex === null) {
      addToast('error', t('formViewer.nextStateMissing'))
      return false
    }

    const selectedTarget = forwardTransitionTargets.find((target) => target.index === defaultForwardTargetIndex)
    if (!selectedTarget) {
      addToast('error', t('formViewer.nextStateMissing'))
      return false
    }

    setIsTransitioning(true)
    try {
      return await transitionWithToast('approve', {
        successMessage: t('formViewer.acceptSuccess'),
        targetStateIndex: defaultForwardTargetIndex,
        roleName,
      })
    } catch (error) {
      await handleMutationError(error)
      return false
    } finally {
      setIsTransitioning(false)
    }
  }

  const onApproveToState = async (targetStateIndex: number, roleName?: string): Promise<boolean> => {
    const selectedTarget = forwardTransitionTargets.find((target) => target.index === targetStateIndex)
    if (!selectedTarget) {
      addToast('error', t('formViewer.invalidForwardTarget'))
      return false
    }

    setIsTransitioning(true)
    try {
      return await transitionWithToast('approve', {
        successMessage: t('formViewer.acceptSuccess'),
        targetStateIndex,
        roleName,
      })
    } catch (error) {
      await handleMutationError(error)
      return false
    } finally {
      setIsTransitioning(false)
    }
  }

  const onReject = async (targetStateIndex: number, comment?: string): Promise<boolean> => {
    setIsTransitioning(true)
    try {
      return await transitionWithToast('reject', {
        successMessage: t('formViewer.rejectSuccess'),
        targetStateIndex,
        comment,
      })
    } catch (error) {
      await handleMutationError(error)
      return false
    } finally {
      setIsTransitioning(false)
    }
  }

  const onCloseAndApprove = async (roleName?: string): Promise<boolean> => {
    setIsTransitioning(true)
    try {
      return await transitionWithToast('close-approve', {
        successMessage: t('formViewer.closeApproveSuccess'),
        roleName,
      })
    } catch (error) {
      await handleMutationError(error)
      return false
    } finally {
      setIsTransitioning(false)
    }
  }

  const schemaForRender = useMemo(() => {
    if (resolvedInstanceId) {
      return schemaForRenderState
    }

    return buildSchemaForContext(activeVersion, draftPayload, instanceData, currentUser?.id)
  }, [activeVersion, currentUser?.id, draftPayload, instanceData, resolvedInstanceId, schemaForRenderState])

  const permissionMap = useMemo(() => {
    if (resolvedInstanceId) {
      return accessContext?.permissionMap ?? {}
    }

    return buildPermissionMapForContext(draftPayload, instanceData, currentUser?.id)
  }, [accessContext?.permissionMap, currentUser?.id, draftPayload, instanceData, resolvedInstanceId])

  const uiSchemaForRender = useMemo(() => {
    if (resolvedInstanceId) {
      return uiSchemaForRenderState
    }

    return buildUiSchemaForContext(activeVersion, draftPayload, instanceData, currentUser?.id)
  }, [activeVersion, currentUser?.id, draftPayload, instanceData, resolvedInstanceId, uiSchemaForRenderState])

  const highlightedUiSchemaForRender = useMemo(() => {
    if (!resolvedInstanceId || !showChangedHighlights) {
      return uiSchemaForRender
    }

    return applyChangedHighlights(uiSchemaForRender, changedSinceSeen.fields, t('formViewer.changedFieldNote'))
  }, [changedSinceSeen.fields, resolvedInstanceId, showChangedHighlights, t, uiSchemaForRender])

  useEffect(() => {
    if (!import.meta.env.DEV || !resolvedInstanceId || !currentUser?.id) {
      return
    }

    const permissionEntries = Object.entries(permissionMap).sort(([leftKey], [rightKey]) =>
      leftKey.localeCompare(rightKey)
    )

    console.groupCollapsed(
      `[FormViewer Permission Debug] instance=${resolvedInstanceId} user=${currentUser.id} step=${currentStepIndex} roles=${accessContext?.effectiveRoles.join(',') || currentRoleName || 'N/A'}`
    )

    if (permissionEntries.length === 0) {
      console.log('No field permissions resolved for current context.')
    } else {
      permissionEntries.forEach(([fieldKey, permission]) => {
        console.log(`${fieldKey}: ${permission}`)
      })
    }

    console.groupEnd()
  }, [accessContext?.effectiveRoles, currentRoleName, currentStepIndex, currentUser?.id, permissionMap, resolvedInstanceId])

  const showStartButton = resolvedInstanceId !== null && accessContext?.canStart === true
  const showAcceptRejectButtons = resolvedInstanceId !== null && accessContext?.canTransition === true
  const approvalStatus = useMemo(() => {
    const activeRoleNames = accessContext?.activeRoleNames ?? []
    const pendingRoleNames = accessContext?.pendingRoleNames ?? []
    const myPendingRoles = activeRoleNames.filter((roleName) => pendingRoleNames.includes(roleName))
    const stateOwnerRoleNames = accessContext?.stateOwnerRoleNames ?? []
    const roleDisplayName = (roleName: string): string =>
      getWorkflowRoleDisplayName(roleName, draftPayload?.roles ?? [])

    return {
      isParallel: stateOwnerRoleNames.length > 1,
      myPendingRoles,
      approvedRoleNames: accessContext?.approvedRoleNames ?? [],
      pendingRoleNames,
      stateOwnerRoleNames,
      roleDisplayName,
    }
  }, [accessContext, draftPayload])
  // The template view is a read-only preview from the submitter's point of
  // view: typing into its fields is never saved, so it has no save button
  // and no unsaved-changes state.
  const showSaveButton = resolvedInstanceId !== null && accessContext?.canSaveDraft === true
  const hasUnsavedChanges = useMemo(
    // oxlint-disable-next-line react-hooks/refs -- comparing against the last persisted snapshot kept in a ref avoids extra renders by design
    () => resolvedInstanceId !== null && JSON.stringify(formData) !== JSON.stringify(lastPersistedFormDataRef.current),
    [formData, resolvedInstanceId],
  )

  const historyEntries = useMemo(() => getInstanceHistoryEntries(instanceData), [instanceData])
  const historyTimelineItems = useMemo(
    () => buildInstanceHistoryTimelineModel(
      historyEntries,
      (value: unknown) => formatUserDisplayNameById(typeof value === 'string' ? value : ''),
      t,
      locale,
      (stateIndex: number) => stateNameByIndex.get(stateIndex) ?? t('instanceHistory.stateFallback', { index: stateIndex }),
      schemaForRenderState,
    ),
    [formatUserDisplayNameById, historyEntries, locale, schemaForRenderState, stateNameByIndex, t]
  )

  const instanceDisplayItems = useMemo<InstanceDisplayItem[]>(() => {
    if (noAccessReason) {
      return []
    }

    return buildInstanceDisplayItems(instanceData, formatUserSummaryById)
  }, [formatUserSummaryById, instanceData, noAccessReason])

  const sidebarDetails = useMemo<SidebarDetails>(() => {
    const creatorId = resolveInstanceCreatorId(instanceData)
    const stateName = stateNameByIndex.get(currentStepIndex)
      ?? t('instanceHistory.stateFallback', { index: currentStepIndex })
    const technicalIds: SidebarTechnicalId[] = []

    if (resolvedInstanceId) {
      technicalIds.push({
        key: 'instance',
        label: t('formViewer.instanceIdLabel'),
        value: resolvedInstanceId,
      })
    }

    if (template?.id) {
      technicalIds.push({ key: 'template', label: t('formViewer.templateIdLabel'), value: template.id })
    }

    if (activeVersion?.id) {
      technicalIds.push({ key: 'version', label: t('formViewer.versionId'), value: activeVersion.id })
    }

    const schemaProperties = readSchemaProperties(draftPayload?.schema_json)

    const fieldPermissions = Object.entries(accessContext?.permissionMap ?? {})
      .map(([key, permission]) => {
        const fieldSchema = schemaProperties[key]
        const title = fieldSchema != null && typeof fieldSchema.title === 'string' && fieldSchema.title.trim()
          ? fieldSchema.title.trim()
          : key

        return { key, label: title, permission }
      })
      .sort((left, right) => left.label.localeCompare(right.label, locale))

    const participants = actorStates.map((state) => ({
      index: state.index,
      name: state.name || t('instanceHistory.stateFallback', { index: state.index }),
      ownerRoleNames: state.ownerRoleNames,
      actorNames: toActorIdList(state.actor).map((actorId) => formatUserDisplayNameById(actorId)),
    }))

    return {
      version: activeVersion?.version ?? null,
      stateName,
      isClosed: isInstanceClosed,
      createdByName: creatorId ? formatUserDisplayNameById(creatorId) : '',
      createdAt: typeof instanceData?.date_created === 'string' ? instanceData.date_created : '',
      closedAt: typeof instanceData?.closed_at === 'string' ? instanceData.closed_at : '',
      technicalIds,
      assignedRoles: accessContext?.assignedRoles ?? [],
      effectiveRoles: accessContext?.effectiveRoles ?? [],
      activeRoleName: accessContext?.activeRoleName ?? '',
      fieldPermissions,
      participants,
    }
  }, [
    accessContext?.activeRoleName,
    accessContext?.assignedRoles,
    accessContext?.effectiveRoles,
    accessContext?.permissionMap,
    activeVersion,
    actorStates,
    currentStepIndex,
    draftPayload?.schema_json,
    formatUserDisplayNameById,
    instanceData,
    isInstanceClosed,
    locale,
    resolvedInstanceId,
    stateNameByIndex,
    t,
    template,
  ])

  const printContext = useMemo(
    () => ({
      templateTitle: template?.title ?? '',
      instanceId: resolvedInstanceId,
      isInstanceClosed,
      closedAt: typeof instanceData?.closed_at === 'string' ? instanceData.closed_at : '',
      createdByLabel: formatUserDisplayNameById(resolveInstanceCreatorId(instanceData)),
      createdByEmail: formatUserEmailById(resolveInstanceCreatorId(instanceData)),
      schema: schemaForRender,
      uiSchema: uiSchemaForRender,
      formData,
    }),
    [
      template?.title,
      resolvedInstanceId,
      isInstanceClosed,
      instanceData,
      formatUserDisplayNameById,
      formatUserEmailById,
      schemaForRender,
      uiSchemaForRender,
      formData,
    ]
  )

  // oxlint-disable-next-line react-hooks/refs -- exposing the last persisted snapshot for dirty-checking is read during render by design
  return {
    template,
    activeVersion,
    formData,
    setFormData,
    // oxlint-disable-next-line react-hooks/refs -- same intentional render-time ref read as documented on the return statement below
    persistedFormData: lastPersistedFormDataRef.current,
    hasUnsavedChanges,
    editConflicts,
    resolvedInstanceId,
    currentStepIndex,
    isCurrentStepLast,
    isLoading,
    isNoAccess: noAccessReason !== null,
    noAccessReason,
    availableRejectTargets,
    forwardTransitionTargets,
    defaultForwardTargetIndex,
    shouldPromptForForwardTarget,
    schemaForRender,
    uiSchemaForRender: highlightedUiSchemaForRender,
    changedSinceSeen,
    showChangedHighlights,
    setShowChangedHighlights,
    isSaving,
    isTransitioning,
    showStartButton,
    showAcceptRejectButtons,
    showSaveButton,
    approvalStatus,
    onSave,
    onStart,
    onAccept,
    onApproveToState,
    onReject,
    onCloseAndApprove,
    applyWorkflowView,
    historyEntries,
    historyTimelineItems,
    instanceDisplayItems,
    sidebarDetails,
    printContext,
  }
}
