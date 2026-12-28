// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type FC } from 'react'
import { Link } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderWithRouter } from '../test/renderWithRouter'
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard'

const Editor: FC = () => {
  const [dirty, setDirty] = useState(false)
  const blocker = useUnsavedChangesGuard(dirty)

  return (
    <div>
      <p>editor page</p>
      <button type="button" onClick={() => setDirty(true)}>edit</button>
      <button type="button" onClick={() => setDirty(false)}>save</button>
      <Link to="/other">leave</Link>
      <Link to="/edit#section">same page anchor</Link>
      {blocker.state === 'blocked' && (
        <div role="dialog">
          <button type="button" onClick={() => blocker.reset()}>keep editing</button>
          <button type="button" onClick={() => blocker.proceed()}>discard</button>
        </div>
      )}
    </div>
  )
}

const routes = [
  { path: '/edit', element: <Editor /> },
  { path: '/other', element: <p>other page</p> },
]

describe('useUnsavedChangesGuard', () => {
  it('lets navigation through when there are no unsaved changes', async () => {
    const user = userEvent.setup()
    renderWithRouter(routes, { initialEntries: ['/edit'] })

    await user.click(screen.getByRole('link', { name: 'leave' }))

    expect(await screen.findByText('other page')).toBeInTheDocument()
  })

  it('blocks navigation with unsaved changes; "keep editing" stays on the page', async () => {
    const user = userEvent.setup()
    const { router } = renderWithRouter(routes, { initialEntries: ['/edit'] })

    await user.click(screen.getByRole('button', { name: 'edit' }))
    await user.click(screen.getByRole('link', { name: 'leave' }))

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/edit')

    await user.click(screen.getByRole('button', { name: 'keep editing' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/edit')
  })

  it('"discard" proceeds to the requested page', async () => {
    const user = userEvent.setup()
    renderWithRouter(routes, { initialEntries: ['/edit'] })

    await user.click(screen.getByRole('button', { name: 'edit' }))
    await user.click(screen.getByRole('link', { name: 'leave' }))
    await user.click(await screen.findByRole('button', { name: 'discard' }))

    expect(await screen.findByText('other page')).toBeInTheDocument()
  })

  it('does not block a hash-only change on the same page', async () => {
    const user = userEvent.setup()
    const { router } = renderWithRouter(routes, { initialEntries: ['/edit'] })

    await user.click(screen.getByRole('button', { name: 'edit' }))
    await user.click(screen.getByRole('link', { name: 'same page anchor' }))

    await waitFor(() => expect(router.state.location.hash).toBe('#section'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes the pending dialog when the changes get saved meanwhile', async () => {
    const user = userEvent.setup()
    const { router } = renderWithRouter(routes, { initialEntries: ['/edit'] })

    await user.click(screen.getByRole('button', { name: 'edit' }))
    await user.click(screen.getByRole('link', { name: 'leave' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(router.state.location.pathname).toBe('/edit')
  })

  it('asks the browser to confirm closing the tab only while dirty', async () => {
    const user = userEvent.setup()
    renderWithRouter(routes, { initialEntries: ['/edit'] })

    const cleanEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(cleanEvent)
    expect(cleanEvent.defaultPrevented).toBe(false)

    await user.click(screen.getByRole('button', { name: 'edit' }))

    const dirtyEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirtyEvent)
    expect(dirtyEvent.defaultPrevented).toBe(true)
  })
})
