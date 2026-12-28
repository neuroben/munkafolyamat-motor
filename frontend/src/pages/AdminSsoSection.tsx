import { Fragment, useCallback, useEffect, useState, type FC, type ReactNode } from 'react'
import { generateSpKeyPair, getSsoConfig, previewIdpMetadata, updateSsoConfig } from '../api/adminSecurity'
import { refreshAuthConfig } from '../api/authConfig'
import { useToast } from '../context/ToastContext'
import { useI18n } from '../i18n/useI18n'
import StatusBadge from '../components/StatusBadge'
import type { CertificateSummary, IdpEntitySummary, SsoConfigUpdate, SsoConfigView, StatusTone } from '../types'

interface SsoDraft {
  enabled: boolean
  publicBaseUrl: string
  spEntityIdOverride: string
  idpMetadataUrl: string
  idpEntityId: string
  idpMetadataXml: string
  refreshIdpMetadata: boolean
  jitProvisioning: boolean
  validateInResponseTo: boolean
  loginButtonLabel: string
}

// What the university IdP has to release (see the backend attribute map).
const REQUIRED_ATTRIBUTES: Array<{ name: string; oid: string; required: boolean }> = [
  { name: 'eduPersonPrincipalName', oid: 'urn:oid:1.3.6.1.4.1.5923.1.1.1.6', required: true },
  { name: 'mail', oid: 'urn:oid:0.9.2342.19200300.100.1.3', required: true },
  { name: 'givenName', oid: 'urn:oid:2.5.4.42', required: false },
  { name: 'sn', oid: 'urn:oid:2.5.4.4', required: false },
  { name: 'displayName', oid: 'urn:oid:2.16.840.1.113730.3.1.241', required: false },
  { name: 'ou', oid: 'urn:oid:2.5.4.11', required: false },
]

const toDraft = (view: SsoConfigView): SsoDraft => ({
  enabled: view.enabled,
  publicBaseUrl: view.publicBaseUrl,
  spEntityIdOverride: view.spEntityIdOverride,
  idpMetadataUrl: view.idpMetadataUrl,
  idpEntityId: view.idpEntityId,
  idpMetadataXml: '',
  refreshIdpMetadata: false,
  jitProvisioning: view.jitProvisioning,
  validateInResponseTo: view.validateInResponseTo,
  loginButtonLabel: view.loginButtonLabel,
})

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const AdminSsoSection: FC = () => {
  const { addToast } = useToast()
  const { locale, t } = useI18n()
  const [view, setView] = useState<SsoConfigView | null>(null)
  const [draft, setDraft] = useState<SsoDraft | null>(null)
  const [entities, setEntities] = useState<IdpEntitySummary[]>([])
  const [showXml, setShowXml] = useState(false)
  const [busy, setBusy] = useState<'' | 'load' | 'save' | 'keys' | 'preview'>('load')

  const applyView = useCallback((next: SsoConfigView) => {
    setView(next)
    setDraft(toDraft(next))
  }, [])

  useEffect(() => {
    getSsoConfig()
      .then(applyView)
      .catch((error: unknown) => addToast('error', errorMessage(error)))
      .finally(() => setBusy(''))
  }, [addToast, applyView])

  if (!view || !draft) {
    return <div className="text-muted">{busy === 'load' ? t('common.loading') : t('admin.ssoLoadFailed')}</div>
  }

  const update = (patch: Partial<SsoDraft>): void => setDraft((previous) => (previous ? { ...previous, ...patch } : previous))

  const formatDate = (value: string): string => (value ? new Date(value).toLocaleString(locale) : '—')

  const copy = (value: string): void => {
    void navigator.clipboard.writeText(value)
      .then(() => addToast('success', t('admin.ssoCopied')))
      .catch(() => addToast('error', value))
  }

  const handleGenerateKeyPair = async (): Promise<void> => {
    if (view.spPrivateKeyPresent && !window.confirm(t('admin.ssoRegenerateConfirm'))) {
      return
    }

    setBusy('keys')
    try {
      // The certificate is issued for the host of the saved public address.
      if (draft.publicBaseUrl !== view.publicBaseUrl) {
        await updateSsoConfig({ publicBaseUrl: draft.publicBaseUrl })
      }
      applyView(await generateSpKeyPair())
      addToast('success', t('admin.ssoKeyPairGenerated'))
    } catch (error) {
      addToast('error', errorMessage(error))
    } finally {
      setBusy('')
    }
  }

  const handlePreview = async (): Promise<void> => {
    setBusy('preview')
    try {
      const found = await previewIdpMetadata(
        showXml && draft.idpMetadataXml.trim() ? { xml: draft.idpMetadataXml } : { url: draft.idpMetadataUrl },
      )
      setEntities(found)
      if (found.length === 1) {
        update({ idpEntityId: found[0]?.entityId ?? '' })
      }
    } catch (error) {
      addToast('error', errorMessage(error))
    } finally {
      setBusy('')
    }
  }

  const handleSave = async (): Promise<void> => {
    const changes: SsoConfigUpdate = {
      enabled: draft.enabled,
      publicBaseUrl: draft.publicBaseUrl,
      spEntityId: draft.spEntityIdOverride,
      idpMetadataUrl: draft.idpMetadataUrl,
      idpEntityId: draft.idpEntityId,
      refreshIdpMetadata: draft.refreshIdpMetadata,
      jitProvisioning: draft.jitProvisioning,
      validateInResponseTo: draft.validateInResponseTo,
      loginButtonLabel: draft.loginButtonLabel,
      ...(showXml && draft.idpMetadataXml.trim() ? { idpMetadataXml: draft.idpMetadataXml } : {}),
    }

    setBusy('save')
    try {
      applyView(await updateSsoConfig(changes))
      setEntities([])
      setShowXml(false)
      void refreshAuthConfig().catch(() => undefined)
      addToast('success', t('admin.ssoSaved'))
    } catch (error) {
      addToast('error', errorMessage(error))
    } finally {
      setBusy('')
    }
  }

  const statusBadge: { tone: StatusTone; label: string } = view.ready
    ? { tone: 'success', label: t('admin.ssoStatusReady') }
    : view.enabled
      ? { tone: 'danger', label: t('admin.ssoStatusIncomplete') }
      : { tone: 'neutral', label: t('admin.ssoStatusDisabled') }

  const valueRow = (label: string, value: string, copyable = false): ReactNode => (
    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 py-1 border-bottom">
      <span className="text-muted">{label}</span>
      <span className="d-flex align-items-center gap-2 text-break text-end fw-semibold">
        <code className="text-break">{value || '—'}</code>
        {copyable && value && (
          <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => copy(value)}>
            {t('admin.ssoCopy')}
          </button>
        )}
      </span>
    </div>
  )

  const certificateRow = (label: string, info: CertificateSummary | null): ReactNode => (
    <div className="d-flex flex-wrap justify-content-between gap-2 py-1 border-bottom">
      <span className="text-muted">{label}</span>
      <span className="text-end">
        {info ? (
          <Fragment>
            <span className={info.expired ? 'app-tone-text app-tone--danger fw-semibold' : 'fw-semibold'}>
              {info.expired ? t('admin.ssoCertExpired') : t('admin.ssoCertValidTo', { date: formatDate(info.validTo) })}
            </span>
            <small className="text-muted d-block text-break" style={{ maxWidth: '26rem' }}>
              {t('admin.ssoFingerprint')}: {info.fingerprintSha256}
            </small>
          </Fragment>
        ) : (
          <StatusBadge tone="neutral">{t('admin.ssoMissing')}</StatusBadge>
        )}
      </span>
    </div>
  )

  const toggle = (id: string, field: 'enabled' | 'jitProvisioning' | 'validateInResponseTo', label: string, help: string): ReactNode => (
    <div className="mb-3">
      <div className="form-check form-switch">
        <input
          id={id}
          className="form-check-input"
          type="checkbox"
          role="switch"
          checked={draft[field]}
          onChange={(event) => update({ [field]: event.target.checked })}
        />
        <label className="form-check-label" htmlFor={id}>{label}</label>
      </div>
      <div className="form-text">{help}</div>
    </div>
  )

  const selectedEntityKnown = entities.some((entity) => entity.entityId === draft.idpEntityId)

  return (
    <Fragment>
      <section className="admin-workspace__section-card">
        <div className="admin-workspace__section-head">
          <div>
            <h6 className="mb-1">
              {t('admin.ssoTitle')} <StatusBadge tone={statusBadge.tone}>{statusBadge.label}</StatusBadge>
            </h6>
            <p className="text-muted mb-0">{t('admin.ssoIntro')}</p>
            <p className="text-muted small mb-0 mt-2">
              {view.source === 'environment'
                ? t('admin.ssoSourceEnvironment')
                : t('admin.ssoSourceDatabase', { date: formatDate(view.updatedAt) })}
            </p>
          </div>
        </div>
      </section>

      <section className="admin-workspace__section-card">
        <h6 className="mb-3">{t('admin.ssoStepSp')}</h6>
        <label className="form-label" htmlFor="sso-public-base-url">{t('admin.ssoPublicBaseUrl')}</label>
        <div className="input-group mb-1">
          <input
            id="sso-public-base-url"
            className="form-control"
            value={draft.publicBaseUrl}
            placeholder="https://urlap.example.hu"
            onChange={(event) => update({ publicBaseUrl: event.target.value })}
          />
          <button
            type="button"
            className="btn btn-outline-secondary"
            onClick={() => update({ publicBaseUrl: window.location.origin })}
          >
            {t('admin.ssoUseCurrentOrigin')}
          </button>
        </div>
        <div className="form-text mb-3">{t('admin.ssoPublicBaseUrlHelp')}</div>

        <label className="form-label" htmlFor="sso-entity-id">{t('admin.ssoSpEntityIdOverride')}</label>
        <input
          id="sso-entity-id"
          className="form-control mb-1"
          value={draft.spEntityIdOverride}
          placeholder={view.spMetadataUrl}
          onChange={(event) => update({ spEntityIdOverride: event.target.value })}
        />
        <div className="form-text mb-3">{t('admin.ssoSpEntityIdOverrideHelp')}</div>

        {certificateRow(t('admin.ssoKeyPair'), view.spPrivateKeyPresent ? view.spCertificateInfo : null)}
        {!view.spPrivateKeyPresent && <p className="text-muted small mt-2 mb-0">{t('admin.ssoKeyPairMissing')}</p>}
        <button
          type="button"
          className={`btn ${view.spPrivateKeyPresent ? 'btn-outline-danger' : 'btn-primary'} mt-3`}
          disabled={busy !== ''}
          onClick={() => {
            void handleGenerateKeyPair()
          }}
        >
          {busy === 'keys'
            ? t('common.saving')
            : view.spPrivateKeyPresent ? t('admin.ssoRegenerateKeyPair') : t('admin.ssoGenerateKeyPair')}
        </button>
      </section>

      <section className="admin-workspace__section-card">
        <h6 className="mb-1">{t('admin.ssoStepRegister')}</h6>
        <p className="text-muted">{t('admin.ssoRegisterHelp')}</p>
        {valueRow('entityID', view.spEntityId, true)}
        {valueRow(t('admin.ssoMetadataUrl'), view.spMetadataUrl, true)}
        {valueRow(t('admin.ssoAcsUrl'), view.spAcsUrl, true)}
        <a className="btn btn-outline-secondary btn-sm mt-3" href="/api/auth/saml/metadata" target="_blank" rel="noreferrer">
          {t('admin.ssoOpenMetadata')}
        </a>

        <h6 className="mt-4 mb-1">{t('admin.ssoRequiredAttributes')}</h6>
        <p className="text-muted small">{t('admin.ssoRequiredAttributesHelp')}</p>
        <div className="table-responsive">
          <table className="table table-sm align-middle mb-0">
            <tbody>
              {REQUIRED_ATTRIBUTES.map((attribute) => (
                <tr key={attribute.name}>
                  <td className="fw-semibold">{attribute.name}</td>
                  <td><code>{attribute.oid}</code></td>
                  <td className="text-muted small">
                    {attribute.required ? t('admin.ssoAttributeRequired') : t('admin.ssoAttributeOptional')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-workspace__section-card">
        <h6 className="mb-3">{t('admin.ssoStepIdp')}</h6>
        {view.idpEntityId ? (
          <Fragment>
            {valueRow(t('admin.ssoIdpCurrent'), view.idpEntityId)}
            {valueRow(t('admin.ssoIdpSsoUrl'), view.idpSsoUrl)}
            {certificateRow(t('admin.ssoIdpCertificate'), view.idpCertificateInfo)}
          </Fragment>
        ) : (
          <p className="text-muted">{t('admin.ssoIdpNone')}</p>
        )}

        <div className="mt-3">
          {showXml ? (
            <Fragment>
              <label className="form-label" htmlFor="sso-idp-xml">{t('admin.ssoIdpMetadataXml')}</label>
              <textarea
                id="sso-idp-xml"
                className="form-control font-monospace mb-2"
                rows={6}
                value={draft.idpMetadataXml}
                onChange={(event) => update({ idpMetadataXml: event.target.value })}
              />
            </Fragment>
          ) : (
            <Fragment>
              <label className="form-label" htmlFor="sso-idp-url">{t('admin.ssoIdpMetadataUrl')}</label>
              <input
                id="sso-idp-url"
                className="form-control mb-1"
                value={draft.idpMetadataUrl}
                placeholder="https://idp.example.hu/idp/shibboleth"
                onChange={(event) => update({ idpMetadataUrl: event.target.value })}
              />
              <div className="form-text mb-2">{t('admin.ssoIdpMetadataUrlHelp')}</div>
            </Fragment>
          )}
          <div className="d-flex flex-wrap gap-2 mb-3">
            <button
              type="button"
              className="btn btn-outline-primary"
              disabled={busy !== '' || (showXml ? !draft.idpMetadataXml.trim() : !draft.idpMetadataUrl.trim())}
              onClick={() => {
                void handlePreview()
              }}
            >
              {busy === 'preview' ? t('common.loading') : t('admin.ssoLoadIdps')}
            </button>
            <button type="button" className="btn btn-link" onClick={() => setShowXml((previous) => !previous)}>
              {showXml ? t('admin.ssoIdpUrlToggle') : t('admin.ssoIdpPasteToggle')}
            </button>
          </div>

          {entities.length > 0 && (
            <Fragment>
              <label className="form-label" htmlFor="sso-idp-entity">{t('admin.ssoIdpSelect')}</label>
              <select
                id="sso-idp-entity"
                className="form-select mb-3"
                value={selectedEntityKnown ? draft.idpEntityId : ''}
                onChange={(event) => update({ idpEntityId: event.target.value })}
              >
                <option value="">{t('admin.ssoIdpSelectPlaceholder')}</option>
                {entities.map((entity) => (
                  <option key={entity.entityId} value={entity.entityId}>
                    {entity.displayName ? `${entity.displayName} — ${entity.entityId}` : entity.entityId}
                  </option>
                ))}
              </select>
            </Fragment>
          )}

          {!showXml && view.idpMetadataUrl && draft.idpMetadataUrl === view.idpMetadataUrl && (
            <div className="form-check">
              <input
                id="sso-refresh-metadata"
                className="form-check-input"
                type="checkbox"
                checked={draft.refreshIdpMetadata}
                onChange={(event) => update({ refreshIdpMetadata: event.target.checked })}
              />
              <label className="form-check-label" htmlFor="sso-refresh-metadata">{t('admin.ssoRefreshMetadata')}</label>
            </div>
          )}
        </div>
      </section>

      <section className="admin-workspace__section-card">
        <h6 className="mb-3">{t('admin.ssoStepLogin')}</h6>
        {toggle('sso-enabled', 'enabled', t('admin.ssoEnabledLabel'), t('admin.ssoEnabledHelp'))}

        <label className="form-label" htmlFor="sso-button-label">{t('admin.ssoButtonLabel')}</label>
        <input
          id="sso-button-label"
          className="form-control mb-1"
          maxLength={80}
          value={draft.loginButtonLabel}
          placeholder={t('login.ssoButton')}
          onChange={(event) => update({ loginButtonLabel: event.target.value })}
        />
        <div className="form-text mb-3">{t('admin.ssoButtonLabelHelp', { default: t('login.ssoButton') })}</div>

        {toggle('sso-jit', 'jitProvisioning', t('admin.ssoJitLabel'), t('admin.ssoJitHelp'))}
        {toggle('sso-in-response-to', 'validateInResponseTo', t('admin.ssoInResponseToLabel'), t('admin.ssoInResponseToHelp'))}

        <div className="d-flex flex-wrap align-items-center gap-3">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy !== ''}
            onClick={() => {
              void handleSave()
            }}
          >
            {busy === 'save' ? t('common.saving') : t('admin.ssoSave')}
          </button>
          <small className="text-muted">{t('admin.ssoTestHint')}</small>
        </div>
      </section>
    </Fragment>
  )
}

export default AdminSsoSection
