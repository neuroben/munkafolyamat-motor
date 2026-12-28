import { gatewayJson } from './httpClient'

export interface AuthConfig {
  ssoEnabled: boolean
  // Empty: the login page shows its own default text.
  ssoButtonLabel: string
  passwordLoginEnabled: boolean
}

let cachedConfig: AuthConfig | null = null
let pendingConfig: Promise<AuthConfig> | null = null

export const getAuthConfig = (): Promise<AuthConfig> => {
  if (cachedConfig) {
    return Promise.resolve(cachedConfig)
  }

  if (!pendingConfig) {
    pendingConfig = gatewayJson<Partial<AuthConfig>>('/auth/config', 'Auth config fetch failed', {
      method: 'GET',
    })
      .then((config) => {
        cachedConfig = {
          ssoEnabled: config.ssoEnabled === true,
          ssoButtonLabel: typeof config.ssoButtonLabel === 'string' ? config.ssoButtonLabel : '',
          passwordLoginEnabled: config.passwordLoginEnabled === true,
        }
        return cachedConfig
      })
      .finally(() => {
        pendingConfig = null
      })
  }

  return pendingConfig
}

export const refreshAuthConfig = (): Promise<AuthConfig> => {
  cachedConfig = null
  return getAuthConfig()
}
