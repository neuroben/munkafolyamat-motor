import { useEffect, useState } from 'react'
import { createWorkflowInstance } from '../api/createWorkflowInstances'
import {
  USERS_BY_ID,
  getDirectoryAssignmentTarget,
} from '../api/getUsers'
import { getWorkflowTemplate } from '../api/getTemplates'
import { listAssignmentPresets } from '../api/assignmentPresets'
import { useI18n } from '../i18n/useI18n'
import { AssignmentPreset, RoleAssignmentSelection, TemplateDraftPayload, User } from '../types'
import {
  getSubmitterRoleName,
  getWorkflowRoleDisplayName,
  normalizeTemplateDraftPayload,
} from '../utils/templateWorkflowUtils'

interface UseStartInstancePageHookParams {
  templateId?: string
  currentUser?: User | null
}

const createSelectionForUser = (user: User): RoleAssignmentSelection => ({
  type: 'user',
  sourceId: user.id,
  sourceLabel: user.name,
  actorIds: [user.id],
})

export const useStartInstancePageHook = ({ templateId, currentUser }: UseStartInstancePageHookParams) => {
  const { t } = useI18n()
  const [templateRoles, setTemplateRoles] = useState<Array<TemplateDraftPayload['roles'][number]>>([])
  const [templateStates, setTemplateStates] = useState<TemplateDraftPayload['states']>([])
  const [requiredRoleNames, setRequiredRoleNames] = useState<string[]>([])
  const [templateDetails, setTemplateDetails] = useState({ title: '', description: '' })
  const [templateGuidForInstance, setTemplateGuidForInstance] = useState<string>('')
  const [isRolesLoading, setIsRolesLoading] = useState<boolean>(Boolean(templateId))
  const [isDirectoryLoading, setIsDirectoryLoading] = useState<boolean>(Boolean(templateId))
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
  const [selectedAssignmentByRole, setSelectedAssignmentByRole] = useState<Record<string, RoleAssignmentSelection | null>>({})
  const [templateDefaultAssignments, setTemplateDefaultAssignments] = useState<Record<string, RoleAssignmentSelection>>({})
  const [presets, setPresets] = useState<AssignmentPreset[]>([])
  const [isPresetsLoading, setIsPresetsLoading] = useState<boolean>(false)

  useEffect(() => {
    let cancelled = false
    const loadContext = async (): Promise<void> => {
      if (!templateId) {
        setTemplateRoles([])
        setTemplateStates([])
        setRequiredRoleNames([])
        setTemplateDetails({ title: '', description: '' })
        setTemplateGuidForInstance('')
        setTemplateDefaultAssignments({})
        setPresets([])
        setIsRolesLoading(false)
        setIsDirectoryLoading(false)
        return
      }

      setIsRolesLoading(true)
      setIsDirectoryLoading(true)

      try {
        const template = await getWorkflowTemplate(templateId)
        const rawSchemaVersion = template.raw_schema_version

        if (!rawSchemaVersion) {
          setTemplateRoles([])
          setTemplateStates([])
          setRequiredRoleNames([])
          setTemplateGuidForInstance('')
          setTemplateDefaultAssignments({})
          setPresets([])
          return
        }

        const rawPayload = rawSchemaVersion.template_raw_schema as unknown as TemplateDraftPayload | undefined
        const normalizedPayload = rawPayload ? normalizeTemplateDraftPayload(rawPayload) : null
        const roles = Array.isArray(normalizedPayload?.roles) ? normalizedPayload.roles : []
        const states = Array.isArray(normalizedPayload?.states) ? normalizedPayload.states : []
        const usedRoleNames = new Set(
          states
            .filter((state) => !state.isTerminal)
            .flatMap((state) => {
              const owners = Array.isArray(state.ownerRoleNames) && state.ownerRoleNames.length > 0
                ? state.ownerRoleNames
                : (state.ownerRoleName ? [state.ownerRoleName] : [])
              return owners
                .map((name) => (typeof name === 'string' ? name.trim() : ''))
                .filter((name): name is string => name.length > 0)
            }),
        )
        const resolvedTemplateId = String(template?.id ?? templateId)

        setTemplateRoles(roles.filter((role) => usedRoleNames.has(role.roleName)))
        setTemplateStates(states)
        setRequiredRoleNames(Array.from(usedRoleNames))
        setTemplateDetails({ title: typeof template?.title === 'string' ? template.title : '', description: typeof template?.description === 'string' ? template.description : '' })
        setTemplateGuidForInstance(resolvedTemplateId)
        const rawDefaults = normalizedPayload?.defaultAssignments
        setTemplateDefaultAssignments(
          rawDefaults && typeof rawDefaults === 'object' && !Array.isArray(rawDefaults)
            ? { ...(rawDefaults as Record<string, RoleAssignmentSelection>) }
            : {},
        )
        setIsPresetsLoading(true)
        try {
          const loadedPresets = await listAssignmentPresets(resolvedTemplateId)
          if (!cancelled) {
            setPresets(loadedPresets)
          }
        } catch {
          if (!cancelled) {
            setPresets([])
          }
        } finally {
          if (!cancelled) {
            setIsPresetsLoading(false)
          }
        }
      } catch {
        setTemplateRoles([])
        setTemplateStates([])
        setRequiredRoleNames([])
        setTemplateDetails({ title: '', description: '' })
        setTemplateGuidForInstance('')
        setTemplateDefaultAssignments({})
        setPresets([])
      } finally {
        setIsRolesLoading(false)
        setIsDirectoryLoading(false)
      }
    }

    void loadContext()

    return () => {
      cancelled = true
    }
  }, [templateId])

  const refreshPresets = async (): Promise<void> => {
    if (!templateGuidForInstance) {
      return
    }
    setIsPresetsLoading(true)
    try {
      setPresets(await listAssignmentPresets(templateGuidForInstance))
    } catch {
      setPresets([])
    } finally {
      setIsPresetsLoading(false)
    }
  }

  useEffect(() => {
    if (!currentUser || templateRoles.length === 0) {
      return
    }

    const submitterRoleName = getSubmitterRoleName(templateRoles)
    // oxlint-disable-next-line react-hooks/set-state-in-effect -- preselecting the current user for the submitter role once roles load is an intentional sync effect
    setSelectedAssignmentByRole((prev) => ({
      ...prev,
      [submitterRoleName]: createSelectionForUser(currentUser),
    }))
  }, [currentUser, templateRoles])

  const getRoleKey = (roleName: string): string => roleName

  const formatUserForInput = (user: User): string => user.email
  const formatUserCompact = (user: User): string => user.name

  const setAssignmentForRole = (roleKey: string, selection: RoleAssignmentSelection): void => {
    setSelectedAssignmentByRole((prev) => ({
      ...prev,
      [roleKey]: selection,
    }))
  }

  const clearAssignmentForRole = (roleKey: string): void => {
    setSelectedAssignmentByRole((prev) => ({
      ...prev,
      [roleKey]: null,
    }))
  }

  /**
   * Activates a saved preset (or the default assignment): every non-submitter
   * role is reset to the mapped entry, resolved against the current
   * directory. Stale entries (deleted/inactive users, removed tags) are
   * skipped; their display names are returned for the caller to report.
   */
  const applyAssignmentMap = (map: Record<string, RoleAssignmentSelection>): string[] => {
    const submitterRoleName = getSubmitterRoleName(templateRoles)
    const skippedRoleNames: string[] = []
    const next: Record<string, RoleAssignmentSelection | null> = {}

    for (const role of templateRoles) {
      if (role.roleName === submitterRoleName) {
        continue
      }
      const entry = map[role.roleName] ?? null
      if (!entry) {
        next[role.roleName] = null
        continue
      }

      if (entry.type === 'user') {
        const user = USERS_BY_ID[entry.sourceId]
        if (!user || user.isActive === false) {
          skippedRoleNames.push(getWorkflowRoleDisplayName(role.roleName, templateRoles))
          next[role.roleName] = null
          continue
        }
        next[role.roleName] = { type: 'user', sourceId: user.id, sourceLabel: user.name, actorIds: [user.id] }
        continue
      }

      const target = getDirectoryAssignmentTarget(entry.type, entry.sourceId)
      if (!target) {
        skippedRoleNames.push(getWorkflowRoleDisplayName(role.roleName, templateRoles))
        next[role.roleName] = null
        continue
      }
      next[role.roleName] = {
        type: target.type,
        sourceId: target.id,
        sourceLabel: target.name,
        sourceKind: target.type,
        actorIds: target.memberIds,
      }
    }

    setSelectedAssignmentByRole((prev) => ({ ...prev, ...next }))
    return skippedRoleNames
  }

  const getAssignmentSummary = (selection: RoleAssignmentSelection | null): string => {
    if (!selection) {
      return t('startInstance.noAssignmentSelected')
    }

    if (selection.type === 'user') {
      const assignedUser = USERS_BY_ID[selection.sourceId]
      if (assignedUser) {
        return formatUserCompact(assignedUser)
      }
    }

    return selection.sourceLabel
  }

  const createInstanceAndGetTemplateId = async (): Promise<string> => {
    if (!templateGuidForInstance) {
      throw new Error(t('startInstance.templateIdentifierMissing'))
    }

    const submitterRoleName = getSubmitterRoleName(templateRoles)
    // No client-side submitter requirement: whoever submits becomes the
    // submitter, the backend fills the submitter role from the session.
    const submitterSelection = selectedAssignmentByRole[submitterRoleName] ?? (currentUser ? createSelectionForUser(currentUser) : null)

    const assignedSelectionByRole = templateRoles.reduce<Record<string, RoleAssignmentSelection | null>>((acc, role) => {
      const roleKey = getRoleKey(role.roleName)
      acc[role.roleName] = selectedAssignmentByRole[roleKey] ?? (role.roleName === submitterRoleName ? submitterSelection : null)
      return acc
    }, {})

    const unresolvedStates = templateStates.filter((state) => {
      if (state.index <= 0 || state.isTerminal === true) {
        return false
      }

      const owners = Array.isArray(state.ownerRoleNames) && state.ownerRoleNames.length > 0
        ? state.ownerRoleNames
        : (state.ownerRoleName ? [state.ownerRoleName] : [])
      return !owners.some((name) => typeof name === 'string' && name.trim().length > 0)
    })
    if (unresolvedStates.length > 0) {
      throw new Error(t('startInstance.invalidWorkflowConfiguration'))
    }

    const missingRoleNames = Array.from(
      new Set(
        requiredRoleNames.filter(
          // The submitter role is exempt: the backend assigns the initiator.
          (roleName) => roleName !== submitterRoleName && (assignedSelectionByRole[roleName]?.actorIds.length ?? 0) === 0,
        )
      )
    )

    if (missingRoleNames.length > 0) {
      const missingRoleLabels = missingRoleNames.map((roleName) => getWorkflowRoleDisplayName(roleName, templateRoles))
      throw new Error(t('startInstance.missingAssignedActors', { roles: missingRoleLabels.join(', ') }))
    }

    const assignments = Object.fromEntries(
      Object.entries(assignedSelectionByRole),
    )

    setIsSubmitting(true)

    try {
      const createdInstance = await createWorkflowInstance({ template_id: templateGuidForInstance, assignments })

      const instanceId =
        typeof createdInstance?.id === 'string'
          ? createdInstance.id
          : String(createdInstance?.id ?? '')

      if (!instanceId) {
        throw new Error(t('startInstance.instanceIdentifierMissing'))
      }

      return instanceId
    } finally {
      setIsSubmitting(false)
    }
  }

  return {
    templateRoles,
    templateStates,
    templateDetails,
    templateGuidForInstance,
    isRolesLoading,
    isDirectoryLoading,
    isSubmitting,
    selectedAssignmentByRole,
    templateDefaultAssignments,
    presets,
    isPresetsLoading,
    refreshPresets,
    applyAssignmentMap,
    setAssignmentForRole,
    clearAssignmentForRole,
    getRoleKey,
    formatUserForInput,
    formatUserCompact,
    getAssignmentSummary,
    createInstanceAndGetTemplateId,
  }
}
