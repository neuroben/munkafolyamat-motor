import { FC, useState } from 'react'
import type { SidebarDetails, SidebarTechnicalId } from '../hooks/useFormViewerPageHook'
import { useI18n } from '../i18n/useI18n'
import { getStatusTone } from '../types'
import { formatDateTime } from '../utils/formatDateTime'
import StatusBadge from './StatusBadge'

interface FormViewerSidebarProps {
  details: SidebarDetails
  /** Missing on the template preview, where no request exists yet. */
  currentStepIndex: number | null
  roleDisplayName: (roleName: string) => string
}

const PERMISSION_LABEL_KEYS = {
  write: 'formViewer.permissionWrite',
  read: 'formViewer.permissionRead',
  hidden: 'formViewer.permissionHidden',
} as const

const TechnicalIdRow: FC<{ entry: SidebarTechnicalId }> = ({ entry }) => {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const label = t(copied ? 'formViewer.copiedToClipboard' : 'formViewer.copyToClipboard')

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(entry.value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="mb-2">
      <div className="small text-muted">{entry.label}</div>
      <div className="d-flex align-items-start gap-2">
        <code className="app-code-block px-2 py-1 flex-grow-1 text-break">{entry.value}</code>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary flex-shrink-0"
          onClick={() => void handleCopy()}
          title={label}
          aria-label={`${label}: ${entry.label}`}
        >
          {copied ? '✓' : '⧉'}
        </button>
      </div>
    </div>
  )
}

const FormViewerSidebar: FC<FormViewerSidebarProps> = ({ details, currentStepIndex, roleDisplayName }) => {
  const { locale, t } = useI18n()
  const roleNames = [
    details.activeRoleName,
    ...details.assignedRoles.filter((role) => role !== details.activeRoleName),
  ].filter(Boolean)
  const activeStepIndex = details.isClosed ? null : currentStepIndex

  return (
    <>
      <section aria-labelledby="form-details-title">
        <h2 id="form-details-title" className="h5 mb-2">{t('formViewer.detailsTitle')}</h2>
        <dl className="form-viewer__details">
          <div>
            <dt>{t('formViewer.statusLabel')}</dt>
            <dd>
              {currentStepIndex === null ? (
                <span className="fw-semibold">{t('formViewer.templatePreviewMode')}</span>
              ) : (
                <StatusBadge tone={getStatusTone(details.isClosed ? 'Closed' : currentStepIndex > 0 ? 'Submitted' : 'Draft')}>
                  {details.isClosed ? t('formViewer.closedBadge') : details.stateName}
                </StatusBadge>
              )}
            </dd>
          </div>
          {details.createdByName && (
            <div>
              <dt>{t('formViewer.createdBy')}</dt>
              <dd>{details.createdByName}</dd>
            </div>
          )}
          {details.createdAt && (
            <div>
              <dt>{t('formViewer.createdAt')}</dt>
              <dd>{formatDateTime(details.createdAt, locale)}</dd>
            </div>
          )}
          {details.isClosed && details.closedAt && (
            <div>
              <dt>{t('formViewer.closedAt')}</dt>
              <dd>{formatDateTime(details.closedAt, locale)}</dd>
            </div>
          )}
          {details.version !== null && (
            <div>
              <dt>{t('formViewer.templateVersion')}</dt>
              <dd>
                v{details.version}
                {details.version === 0 && ` · ${t('formViewer.zeroVersionBadge')}`}
              </dd>
            </div>
          )}
        </dl>
      </section>

      {details.participants.length > 0 && (
        <section aria-labelledby="form-participants-title">
          <h2 id="form-participants-title" className="h5 mb-2">{t('formViewer.participantsSection')}</h2>
          <ol className="form-viewer__steps list-unstyled mb-0">
            {details.participants.map((participant) => (
              <li key={participant.index} aria-current={participant.index === activeStepIndex ? 'step' : undefined}>
                <div>
                  <span className="form-viewer__step-name">{participant.name}</span>
                  {participant.ownerRoleNames.length > 0 && (
                    <small className="text-muted"> · {participant.ownerRoleNames.map(roleDisplayName).join(', ')}</small>
                  )}
                </div>
                {currentStepIndex !== null && (
                  <small className="text-muted">
                    {participant.actorNames.length > 0 ? participant.actorNames.join(', ') : '–'}
                  </small>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {(details.technicalIds.length > 0 || details.fieldPermissions.length > 0) && (
        <details>
          <summary className="small text-muted app-details-summary">{t('formViewer.technicalData')}</summary>
          <div className="mt-2 d-flex flex-column gap-3">
            {details.technicalIds.length > 0 && (
              <details open>
                <summary className="small fw-semibold app-details-summary">{t('formViewer.identifiersSection')}</summary>
                <div className="mt-2">
                  {details.technicalIds.map((entry) => <TechnicalIdRow key={entry.key} entry={entry} />)}
                </div>
              </details>
            )}
            {details.fieldPermissions.length > 0 && (
              <details>
                <summary className="small fw-semibold app-details-summary">{t('formViewer.permissionsSection')}</summary>
                {roleNames.length > 0 && (
                  <div className="small text-muted mt-2">{roleNames.map(roleDisplayName).join(' • ')}</div>
                )}
                <dl className="form-viewer__details form-viewer__details--compact mt-1">
                  {details.fieldPermissions.map((field) => (
                    <div key={field.key}>
                      <dt>{field.label}</dt>
                      <dd className={field.permission === 'write' ? 'fw-semibold' : 'text-muted'}>
                        {t(PERMISSION_LABEL_KEYS[field.permission])}
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </div>
        </details>
      )}
    </>
  )
}

export default FormViewerSidebar
