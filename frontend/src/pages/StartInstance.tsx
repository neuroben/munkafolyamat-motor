import { FC, FormEvent, useContext, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { paths } from '../router/paths'
import ConfirmDialog from '../components/ConfirmDialog'
import DirectoryAssignmentModal from '../components/DirectoryAssignmentModal'
import InfoTooltip from '../components/InfoTooltip'
import { USERS_BY_ID } from '../api/getUsers'
import {
  createAssignmentPreset,
  deleteAssignmentPreset,
  updateAssignmentPreset,
} from '../api/assignmentPresets'
import { UserContext } from '../context/UserContext'
import { useToast } from '../context/ToastContext'
import { useStartInstancePageHook } from '../hooks/useStartInstancePageHook'
import { useI18n } from '../i18n/useI18n'
import { AssignmentPreset, RoleAssignmentSelection } from '../types'
import { getAssignmentTypeTranslationKey } from '../utils/assignmentTypeLabel'
import { ApiError } from '../utils/apiError'
import { getSubmitterRoleName } from '../utils/templateWorkflowUtils'
import { describeWorkflowProblems } from '../utils/workflowProblems'

interface SavedAssignment {
  key: string
  name: string
  assignments: Record<string, RoleAssignmentSelection>
  /** Missing for the default assignment stored in the template itself. */
  preset?: AssignmentPreset
}

const StartInstance: FC = () => {
  const context = useContext(UserContext)
  const { templateId } = useParams<{ templateId?: string }>()
  const navigate = useNavigate()
  const { addToast } = useToast()
  const { t } = useI18n()
  const currentUser = context?.currentUser ?? null
  const {
    templateRoles,
    templateDetails,
    templateGuidForInstance,
    isRolesLoading,
    isDirectoryLoading,
    isSubmitting,
    selectedAssignmentByRole,
    templateDefaultAssignments,
    presets,
    refreshPresets,
    applyAssignmentMap,
    setAssignmentForRole,
    clearAssignmentForRole,
    formatUserForInput,
    formatUserCompact,
    getAssignmentSummary,
    createInstanceAndGetTemplateId,
  } = useStartInstancePageHook({ templateId, currentUser })
  const submitterRoleName = useMemo(() => getSubmitterRoleName(templateRoles), [templateRoles])
  const [activeRoleName, setActiveRoleName] = useState<string | null>(null)
  const activeRole = templateRoles.find((role) => role.roleName === activeRoleName)
  const [openPanel, setOpenPanel] = useState<'load' | 'save' | null>(null)
  const [presetToDelete, setPresetToDelete] = useState<AssignmentPreset | null>(null)
  const [presetName, setPresetName] = useState<string>('')
  const [presetIsPublic, setPresetIsPublic] = useState<boolean>(false)
  const [isSavingPreset, setIsSavingPreset] = useState<boolean>(false)

  const savedAssignments = useMemo<SavedAssignment[]>(() => {
    const ownPresets = presets.filter((preset) => preset.ownerUserId === currentUser?.id)
    const foreignPresets = presets.filter((preset) => preset.ownerUserId !== currentUser?.id)
    const items: SavedAssignment[] = [...ownPresets, ...foreignPresets].map((preset) => ({
      key: `preset:${preset.id}`,
      name: preset.name,
      assignments: preset.assignments,
      preset,
    }))
    if (Object.keys(templateDefaultAssignments).length > 0) {
      items.unshift({
        key: 'author',
        name: t('startInstance.presetAuthorDefault'),
        assignments: templateDefaultAssignments,
      })
    }
    return items
  }, [currentUser?.id, presets, t, templateDefaultAssignments])

  const assignmentsToSave = useMemo(
    () => Object.fromEntries(
      Object.entries(selectedAssignmentByRole).filter(
        (entry): entry is [string, RoleAssignmentSelection] =>
          entry[1] !== null && entry[0] !== submitterRoleName && entry[1].actorIds.length > 0,
      ),
    ),
    [selectedAssignmentByRole, submitterRoleName],
  )
  const canSavePreset = Object.keys(assignmentsToSave).length > 0

  const togglePanel = (panel: 'load' | 'save'): void => {
    setOpenPanel((current) => (current === panel ? null : panel))
  }

  const handleApplySaved = ({ name, assignments }: SavedAssignment): void => {
    const skipped = applyAssignmentMap(assignments)
    setOpenPanel(null)
    if (skipped.length > 0) {
      addToast('error', t('startInstance.presetStaleSkipped', { roles: skipped.join(', ') }))
    } else {
      addToast('success', t('startInstance.presetApplied', { name }))
    }
  }

  const handleSavePreset = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (!templateGuidForInstance) {
      return
    }
    const name = presetName.trim()
    if (!name) {
      addToast('error', t('startInstance.presetNameRequired'))
      return
    }
    setIsSavingPreset(true)
    try {
      await createAssignmentPreset({
        templateId: templateGuidForInstance,
        name,
        isPublic: presetIsPublic,
        assignments: assignmentsToSave,
      })
      setPresetName('')
      setPresetIsPublic(false)
      await refreshPresets()
      setOpenPanel(null)
      addToast('success', t('startInstance.presetSaved'))
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    } finally {
      setIsSavingPreset(false)
    }
  }

  const handleDeletePreset = async (preset: AssignmentPreset): Promise<void> => {
    try {
      await deleteAssignmentPreset(preset.id)
      await refreshPresets()
      addToast('success', t('startInstance.presetDeleted'))
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    }
  }

  const handleTogglePresetVisibility = async (preset: AssignmentPreset): Promise<void> => {
    try {
      await updateAssignmentPreset(preset.id, { isPublic: !preset.isPublic })
      await refreshPresets()
      addToast('success', t('startInstance.presetVisibilityUpdated'))
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : String(error))
    }
  }

  if (!context) {
    return <div className="alert alert-danger">{t('errors.contextNotAvailable')}</div>
  }

  const handleNext = async (): Promise<void> => {
    try {
      const resolvedInstanceId = await createInstanceAndGetTemplateId()
      addToast('success', t('startInstance.createdSuccess'))
      navigate(paths.instanceView(resolvedInstanceId))
    } catch (error) {
      const problemText = error instanceof ApiError ? describeWorkflowProblems(error.details?.problems, t) : ''
      addToast('error', problemText || (error instanceof Error ? error.message : String(error)))
    }
  }

  const describeSelection = (selection: RoleAssignmentSelection | null): { name: string; detail: string } | null => {
    if (!selection) {
      return null
    }

    const user = selection.type === 'user' ? USERS_BY_ID[selection.sourceId] : undefined
    return {
      name: getAssignmentSummary(selection),
      detail: selection.type === 'user'
        ? (user ? formatUserForInput(user) : '')
        : `${t(getAssignmentTypeTranslationKey(selection.type))} · ${t('startInstance.memberCount', { count: selection.actorIds.length })}`,
    }
  }

  const renderSavedAssignment = (item: SavedAssignment) => {
    const { preset } = item
    const isOwn = preset !== undefined && preset.ownerUserId === currentUser?.id
    // Others' assignments are listed only when shared, so their owner says enough.
    const ownNote = preset?.isPublic ? t('startInstance.presetPublicSuffix') : ''
    const note = preset && !isOwn ? USERS_BY_ID[preset.ownerUserId]?.name : ownNote

    return (
      <li key={item.key} className="app-start-instance__saved-item">
        <div>
          <span className="fw-semibold">{item.name}</span>{' '}
          {note && <small className="text-muted ms-2">{note}</small>}
        </div>
        <div className="d-flex flex-wrap align-items-center column-gap-3">
          {isOwn && (
            <>
              <button type="button" className="btn btn-link btn-sm" onClick={() => void handleTogglePresetVisibility(preset)}>
                {t(preset.isPublic ? 'startInstance.presetMakePrivate' : 'startInstance.presetMakePublic')}
              </button>
              <button type="button" className="btn btn-link btn-sm app-flow__danger" onClick={() => setPresetToDelete(preset)}>
                {t('startInstance.presetDelete')}
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-link btn-sm"
            aria-label={`${t('startInstance.presetApply')}: ${item.name}`}
            onClick={() => handleApplySaved(item)}
          >
            {t('startInstance.presetApply')}
          </button>
        </div>
      </li>
    )
  }

  return (
    <div className="app-page--flow app-flow">
      <header className="mb-4">
        <h1 className="h3 mb-1">{templateDetails.title || t('startInstance.title')}</h1>
        {templateDetails.description && <p className="text-muted mb-0">{templateDetails.description}</p>}
      </header>

      <section aria-labelledby="start-instance-actors">
        <div className="d-flex flex-wrap align-items-center justify-content-between column-gap-4 row-gap-2 mb-2">
          <h2 id="start-instance-actors" className="h5 d-flex align-items-center gap-2 mb-0">
            {t('startInstance.actorsTitle')}
            <InfoTooltip text={t('startInstance.assignmentHelper')} />
          </h2>
          <div className="app-start-instance__actions d-flex flex-wrap column-gap-4 row-gap-1">
            {savedAssignments.length > 0 && (
              <button
                type="button"
                className="btn btn-link btn-sm"
                aria-expanded={openPanel === 'load'}
                onClick={() => togglePanel('load')}
              >
                {t('startInstance.presetCardTitle')}
              </button>
            )}
            {canSavePreset && (
              <button
                type="button"
                className="btn btn-link btn-sm"
                aria-expanded={openPanel === 'save'}
                onClick={() => togglePanel('save')}
              >
                {t('startInstance.presetSave')}
              </button>
            )}
          </div>
        </div>

        {openPanel === 'load' && savedAssignments.length > 0 && (
          <ul className="app-start-instance__panel list-unstyled" aria-label={t('startInstance.presetCardTitle')}>
            {savedAssignments.map(renderSavedAssignment)}
          </ul>
        )}

        {openPanel === 'save' && canSavePreset && (
          <form
            className="app-start-instance__panel app-start-instance__save"
            onSubmit={(event) => void handleSavePreset(event)}
          >
            <div className="app-start-instance__save-name">
              <label className="form-label" htmlFor="preset-name">
                {t('startInstance.presetNameLabel')}
              </label>
              <input
                id="preset-name"
                type="text"
                className="form-control"
                value={presetName}
                onChange={(event) => setPresetName(event.target.value)}
                disabled={isSavingPreset}
                autoFocus
              />
            </div>
            <div className="form-check mb-0">
              <input
                id="preset-public"
                type="checkbox"
                className="form-check-input"
                checked={presetIsPublic}
                onChange={(event) => setPresetIsPublic(event.target.checked)}
                disabled={isSavingPreset}
              />
              <label className="form-check-label" htmlFor="preset-public">
                {t('startInstance.presetPublicLabel')}
              </label>
            </div>
            <button type="submit" className="btn btn-outline-primary" disabled={isSavingPreset}>
              {t('common.save')}
            </button>
          </form>
        )}

        {isRolesLoading ? (
          <div className="text-muted">{t('startInstance.loadingRoles')}</div>
        ) : templateRoles.length === 0 ? (
          <div className="text-muted">{t('startInstance.noRolesFound')}</div>
        ) : (
          <table className="table align-middle app-flow-table app-start-instance__table">
            <thead>
              <tr>
                <th>{t('startInstance.templateRoleColumn')}</th>
                <th>{t('startInstance.assignedColumn')}</th>
                <th><span className="visually-hidden">{t('common.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {templateRoles.map((role) => {
                const isSubmitterRole = role.roleName === submitterRoleName
                const selection = selectedAssignmentByRole[role.roleName] ?? null
                const assigned = isSubmitterRole && currentUser
                  ? { name: formatUserCompact(currentUser), detail: formatUserForInput(currentUser) }
                  : describeSelection(selection)

                return (
                  <tr key={role.roleName}>
                    <td className="fw-semibold">{role.displayName}</td>
                    <td>
                      {assigned ? (
                        <>
                          {assigned.name}
                          {assigned.detail && <small className="d-block text-muted">{assigned.detail}</small>}
                        </>
                      ) : (
                        <span className="text-muted">{t('startInstance.assignmentTypeNone')}</span>
                      )}
                    </td>
                    <td className="text-end">
                      {isSubmitterRole ? (
                        <small className="text-muted">{t('startInstance.submitterAutoAssignment')}</small>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-link btn-sm"
                          aria-label={`${t(selection ? 'startInstance.changeAssignment' : 'startInstance.assign')}: ${role.displayName}`}
                          onClick={() => setActiveRoleName(role.roleName)}
                        >
                          {t(selection ? 'startInstance.changeAssignment' : 'startInstance.assign')}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      <div className="d-flex flex-wrap justify-content-end gap-2 mt-4">
        <button
          type="button"
          className="btn btn-outline-secondary"
          onClick={() => navigate(paths.templates())}
          disabled={isSubmitting}
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            void handleNext()
          }}
          disabled={isRolesLoading || isDirectoryLoading || isSubmitting}
        >
          {isSubmitting ? t('startInstance.submitting') : t('startInstance.start')}
        </button>
      </div>

      {activeRole && (
        <DirectoryAssignmentModal
          roleLabel={activeRole.displayName}
          currentSelection={selectedAssignmentByRole[activeRole.roleName] ?? null}
          isDirectoryLoading={isDirectoryLoading}
          onClose={() => setActiveRoleName(null)}
          onApply={(selection) => setAssignmentForRole(activeRole.roleName, selection)}
          onClear={() => clearAssignmentForRole(activeRole.roleName)}
        />
      )}

      {presetToDelete && (
        <ConfirmDialog
          title={t('startInstance.presetDeleteTitle')}
          confirmLabel={t('startInstance.presetDelete')}
          onConfirm={() => void handleDeletePreset(presetToDelete)}
          onClose={() => setPresetToDelete(null)}
        >
          <p className="mb-0">{t('startInstance.presetDeleteConfirm', { name: presetToDelete.name })}</p>
          {presetToDelete.isPublic && (
            <p className="text-muted mt-2 mb-0">{t('startInstance.presetDeleteShared')}</p>
          )}
        </ConfirmDialog>
      )}
    </div>
  )
}

export default StartInstance
