import { FC, useState } from 'react'
import { USERS_BY_ID } from '../api/getUsers'
import { useI18n } from '../i18n/useI18n'
import type { RoleAssignmentSelection, TemplateRoleSlot } from '../types'
import ConfirmDialog from './ConfirmDialog'
import DirectoryAssignmentModal from './DirectoryAssignmentModal'
import InfoTooltip from './InfoTooltip'

interface TemplateRolesSectionProps {
  roleSlots: TemplateRoleSlot[]
  defaultAssignments: Record<string, RoleAssignmentSelection>
  onAdd: () => void
  onLabelChange: (index: number, label: string) => void
  /** Runs when the name is finished: a new role gets its identifier here. */
  onLabelCommit: (index: number) => void
  onRemove: (index: number) => void
  onAssign: (roleName: string, selection: RoleAssignmentSelection | null) => void
}

/** The roles of the workflow with their default assignees. One row is edited at a time. */
const TemplateRolesSection: FC<TemplateRolesSectionProps> = ({
  roleSlots,
  defaultAssignments,
  onAdd,
  onLabelChange,
  onLabelCommit,
  onRemove,
  onAssign,
}) => {
  const { t } = useI18n()
  const [editedIndex, setEditedIndex] = useState<number | null>(null)
  const [indexToDelete, setIndexToDelete] = useState<number | null>(null)
  const [assignedRoleName, setAssignedRoleName] = useState<string | null>(null)
  const assignedRole = roleSlots.find((slot) => slot.name === assignedRoleName)

  const describe = (selection: RoleAssignmentSelection): string =>
    selection.type === 'user'
      ? USERS_BY_ID[selection.sourceId]?.name ?? selection.sourceLabel
      : `${selection.sourceLabel} (${t('startInstance.memberCount', { count: String(selection.actorIds.length) })})`

  const remove = (index: number): void => {
    setEditedIndex(null)
    onRemove(index)
  }

  return (
    <section aria-labelledby="template-roles-title">
      <div className="template-builder__section-head">
        <h2 id="template-roles-title" className="h5 mb-0">{t('templateBuilder.roleSlotsTitle')}</h2>
        <button
          type="button"
          className="btn btn-link btn-sm"
          onClick={() => {
            onAdd()
            setEditedIndex(roleSlots.length)
          }}
        >
          {t('templateBuilder.addRole')}
        </button>
      </div>

      {roleSlots.length <= 1 ? (
        <p className="template-builder__empty">{t('templateBuilder.noRoles')}</p>
      ) : (
        <table className="table align-middle app-flow-table template-builder__table">
          <thead>
            <tr>
              <th>{t('templateBuilder.roleName')}</th>
              <th>
                {t('templateBuilder.defaultAssignment')}{' '}
                <InfoTooltip text={t('templateBuilder.defaultAssignmentHelp')} />
              </th>
              <th><span className="visually-hidden">{t('common.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {roleSlots.map((slot, index) => {
              // The submitter is always the starting user: nothing to configure.
              if (index === 0) return null

              const label = slot.label.trim() || t('templateBuilder.unnamedRole')
              const selection = defaultAssignments[slot.name] ?? null
              const isEdited = editedIndex === index

              return (
                <tr key={index} className={isEdited ? 'is-edited' : undefined}>
                  <td className="fw-semibold">
                    {isEdited ? (
                      <>
                        <input
                          type="text"
                          className="form-control"
                          aria-label={t('templateBuilder.roleName')}
                          placeholder={t('templateBuilder.roleNamePlaceholder')}
                          value={slot.label}
                          autoFocus
                          onChange={(event) => onLabelChange(index, event.target.value)}
                          onBlur={() => onLabelCommit(index)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              onLabelCommit(index)
                              setEditedIndex(null)
                            }
                          }}
                        />
                        {slot.name && (
                          <small className="template-builder__note">
                            {t('templateBuilder.roleId')}: <code>{slot.name}</code>
                          </small>
                        )}
                      </>
                    ) : (
                      <span className={slot.label.trim() ? undefined : 'text-muted fw-normal'}>{label}</span>
                    )}
                  </td>
                  <td>
                    <span className={selection ? undefined : 'text-muted'}>
                      {selection ? describe(selection) : t('startInstance.assignmentTypeNone')}
                    </span>
                    {isEdited && (
                      <div>
                        <button
                          type="button"
                          className="btn btn-link btn-sm"
                          disabled={!slot.name && !slot.label.trim()}
                          aria-label={`${t(selection ? 'startInstance.changeAssignment' : 'startInstance.assign')}: ${label}`}
                          onClick={() => setAssignedRoleName(slot.name)}
                        >
                          {t(selection ? 'startInstance.changeAssignment' : 'startInstance.assign')}
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="text-end">
                    <button
                      type="button"
                      className="btn btn-link btn-sm"
                      aria-label={`${t(isEdited ? 'formBuilder.done' : 'templateBuilder.editRow')}: ${label}`}
                      onClick={() => setEditedIndex(isEdited ? null : index)}
                    >
                      {t(isEdited ? 'formBuilder.done' : 'templateBuilder.editRow')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-link btn-sm app-flow__danger"
                      aria-label={`${t('templateBuilder.deleteRoleTitle')}: ${label}`}
                      onClick={() => (slot.name ? setIndexToDelete(index) : remove(index))}
                    >
                      {t('formBuilder.delete')}
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      {assignedRole && (
        <DirectoryAssignmentModal
          roleLabel={assignedRole.label || assignedRole.name}
          currentSelection={defaultAssignments[assignedRole.name] ?? null}
          isDirectoryLoading={false}
          onClose={() => setAssignedRoleName(null)}
          onApply={(selection) => onAssign(assignedRole.name, selection)}
          onClear={() => onAssign(assignedRole.name, null)}
        />
      )}

      {indexToDelete !== null && roleSlots[indexToDelete] && (
        <ConfirmDialog
          title={t('templateBuilder.deleteRoleTitle')}
          confirmLabel={t('formBuilder.delete')}
          onConfirm={() => remove(indexToDelete)}
          onClose={() => setIndexToDelete(null)}
        >
          <p className="mb-0">{t('templateBuilder.deleteRoleConfirm', { name: roleSlots[indexToDelete].label })}</p>
          <p className="text-muted mt-2 mb-0">{t('templateBuilder.deleteRoleConsequence')}</p>
        </ConfirmDialog>
      )}
    </section>
  )
}

export default TemplateRolesSection
