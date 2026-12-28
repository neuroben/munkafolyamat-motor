import { useContext, useEffect, useRef, useState, type FC } from 'react'
import { NavLink, useNavigate } from 'react-router'
import { paths } from '../router/paths'
import { logoutCurrentSession } from '../api/authSession'
import { UserContext } from '../context/UserContext'
import { useI18n } from '../i18n/useI18n'
import { useTheme } from '../theme/useTheme'
import { useProfile } from '../profile/useProfile'
import { useToast } from '../context/ToastContext'

const Navbar: FC = () => {
  const context = useContext(UserContext)
  const { availableLocales, locale, setLocale, t } = useI18n()
  const { themeName, themeMode, setTheme } = useTheme()
  const { isLoaded } = useProfile()
  const { addToast } = useToast()
  const [isSavingPreference, setIsSavingPreference] = useState(false)
  const navRef = useRef<HTMLElement | null>(null)
  const navigate = useNavigate()

  useEffect(() => {
    const navElement = navRef.current
    if (!navElement) {
      return
    }

    const applyNavbarHeight = (): void => {
      const height = Math.ceil(navElement.getBoundingClientRect().height)
      document.documentElement.style.setProperty('--app-navbar-height', `${height}px`)
    }

    applyNavbarHeight()

    const resizeObserver = new ResizeObserver(() => {
      applyNavbarHeight()
    })

    resizeObserver.observe(navElement)
    window.addEventListener('resize', applyNavbarHeight)

    return () => {
      resizeObserver.disconnect()
      window.removeEventListener('resize', applyNavbarHeight)
    }
  })

  if (!context) {
    return <div className="app-navbar app-navbar__fallback p-2">{t('errors.contextNotAvailable')}</div>
  }

  const { currentUser, capabilities, refreshDirectory, isLoading } = context
  const canAccessAdmin = capabilities.includes('users:manage')

  if (isLoading) {
    return <div className="app-navbar app-navbar__fallback p-2">{t('common.loading')}</div>
  }

  const handleLogout = async (): Promise<void> => {
    try {
      await logoutCurrentSession()
    } catch {
      // Session is already invalid; still drop local state below.
    }

    localStorage.removeItem('currentUserId')
    await refreshDirectory()
    navigate(paths.login({ loggedOut: true }), { replace: true })
  }

  const nextLocale = availableLocales.find((availableLocale) => availableLocale !== locale) ?? locale
  const localeIcon = locale === 'hu' ? 'HU' : 'EN'
  const nextLocaleLabel = nextLocale === 'hu' ? 'Magyar' : 'English'
  const modeLabel = t(themeMode === 'dark' ? 'navbar.switchToLight' : 'navbar.switchToDark')
  const userName = currentUser?.name || t('navbar.currentUserFallback')
  const initials = userName.trim().split(/\s+/u).slice(0, 2)
    .map((part) => part.charAt(0)).join('').toLocaleUpperCase(locale)

  const savePreference = async (save: () => Promise<boolean>, errorKey: string): Promise<void> => {
    setIsSavingPreference(true)
    try {
      if (!(await save())) {
        addToast('error', t(errorKey))
      }
    } catch {
      addToast('error', t(errorKey))
    } finally {
      setIsSavingPreference(false)
    }
  }

  return (
    <nav ref={navRef} className="navbar app-navbar">
      <div className="container-fluid app-navbar__inner">
        <div className="app-navbar__controls">
          <div className="app-navbar__nav">
            <NavLink to={paths.templates()} end className="nav-link app-navbar__link">
              {t('navbar.templates')}
            </NavLink>
            <NavLink to={paths.tasks()} className="nav-link app-navbar__link">
              {t('navbar.tasks')}
            </NavLink>
            {canAccessAdmin && (
              <NavLink to={paths.adminUsers()} className="nav-link app-navbar__link">
                {t('navbar.admin')}
              </NavLink>
            )}
          </div>

          <div className="app-navbar__actions">
            <div className="app-navbar__preferences">
              <button
                type="button"
                className="btn app-navbar__icon-button"
                aria-label={modeLabel}
                title={modeLabel}
                disabled={!isLoaded || isSavingPreference}
                onClick={() => {
                  void savePreference(
                    () => setTheme(themeName, themeMode === 'dark' ? 'light' : 'dark'),
                    'profile.themeSaveFailed',
                  )
                }}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {themeMode === 'dark' ? (
                    <>
                      <circle cx="12" cy="12" r="4" />
                      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
                    </>
                  ) : (
                    <path d="M20.9 13.1A9 9 0 0 1 10.9 3.1a9 9 0 1 0 10 10Z" />
                  )}
                </svg>
              </button>
              <button
                type="button"
                className="btn app-navbar__icon-button"
                aria-label={`${t('navbar.language')}: ${nextLocaleLabel}`}
                title={`${t('navbar.language')}: ${nextLocaleLabel}`}
                disabled={!isLoaded || isSavingPreference}
                onClick={() => {
                  void savePreference(() => setLocale(nextLocale), 'errors.failedToSaveData')
                }}
              >
                <span className="app-navbar__icon" aria-hidden="true">
                  {localeIcon}
                </span>
              </button>
            </div>

            <NavLink to={paths.profile()} className="app-navbar__profile" aria-label={`${t('navbar.profile')}: ${userName}`} title={userName}>
              <span className="app-navbar__avatar" aria-hidden="true">{initials}</span>
              <span className="app-navbar__user-name">{userName}</span>
            </NavLink>

            <button
              type="button"
              className="btn app-navbar__logout"
              onClick={() => {
                void handleLogout()
              }}
            >
              {t('navbar.logout')}
            </button>
          </div>
        </div>
      </div>
    </nav>
  )
}

export default Navbar
