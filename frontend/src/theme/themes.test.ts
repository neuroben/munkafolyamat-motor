import { describe, expect, it } from 'vitest'
import { AVAILABLE_THEMES, DEFAULT_THEME_NAME, isThemeName, normalizeThemeName } from './themes'
import { getInitialThemeMode, getInitialThemeName, isThemeMode } from './theme'

describe('theme registry', () => {
  it('ships six color families, each with light and dark modes', () => {
    expect(AVAILABLE_THEMES.map((theme) => theme.name)).toEqual([
      'blue',
      'sage',
      'sand',
      'plum',
      'terracotta',
      'graphite',
    ])
    expect(DEFAULT_THEME_NAME).toBe('blue')
    expect(isThemeMode('light')).toBe(true)
    expect(isThemeMode('dark')).toBe(true)
    expect(isThemeMode('sepia')).toBe(false)
  })

  it('only accepts registered theme names', () => {
    expect(isThemeName('sage')).toBe(true)
    expect(isThemeName('neon')).toBe(false)
    expect(isThemeName(undefined)).toBe(false)
  })

  it('maps the legacy default theme to blue', () => {
    expect(normalizeThemeName('default')).toBe('blue')
    expect(normalizeThemeName('plum')).toBe('plum')
    expect(normalizeThemeName('neon')).toBe('blue')
    expect(normalizeThemeName(undefined)).toBe('blue')
  })

  it('falls back to blue theme and light mode without stored selection', () => {
    expect(getInitialThemeName()).toBe('blue')
    expect(getInitialThemeMode()).toBe('light')
  })
})
