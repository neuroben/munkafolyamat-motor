// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react'
import type { RouteObject } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { createTestUser, renderWithRouter } from '../test/renderWithRouter'
import type { Capability } from '../types'
import { ROUTE_PATTERNS } from './paths'
import { routes } from './routes'

vi.mock('../api/authConfig', () => ({
  getAuthConfig: vi.fn(async () => ({ ssoEnabled: true })),
  refreshAuthConfig: vi.fn(async () => ({ ssoEnabled: true })),
}))

// Page bodies are not under test here; stubs keep API calls out of the router tests.
vi.mock('../pages/TemplateList', () => ({ default: () => <h1>TemplateList stub</h1> }))
vi.mock('../pages/TaskList', () => ({ default: () => <h1>TaskList stub</h1> }))
vi.mock('../pages/StartInstance', () => ({ default: () => <h1>StartInstance stub</h1> }))
vi.mock('../pages/FormViewer.tsx', () => ({ default: () => <h1>FormViewer stub</h1> }))
vi.mock('../pages/FormPrintPreview.tsx', () => ({ default: () => <h1>FormPrintPreview stub</h1> }))
vi.mock('../pages/TemplateBuilder.tsx', () => ({ default: () => <h1>TemplateBuilder stub</h1> }))
vi.mock('../pages/TemplatePermissions.tsx', () => ({ default: () => <h1>TemplatePermissions stub</h1> }))
vi.mock('../pages/AdminUsers.tsx', () => ({ default: () => <h1>AdminUsers stub</h1> }))

const user = createTestUser()

describe('app routes', () => {
  describe('capabilities', () => {
    it.each([
      '/template/new',
      '/template/abc',
      '/template/abc/permission',
      '/admin/users',
    ])('refuses %s for a regular user', async (path) => {
      renderWithRouter(routes, { initialEntries: [path], user })

      expect(await screen.findByRole('heading', { name: 'capability.deniedTitle' })).toBeInTheDocument()
    })

    it('lets an editor open the template builder but not the admin page', async () => {
      const editor = { user, capabilities: ['templates:edit'] as Capability[] }

      renderWithRouter(routes, { initialEntries: [ROUTE_PATTERNS.templateNew], ...editor })
      expect(await screen.findByText('TemplateBuilder stub')).toBeInTheDocument()
      cleanup()

      renderWithRouter(routes, { initialEntries: [ROUTE_PATTERNS.adminUsers], ...editor })
      expect(await screen.findByRole('heading', { name: 'capability.deniedTitle' })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'navbar.admin' })).not.toBeInTheDocument()
    })

    it('lets an admin open the admin page and shows its link', async () => {
      renderWithRouter(routes, {
        initialEntries: [ROUTE_PATTERNS.adminUsers],
        user,
        capabilities: ['templates:edit', 'users:manage', 'settings:manage'],
      })

      expect(await screen.findByText('AdminUsers stub')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'navbar.admin' })).toBeInTheDocument()
    })
  })

  it('redirects anonymous users to login with a return path', async () => {
    const { router } = renderWithRouter(routes, { initialEntries: ['/tasks?filter=open'] })

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(new URLSearchParams(router.state.location.search).get('return')).toBe('/tasks?filter=open')
  })

  it('also protects the print route outside the app shell', async () => {
    const { router } = renderWithRouter(routes, { initialEntries: ['/form-view/instance/42/print'] })

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('sends an authenticated user from login to a safe return path only', async () => {
    const { router } = renderWithRouter(routes, {
      initialEntries: ['/login?return=%2F%2Fevil.example%2Fphish'],
      user,
    })

    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(await screen.findByText('TemplateList stub')).toBeInTheDocument()
  })

  it('renders the app shell, marks the active nav link and sets the document title', async () => {
    renderWithRouter(routes, { initialEntries: ['/tasks'], user })

    expect(await screen.findByText('TaskList stub')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'navbar.tasks' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'navbar.templates' })).not.toHaveAttribute('aria-current')
    await waitFor(() => expect(document.title).toBe('routeTitles.tasks · common.appName'))
  })

  it('shows the not-found page inside the shell for unknown URLs', async () => {
    renderWithRouter(routes, { initialEntries: ['/does-not-exist'], user })

    expect(await screen.findByRole('heading', { name: 'notFound.title' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'navbar.tasks' })).toBeInTheDocument()
  })

  it('opens instances on the instance route (not the template preview)', async () => {
    const { router } = renderWithRouter(routes, { initialEntries: ['/form-view/instance/42'], user })

    expect(await screen.findByText('FormViewer stub')).toBeInTheDocument()
    expect(router.state.matches.at(-1)?.route.path).toBe('/form-view/instance/:instanceId')
  })

  it('redirects the legacy template preview URL and keeps the query string', async () => {
    const { router } = renderWithRouter(routes, { initialEntries: ['/form-view/abc?x=1'], user })

    await waitFor(() => expect(router.state.location.pathname).toBe('/form-view/template/abc'))
    expect(router.state.location.search).toBe('?x=1')
    expect(await screen.findByText('FormViewer stub')).toBeInTheDocument()
  })

  it.each(['/form-view/instance', '/form-view/template'])('returns 404 for the incomplete URL %s', async (url) => {
    renderWithRouter(routes, { initialEntries: [url], user })

    expect(await screen.findByRole('heading', { name: 'notFound.title' })).toBeInTheDocument()
  })

  it('uses the function form of lazy everywhere (object-form Component errors are swallowed in 8.4)', () => {
    const collectLazy = (routeList: RouteObject[]): unknown[] =>
      routeList.flatMap((route) => [...(route.lazy ? [route.lazy] : []), ...collectLazy(route.children ?? [])])

    const lazyDefinitions = collectLazy(routes)
    expect(lazyDefinitions.length).toBeGreaterThan(0)
    lazyDefinitions.forEach((lazy) => expect(typeof lazy).toBe('function'))
  })

  it('loads lazy routes before rendering them', async () => {
    renderWithRouter(routes, { initialEntries: ['/form-view/instance/42/print'], user })

    expect(await screen.findByText('FormPrintPreview stub')).toBeInTheDocument()
  })
})
