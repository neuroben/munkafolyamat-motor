import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { paths } from '../router/paths'
import { createWorkflowTemplateWithVersion } from '../api/createTemplate'
import { getTemplateForEditing } from '../api/getTemplates'
import { publishTemplateVersion } from '../api/publishTemplateVersion'
import { useToast } from '../context/ToastContext'
import { useI18n } from '../i18n/useI18n'
import { TemplateDraftPayload, TemplatePermissionSchema, TemplateRoleSlot, RoleAssignmentSelection } from '../types'
import { readPermissionSchema, readTopLevelFieldKeys, reconcilePermissionSchemaForPayload, stripPermissionDataFromPayload } from '../utils/permissionSchemaUtils'
import {
  buildTemplateDraftPayload,
  copyTemplateDraftPayloadToClipboard,
  parseTemplateDraftImport,
} from '../utils/templateDraftImportExport'
import { ApiError } from '../utils/apiError'
import { findFieldWithInvalidOptions } from '../utils/optionLists'
import { collectFieldTitles } from '../utils/savedFieldTitles'
import { createUniqueSlug } from '../utils/slugify'
import { countFieldsHiddenFromEveryone } from '../utils/templateRulesUtils'
import { describeWorkflowProblems } from '../utils/workflowProblems'
import { isKnownOwnerRoleName, normalizeTemplateDraftPayloadForEditing } from '../utils/templateWorkflowUtils'
import { useRoleSlotsHook } from './useRoleSlotsHook'
import { useStateSlotsHook } from './useStateSlotsHook'
import { useTemplateBuilderHook } from './useTemplateBuilderHooks'
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard'

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const normalizeComparableValue = (value: unknown, parentKey = ''): unknown => {
  if (Array.isArray(value)) {
    const normalizedItems = value
      .map((item) => normalizeComparableValue(item, parentKey))
      .filter((item) => typeof item !== 'undefined')

    if (parentKey === 'required' && normalizedItems.every((item) => typeof item === 'string')) {
      return [...normalizedItems].sort((left, right) =>
        String(left).localeCompare(String(right), 'hu')
      )
    }

    return normalizedItems.length > 0 ? normalizedItems : undefined
  }

  if (isPlainObject(value)) {
    const normalizedEntries = Object.entries(value)
      .map(([key, entryValue]) => [key, normalizeComparableValue(entryValue, key)] as const)
      .filter(([, entryValue]) => typeof entryValue !== 'undefined')
      .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey, 'hu'))

    if (normalizedEntries.length === 0) {
      return undefined
    }

    return Object.fromEntries(normalizedEntries)
  }

  return value
}

const getComparableDraftText = (
  payload: Omit<TemplateDraftPayload, 'field_rules' | 'role_transition_settings'>
): string => {
  const normalizedPayload = normalizeComparableValue(payload)
  return JSON.stringify(normalizedPayload ?? {})
}

export const useTemplateBuilderPageHook = () => {
  const navigate = useNavigate()
  const { templateId } = useParams<{ templateId?: string }>()
  const { addToast } = useToast()
  const { t } = useI18n()
  // The template whose loading has finished, successfully or not.
  const [settledTemplateId, setSettledTemplateId] = useState<string | null>(null)
  const isTemplateLoading = templateId !== undefined && settledTemplateId !== templateId
  const [isLoadFailed, setIsLoadFailed] = useState<boolean>(false)
  const [isSaving, setIsSaving] = useState<boolean>(false)
  const [createdTemplateId, setCreatedTemplateId] = useState<string | null>(null)
  const isNewTemplate = !templateId

  const {
    roleSlots,
    addRoleSlot,
    updateRoleSlot,
    removeRoleSlot,
    setRoleSlots,
    validateRoleSlots,
  } = useRoleSlotsHook()

  const {
    stateSlots,
    addStateSlot,
    updateStateSlot,
    removeStateSlot,
    setStateSlots,
  } = useStateSlotsHook()

  // Author-defined default approver assignments, keyed by role name.
  // Synced on role rename/remove below; persisted as part of the draft
  // payload so template edits keep them versioned with the schema.
  const [defaultAssignments, setDefaultAssignments] = useState<Record<string, RoleAssignmentSelection>>({})

  const setDefaultAssignmentForRole = useCallback((roleName: string, selection: RoleAssignmentSelection | null): void => {
    const key = roleName.trim()
    if (!key) {
      return
    }
    setDefaultAssignments((prev) => {
      if (selection === null) {
        if (!(key in prev)) {
          return prev
        }
        const next = { ...prev }
        delete next[key]
        return next
      }
      return { ...prev, [key]: selection }
    })
  }, [setDefaultAssignments])

  // Removing a role must not leave states pointing at a deleted owner:
  // clear dangling owner references so validation guides the user to fix
  // them instead of failing late at the backend.
  const removeRoleSlotAndClearOwners = useCallback((index: number): void => {
    const removedRoleName = roleSlots[index]?.name.trim() ?? ''
    removeRoleSlot(index)

    if (!removedRoleName) {
      return
    }

    setDefaultAssignments((prev) => {
      if (!(removedRoleName in prev)) {
        return prev
      }
      const next = { ...prev }
      delete next[removedRoleName]
      return next
    })

    stateSlots.forEach((state, stateIndex) => {
      const owners = Array.isArray(state.ownerRoleNames) ? state.ownerRoleNames : []
      if (stateIndex > 0 && owners.includes(removedRoleName)) {
        updateStateSlot(stateIndex, { ownerRoleNames: owners.filter((name) => name !== removedRoleName) })
      }
    })
  }, [roleSlots, removeRoleSlot, stateSlots, updateStateSlot])

  // Renaming a role rewrites every state owner reference: otherwise the
  // rename orphans owners and rules (rules are reconciled at save).
  const updateRoleSlotAndSyncOwners = useCallback((index: number, patch: Partial<TemplateRoleSlot>): void => {
    const previousRoleName = roleSlots[index]?.name.trim() ?? ''
    const nextRoleName = typeof patch.name === 'string' ? patch.name.trim() : previousRoleName
    updateRoleSlot(index, patch)

    if (!previousRoleName || !nextRoleName || previousRoleName === nextRoleName) {
      return
    }

    setDefaultAssignments((prev) => {
      if (!(previousRoleName in prev)) {
        return prev
      }
      const next = { ...prev }
      next[nextRoleName] = next[previousRoleName] as RoleAssignmentSelection
      delete next[previousRoleName]
      return next
    })

    stateSlots.forEach((state, stateIndex) => {
      const owners = Array.isArray(state.ownerRoleNames) ? state.ownerRoleNames : []
      if (stateIndex > 0 && owners.includes(previousRoleName)) {
        updateStateSlot(stateIndex, {
          ownerRoleNames: owners.map((name) => (name === previousRoleName ? nextRoleName : name)),
        })
      }
    })
  }, [roleSlots, updateRoleSlot, stateSlots, updateStateSlot])
  const {
    schema,
    uischema,
    saveStatus,
    isSchemaValid,
    setSaveStatus,
    handleBuilderChange,
  } = useTemplateBuilderHook()

  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false)
  const [importText, setImportText] = useState<string>('')
  const [currentRawSchemaVersionId, setCurrentRawSchemaVersionId] = useState<string>('')
  const [currentVersionNumber, setCurrentVersionNumber] = useState<number>(-1)
  const [currentRawDraftPayload, setCurrentRawDraftPayload] = useState<TemplateDraftPayload | null>(null)
  const [currentPermissionSchema, setCurrentPermissionSchema] = useState<TemplatePermissionSchema | null>(null)
  const [baselineComparableDraftText, setBaselineComparableDraftText] = useState<string | null>(null)

  const buildComparableDraftPayload = (
    payload: TemplateDraftPayload
  ): Omit<TemplateDraftPayload, 'field_rules' | 'role_transition_settings'> => {
    return stripPermissionDataFromPayload(payload)
  }

  // Saved (or imported) keys are final: rules and stored answers refer to them.
  const savedFields = useMemo(() => collectFieldTitles(currentRawDraftPayload?.schema_json), [currentRawDraftPayload])
  const savedRoleNames = useMemo(
    () => new Set((currentRawDraftPayload?.roles ?? []).map((role) => role.roleName)),
    [currentRawDraftPayload],
  )

  /** The identifier of a role follows its display name until the first save. */
  const commitRoleLabel = useCallback((index: number): void => {
    const slot = roleSlots[index]
    if (!slot?.label.trim() || savedRoleNames.has(slot.name)) {
      return
    }

    updateRoleSlotAndSyncOwners(index, {
      name: createUniqueSlug(slot.label, roleSlots.map((existing) => existing.name), slot.name, 'role'),
    })
  }, [roleSlots, savedRoleNames, updateRoleSlotAndSyncOwners])

  const applyImportedDraft = useCallback((rawPayload: TemplateDraftPayload): void => {
    const normalizedPayload = normalizeTemplateDraftPayloadForEditing(rawPayload)
    const imported = parseTemplateDraftImport(JSON.stringify(normalizedPayload))
    setRoleSlots(imported.roleSlots)
    setStateSlots(imported.stateSlots)
    handleBuilderChange(imported.schemaText, imported.uiSchemaText)
    setCurrentRawDraftPayload(normalizedPayload)
  }, [setRoleSlots, setStateSlots, handleBuilderChange])

  const currentComparableDraftText = useMemo(() => {
    try {
      const payload = buildTemplateDraftPayload({
        roleSlots,
        stateSlots,
        schemaText: schema,
        uiSchemaText: uischema,
        defaultAssignments,
      })

      return getComparableDraftText(buildComparableDraftPayload(payload))
    } catch {
      return null
    }
  }, [roleSlots, stateSlots, schema, uischema, defaultAssignments])

  useEffect(() => {
    if (isTemplateLoading || baselineComparableDraftText !== null || currentComparableDraftText === null) {
      return
    }

    // oxlint-disable-next-line react-hooks/set-state-in-effect -- one-time baseline initialization for a new or freshly loaded template is an intentional sync effect
    setBaselineComparableDraftText(currentComparableDraftText)
  }, [baselineComparableDraftText, currentComparableDraftText, isTemplateLoading])

  const hasUnsavedChanges = useMemo(() => {
    if (baselineComparableDraftText === null || currentComparableDraftText === null) {
      return false
    }

    return baselineComparableDraftText !== currentComparableDraftText
  }, [baselineComparableDraftText, currentComparableDraftText])

  const blocker = useUnsavedChangesGuard(hasUnsavedChanges)

  // Runs after the save has cleared the changes, so the guard lets it through.
  useEffect(() => {
    if (createdTemplateId && !templateId && !hasUnsavedChanges) {
      navigate(paths.templateEdit(createdTemplateId), { replace: true })
    }
  }, [createdTemplateId, hasUnsavedChanges, navigate, templateId])

  const validateStateSlots = useCallback((): { isValid: boolean; message: string } => {
    const seenStateNames = new Set<string>()
    for (let index = 0; index < stateSlots.length; index += 1) {
      const state = stateSlots[index]
      const normalizedStateName = state.name.trim()

      if (!normalizedStateName) {
        return { isValid: false, message: t('templateBuilder.eachStateNeedsName') }
      }

      const loweredStateName = normalizedStateName.toLowerCase()
      if (seenStateNames.has(loweredStateName)) {
        return { isValid: false, message: t('templateBuilder.duplicateStateName', { stateName: normalizedStateName }) }
      }
      seenStateNames.add(loweredStateName)

      if (index === 0) {
        continue
      }

      const ownerRoleNames = (Array.isArray(state.ownerRoleNames) && state.ownerRoleNames.length > 0
        ? state.ownerRoleNames
        : [state.ownerRoleName ?? ''])
        .map((name) => (typeof name === 'string' ? name.trim() : ''))
        .filter((name) => name.length > 0)
      if (ownerRoleNames.length === 0) {
        return { isValid: false, message: t('templateBuilder.stateOwnerRequired', { stateName: normalizedStateName }) }
      }

      for (const ownerRoleName of ownerRoleNames) {
        if (!isKnownOwnerRoleName(ownerRoleName, roleSlots)) {
          return { isValid: false, message: t('templateBuilder.stateOwnerInvalid', { roleName: ownerRoleName }) }
        }
      }
    }

    return { isValid: true, message: '' }
  }, [roleSlots, stateSlots, t])

  // An effect event, so that switching the language does not reload the
  // template and discard the unsaved changes.
  const loadTemplateVersion = useEffectEvent(async (): Promise<void> => {
    if (!templateId) {
      return
    }

    try {
      const template = await getTemplateForEditing(templateId)
      const rawSchemaVersion = template.raw_schema_version

      if (!rawSchemaVersion) {
        throw new Error(t('templateBuilder.missingLinkedSchemaVersion'))
      }

      const rawSchemaVersionId = rawSchemaVersion.id
      const rawPayload = rawSchemaVersion.template_raw_schema as unknown as TemplateDraftPayload | undefined
      const parsedVersionNumber = Number(rawSchemaVersion.version_number)
      const loadedPermissionSchema = rawPayload
        ? readPermissionSchema(rawSchemaVersion, rawPayload)
        : readPermissionSchema(rawSchemaVersion)

      if (rawPayload) {
        const payloadWithRules = normalizeTemplateDraftPayloadForEditing({
          ...rawPayload,
          field_rules: Array.isArray(loadedPermissionSchema?.field_rules)
            ? (loadedPermissionSchema.field_rules as TemplateDraftPayload['field_rules'])
            : rawPayload.field_rules,
          role_transition_settings: Array.isArray(loadedPermissionSchema?.role_transition_settings)
            ? loadedPermissionSchema.role_transition_settings
            : rawPayload.role_transition_settings,
        })

        applyImportedDraft(payloadWithRules)
        const loadedDefaults = payloadWithRules.defaultAssignments
        setDefaultAssignments(
          loadedDefaults && typeof loadedDefaults === 'object' && !Array.isArray(loadedDefaults)
            ? { ...(loadedDefaults as Record<string, RoleAssignmentSelection>) }
            : {},
        )
        setCurrentRawDraftPayload(payloadWithRules)
        // Taken from the loaded editor state, because loading normalizes the payload.
        setBaselineComparableDraftText(null)
      }

      setCurrentRawSchemaVersionId(rawSchemaVersionId)
      setCurrentVersionNumber(Number.isNaN(parsedVersionNumber) ? -1 : parsedVersionNumber)
      setCurrentPermissionSchema(loadedPermissionSchema)
      setIsLoadFailed(false)
    } catch (error) {
      const message = t('templateBuilder.loadFailed', {
        message: error instanceof Error ? error.message : String(error),
      })
      setSaveStatus({ type: 'error', message })
      setIsLoadFailed(true)
      addToast('error', message)
    } finally {
      setSettledTemplateId(templateId)
    }
  })

  useEffect(() => {
    // oxlint-disable-next-line react-hooks/set-state-in-effect -- every state update follows the request
    void loadTemplateVersion()
  }, [templateId])

  const persistRawSchemaVersion = async (): Promise<void> => {
    const validation = validateRoleSlots()
    if (!validation.isValid) {
      setSaveStatus({ type: 'error', message: validation.message })
      addToast('error', validation.message)
      return
    }

    const stateValidation = validateStateSlots()
    if (!stateValidation.isValid) {
      setSaveStatus({ type: 'error', message: stateValidation.message })
      addToast('error', stateValidation.message)
      return
    }

    let parsedSchema: Record<string, unknown>
    try {
      parsedSchema = JSON.parse(schema) as Record<string, unknown>
      const parsedUiSchema = JSON.parse(uischema) as unknown
      if (parsedUiSchema !== null && (typeof parsedUiSchema !== 'object' || Array.isArray(parsedUiSchema))) {
        throw new Error('ui_schema_json must be a JSON object.')
      }
    } catch (error) {
      const message = t('templateBuilder.schemaJsonInvalid', {
        message: error instanceof Error ? error.message : String(error),
      })
      setSaveStatus({ type: 'error', message })
      addToast('error', message)
      return
    }

    if (!parsedSchema || typeof parsedSchema !== 'object' || Array.isArray(parsedSchema)) {
      const message = t('templateBuilder.schemaJsonInvalid', { message: 'schema_json must be a JSON object.' })
      setSaveStatus({ type: 'error', message })
      addToast('error', message)
      return
    }

    const fieldWithInvalidOptions = findFieldWithInvalidOptions(parsedSchema)
    if (fieldWithInvalidOptions !== null) {
      const message = t('templateBuilder.optionsInvalid', { field: fieldWithInvalidOptions })
      setSaveStatus({ type: 'error', message })
      addToast('error', message)
      return
    }

    try {
      const payload: TemplateDraftPayload = buildTemplateDraftPayload({
        roleSlots,
        stateSlots,
        schemaText: schema,
        uiSchemaText: uischema,
        defaultAssignments,
      })

      // Reconcile the stored permission schema with the changed draft:
      // rules for renamed/deleted roles, removed states or deleted fields
      // are dropped (and counted) instead of failing the whole save at the
      // backend with TEMPLATE_PERMISSION_SCHEMA_INVALID.
      const reconciliation = reconcilePermissionSchemaForPayload(
        currentPermissionSchema,
        currentRawDraftPayload,
        payload,
      )
      const effectivePermissionSchema = reconciliation.schema

      // Fail fast like the backend (TEMPLATE_PERMISSION_SCHEMA_REQUIRED),
      // but only when re-publishing: a brand-new template legitimately has
      // no rules yet (they are configured on the permissions page after
      // the first save).
      if (
        templateId
        && readTopLevelFieldKeys(payload).size > 0
        && (effectivePermissionSchema?.field_rules ?? []).length === 0
      ) {
        const message = t('templateBuilder.cannotPublishWithoutFieldRules')
        setSaveStatus({ type: 'error', message })
        addToast('error', message)
        return
      }

      const schemaTitleRaw = payload.schema_json && typeof payload.schema_json === 'object'
        ? (payload.schema_json as { title?: unknown }).title
        : undefined
      const schemaDescriptionRaw = payload.schema_json && typeof payload.schema_json === 'object'
        ? (payload.schema_json as { description?: unknown }).description
        : undefined

      const templateTitle = typeof schemaTitleRaw === 'string' && schemaTitleRaw.trim()
        ? schemaTitleRaw.trim()
        : t('templateBuilder.untitledTemplate')
      const templateDescription = typeof schemaDescriptionRaw === 'string' ? schemaDescriptionRaw : ''

      const newPayloadText = getComparableDraftText(buildComparableDraftPayload(payload))

      if (templateId && currentRawSchemaVersionId && baselineComparableDraftText === newPayloadText) {
        setSaveStatus({ type: 'success', message: t('templateBuilder.noChangesDetected') })
        addToast('success', t('templateBuilder.noChangesDetected'))
        return
      }

      let nextVersionNumber: number
      let linkedTemplateId = templateId ?? ''
      let problems: unknown

      if (templateId) {
        const published = await publishTemplateVersion(templateId, {
          expectedCurrentVersionId: currentRawSchemaVersionId,
          templateRawSchema: payload,
          permissionSchema: effectivePermissionSchema ?? undefined,
          title: templateTitle,
          description: templateDescription,
        })
        problems = published?.problems
        const newTemplateVersionId = String(published?.id ?? '')
        nextVersionNumber = Number(published?.version_number ?? currentVersionNumber + 1)
        setCurrentRawSchemaVersionId(newTemplateVersionId)
        setCurrentVersionNumber(nextVersionNumber)
      } else {
        const created = await createWorkflowTemplateWithVersion({
          templateRawSchema: payload,
          permissionSchema: effectivePermissionSchema ?? undefined,
          title: templateTitle,
          description: templateDescription,
        })
        problems = created.problems
        const createdId = created.id
        const newTemplateVersionId = created.initialVersionId
        nextVersionNumber = created.versionNumber
        linkedTemplateId = createdId
        setCurrentRawSchemaVersionId(newTemplateVersionId)
        setCurrentVersionNumber(nextVersionNumber)
      }
      setCurrentRawDraftPayload(payload)
      setBaselineComparableDraftText(newPayloadText)
      setCurrentPermissionSchema(effectivePermissionSchema)

      let successMessage = t('templateBuilder.templateVersionSaved', { version: nextVersionNumber })
      if (reconciliation.droppedRuleCount > 0 || reconciliation.droppedSettingCount > 0) {
        successMessage += ` ${t('templateBuilder.permissionsReconciled', {
          rules: String(reconciliation.droppedRuleCount),
          settings: String(reconciliation.droppedSettingCount),
        })}`
      }
      const hiddenFieldCount = countFieldsHiddenFromEveryone(payload, effectivePermissionSchema?.field_rules ?? [])
      if (hiddenFieldCount > 0) {
        successMessage += ` ${t('templateBuilder.fieldsHiddenFromEveryone', { count: String(hiddenFieldCount) })}`
      }
      const problemText = describeWorkflowProblems(problems, t)
      if (problemText) {
        successMessage += ` ${problemText}`
      }
      setSaveStatus({ type: 'success', message: successMessage })
      addToast('success', successMessage)

      if (!templateId) {
        setCreatedTemplateId(linkedTemplateId)
      }
    } catch (error) {
      const message = error instanceof ApiError && error.code === 'TEMPLATE_FIELD_KEY_CHANGED'
        ? t('templateBuilder.fieldKeyChanged', { field: String(error.details?.title ?? '') })
        : t('templateBuilder.saveFailed', { message: error instanceof Error ? error.message : String(error) })
      setSaveStatus({ type: 'error', message })
      addToast('error', message)
    }
  }

  const onSaveTemplate = async (): Promise<void> => {
    setIsSaving(true)
    try {
      await persistRawSchemaVersion()
    } finally {
      setIsSaving(false)
    }
  }

  const onOpenPermissions = (): void => {
    if (!templateId) {
      return
    }

    navigate(paths.templatePermissions(templateId))
  }

  const onExport = async (): Promise<void> => {
    try {
      const payload = buildTemplateDraftPayload({
        roleSlots,
        stateSlots,
        schemaText: schema,
        uiSchemaText: uischema,
        defaultAssignments,
      })

      // Export carries the permission configuration too; without it a
      // re-import silently hides every field.
      const reconciliation = reconcilePermissionSchemaForPayload(
        currentPermissionSchema,
        currentRawDraftPayload,
        payload,
      )
      if (reconciliation.schema) {
        payload.field_rules = reconciliation.schema.field_rules
        payload.role_transition_settings = reconciliation.schema.role_transition_settings
      }

      await copyTemplateDraftPayloadToClipboard(payload)
      setSaveStatus({ type: 'success', message: t('templateBuilder.draftCopied') })
      addToast('success', t('templateBuilder.draftCopied'))
    } catch (error) {
      const message = t('templateBuilder.exportFailed', {
        message: error instanceof Error ? error.message : String(error),
      })
      setSaveStatus({ type: 'error', message })
      addToast('error', message)
    }
  }

  const onImport = (): void => {
    try {
      const imported = parseTemplateDraftImport(importText)
      applyImportedDraft(imported.payload)
      setDefaultAssignments({ ...(imported.payload.defaultAssignments ?? {}) })
      // Keep the imported permission configuration: otherwise the next
      // save (builder or permissions page) would persist the stale server
      // schema and silently drop the imported rules.
      // An import always counts as a change: it may differ in the rules only.
      setBaselineComparableDraftText('')
      setCurrentPermissionSchema({
        template_id: templateId ?? '',
        field_rules: imported.payload.field_rules ?? [],
        role_transition_settings: imported.payload.role_transition_settings ?? [],
      })

      const warningMessages: string[] = []
      if (imported.importWarnings.submitterReplaced) {
        warningMessages.push(t('templateBuilder.importSubmitterReplaced'))
      }
      if (imported.importWarnings.droppedRuleCount > 0) {
        warningMessages.push(t('templateBuilder.importRulesDropped', {
          count: String(imported.importWarnings.droppedRuleCount),
        }))
      }
      if (imported.importWarnings.droppedTerminalCount > 0) {
        warningMessages.push(t('templateBuilder.importTerminalsDropped', {
          count: String(imported.importWarnings.droppedTerminalCount),
        }))
      }
      if (imported.importWarnings.droppedDefaultCount > 0) {
        warningMessages.push(t('templateBuilder.importDefaultsDropped', {
          count: String(imported.importWarnings.droppedDefaultCount),
        }))
      }
      const importMessage = warningMessages.length > 0
        ? `${t('templateBuilder.importSucceeded')} ${warningMessages.join(' ')}`
        : t('templateBuilder.importSucceeded')
      setSaveStatus({ type: 'success', message: importMessage })
      addToast('success', importMessage)
      setIsImportModalOpen(false)
      setImportText('')
    } catch (error) {
      const message = t('templateBuilder.importFailed', {
        message: error instanceof Error ? error.message : String(error),
      })
      setSaveStatus({ type: 'error', message })
      addToast('error', message)
    }
  }

  return {
    roleSlots,
    addRoleSlot,
    updateRoleSlot: updateRoleSlotAndSyncOwners,
    commitRoleLabel,
    removeRoleSlot: removeRoleSlotAndClearOwners,
    defaultAssignments,
    setDefaultAssignmentForRole,
    stateSlots,
    addStateSlot,
    updateStateSlot,
    removeStateSlot,
    schema,
    uischema,
    savedFields,
    versionNumber: templateId && currentVersionNumber >= 0 ? currentVersionNumber : null,
    blocker,
    isLoadFailed,
    isSaving,
    saveStatus,
    isSchemaValid,
    setSaveStatus,
    handleBuilderChange,
    onSaveTemplate,
    onOpenPermissions,
    onExport,
    onImport,
    isImportModalOpen,
    setIsImportModalOpen,
    importText,
    setImportText,
    isTemplateLoading,
    isNewTemplate,
    hasUnsavedChanges,
    canOpenPermissions: Boolean(templateId),
    navigate,
  }
}
