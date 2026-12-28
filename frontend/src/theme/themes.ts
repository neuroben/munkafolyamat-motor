export interface ThemeDefinition {
  name: string
  swatch: string
}

/**
 * Theme registry: six color families, each with a light and a dark variant
 * (selected via the Bootstrap `data-bs-theme` mode). Per-family variable
 * overrides live under `[data-app-theme='<name>'][data-bs-theme='<mode>']`
 * selectors in index.css; the base `[data-bs-theme]` blocks are the blue
 * family. Add new entries here (plus their CSS and backend allowlist entry)
 * to offer more themes — no other code changes needed.
 */
export const AVAILABLE_THEMES: ThemeDefinition[] = [
  { name: 'blue', swatch: '#2c5a92' },
  { name: 'sage', swatch: '#3e6650' },
  { name: 'sand', swatch: '#795638' },
  { name: 'plum', swatch: '#775084' },
  { name: 'terracotta', swatch: '#a34d34' },
  { name: 'graphite', swatch: '#3f3f46' },
]

export const DEFAULT_THEME_NAME = 'blue'

const LEGACY_THEME_NAMES: Record<string, string> = {
  default: 'blue',
}

export const normalizeThemeName = (value: unknown): string => {
  if (typeof value !== 'string' || !value) {
    return DEFAULT_THEME_NAME
  }
  if (AVAILABLE_THEMES.some((theme) => theme.name === value)) {
    return value
  }
  return LEGACY_THEME_NAMES[value] ?? DEFAULT_THEME_NAME
}

export const isThemeName = (value: unknown): value is string =>
  typeof value === 'string' && AVAILABLE_THEMES.some((theme) => theme.name === value)
