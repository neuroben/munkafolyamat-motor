import { createBrowserRouter, isRouteErrorResponse, type ClientOnErrorFunction } from 'react-router'
import { FC } from 'react'

import { RouterProvider } from 'react-router/dom'
import { UserProvider } from './context/UserContext'
import { ToastProvider } from './context/ToastContext'
import { I18nProvider } from './i18n/I18nContext'
import { ProfileProvider } from './profile/ProfileContext'
import { routes } from './router/routes'
import { ThemeProvider } from './theme/ThemeContext'

import './App.css'


const router = createBrowserRouter(routes)

const reportRouterError: ClientOnErrorFunction = (error, info) => {
  if (isRouteErrorResponse(error) && error.status === 404) {
    return
  }

  console.error('[router]', info.pattern ?? info.location.pathname, error, info.errorInfo?.componentStack ?? '')
}

const App: FC = () => {
  return (
    <UserProvider>
      <ProfileProvider>
        <ThemeProvider>
          <I18nProvider>
            <ToastProvider>
              <RouterProvider router={router} onError={reportRouterError} />
            </ToastProvider>
          </I18nProvider>
        </ThemeProvider>
      </ProfileProvider>
    </UserProvider>
  )
}

export default App
