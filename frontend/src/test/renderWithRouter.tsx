import { render, type RenderResult } from '@testing-library/react'
import { createMemoryRouter, type RouteObject } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { UserContext } from '../context/UserContext'
import { I18nContext, type I18nContextType } from '../i18n/context'
import { ProfileContext } from '../profile/ProfileContext'
import { ThemeProvider } from '../theme/ThemeContext'
import { ToastProvider } from '../context/ToastContext'
import type { Capability, User, UserContextType } from '../types'

export const createTestUser = (overrides: Partial<User> = {}): User => ({
  id: 'user-1',
  firstName: 'Teszt',
  lastName: 'Elek',
  name: 'Teszt Elek',
  email: 'teszt.elek@example.com',
  title: '',
  role: 'user',
  isActive: true,
  department: '',
  workflowGroups: [],
  workflowDepartments: [],
  workflowProjects: [],
  ...overrides,
})

/** Translation stub: returns the key, so assertions do not depend on copy. */
export const testI18n: I18nContextType = {
  locale: 'hu',
  setLocale: async () => true,
  t: (key) => key,
  availableLocales: ['hu', 'en'],
}

interface RenderWithRouterOptions {
  initialEntries?: string[]
  user?: User | null
  capabilities?: Capability[]
}

export const renderWithRouter = (
  routes: RouteObject[],
  { initialEntries = ['/'], user = null, capabilities = [] }: RenderWithRouterOptions = {},
): RenderResult & { router: ReturnType<typeof createMemoryRouter> } => {
  const router = createMemoryRouter(routes, { initialEntries })
  const userContext: UserContextType = {
    currentUser: user,
    currentUserId: user?.id ?? null,
    capabilities,
    refreshDirectory: async () => {},
    isLoading: false,
  }

  const result = render(
    <UserContext.Provider value={userContext}>
      <ProfileContext.Provider value={{ userId: user?.id ?? null, prefs: null, isLoaded: true, savePrefs: async () => true }}>
        <ThemeProvider>
          <I18nContext.Provider value={testI18n}>
            <ToastProvider>
              <RouterProvider router={router} />
            </ToastProvider>
          </I18nContext.Provider>
        </ThemeProvider>
      </ProfileContext.Provider>
    </UserContext.Provider>,
  )

  return { ...result, router }
}
