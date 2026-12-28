import { useMemo, type FC } from 'react'
import { Link, useNavigate } from 'react-router'
import ActionDialog from '../components/ActionDialog'
import AppSelect from '../components/AppSelect'
import InfoTooltip from '../components/InfoTooltip'
import { useTemplatePermissionPageHook } from '../hooks/useTemplatePermissionPageHook'
import { useI18n } from '../i18n/useI18n'
import { paths } from '../router/paths'
import type { FieldPermission } from '../types'
import { createRuleKey, DEFAULT_FIELD_PERMISSION } from '../utils/templateRulesUtils'
import './TemplatePermissions.css'

const PERMISSIONS: { value: FieldPermission; label: string }[] = [
  { value: 'hidden', label: 'templatePermissions.permissionHidden' },
  { value: 'read', label: 'templatePermissions.permissionRead' },
  { value: 'write', label: 'templatePermissions.permissionWrite' },
]

/** More steps than this do not fit next to the field names, so the table scrolls sideways. */
const MAX_STEPS_WITHOUT_SCROLL = 5

interface PermissionSelectProps {
  /** Null when the fields of the step have different permissions. */
  value: FieldPermission | null
  name: string
  onChange: (permission: FieldPermission) => void
}

const PermissionSelect: FC<PermissionSelectProps> = ({ value, name, onChange }) => {
  const { t } = useI18n()
  const shown = value ?? 'mixed'
  const mixedLabel = t('templatePermissions.permissionMixed')
  const shownLabel = PERMISSIONS.find((permission) => permission.value === value)?.label

  return (
    <AppSelect
      size="sm"
      className={`permission-select permission-select--${shown}`}
      ariaLabel={`${name}: ${shownLabel ? t(shownLabel) : mixedLabel}`}
      value={value ?? ''}
      placeholder={mixedLabel}
      placeholderIcon={<span className="permission-icon permission-icon--mixed" aria-hidden="true" />}
      options={PERMISSIONS.map((permission) => ({
        value: permission.value,
        label: t(permission.label),
        icon: <span className={`permission-icon permission-icon--${permission.value}`} aria-hidden="true" />,
      }))}
      onChange={(next) => onChange(next as FieldPermission)}
    />
  )
}

const TemplatePermissions: FC = () => {
  const { t } = useI18n()
  const navigate = useNavigate()
  const {
    templateId,
    templateTitle,
    versionNumber,
    draftPayload,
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
  } = useTemplatePermissionPageHook()

  const roleOptions = useMemo(() => {
    const roles = draftPayload?.roles ?? []
    return roles.map(({ roleName, displayName }) => ({
      value: roleName,
      label: displayName || roleName,
      // The identifier matters only when two roles have the same name.
      description: roles.some((role) => role.roleName !== roleName && role.displayName === displayName) ? roleName : undefined,
    }))
  }, [draftPayload])

  if (isLoadFailed) {
    return (
      <div className="app-page--list app-flow">
        <h1 className="h3 mb-3">{t('templatePermissions.title')}</h1>
        <p>{t('templateBuilder.loadFailedHint')}</p>
        <button type="button" className="btn btn-outline-secondary" onClick={() => navigate(paths.templates())}>
          {t('templateBuilder.backToTemplates')}
        </button>
      </div>
    )
  }

  if (!draftPayload) {
    return (
      <div className="app-page--list app-flow d-flex align-items-center gap-2" role="status">
        <div className="spinner-border spinner-border-sm" aria-hidden="true" />
        <span>{t('templateBuilder.loadingTemplate')}</span>
      </div>
    )
  }

  // The first state is the submission; the steps are numbered as in the editor.
  const steps = draftPayload.states.map((state) => ({
    index: state.index,
    name: state.index > 0 ? `${state.index}. ${state.name}` : state.name,
  }))
  const getPermission = (stateIndex: number, fieldKey: string): FieldPermission =>
    ruleMap[createRuleKey(selectedRole, stateIndex, fieldKey)] ?? DEFAULT_FIELD_PERMISSION

  const getCommonPermission = (stateIndex: number): FieldPermission | null => {
    const first = getPermission(stateIndex, fields[0].key)
    return fields.every((field) => getPermission(stateIndex, field.key) === first) ? first : null
  }

  return (
    <div className="app-page--list app-flow template-permissions">
      <header>
        <h1 className="h3 mb-1">
          {t('templatePermissions.title')} <InfoTooltip text={t('templatePermissions.help')} />
        </h1>
        <p className="text-muted mb-0">
          {templateTitle} · {t('templateBuilder.version', { version: versionNumber })}
        </p>
      </header>

      {/* A change made during the save would be lost. */}
      <div className="template-permissions__content" inert={isSaving}>
        <div className="template-permissions__role">
          <div className="template-permissions__role-select">
            <label className="form-label" htmlFor="permission-role">{t('templatePermissions.roleLabel')}</label>
            <AppSelect id="permission-role" value={selectedRole} onChange={setSelectedRole} options={roleOptions} />
          </div>
          {!selectedRoleIsSubmitter && (
            <div className="template-permissions__jump">
              <label className="form-check mb-0">
                <input
                  className="form-check-input"
                  type="checkbox"
                  checked={selectedRoleAllowsStatusJump}
                  onChange={(event) => onSelectedRoleStatusJumpChange(event.target.checked)}
                />
                <span className="form-check-label">{t('templatePermissions.allowStatusJump')}</span>
              </label>
              <InfoTooltip text={t('templatePermissions.allowStatusJumpHelp')} />
            </div>
          )}
        </div>

        {fields.length === 0 ? (
          <p className="text-muted mb-0">{t('templatePermissions.noTopLevelFields')}</p>
        ) : (
          <div className={steps.length > MAX_STEPS_WITHOUT_SCROLL ? 'table-responsive permission-table__scroll' : undefined}>
            <table className="table app-flow-table permission-table">
              <thead>
                <tr>
                  <th scope="col">{t('templatePermissions.fieldColumn')}</th>
                  {steps.map((step) => <th key={step.index} scope="col">{step.name}</th>)}
                </tr>
              </thead>
              <tbody>
                <tr className="permission-table__all">
                  <th scope="row">{t('templatePermissions.allFields')}</th>
                  {steps.map((step) => (
                    <td key={step.index} data-step={step.name}>
                      <PermissionSelect
                        name={`${t('templatePermissions.allFields')}, ${step.name}`}
                        value={getCommonPermission(step.index)}
                        onChange={(permission) => fields.forEach((field) => onPermissionChange(step.index, field.key, permission))}
                      />
                    </td>
                  ))}
                </tr>
                {fields.map((field) => (
                  <tr key={field.key}>
                    <th scope="row">
                      <span>{field.title}</span> <code>{field.key}</code>
                    </th>
                    {steps.map((step) => (
                      <td key={step.index} data-step={step.name}>
                        <PermissionSelect
                          name={`${field.title}, ${step.name}`}
                          value={getPermission(step.index, field.key)}
                          onChange={(permission) => onPermissionChange(step.index, field.key, permission)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <section>
          <button
            type="button"
            className="template-permissions__toggle"
            aria-expanded={isSchemaOpen}
            aria-controls="permission-schema"
            onClick={() => setIsSchemaOpen(!isSchemaOpen)}
          >
            <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4.5 2.5 8 6l-3.5 3.5" />
            </svg>
            {t('templatePermissions.previewLabel')}
          </button>
          {isSchemaOpen && (
            <div id="permission-schema" className="template-permissions__schema">
              <p id="permission-schema-help" className="text-muted small mb-2">{t('templatePermissions.previewHelp')}</p>
              <textarea
                className={`form-control font-monospace ${fieldRulesEditorError ? 'is-invalid' : ''}`}
                aria-label={t('templatePermissions.previewLabel')}
                aria-describedby={fieldRulesEditorError ? 'permission-schema-error' : 'permission-schema-help'}
                rows={14}
                spellCheck={false}
                value={fieldRulesEditorText}
                onChange={(event) => setFieldRulesEditorText(event.target.value)}
              />
              {fieldRulesEditorError && (
                <div id="permission-schema-error" className="invalid-feedback" role="alert">{fieldRulesEditorError}</div>
              )}
              <div className="d-flex flex-wrap gap-2 mt-2">
                <button type="button" className="btn btn-sm btn-outline-primary" onClick={onApplyFieldRulesEditor}>
                  {t('templatePermissions.applyJson')}
                </button>
                <button type="button" className="btn btn-sm btn-outline-secondary" onClick={onResetFieldRulesEditor}>
                  {t('templatePermissions.resetJson')}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="app-action-bar">
        <Link to={templateId ? paths.templateEdit(templateId) : paths.templateNew()} className="btn btn-outline-secondary">
          {t('common.back')}
        </Link>
        <span className="app-action-bar__status" role="status">
          {hasUnsavedChanges ? t('formViewer.unsavedMessage') : ''}
        </span>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void onSavePermissions()}
          disabled={isSaving || !hasUnsavedChanges}
        >
          {isSaving ? t('common.saving') : t('templatePermissions.save')}
        </button>
      </div>

      {blocker.state === 'blocked' && (
        <ActionDialog
          role="alertdialog"
          title={t('formViewer.leaveUnsavedTitle')}
          confirmLabel={t('formViewer.discardAndLeave')}
          confirmVariant="danger"
          cancelLabel={t('formViewer.keepEditing')}
          onClose={() => blocker.reset?.()}
          onConfirm={() => blocker.proceed?.()}
        >
          <p className="mb-0">{t('templatePermissions.leaveUnsavedMessage')}</p>
        </ActionDialog>
      )}
    </div>
  )
}

export default TemplatePermissions
