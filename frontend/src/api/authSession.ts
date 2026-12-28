import type { Capability } from '../types'
import { throwApiError } from '../utils/apiError'
import { gatewayFetch, gatewayJson } from './httpClient'

interface AuthSessionPayload {
  authenticated?: boolean
  userId?: unknown
  capabilities?: unknown
}

export interface CurrentSession {
  userId: string
  capabilities: Capability[]
}

export const getCurrentSession = async (): Promise<CurrentSession | null> => {
  const payload = await gatewayJson<AuthSessionPayload>('/auth/me', 'Session fetch failed', {
    method: 'GET',
  })

  const userId = typeof payload.userId === 'string' ? payload.userId.trim() : ''
  if (!payload.authenticated || !userId) {
    return null
  }

  return {
    userId,
    capabilities: Array.isArray(payload.capabilities) ? payload.capabilities as Capability[] : [],
  }
}

/** The superadmin's sign-in; everyone else signs in through SSO. */
export const loginWithPassword = async (email: string, password: string, remember: boolean): Promise<void> => {
  const response = await gatewayFetch('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, remember }),
  })

  if (!response.ok) {
    await throwApiError(response, 'Login failed')
  }
}

export const logoutCurrentSession = async (): Promise<void> => {
  const response = await gatewayFetch('/auth/logout', {
    method: 'POST',
  })

  if (!response.ok) {
    await throwApiError(response, 'Logout failed')
  }
}
