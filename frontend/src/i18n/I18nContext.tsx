import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { I18nContext, type I18nContextType, type TranslationParams } from './context'
import { en } from './locales/en'
import { hu } from './locales/hu'
import type { TranslationDictionary } from './types'
import { useProfile } from '../profile/useProfile'

const LOCALE_STORAGE_KEY = 'locale'

const dictionaries = {
  en,
  hu,
} as const

export type Locale = keyof typeof dictionaries

const DEFAULT_LOCALE: Locale = 'hu'
const AVAILABLE_LOCALES: Locale[] = ['hu', 'en']

const getInitialLocale = (): Locale => {
  if (typeof window === 'undefined') {
    return DEFAULT_LOCALE
  }

  const storedLocale = window.localStorage.getItem(LOCALE_STORAGE_KEY)
  if (storedLocale === 'en' || storedLocale === 'hu') {
    return storedLocale
  }

  const browserLocale = window.navigator.language.toLowerCase()
  if (browserLocale.startsWith('en')) {
    return 'en'
  }

  if (browserLocale.startsWith('hu')) {
    return 'hu'
  }

  return DEFAULT_LOCALE
}

const getNestedTranslation = (dictionary: TranslationDictionary, key: string): string | undefined => {
  const value = key.split('.').reduce<unknown>((currentValue, part) => {
    if (typeof currentValue !== 'object' || currentValue === null || !(part in currentValue)) {
      return undefined
    }

    return (currentValue as Record<string, unknown>)[part]
  }, dictionary)

  return typeof value === 'string' && value.trim().length > 0 ? value : undefined
}

const interpolate = (template: string, params?: TranslationParams): string => {
  if (!params) {
    return template
  }

  return Object.entries(params).reduce(
    (result, [paramKey, paramValue]) => result.split(`{${paramKey}}`).join(String(paramValue)),
    template
  )
}

type I18nProviderProps = {
  children: ReactNode
}

export const I18nProvider = ({ children }: I18nProviderProps) => {
  const { prefs, savePrefs } = useProfile()
  const [locale, setLocaleState] = useState<Locale>(getInitialLocale)

  useEffect(() => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale)
    // Keep <html lang> in sync so screen readers and hyphenation use the UI language.
    document.documentElement.lang = locale
  }, [locale])

  // The backend profile is the source of truth once loaded (per-user locale
  // survives logout/login); local state only carries the pre-login choice.
  useEffect(() => {
    if (!prefs || (prefs.locale !== 'hu' && prefs.locale !== 'en')) {
      return
    }
    // oxlint-disable-next-line react-hooks/set-state-in-effect -- applying loaded profile prefs to local locale state is an intentional sync effect
    setLocaleState((current) => (current === prefs.locale ? current : (prefs.locale as Locale)))
  }, [prefs])

  const setLocale = useCallback(
    async (nextLocale: Locale): Promise<boolean> => {
      setLocaleState(nextLocale)
      return savePrefs({ locale: nextLocale })
    },
    [savePrefs],
  )

  const value = useMemo<I18nContextType>(() => {
    const t = (key: string, params?: TranslationParams): string => {
      const primary = getNestedTranslation(dictionaries[locale], key)
      const fallback = getNestedTranslation(dictionaries.en, key)
      return interpolate(primary ?? fallback ?? key, params)
    }

    return {
      locale,
      setLocale,
      t,
      availableLocales: AVAILABLE_LOCALES,
    }
  }, [locale, setLocale])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
