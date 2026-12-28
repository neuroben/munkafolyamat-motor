import { useContext, useEffect, useState, type FC } from 'react'
import { deleteAdminUserAvatar, uploadAdminUserAvatar } from '../api/adminUsers'
import { UserContext } from '../context/UserContext'
import { useToast } from '../context/ToastContext'
import { useI18n } from '../i18n/useI18n'
import type { Locale } from '../i18n/I18nContext'
import { AVAILABLE_THEMES } from '../theme/themes'
import type { ThemeMode } from '../theme/theme'
import { useTheme } from '../theme/useTheme'
import { ApiError } from '../utils/apiError'
import { isSupportedAvatarFile } from '../utils/avatarFile'
import type { User } from '../types'

const getUserInitials = (user: Pick<User, 'firstName' | 'lastName' | 'name'>): string => {
  const first = user.firstName?.trim().charAt(0) ?? ''
  const last = user.lastName?.trim().charAt(0) ?? ''

  if (first || last) {
    return `${last}${first}`.toUpperCase()
  }

  return user.name.trim().slice(0, 2).toUpperCase() || '?'
}

const getThemeLabelKey = (name: string): string => {
  switch (name) {
    case 'blue':
      return 'profile.themeFamilyBlue'
    case 'sage':
      return 'profile.themeFamilySage'
    case 'sand':
      return 'profile.themeFamilySand'
    case 'plum':
      return 'profile.themeFamilyPlum'
    case 'terracotta':
      return 'profile.themeFamilyTerracotta'
    case 'graphite':
      return 'profile.themeFamilyGraphite'
    default:
      return ''
  }
}

const Profile: FC = () => {
  const context = useContext(UserContext)
  const { availableLocales, locale, setLocale, t } = useI18n()
  const { themeName, themeMode, setTheme } = useTheme()
  const { addToast } = useToast()

  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string>('')
  const [savedAvatarUrl, setSavedAvatarUrl] = useState<string>('')
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false)
  const [isDeletingAvatar, setIsDeletingAvatar] = useState<boolean>(false)

  const currentUser = context?.currentUser ?? null

  useEffect(() => {
    // oxlint-disable-next-line react-hooks/set-state-in-effect -- mirroring the directory avatar into local state on user change is an intentional sync effect
    setSavedAvatarUrl(currentUser?.avatarUrl ?? '')
  }, [currentUser?.avatarUrl])

  useEffect(
    () => () => {
      if (avatarPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(avatarPreviewUrl)
      }
    },
    [avatarPreviewUrl],
  )

  if (!context) {
    return <div className="alert alert-danger">{t('errors.contextNotAvailable')}</div>
  }

  if (!currentUser) {
    return <div className="alert alert-danger">{t('errors.unauthorized')}</div>
  }

  const previewAvatarUrl = avatarPreviewUrl || savedAvatarUrl

  const handleThemeSelect = async (name: string, mode: ThemeMode): Promise<void> => {
    const saved = await setTheme(name, mode)
    addToast(saved ? 'success' : 'error', t(saved ? 'profile.themeSaved' : 'profile.themeSaveFailed'))
  }

  const handleLocaleSelect = async (nextLocale: Locale): Promise<void> => {
    if (nextLocale === locale) {
      return
    }
    const saved = await setLocale(nextLocale)
    addToast('success', t('profile.languageSaved'))
    if (!saved) {
      addToast('error', t('errors.failedToSaveData'))
    }
  }

  const resolveAvatarErrorMessage = (error: unknown): string => {
    if (
      error instanceof ApiError &&
      (error.code === 'UNSUPPORTED_FILE' || error.code === 'EMPTY_FILE' || error.code === 'MISSING_FILE')
    ) {
      return t('profile.avatarUnsupportedFormat')
    }
    if (error instanceof Error && error.message) {
      return error.message
    }
    return t('profile.avatarSaveFailed')
  }

  const handleAvatarUpload = async (): Promise<void> => {
    if (!avatarFile || isUploadingAvatar) {
      return
    }
    if (!isSupportedAvatarFile(avatarFile)) {
      addToast('error', t('profile.avatarUnsupportedFormat'))
      return
    }
    setIsUploadingAvatar(true)
    try {
      const uploaded = await uploadAdminUserAvatar(currentUser.id, avatarFile)
      setSavedAvatarUrl(uploaded.assetUrl)
      setAvatarFile(null)
      setAvatarPreviewUrl((previous) => {
        if (previous.startsWith('blob:')) {
          URL.revokeObjectURL(previous)
        }
        return ''
      })
      addToast('success', t('profile.avatarSaved'))
      await context.refreshDirectory().catch(() => undefined)
    } catch (error) {
      addToast('error', resolveAvatarErrorMessage(error))
    } finally {
      setIsUploadingAvatar(false)
    }
  }

  const handleAvatarDelete = async (): Promise<void> => {
    if (!savedAvatarUrl || isDeletingAvatar) {
      return
    }
    const previousUrl = savedAvatarUrl
    setSavedAvatarUrl('')
    setIsDeletingAvatar(true)
    try {
      await deleteAdminUserAvatar(currentUser.id)
      addToast('success', t('profile.avatarDeleted'))
      await context.refreshDirectory().catch(() => undefined)
    } catch (error) {
      setSavedAvatarUrl(previousUrl)
      addToast('error', error instanceof Error ? error.message : t('profile.avatarSaveFailed'))
    } finally {
      setIsDeletingAvatar(false)
    }
  }

  const dataRows: Array<[string, string]> = [
    [t('profile.nameLabel'), currentUser.name],
    [t('profile.emailLabel'), currentUser.email],
    [t('profile.titleLabel'), currentUser.title],
    [t('profile.roleLabel'), currentUser.role],
    [t('profile.departmentLabel'), currentUser.department],
    [
      t('profile.statusLabel'),
      currentUser.isActive ? t('common.active') : t('common.inactive'),
    ],
  ]

  return (
    <div className="row">
      <div className="col-12 col-lg-10 mx-auto">
        <div className="card mb-4">
          <div className="card-body">
            <div className="d-flex align-items-center gap-3 mb-3">
              <div className="admin-workspace__avatar admin-workspace__avatar--lg">
                {previewAvatarUrl ? (
                  <img src={previewAvatarUrl} alt={t('profile.avatarPreviewAlt')} className="admin-workspace__avatar-image" />
                ) : (
                  <span>{getUserInitials(currentUser)}</span>
                )}
              </div>
              <div>
                <h5 className="mb-1">{currentUser.name}</h5>
                <p className="text-muted mb-0">{currentUser.email}</p>
              </div>
            </div>
            <input
              type="file"
              className="form-control"
              accept="image/jpeg,image/png,image/webp"
              aria-label={t('profile.avatarPreviewAlt')}
              onChange={(event) => {
                const nextFile = event.target.files?.[0] ?? null
                if (nextFile && !isSupportedAvatarFile(nextFile)) {
                  addToast('error', t('profile.avatarUnsupportedFormat'))
                  event.target.value = ''
                  return
                }
                setAvatarFile(nextFile)
                setAvatarPreviewUrl((previous) => {
                  if (previous.startsWith('blob:')) {
                    URL.revokeObjectURL(previous)
                  }
                  return nextFile ? URL.createObjectURL(nextFile) : ''
                })
                event.target.value = ''
              }}
            />
            {avatarFile && (
              <div className="mt-2 text-muted small">
                {t('profile.avatarSelectedFile')}: {avatarFile.name}
              </div>
            )}
            <div className="d-flex gap-2 mt-3">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!avatarFile || isUploadingAvatar}
                onClick={() => {
                  void handleAvatarUpload()
                }}
              >
                {t('profile.avatarUpload')}
              </button>
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                disabled={!savedAvatarUrl || isDeletingAvatar}
                onClick={() => {
                  void handleAvatarDelete()
                }}
              >
                {t('profile.avatarDelete')}
              </button>
            </div>
          </div>
        </div>

        <div className="card mb-4">
          <div className="card-header app-panel-header">
            <h6 className="mb-0">{t('profile.myDataTitle')}</h6>
          </div>
          <div className="card-body">
            <dl className="row mb-0 profile-page__data-list">
              {dataRows.map(([label, value]) => (
                <div key={label} className="col-12 col-sm-6 mb-2">
                  <dt className="text-muted small">{label}</dt>
                  <dd className="mb-0">{value || '—'}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        <div className="row">
          <div className="col-12 col-lg-6 mb-4">
            <div className="card h-100">
              <div className="card-header app-panel-header">
                <h6 className="mb-0">{t('profile.themeTitle')}</h6>
              </div>
              <div className="card-body d-flex flex-column gap-3">
                <div className="theme-toggle" role="group" aria-label={t('profile.themeTitle')}>
                  {(['light', 'dark'] as ThemeMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`theme-toggle__button ${themeMode === mode ? 'is-active' : ''}`}
                      aria-pressed={themeMode === mode}
                      onClick={() => {
                        void handleThemeSelect(themeName, mode)
                      }}
                    >
                      {mode === 'light' ? t('profile.modeLight') : t('profile.modeDark')}
                    </button>
                  ))}
                </div>
                <div className="d-flex flex-column gap-2">
                  {AVAILABLE_THEMES.map((theme) => {
                    const labelKey = getThemeLabelKey(theme.name)
                    return (
                      <button
                        key={theme.name}
                        type="button"
                        className={`profile-page__theme-option ${themeName === theme.name ? 'is-active' : ''}`}
                        aria-pressed={themeName === theme.name}
                        onClick={() => {
                          void handleThemeSelect(theme.name, themeMode)
                        }}
                      >
                        <span
                          className="profile-page__theme-swatch"
                          style={{ backgroundColor: theme.swatch }}
                          aria-hidden="true"
                        />
                        {labelKey ? t(labelKey) : theme.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="col-12 col-lg-6 mb-4">
            <div className="card h-100">
              <div className="card-header app-panel-header">
                <h6 className="mb-0">{t('profile.languageTitle')}</h6>
              </div>
              <div className="card-body">
                <div className="theme-toggle" role="group" aria-label={t('profile.languageTitle')}>
                  {availableLocales.map((availableLocale) => (
                    <button
                      key={availableLocale}
                      type="button"
                      className={`theme-toggle__button ${locale === availableLocale ? 'is-active' : ''}`}
                      aria-pressed={locale === availableLocale}
                      onClick={() => {
                        void handleLocaleSelect(availableLocale)
                      }}
                    >
                      {availableLocale === 'hu' ? 'Magyar' : 'English'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Profile
