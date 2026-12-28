import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  getProfilePreferences,
  updateProfilePreferences,
  type ProfilePreferences,
  type ProfilePreferencesPatch,
} from '../api/profile'
import { UserContext } from '../context/UserContext'

export type { ProfilePreferences }

export interface ProfileContextType {
  userId: string | null
  prefs: ProfilePreferences | null
  isLoaded: boolean
  savePrefs: (patch: ProfilePreferencesPatch) => Promise<boolean>
}

// oxlint-disable-next-line react-refresh/only-export-components
export const ProfileContext = createContext<ProfileContextType | undefined>(undefined)

const DEFAULT_PREFS: ProfilePreferences = { themeName: 'blue', themeMode: 'light', locale: 'hu' }

const cacheKey = (userId: string): string => `profile-prefs:${userId}`

const readCachedPrefs = (userId: string): ProfilePreferences | null => {
  try {
    const raw = window.localStorage.getItem(cacheKey(userId))
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<ProfilePreferences>
    return {
      themeName: typeof parsed.themeName === 'string' && parsed.themeName ? parsed.themeName : DEFAULT_PREFS.themeName,
      themeMode: parsed.themeMode === 'dark' ? 'dark' : 'light',
      locale: typeof parsed.locale === 'string' && parsed.locale ? parsed.locale : DEFAULT_PREFS.locale,
    }
  } catch {
    return null
  }
}

const writeCachedPrefs = (userId: string, prefs: ProfilePreferences): void => {
  try {
    window.localStorage.setItem(cacheKey(userId), JSON.stringify(prefs))
  } catch {
    // Cache is best-effort; the backend remains the source of truth.
  }
}

type ProfileProviderProps = {
  children: ReactNode
}

export const ProfileProvider = ({ children }: ProfileProviderProps) => {
  const userContext = useContext(UserContext)
  const userId = userContext?.currentUserId ?? null
  const [prefs, setPrefs] = useState<ProfilePreferences | null>(null)
  const [isLoaded, setIsLoaded] = useState<boolean>(false)
  const prefsRef = useRef<ProfilePreferences | null>(null)

  useEffect(() => {
    prefsRef.current = prefs
  })

  useEffect(() => {
    let cancelled = false

    if (!userId) {
      // oxlint-disable-next-line react-hooks/set-state-in-effect -- resetting profile state on logout is an intentional sync effect
      setPrefs(null)
      setIsLoaded(true)
      return
    }

    setPrefs(readCachedPrefs(userId) ?? { ...DEFAULT_PREFS })
    setIsLoaded(false)
    getProfilePreferences()
      .then((serverPrefs) => {
        if (cancelled) {
          return
        }
        setPrefs(serverPrefs)
        writeCachedPrefs(userId, serverPrefs)
        setIsLoaded(true)
      })
      .catch(() => {
        if (!cancelled) {
          setIsLoaded(true)
        }
      })

    return () => {
      cancelled = true
    }
  }, [userId])

  const savePrefs = useCallback(
    async (patch: ProfilePreferencesPatch): Promise<boolean> => {
      if (!userId) {
        return false
      }

      const previous = prefsRef.current
      const next: ProfilePreferences = {
        themeName: patch.themeName ?? previous?.themeName ?? DEFAULT_PREFS.themeName,
        themeMode: patch.themeMode ?? previous?.themeMode ?? DEFAULT_PREFS.themeMode,
        locale: patch.locale ?? previous?.locale ?? DEFAULT_PREFS.locale,
      }

      setPrefs(next)
      writeCachedPrefs(userId, next)

      try {
        const saved = await updateProfilePreferences(patch)
        setPrefs(saved)
        writeCachedPrefs(userId, saved)
        return true
      } catch {
        setPrefs(previous)
        if (previous) {
          writeCachedPrefs(userId, previous)
        }
        return false
      }
    },
    [userId],
  )

  return (
    <ProfileContext.Provider value={{ userId, prefs, isLoaded, savePrefs }}>{children}</ProfileContext.Provider>
  )
}
