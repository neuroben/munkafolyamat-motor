// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/renderWithRouter'
import { ApiError } from '../utils/apiError'
import Login from './Login'

const { authConfig, loginWithPassword } = vi.hoisted(() => ({
  authConfig: { ssoEnabled: true, ssoButtonLabel: '', passwordLoginEnabled: true },
  loginWithPassword: vi.fn(async () => {}),
}))

vi.mock('../api/authConfig', () => ({
  getAuthConfig: vi.fn(async () => authConfig),
  refreshAuthConfig: vi.fn(async () => authConfig),
}))
vi.mock('../api/authSession', () => ({ loginWithPassword }))

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(authConfig, { ssoEnabled: true, ssoButtonLabel: '', passwordLoginEnabled: true })
})

const renderLogin = () => renderWithRouter([{ path: '/login', element: <Login /> }], { initialEntries: ['/login'] })

describe('login page', () => {
  it('offers eduID first and keeps the administrator form folded', async () => {
    renderLogin()

    expect(await screen.findByRole('button', { name: 'login.ssoButton' })).toBeInTheDocument()
    expect(screen.queryByLabelText('login.passwordLabel')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'login.adminLoginToggle' }))
    expect(screen.getByLabelText('login.passwordLabel')).toBeInTheDocument()
  })

  it('uses the button text set on the admin page', async () => {
    authConfig.ssoButtonLabel = 'Belépés SZE-azonosítóval'
    renderLogin()

    expect(await screen.findByRole('button', { name: 'Belépés SZE-azonosítóval' })).toBeInTheDocument()
  })

  it('shows the administrator form right away while SSO is not set up', async () => {
    authConfig.ssoEnabled = false
    renderLogin()

    expect(await screen.findByText('login.ssoDisabled')).toBeInTheDocument()
    expect(screen.getByLabelText('login.emailLabel')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'login.ssoButton' })).not.toBeInTheDocument()
  })

  it('signs in with the password and reports wrong credentials', async () => {
    authConfig.ssoEnabled = false
    loginWithPassword.mockRejectedValueOnce(new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect e-mail address or password.'))
    renderLogin()

    fireEvent.change(await screen.findByLabelText('login.emailLabel'), { target: { value: 'root@example.com' } })
    fireEvent.change(screen.getByLabelText('login.passwordLabel'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'login.passwordSubmit' }))

    expect(await screen.findByText('login.errorInvalidCredentials')).toBeInTheDocument()
    expect(loginWithPassword).toHaveBeenCalledWith('root@example.com', 'wrong', false)
    await waitFor(() => expect(screen.getByLabelText('login.passwordLabel')).toHaveValue(''))
  })
})
