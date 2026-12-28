import { DEFAULT_THEME_NAME, normalizeThemeName } from './themes'

export type ThemeMode = 'light' | 'dark'

export const THEME_MODE_STORAGE_KEY = 'theme-mode'
export const THEME_NAME_STORAGE_KEY = 'theme-name'

export const isThemeMode = (value: unknown): value is ThemeMode => value === 'light' || value === 'dark'

const readStoredValue = (key: string): string | null => {
  if (typeof window === 'undefined') {
    return null
  }

  return window.localStorage.getItem(key)
}

export const getStoredThemeMode = (): ThemeMode | null => {
  const storedTheme = readStoredValue(THEME_MODE_STORAGE_KEY)
  return isThemeMode(storedTheme) ? storedTheme : null
}

export const getStoredThemeName = (): string | null => {
  const storedName = readStoredValue(THEME_NAME_STORAGE_KEY)
  return typeof storedName === 'string' && storedName ? normalizeThemeName(storedName) : null
}

export const getInitialThemeMode = (): ThemeMode => getStoredThemeMode() ?? 'light'

export const getInitialThemeName = (): string => getStoredThemeName() ?? DEFAULT_THEME_NAME

export const persistThemeSelection = (name: string, mode: ThemeMode): void => {
  if (typeof window === 'undefined') {
    return
  }

  window.localStorage.setItem(THEME_NAME_STORAGE_KEY, name)
  window.localStorage.setItem(THEME_MODE_STORAGE_KEY, mode)
}

export const applyTheme = (name: string, mode: ThemeMode): void => {
  if (typeof document === 'undefined') {
    return
  }

  document.documentElement.setAttribute('data-bs-theme', mode)
  document.documentElement.setAttribute('data-app-theme', name)
  document.documentElement.style.colorScheme = mode

  const themeColorMeta = document.querySelector('meta[name="theme-color"]')
  const themeColor = mode === 'dark' ? '#0f1724' : '#f4f7fb'

  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', themeColor)
  } else {
    const meta = document.createElement('meta')
    meta.setAttribute('name', 'theme-color')
    meta.setAttribute('content', themeColor)
    document.head.appendChild(meta)
  }
}
