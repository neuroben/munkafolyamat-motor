import type { ComponentType } from 'react'
import { data, Outlet, redirect, type LoaderFunctionArgs, type RouteObject } from 'react-router'
import RequireAuth from '../components/RequireAuth'
import RequireCapability from '../components/RequireCapability'
import NotFound from '../pages/NotFound'
import StartInstance from '../pages/StartInstance'
import TaskList from '../pages/TaskList'
import TemplateList from '../pages/TemplateList'
import AppLayout from './AppLayout'
import type { RouteHandle } from './DocumentTitle'
import { paths, ROUTE_PATTERNS } from './paths'
import RootLayout from './RootLayout'
import RouteErrorBoundary from './RouteErrorBoundary'
import RouteFallback from './RouteFallback'

type TitleKey = `routeTitles.${string}`

const title = (titleKey: TitleKey): RouteHandle => ({ titleKey })

/**
 * Route-level code splitting. Unlike `React.lazy` + `<Suspense>`, the router
 * downloads the chunk *before* committing the navigation, so the current page
 * stays on screen (with the top progress bar) instead of flashing a spinner.
 * `hydrateFallbackElement` is only used when the app is opened directly on a
 * lazy route.
 *
 * Deliberately the *function* form of `lazy`: with react-router 8.4.0 a
 * rejected `lazy: { Component }` (object form, no loader) is swallowed and the
 * route renders blank, whereas the function form surfaces the import error to
 * the `errorElement` (covered by RouteErrorBoundary.test.tsx).
 */
const lazyPage = (load: () => Promise<{ default: ComponentType }>) => ({
  lazy: async () => ({ Component: (await load()).default }),
  hydrateFallbackElement: <RouteFallback />,
})

/** Segments that belong to the new URL scheme and must never be treated as a legacy template id. */
const RESERVED_FORM_VIEW_SEGMENTS = new Set(['instance', 'template'])

/**
 * `/form-view/:id` was the template preview URL before the v8 upgrade. It
 * overlapped with `/form-view/instance/:instanceId`, so the preview moved to
 * `/form-view/template/:templateId`. Old bookmarks keep working through this
 * redirect (query string preserved).
 */
export const legacyTemplateViewLoader = ({ params, request }: LoaderFunctionArgs) => {
  const legacyId = params.id?.trim() ?? ''
  if (!legacyId || RESERVED_FORM_VIEW_SEGMENTS.has(legacyId)) {
    throw data(null, { status: 404, statusText: 'Not Found' })
  }

  const { search } = new URL(request.url)
  return redirect(`${paths.templateView(legacyId)}${search}`)
}

export const routes: RouteObject[] = [
  {
    id: 'root',
    element: <RootLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        element: (
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        ),
        children: [
          {
            // Page-level errors render inside the shell, so the navbar stays usable.
            errorElement: <RouteErrorBoundary />,
            children: [
              { path: ROUTE_PATTERNS.templates, element: <TemplateList />, handle: title('routeTitles.templates') },
              { path: ROUTE_PATTERNS.tasks, element: <TaskList />, handle: title('routeTitles.tasks') },
              {
                element: (
                  <RequireCapability capability="templates:edit">
                    <Outlet />
                  </RequireCapability>
                ),
                children: [
                  {
                    path: ROUTE_PATTERNS.templateNew,
                    ...lazyPage(() => import('../pages/TemplateBuilder.tsx')),
                    handle: title('routeTitles.templateNew'),
                  },
                  {
                    path: ROUTE_PATTERNS.templateEdit,
                    ...lazyPage(() => import('../pages/TemplateBuilder.tsx')),
                    handle: title('routeTitles.templateEdit'),
                  },
                  {
                    path: ROUTE_PATTERNS.templatePermissions,
                    ...lazyPage(() => import('../pages/TemplatePermissions.tsx')),
                    handle: title('routeTitles.templatePermissions'),
                  },
                ],
              },
              {
                path: ROUTE_PATTERNS.templateView,
                ...lazyPage(() => import('../pages/FormViewer.tsx')),
                handle: title('routeTitles.templateView'),
              },
              {
                path: ROUTE_PATTERNS.instanceView,
                ...lazyPage(() => import('../pages/FormViewer.tsx')),
                handle: title('routeTitles.instanceView'),
              },
              {
                path: ROUTE_PATTERNS.workflowFileAccessDenied,
                ...lazyPage(() => import('../pages/WorkflowFileAccessDenied.tsx')),
                handle: title('routeTitles.workflowFileAccessDenied'),
              },
              { path: ROUTE_PATTERNS.instanceStart, element: <StartInstance />, handle: title('routeTitles.instanceStart') },
              {
                path: ROUTE_PATTERNS.instanceStartForTemplate,
                element: <StartInstance />,
                handle: title('routeTitles.instanceStart'),
              },
              {
                path: ROUTE_PATTERNS.profile,
                ...lazyPage(() => import('../pages/Profile.tsx')),
                handle: title('routeTitles.profile'),
              },
              {
                element: (
                  <RequireCapability capability="users:manage">
                    <Outlet />
                  </RequireCapability>
                ),
                children: [
                  {
                    path: ROUTE_PATTERNS.adminUsers,
                    ...lazyPage(() => import('../pages/AdminUsers.tsx')),
                    handle: title('routeTitles.adminUsers'),
                  },
                ],
              },
              { path: '*', element: <NotFound />, handle: title('routeTitles.notFound') },
            ],
          },
        ],
      },
      {
        path: ROUTE_PATTERNS.login,
        ...lazyPage(() => import('../pages/Login.tsx')),
        handle: title('routeTitles.login'),
      },
      {
        element: (
          <RequireAuth>
            <Outlet />
          </RequireAuth>
        ),
        children: [
          {
            path: ROUTE_PATTERNS.instancePrint,
            ...lazyPage(() => import('../pages/FormPrintPreview.tsx')),
            handle: title('routeTitles.instancePrint'),
          },
        ],
      },
      {
        path: ROUTE_PATTERNS.legacyTemplateView,
        loader: legacyTemplateViewLoader,
        hydrateFallbackElement: <RouteFallback />,
      },
    ],
  },
]
