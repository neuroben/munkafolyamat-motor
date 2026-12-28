// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { useContext } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UserContext, UserProvider } from './UserContext'

const api = vi.hoisted(() => ({
  getCurrentSession: vi.fn(),
  ensureUsersLoaded: vi.fn(async () => {}),
  ensureDirectoryLoaded: vi.fn(async () => {}),
  reloadDirectory: vi.fn(async () => {}),
}))

vi.mock('../api/authSession', () => ({ getCurrentSession: api.getCurrentSession }))
vi.mock('../api/getUsers', () => ({
  ensureUsersLoaded: api.ensureUsersLoaded,
  ensureDirectoryLoaded: api.ensureDirectoryLoaded,
  reloadDirectory: api.reloadDirectory,
  USERS_BY_ID: { 'user-1': { id: 'user-1', name: 'Teszt Elek' } },
}))

const Probe = () => {
  const context = useContext(UserContext)
  if (!context || context.isLoading) {
    return <p>loading</p>
  }

  return (
    <>
      <p>{`${context.currentUser?.name ?? 'anonymous'} [${context.capabilities.join(',')}]`}</p>
      <button onClick={() => void context.refreshDirectory()}>refresh</button>
    </>
  )
}

const renderProvider = () => render(<UserProvider><Probe /></UserProvider>)
const refresh = () => fireEvent.click(screen.getByRole('button', { name: 'refresh' }))

describe('UserProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.reloadDirectory.mockResolvedValue(undefined)
    localStorage.clear()
  })

  it('does not request the directory without a session', async () => {
    api.getCurrentSession.mockResolvedValue(null)

    renderProvider()

    expect(await screen.findByText('anonymous []')).toBeInTheDocument()
    expect(api.ensureUsersLoaded).not.toHaveBeenCalled()
    expect(api.ensureDirectoryLoaded).not.toHaveBeenCalled()
  })

  it('loads the directory and capabilities for a signed-in user', async () => {
    api.getCurrentSession.mockResolvedValue({ userId: 'user-1', capabilities: ['templates:edit'] })

    renderProvider()

    expect(await screen.findByText('Teszt Elek [templates:edit]')).toBeInTheDocument()
    expect(api.ensureUsersLoaded).toHaveBeenCalledOnce()
  })

  it('clears the user after logout without reloading the directory', async () => {
    api.getCurrentSession.mockResolvedValue({ userId: 'user-1', capabilities: [] })
    renderProvider()
    await screen.findByText('Teszt Elek []')

    // The directory rejects anonymous requests, so calling it here would throw.
    api.reloadDirectory.mockRejectedValue(new Error('401'))
    api.getCurrentSession.mockResolvedValue(null)
    refresh()

    expect(await screen.findByText('anonymous []')).toBeInTheDocument()
    expect(api.reloadDirectory).not.toHaveBeenCalled()
    expect(localStorage.getItem('currentUserId')).toBeNull()
  })

  it('reloads the directory and capabilities for an active session', async () => {
    api.getCurrentSession.mockResolvedValue({ userId: 'user-1', capabilities: [] })
    renderProvider()
    await screen.findByText('Teszt Elek []')

    api.getCurrentSession.mockResolvedValue({ userId: 'user-1', capabilities: ['users:manage'] })
    refresh()

    expect(await screen.findByText('Teszt Elek [users:manage]')).toBeInTheDocument()
    expect(api.reloadDirectory).toHaveBeenCalledOnce()
  })
})
