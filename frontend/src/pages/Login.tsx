import { FC, FormEvent, useContext, useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { safeReturnPath } from '../router/safeReturnPath'
import { getAuthConfig, refreshAuthConfig, type AuthConfig } from '../api/authConfig'
import { loginWithPassword } from '../api/authSession'
import { UserContext } from '../context/UserContext'
import { useI18n } from '../i18n/useI18n'
import { ApiError } from '../utils/apiError'

const LOGIN_ERROR_KEYS: Record<string, 'errorDisabled' | 'errorInvalidResponse' | 'errorMissingIdentity' | 'errorUserDenied' | 'errorUpstream' | 'errorExpired'> = {
  saml_disabled: 'errorDisabled',
  saml_invalid_response: 'errorInvalidResponse',
  saml_missing_identity: 'errorMissingIdentity',
  saml_user_denied: 'errorUserDenied',
  saml_upstream_error: 'errorUpstream',
  saml_expired: 'errorExpired',
}

const PASSWORD_ERROR_KEYS: Record<string, string> = {
  INVALID_CREDENTIALS: 'login.errorInvalidCredentials',
  LOGIN_RATE_LIMITED: 'login.errorRateLimited',
  ACCOUNT_INACTIVE: 'login.errorUserDenied',
}

const Login: FC = () => {
  const context = useContext(UserContext)
  const { t } = useI18n()
  const [searchParams] = useSearchParams()
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const [rememberMe, setRememberMe] = useState(false)
  const [showPasswordForm, setShowPasswordForm] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Only same-app paths are accepted; anything else falls back to '/'.
  const returnPath = safeReturnPath(searchParams.get('return'))
  const errorCode = searchParams.get('error') || ''
  const justLoggedOut = searchParams.get('loggedOut') === '1'

  useEffect(() => {
    let cancelled = false

    const load = retryKey === 0 ? getAuthConfig() : refreshAuthConfig()
    load
      .then((config) => {
        if (!cancelled) {
          setAuthConfig(config)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAuthConfig({ ssoEnabled: false, ssoButtonLabel: '', passwordLoginEnabled: false })
        }
      })

    return () => {
      cancelled = true
    }
  }, [retryKey])

  if (!context) {
    return null
  }

  if (context.isLoading || authConfig === null) {
    return (
      <div className="d-flex justify-content-center py-5">
        <div className="spinner-border" role="status" aria-hidden="true"></div>
        <span className="visually-hidden">{t('login.loading')}</span>
      </div>
    )
  }

  if (context.currentUser) {
    return <Navigate to={returnPath} replace />
  }

  const handleSsoLogin = (): void => {
    const params = new URLSearchParams({ return: returnPath })
    // After an explicit logout (or without "remember me") the IdP must
    // prompt for credentials again instead of silently reusing its SSO
    // session.
    if (justLoggedOut || !rememberMe) {
      params.set('force', '1')
    }

    if (rememberMe) {
      params.set('remember', '1')
    }

    window.location.href = `/api/auth/saml/login?${params.toString()}`
  }

  const handlePasswordLogin = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setPasswordError('')
    setIsSubmitting(true)

    try {
      await loginWithPassword(email, password, rememberMe)
      // The session now exists: loading it signs the user in, and the
      // redirect above follows on the next render.
      await context.refreshDirectory()
    } catch (error) {
      const key = error instanceof ApiError ? PASSWORD_ERROR_KEYS[error.code] : undefined
      setPasswordError(key ? t(key) : error instanceof Error ? error.message : t('login.errorUnknown'))
      setPassword('')
    } finally {
      setIsSubmitting(false)
    }
  }

  const errorKey = LOGIN_ERROR_KEYS[errorCode]
  // Without SSO the form is the only way in, so it is shown right away.
  const passwordFormVisible = authConfig.passwordLoginEnabled && (showPasswordForm || !authConfig.ssoEnabled)

  const rememberCheckbox = (
    <div className="form-check">
      <input
        className="form-check-input"
        type="checkbox"
        id="rememberMe"
        checked={rememberMe}
        onChange={(event) => {
          setRememberMe(event.target.checked)
        }}
      />
      <label className="form-check-label" htmlFor="rememberMe">
        {t('login.rememberMe')}
      </label>
    </div>
  )

  return (
    <div className="d-flex justify-content-center py-5">
      <div className="card app-login-card" style={{ maxWidth: '28rem', width: '100%' }}>
        <div className="card-body d-flex flex-column gap-3">
          <div>
            <h2 className="card-title mb-1">{t('login.title')}</h2>
            <p className="text-muted mb-0">{t('login.subtitle')}</p>
          </div>
          {errorKey && (
            <div className="alert alert-danger mb-0" role="alert">
              {t(`login.${errorKey}`)}
            </div>
          )}
          {errorCode && !errorKey && (
            <div className="alert alert-danger mb-0" role="alert">
              {t('login.errorUnknown')}
            </div>
          )}

          {authConfig.ssoEnabled ? (
            <>
              <button type="button" className="btn btn-primary btn-lg" onClick={handleSsoLogin}>
                {authConfig.ssoButtonLabel || t('login.ssoButton')}
              </button>
              <p className="text-muted small mb-0">{t('login.ssoHint')}</p>
            </>
          ) : (
            <div className="alert alert-warning mb-0" role="alert">
              {t('login.ssoDisabled')}
            </div>
          )}

          {rememberCheckbox}
          <p className="text-muted small mb-0">{t('login.rememberHint')}</p>

          {authConfig.passwordLoginEnabled && authConfig.ssoEnabled && !showPasswordForm && (
            <button
              type="button"
              className="btn btn-link btn-sm align-self-center"
              onClick={() => setShowPasswordForm(true)}
            >
              {t('login.adminLoginToggle')}
            </button>
          )}

          {passwordFormVisible && (
            <form className="d-flex flex-column gap-2 border-top pt-3" onSubmit={(event) => { void handlePasswordLogin(event) }}>
              <div>
                <h3 className="h6 mb-1">{t('login.adminLoginTitle')}</h3>
                <p className="text-muted small mb-0">{t('login.adminLoginHint')}</p>
              </div>
              {passwordError && (
                <div className="alert alert-danger mb-0 py-2" role="alert">
                  {passwordError}
                </div>
              )}
              <div>
                <label className="form-label" htmlFor="loginEmail">{t('login.emailLabel')}</label>
                <input
                  id="loginEmail"
                  className="form-control"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </div>
              <div>
                <label className="form-label" htmlFor="loginPassword">{t('login.passwordLabel')}</label>
                <input
                  id="loginPassword"
                  className="form-control"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-outline-primary" disabled={isSubmitting}>
                {isSubmitting ? t('login.loading') : t('login.passwordSubmit')}
              </button>
            </form>
          )}

          {!authConfig.ssoEnabled && !authConfig.passwordLoginEnabled && (
            <button
              type="button"
              className="btn btn-outline-secondary"
              onClick={() => {
                setRetryKey((prev) => prev + 1)
              }}
            >
              {t('common.retry')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default Login
