import { createContext } from 'react'
import type { ThemeMode } from './theme'

export type ThemeContextType = {
  themeName: string
  themeMode: ThemeMode
  setTheme: (name: string, mode: ThemeMode) => Promise<boolean>
}

export const ThemeContext = createContext<ThemeContextType | undefined>(undefined)
