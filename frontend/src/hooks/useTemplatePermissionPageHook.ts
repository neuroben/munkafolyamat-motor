import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router'
import {
  FieldPermission,
  TemplateDraftPayload,
  TemplateFieldRule,
  TemplatePermissionSchema,
  TemplateRoleTransitionSetting,
} from '../types'
import {
  buildNormalizedFieldRules,
  buildRuleMap,
  createRuleKey,
  getTopLevelSchemaFields,
  isFieldPermission,
} from '../utils/templateRulesUtils'
import {
  buildPermissionSchema,
  buildRoleTransitionMap,
  buildNormalizedRoleTransitionSettings,
  mergePayloadWithPermissionRules,
  readPermissionSchema,
  stripPermissionDataFromPayload,
} from '../utils/permissionSchemaUtils'
import { publishTemplateVersion } from '../api/publishTemplateVersion'
import { getTemplateForEditing } from '../api/getTemplates'
import { useToast } from '../context/ToastContext'
import { useI18n } from '../i18n/useI18n'
import { getSubmitterRoleName } from '../utils/templateWorkflowUtils'
import { describeWorkflowProblems } from '../utils/workflowProblems'
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard'

type TranslateFn = (key: string, params?: Record<string, string | number>) => string

const extractPermissionSchemaSource = (
  parsed: unknown,
  templateId: string,
  t: TranslateFn
): Record<string, unknown> => {
  if (Array.isArray(parsed)) {
    return {
      template_id: templateId,
      field_rules: parsed,
      role_transition_settings: [],
    }
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>
  }

  throw new Error(t('templatePermissions.invalidFieldRulesSource'))
}

const parseFieldRulesFromSource = (
  rawRules: unknown,
  payload: TemplateDraftPayload,
  t: TranslateFn
): TemplateFieldRule[] => {
  if (!Array.isArray(rawRules)) {
    throw new Error(t('templatePermissions.invalidFieldRulesSource'))
  }

  const allowedRoleNames = new Set(payload.roles.map((role) => role.roleName))
  const allowedStateIndexes = new Set(payload.states.map((state) => state.index))
  const allowedFieldKeys = new Set(getTopLevelSchemaFields(payload).map((field) => field.key))

  return rawRules.map((rawRule, index) => {
    if (!rawRule || typeof rawRule !== 'object' || Array.isArray(rawRule)) {
      throw new Error(t('templatePermissions.ruleMustBeObject', { index: index + 1 }))
    }

    const rule = rawRule as Record<string, unknown>
    const roleName = typeof rule.roleName === 'string' ? rule.roleName.trim() : ''
    const stateIndex = Number(rule.stateIndex)
    const fieldKey = typeof rule.fieldKey === 'string' ? rule.fieldKey.trim() : ''
    const permission = rule.permission

    if (!roleName) {
      throw new Error(t('templatePermissions.ruleRoleRequired', { index: index + 1 }))
    }

    if (!Number.isFinite(stateIndex)) {
      throw new Error(t('templatePermissions.ruleStateNumberRequired', { index: index + 1 }))
    }

    if (!fieldKey) {
      throw new Error(t('templatePermissions.ruleFieldRequired', { index: index + 1 }))
    }

    if (!isFieldPermission(permission)) {
      throw new Error(t('templatePermissions.rulePermissionInvalid', { index: index + 1 }))
    }

    if (!allowedRoleNames.has(roleName)) {
      throw new Error(t('templatePermissions.unknownRole', { index: index + 1, roleName }))
    }

    if (!allowedStateIndexes.has(stateIndex)) {
      throw new Error(t('templatePermissions.unknownState', { index: index + 1, stateIndex }))
    }

    if (!allowedFieldKeys.has(fieldKey)) {
      throw new Error(t('templatePermissions.unknownField', { index: index + 1, fieldKey }))
    }

    return {
      roleName,
      stateIndex,
      fieldKey,
      permission,
    }
  })
}

const parseRoleTransitionSettingsFromSource = (
  rawSettings: unknown,
  payload: TemplateDraftPayload,
  t: TranslateFn
): TemplateRoleTransitionSetting[] => {
  if (typeof rawSettings === 'undefined') {
    return buildNormalizedRoleTransitionSettings(payload, [])
  }

  if (!Array.isArray(rawSettings)) {
    throw new Error(t('templatePermissions.invalidRoleTransitionSettingsSource'))
  }

  const allowedRoleNames = new Set(payload.roles.map((role) => role.roleName))
  const submitterRoleName = getSubmitterRoleName(payload.roles)
  const parsedSettings = rawSettings.map((rawSetting, index) => {
    if (!rawSetting || typeof rawSetting !== 'object' || Array.isArray(rawSetting)) {
      throw new Error(t('templatePermissions.transitionSettingMustBeObject', { index: index + 1 }))
    }

    const setting = rawSetting as Record<string, unknown>
    const roleName = typeof setting.roleName === 'string' ? setting.roleName.trim() : ''

    if (!roleName) {
      throw new Error(t('templatePermissions.transitionRoleRequired', { index: index + 1 }))
    }

    if (!allowedRoleNames.has(roleName) || roleName === submitterRoleName) {
      throw new Error(t('templatePermissions.unknownRole', { index: index + 1, roleName }))
    }

    if (typeof setting.allowStatusJump !== 'boolean') {
      throw new Error(t('templatePermissions.transitionValueInvalid', { index: index + 1 }))
    }

    return {
      roleName,
      allowStatusJump: setting.allowStatusJump,
    }
  })

  return buildNormalizedRoleTransitionSettings(payload, parsedSettings)
}

const buildRuleMapFromFieldRules = (
  payload: TemplateDraftPayload,
  fieldRules: TemplateFieldRule[]
): Record<string, FieldPermission> => {
  const ruleMap = buildRuleMap({ ...payload, field_rules: [] })

  for (const rule of fieldRules) {
    const key = createRuleKey(rule.roleName, rule.stateIndex, rule.fieldKey)
    if (key in ruleMap) {
      ruleMap[key] = rule.permission
    }
  }

  return ruleMap
}

/** The fields in the order of the form. */
const getFieldsInFormOrder = (payload: TemplateDraftPayload): ReturnType<typeof getTopLevelSchemaFields> => {
  const order = (payload.ui_schema_json as Record<string, unknown> | undefined)?.['ui:order']
  const fields = getTopLevelSchemaFields(payload)
  if (!Array.isArray(order)) return fields

  const getPosition = (key: string): number => {
    const position = order.indexOf(key)
    return position === -1 ? order.length : position
  }
  return [...fields].sort((a, b) => getPosition(a.key) - getPosition(b.key))
}

export const useTemplatePermissionPageHook = () => {
  const { templateId } = useParams<{ templateId: string }>()
  const { addToast } = useToast()
  const { t } = useI18n()

  const [draftPayload, setDraftPayload] = useState<TemplateDraftPayload | null>(null)
  const [templateTitle, setTemplateTitle] = useState<string>('')
  const [isLoadFailed, setIsLoadFailed] = useState<boolean>(false)
  const [isSchemaOpen, setIsSchemaOpen] = useState<boolean>(false)
  const loadedTemplateIdRef = useRef<string | null>(null)
  const [isSaving, setIsSaving] = useState<boolean>(false)
  const [currentRawSchemaVersionId, setCurrentRawSchemaVersionId] = useState<string>('')
  const [currentVersionNumber, setCurrentVersionNumber] = useState<number>(0)
  const [currentPermissionSchema, setCurrentPermissionSchema] = useState<TemplatePermissionSchema | null>(null)
  const [selectedRole, setSelectedRole] = useState<string>('')
  const [ruleMap, setRuleMap] = useState<Record<string, FieldPermission>>({})
  const [roleTransitionMap, setRoleTransitionMap] = useState<Record<string, boolean>>({})
  const [fieldRulesEditorText, setFieldRulesEditorText] = useState<string>('')
  const [fieldRulesEditorError, setFieldRulesEditorError] = useState<string | null>(null)

  const fields = useMemo(() => (draftPayload ? getFieldsInFormOrder(draftPayload) : []), [draftPayload])

  const normalizedFieldRules = useMemo(
    () => (draftPayload ? buildNormalizedFieldRules(draftPayload, ruleMap) : []),
    [draftPayload, ruleMap]
  )

  const normalizedRoleTransitionSettings = useMemo(
    () => (draftPayload ? buildNormalizedRoleTransitionSettings(draftPayload, roleTransitionMap) : []),
    [draftPayload, roleTransitionMap]
  )

  const normalizedPermissionSchema = useMemo(() => {
    if (!draftPayload || !templateId) {
      return null
    }

    return buildPermissionSchema(templateId, {
      ...draftPayload,
      field_rules: normalizedFieldRules,
      role_transition_settings: normalizedRoleTransitionSettings,
    })
  }, [draftPayload, normalizedFieldRules, normalizedRoleTransitionSettings, templateId])

  const currentEffectivePermissionSchema = useMemo(() => {
    if (!draftPayload || !templateId) {
      return null
    }

    return currentPermissionSchema ?? buildPermissionSchema(templateId, draftPayload)
  }, [currentPermissionSchema, draftPayload, templateId])

  const submitterRoleName = useMemo(
    () => (draftPayload ? getSubmitterRoleName(draftPayload.roles) : ''),
    [draftPayload]
  )
  const selectedRoleIsSubmitter = selectedRole === submitterRoleName
  const selectedRoleAllowsStatusJump = !selectedRoleIsSubmitter && roleTransitionMap[selectedRole] === true

  useEffect(() => {
    if (!normalizedPermissionSchema) {
      // oxlint-disable-next-line react-hooks/set-state-in-effect -- syncing the JSON editor text when the normalized schema changes is an intentional sync effect
      setFieldRulesEditorText('')
      return
    }

    setFieldRulesEditorText(JSON.stringify(normalizedPermissionSchema, null, 2))
    setFieldRulesEditorError(null)
  }, [normalizedPermissionSchema])

  useEffect(() => {
    const loadTemplateVersion = async (): Promise<void> => {
      // A new language changes `t` and runs this again; the edits must stay.
      if (!templateId || loadedTemplateIdRef.current === templateId) {
        return
      }

      try {
        const template = await getTemplateForEditing(templateId)
        const rawSchemaVersion = template.raw_schema_version

        if (!rawSchemaVersion) {
          throw new Error(t('templatePermissions.missingLinkedSchemaVersion'))
        }

        setCurrentRawSchemaVersionId(rawSchemaVersion.id)

        const payload = rawSchemaVersion.template_raw_schema as unknown as TemplateDraftPayload | undefined
        const parsedVersion = Number(rawSchemaVersion.version_number)

        if (!payload) {
          throw new Error(t('templatePermissions.missingTemplateRawSchema'))
        }

        const payloadWithRules = mergePayloadWithPermissionRules(rawSchemaVersion, payload)
        const loadedPermissionSchema = readPermissionSchema(rawSchemaVersion, payloadWithRules)

        loadedTemplateIdRef.current = templateId
        setIsLoadFailed(false)
        setTemplateTitle(template.title)
        setDraftPayload(payloadWithRules)
        setSelectedRole(payloadWithRules.roles[0]?.roleName ?? '')
        setRuleMap(buildRuleMap(payloadWithRules))
        setRoleTransitionMap(buildRoleTransitionMap(payloadWithRules, payloadWithRules.role_transition_settings))
        setCurrentVersionNumber(Number.isNaN(parsedVersion) ? 0 : parsedVersion)
        setCurrentPermissionSchema(loadedPermissionSchema)
      } catch (error) {
        const message = t('templatePermissions.loadFailed', {
          message: error instanceof Error ? error.message : String(error),
        })
        setIsLoadFailed(true)
        addToast('error', message)
      }
    }

    void loadTemplateVersion()
  }, [addToast, t, templateId])

  const onPermissionChange = (stateIndex: number, fieldKey: string, permission: FieldPermission): void => {
    const key = createRuleKey(selectedRole, stateIndex, fieldKey)
    setRuleMap((prev) => ({
      ...prev,
      [key]: permission,
    }))
  }

  const onSelectedRoleStatusJumpChange = (allowStatusJump: boolean): void => {
    if (selectedRoleIsSubmitter || !selectedRole) {
      return
    }

    setRoleTransitionMap((prev) => ({
      ...prev,
      [selectedRole]: allowStatusJump,
    }))
  }

  const parseEditorIntoPermissionState = useCallback((): {
    permissionSchema: TemplatePermissionSchema
    nextRuleMap: Record<string, FieldPermission>
    nextRoleTransitionMap: Record<string, boolean>
  } => {
    if (!draftPayload || !templateId) {
      throw new Error(t('templatePermissions.draftPayloadUnavailable'))
    }

    if (!fieldRulesEditorText.trim()) {
      throw new Error(t('templatePermissions.fieldRulesEmpty'))
    }

    const parsed = JSON.parse(fieldRulesEditorText) as unknown
    const permissionSchemaSource = extractPermissionSchemaSource(parsed, templateId, t)
    const parsedFieldRules = parseFieldRulesFromSource(permissionSchemaSource.field_rules, draftPayload, t)
    const parsedRoleTransitionSettings = parseRoleTransitionSettingsFromSource(
      permissionSchemaSource.role_transition_settings,
      draftPayload,
      t
    )

    const permissionSchema = buildPermissionSchema(templateId, {
      ...draftPayload,
      field_rules: parsedFieldRules,
      role_transition_settings: parsedRoleTransitionSettings,
    })

    return {
      permissionSchema,
      nextRuleMap: buildRuleMapFromFieldRules(draftPayload, permissionSchema.field_rules),
      nextRoleTransitionMap: buildRoleTransitionMap(draftPayload, permissionSchema.role_transition_settings),
    }
  }, [draftPayload, fieldRulesEditorText, t, templateId])

  const hasUnsavedChanges = useMemo(() => {
    if (!normalizedPermissionSchema || !currentEffectivePermissionSchema) {
      return false
    }

    const currentPermissionText = JSON.stringify(currentEffectivePermissionSchema)

    try {
      if (fieldRulesEditorText.trim()) {
        const { permissionSchema } = parseEditorIntoPermissionState()
        return JSON.stringify(permissionSchema) !== currentPermissionText
      }
    } catch {
      return JSON.stringify(normalizedPermissionSchema) !== currentPermissionText
    }

    return JSON.stringify(normalizedPermissionSchema) !== currentPermissionText
  }, [
    currentEffectivePermissionSchema,
    fieldRulesEditorText,
    normalizedPermissionSchema,
    parseEditorIntoPermissionState,
  ])

  const blocker = useUnsavedChangesGuard(hasUnsavedChanges)

  const onApplyFieldRulesEditor = (): void => {
    try {
      const {
        nextRuleMap,
        nextRoleTransitionMap,
      } = parseEditorIntoPermissionState()
      setRuleMap(nextRuleMap)
      setRoleTransitionMap(nextRoleTransitionMap)
      setFieldRulesEditorError(null)
      addToast('success', t('templatePermissions.jsonApplied'))
    } catch (error) {
      const message = t('templatePermissions.jsonApplyFailed', {
        message: error instanceof Error ? error.message : String(error),
      })
      setFieldRulesEditorError(message)
    }
  }

  const onResetFieldRulesEditor = (): void => {
    if (!normalizedPermissionSchema) {
      return
    }

    setFieldRulesEditorText(JSON.stringify(normalizedPermissionSchema, null, 2))
    setFieldRulesEditorError(null)
  }

  const onSavePermissions = async (): Promise<void> => {
    if (!templateId || !currentRawSchemaVersionId || !draftPayload || !normalizedPermissionSchema || !currentEffectivePermissionSchema) {
      return
    }

    let effectivePermissionSchema = normalizedPermissionSchema
    let effectiveRoleTransitionMap = roleTransitionMap

    if (fieldRulesEditorText.trim()) {
      try {
        const parsedPermissionState = parseEditorIntoPermissionState()
        effectivePermissionSchema = parsedPermissionState.permissionSchema
        effectiveRoleTransitionMap = parsedPermissionState.nextRoleTransitionMap
        setRuleMap(parsedPermissionState.nextRuleMap)
        setRoleTransitionMap(effectiveRoleTransitionMap)
        setFieldRulesEditorError(null)
      } catch (error) {
        const message = t('templatePermissions.saveFailed', {
          message: error instanceof Error ? error.message : String(error),
        })
        // The faulty text may be in the closed panel.
        setFieldRulesEditorError(message)
        setIsSchemaOpen(true)
        addToast('error', message)
        return
      }
    }

    const nextPayload: TemplateDraftPayload = {
      ...draftPayload,
      field_rules: effectivePermissionSchema.field_rules,
      role_transition_settings: effectivePermissionSchema.role_transition_settings,
    }

    try {
      setIsSaving(true)
      const currentPermissionText = JSON.stringify(currentEffectivePermissionSchema)
      const nextPermissionText = JSON.stringify(effectivePermissionSchema)

      if (currentPermissionText === nextPermissionText) {
        addToast('success', t('templatePermissions.saveNoChanges'))
        return
      }

      const published = await publishTemplateVersion(templateId, {
        expectedCurrentVersionId: currentRawSchemaVersionId,
        templateRawSchema: stripPermissionDataFromPayload(nextPayload),
        permissionSchema: effectivePermissionSchema,
      })
      const newRawSchemaVersionId = String(published?.id ?? '')
      const nextVersionNumber = Number(published?.version_number ?? currentVersionNumber + 1)

      setCurrentRawSchemaVersionId(newRawSchemaVersionId)
      setCurrentVersionNumber(nextVersionNumber)
      setCurrentPermissionSchema(effectivePermissionSchema)
      setDraftPayload(nextPayload)
      setRoleTransitionMap(effectiveRoleTransitionMap)

      const problemText = describeWorkflowProblems(published?.problems, t)
      addToast('success', [t('templatePermissions.saveNewVersion', { version: nextVersionNumber }), problemText].filter(Boolean).join(' '))
    } catch (error) {
      const message = t('templatePermissions.saveFailed', {
        message: error instanceof Error ? error.message : String(error),
      })
      addToast('error', message)
    } finally {
      setIsSaving(false)
    }
  }

  return {
    templateId,
    draftPayload,
    templateTitle,
    versionNumber: currentVersionNumber,
    isLoadFailed,
    isSaving,
    selectedRole,
    setSelectedRole,
    selectedRoleIsSubmitter,
    selectedRoleAllowsStatusJump,
    onSelectedRoleStatusJumpChange,
    fields,
    ruleMap,
    onPermissionChange,
    onSavePermissions,
    hasUnsavedChanges,
    blocker,
    isSchemaOpen,
    setIsSchemaOpen,
    fieldRulesEditorText,
    setFieldRulesEditorText,
    fieldRulesEditorError,
    onApplyFieldRulesEditor,
    onResetFieldRulesEditor,
  }
}
