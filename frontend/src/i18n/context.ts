import { createContext } from 'react'

export type TranslationParams = Record<string, string | number>

export type I18nContextType = {
  locale: 'hu' | 'en'
  setLocale: (locale: 'hu' | 'en') => Promise<boolean>
  t: (key: string, params?: TranslationParams) => string
  availableLocales: Array<'hu' | 'en'>
}

export const I18nContext = createContext<I18nContextType | undefined>(undefined)
