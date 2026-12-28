import type { FC } from 'react'
import { Outlet, ScrollRestoration } from 'react-router'
import DocumentTitle from './DocumentTitle'
import NavigationProgress from './NavigationProgress'

/**
 * Top-level route element shared by every page (app shell, login, print).
 * `ScrollRestoration` scrolls new pages to the top and restores the previous
 * position on back/forward navigation.
 */
const RootLayout: FC = () => (
  <>
    <NavigationProgress />
    <DocumentTitle />
    <ScrollRestoration />
    <Outlet />
  </>
)

export default RootLayout
