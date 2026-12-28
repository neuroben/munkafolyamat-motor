// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import { data } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/renderWithRouter'
import { reloadOnceForChunkError } from './chunkReload'
import RouteErrorBoundary from './RouteErrorBoundary'

vi.mock('./chunkReload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./chunkReload')>()),
  reloadOnceForChunkError: vi.fn(() => false),
}))

const Boom = (): never => {
  throw new Error('render exploded')
}

describe('RouteErrorBoundary', () => {
  beforeEach(() => {
    vi.mocked(reloadOnceForChunkError).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('shows the "new version" screen and tries one reload when a lazy chunk is gone', async () => {
    const { router } = renderWithRouter([
      {
        path: '/',
        errorElement: <RouteErrorBoundary />,
        children: [
          { index: true, element: <p>home</p> },
          {
            path: 'profile',
            // Same shape as lazyPage() in routes.tsx.
            lazy: async () => {
              throw new TypeError('Failed to fetch dynamically imported module: /assets/Profile-old.js')
            },
          },
        ],
      },
    ])

    await screen.findByText('home')
    await router.navigate('/profile')

    expect(await screen.findByRole('heading', { name: 'routeError.updateTitle' })).toBeInTheDocument()
    // The effect runs after the screen has appeared.
    await waitFor(() => expect(reloadOnceForChunkError).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: 'routeError.reload' })).toBeInTheDocument()
  })

  it('shows a generic error screen for render errors', async () => {
    renderWithRouter([{ path: '/', errorElement: <RouteErrorBoundary />, element: <Boom /> }])

    expect(await screen.findByRole('heading', { name: 'routeError.title' })).toBeInTheDocument()
    expect(reloadOnceForChunkError).not.toHaveBeenCalled()
  })

  it('renders the not-found page for 404 responses', async () => {
    renderWithRouter([
      {
        path: '/',
        errorElement: <RouteErrorBoundary />,
        loader: () => {
          throw data(null, { status: 404 })
        },
        element: <p>unreachable</p>,
      },
    ])

    expect(await screen.findByRole('heading', { name: 'notFound.title' })).toBeInTheDocument()
  })
})
