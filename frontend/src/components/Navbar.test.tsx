// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestUser, renderWithRouter } from '../test/renderWithRouter'
import { AVAILABLE_THEMES } from '../theme/themes'
import type { ThemeMode } from '../theme/theme'
import Navbar from './Navbar'

const { setTheme, addToast, theme } = vi.hoisted(() => ({
  setTheme: vi.fn(async () => true),
  addToast: vi.fn(),
  theme: { themeName: 'blue', themeMode: 'light' as ThemeMode },
}))

vi.mock('../theme/useTheme', () => ({ useTheme: () => ({ ...theme, setTheme }) }))
vi.mock('../context/ToastContext', async (importOriginal) => ({
  ...await importOriginal<typeof import('../context/ToastContext')>(),
  useToast: () => ({ addToast }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  setTheme.mockResolvedValue(true)
})

const renderNavbar = () => renderWithRouter([{ path: '*', element: <Navbar /> }], {
  user: createTestUser(),
})

describe('navbar preferences', () => {
  it.each(AVAILABLE_THEMES.flatMap(({ name }) => [
    { name, mode: 'light' as ThemeMode, next: 'dark', label: 'navbar.switchToDark' },
    { name, mode: 'dark' as ThemeMode, next: 'light', label: 'navbar.switchToLight' },
  ]))('keeps the $name family when switching from $mode', async ({ name, mode, next, label }) => {
    theme.themeName = name
    theme.themeMode = mode
    renderNavbar()
    fireEvent.click(screen.getByRole('button', { name: label }))
    await waitFor(() => expect(setTheme).toHaveBeenCalledWith(name, next))
  })

  it('prevents overlapping preference saves and reports a failed save', async () => {
    theme.themeMode = 'light'
    let finishSave!: (saved: boolean) => void
    setTheme.mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishSave = resolve }))
    renderNavbar()
    fireEvent.click(screen.getByRole('button', { name: 'navbar.switchToDark' }))
    expect(screen.getByRole('button', { name: 'navbar.switchToDark' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'navbar.language: English' })).toBeDisabled()
    finishSave(false)
    await waitFor(() => expect(addToast).toHaveBeenCalledWith('error', 'profile.themeSaveFailed'))
    expect(screen.getByRole('button', { name: 'navbar.switchToDark' })).toBeEnabled()
  })

  it('opens the profile through the user name', () => {
    renderNavbar()
    expect(screen.getByRole('link', { name: 'navbar.profile: Teszt Elek' })).toHaveAttribute('href', '/profile')
  })
})
