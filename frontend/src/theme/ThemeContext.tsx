import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ThemeContext, type ThemeContextType } from './context'
import {
  applyTheme,
  getInitialThemeMode,
  getInitialThemeName,
  persistThemeSelection,
  type ThemeMode,
} from './theme'
import { isThemeName } from './themes'
import { useProfile } from '../profile/useProfile'

type ThemeProviderProps = {
  children: ReactNode
}

export const ThemeProvider = ({ children }: ThemeProviderProps) => {
  const { prefs, savePrefs } = useProfile()
  const [themeName, setThemeNameState] = useState<string>(getInitialThemeName)
  const [themeMode, setThemeModeState] = useState<ThemeMode>(getInitialThemeMode)

  // The backend profile is the source of truth once loaded (per-user theme
  // survives logout/login); local state only carries the pre-login paint.
  useEffect(() => {
    if (!prefs) {
      return
    }
    // oxlint-disable-next-line react-hooks/set-state-in-effect -- applying loaded profile prefs to local theme state is an intentional sync effect
    setThemeNameState((current) => (current === prefs.themeName ? current : prefs.themeName))
    setThemeModeState((current) => (current === prefs.themeMode ? current : prefs.themeMode))
  }, [prefs])

  useEffect(() => {
    persistThemeSelection(themeName, themeMode)
    applyTheme(themeName, themeMode)
  }, [themeName, themeMode])

  const setTheme = useCallback(
    async (name: string, mode: ThemeMode): Promise<boolean> => {
      if (!isThemeName(name)) {
        return false
      }
      setThemeNameState(name)
      setThemeModeState(mode)
      return savePrefs({ themeName: name, themeMode: mode })
    },
    [savePrefs],
  )

  const value = useMemo<ThemeContextType>(
    () => ({
      themeName,
      themeMode,
      setTheme,
    }),
    [setTheme, themeMode, themeName],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
