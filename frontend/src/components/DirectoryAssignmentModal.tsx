import { FC, FormEvent, useDeferredValue, useMemo, useRef, useState } from 'react'
import {
  getDirectoryAssignmentTarget,
  searchDirectoryTargetsSync,
  searchDirectoryUsersSync,
  USERS_BY_ID,
} from '../api/getUsers'
import {
  DirectoryAssignmentTarget,
  DirectoryAssignmentType,
  RoleAssignmentSelection,
  User,
} from '../types'
import { useModalDialog } from '../hooks/useModalDialog'
import { useI18n } from '../i18n/useI18n'
import { getAssignmentTypeTranslationKey } from '../utils/assignmentTypeLabel'

interface DirectoryAssignmentModalProps {
  roleLabel: string
  currentSelection: RoleAssignmentSelection | null
  isDirectoryLoading: boolean
  onClose: () => void
  onApply: (selection: RoleAssignmentSelection) => void
  /** When given, the dialog also offers removing the current assignment. */
  onClear?: () => void
}

type PickerFilter = 'all' | DirectoryAssignmentType

interface PickerOption {
  key: string
  name: string
  detail: string
  selection: RoleAssignmentSelection
}

const RESULT_LIMIT = 50
const MEMBER_LIMIT = 8

const FILTERS = [
  { value: 'all', label: 'startInstance.groupScopeAll' },
  { value: 'user', label: 'startInstance.pickerUsersTab' },
  { value: 'group', label: 'startInstance.groupScopeWorkflowGroups' },
  { value: 'department', label: 'startInstance.groupScopeDepartment' },
  { value: 'project', label: 'startInstance.groupScopeProject' },
] as const

const getSelectionKey = (selection: RoleAssignmentSelection): string => `${selection.type}:${selection.sourceId}`

const DirectoryAssignmentModal: FC<DirectoryAssignmentModalProps> = ({
  roleLabel,
  currentSelection,
  isDirectoryLoading,
  onClose,
  onApply,
  onClear,
}) => {
  const { t } = useI18n()
  const [query, setQuery] = useState<string>('')
  const [filter, setFilter] = useState<PickerFilter>('all')
  const [pendingSelection, setPendingSelection] = useState<RoleAssignmentSelection | null>(currentSelection)
  const searchRef = useRef<HTMLInputElement>(null)
  const { dialogRef, onKeyDown } = useModalDialog(onClose, searchRef)
  const deferredQuery = useDeferredValue(query)
  const pendingKey = pendingSelection ? getSelectionKey(pendingSelection) : null
  const currentKey = currentSelection ? getSelectionKey(currentSelection) : null

  const { options, isTruncated } = useMemo(() => {
    const fromUser = (user: User): PickerOption => ({
      key: `user:${user.id}`,
      name: user.name,
      detail: [user.title, user.email].filter(Boolean).join(' · '),
      selection: { type: 'user', sourceId: user.id, sourceLabel: user.name, actorIds: [user.id] },
    })
    const fromTarget = (target: DirectoryAssignmentTarget): PickerOption => ({
      key: `${target.type}:${target.id}`,
      name: target.name,
      detail: [
        t(getAssignmentTypeTranslationKey(target.type)),
        t('startInstance.memberCount', { count: target.memberCount }),
        target.description === target.name ? '' : target.description,
      ].filter(Boolean).join(' · '),
      selection: {
        type: target.type,
        sourceId: target.id,
        sourceLabel: target.name,
        sourceKind: target.type,
        actorIds: target.memberIds,
      },
    })
    const fromSelection = (selection: RoleAssignmentSelection): PickerOption | null => {
      if (selection.type === 'user') {
        const user = USERS_BY_ID[selection.sourceId]
        return user ? fromUser(user) : null
      }
      const target = getDirectoryAssignmentTarget(selection.type, selection.sourceId)
      return target ? fromTarget(target) : null
    }

    // One more than shown tells whether anything was left out.
    const users = filter === 'all' || filter === 'user'
      ? searchDirectoryUsersSync(deferredQuery, RESULT_LIMIT + 1)
      : []
    const targets = filter === 'user'
      ? []
      : searchDirectoryTargetsSync(deferredQuery, filter, RESULT_LIMIT + 1)
    const found = [
      ...users.slice(0, RESULT_LIMIT).map(fromUser),
      ...targets.slice(0, RESULT_LIMIT).map(fromTarget),
    ]

    // The current assignee leads the unfiltered list, so opening shows it at once.
    const current = currentSelection && !deferredQuery.trim() && (filter === 'all' || filter === currentSelection.type)
      ? fromSelection(currentSelection)
      : null

    return {
      options: current ? [current, ...found.filter((option) => option.key !== current.key)] : found,
      isTruncated: users.length > RESULT_LIMIT || targets.length > RESULT_LIMIT,
    }
  }, [currentSelection, deferredQuery, filter, t])

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault()
    if (pendingSelection && pendingKey !== currentKey) {
      onApply(pendingSelection)
      onClose()
    }
  }

  const renderMembers = (selection: RoleAssignmentSelection) => {
    const names = selection.actorIds.map((actorId) => USERS_BY_ID[actorId]?.name).filter(Boolean)
    const hiddenCount = names.length - MEMBER_LIMIT

    return names.length > 0 && (
      <small className="d-block text-muted">
        {names.slice(0, MEMBER_LIMIT).join(', ')}
        {hiddenCount > 0 && ` – ${t('startInstance.moreRecipients', { count: hiddenCount })}`}
      </small>
    )
  }

  return (
    <>
      <div
        ref={dialogRef}
        className="modal d-block app-directory-modal-shell"
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="directory-picker-title"
        onKeyDown={onKeyDown}
      >
        <div className="modal-dialog modal-dialog-scrollable app-dialog">
          <form className="modal-content app-flow app-dialog__content" onSubmit={handleSubmit}>
            <div className="modal-header">
              <h2 id="directory-picker-title" className="modal-title h5">
                {t('startInstance.directoryPickerTitle', { role: roleLabel })}
              </h2>
              <button type="button" className="btn-close" aria-label={t('common.close')} onClick={onClose} />
            </div>

            <div className="modal-body app-picker__body">
              <input
                ref={searchRef}
                type="search"
                className="form-control"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label={t('startInstance.searchDirectoryLabel')}
                placeholder={t('startInstance.searchDirectoryPlaceholder')}
              />

              <div className="app-picker__filters" role="group" aria-label={t('startInstance.filterLabel')}>
                {FILTERS.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    className="btn btn-link btn-sm"
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>

              <div className="app-picker__results">
                {options.length === 0 ? (
                  <p className="text-muted mb-0 py-3" role="status">
                    {t(isDirectoryLoading ? 'startInstance.loadingDirectory' : 'startInstance.noUsersFound')}
                  </p>
                ) : options.map((option) => {
                  const isSelected = option.key === pendingKey

                  return (
                    <label key={option.key} className="app-picker__option">
                      <input
                        type="radio"
                        name="directory-assignment"
                        className="form-check-input"
                        checked={isSelected}
                        onChange={() => setPendingSelection(option.selection)}
                      />
                      <span>
                        <span className="fw-semibold">{option.name}</span>
                        <small className="d-block text-muted">{option.detail}</small>
                        {isSelected && option.selection.type !== 'user' && renderMembers(option.selection)}
                      </span>
                    </label>
                  )
                })}
                {isTruncated && (
                  <p className="small text-muted mb-0 py-2">{t('startInstance.moreResults')}</p>
                )}
              </div>
            </div>

            <div className="modal-footer">
              {pendingSelection && !options.some((option) => option.key === pendingKey) && (
                <small className="w-100 text-muted">
                  {t('startInstance.currentAssignment', { name: pendingSelection.sourceLabel })}
                </small>
              )}
              {onClear && currentSelection && (
                <button
                  type="button"
                  className="btn btn-link app-flow__danger me-auto"
                  onClick={() => {
                    onClear()
                    onClose()
                  }}
                >
                  {t('startInstance.removeAssignment')}
                </button>
              )}
              <button type="button" className="btn btn-outline-secondary" onClick={onClose}>
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!pendingSelection || pendingKey === currentKey}
              >
                {t('startInstance.assign')}
              </button>
            </div>
          </form>
        </div>
      </div>
      <div className="modal-backdrop fade show" />
    </>
  )
}

export default DirectoryAssignmentModal
