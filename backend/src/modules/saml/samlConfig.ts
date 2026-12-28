import { readFileSync } from 'node:fs'
import { parseIdpMetadata } from './idpMetadata.js'

export { parseIdpMetadata, type ParsedIdpMetadata } from './idpMetadata.js'

export type SamlConfigSource = 'environment' | 'database'

export interface SamlConfig {
  source: SamlConfigSource
  enabled: boolean
  publicBaseUrl: string
  spEntityId: string
  spAcsUrl: string
  spMetadataUrl: string
  idpMetadataPath: string
  idpMetadataUrl: string
  idpMetadataXml: string
  idpEntityId: string
  idpSsoUrl: string
  idpCert: string
  spPrivateKey: string
  spCertificate: string
  jitProvisioning: boolean
  frontendBaseUrl: string
  validateInResponseTo: boolean
  loginButtonLabel: string
}

export const DEFAULT_PUBLIC_BASE_URL = 'http://localhost:8088'

export const ACS_PATH = '/api/auth/saml/acs'
export const SP_METADATA_PATH = '/api/auth/saml/metadata'

export const normalizePublicBaseUrl = (value: string): string => value.trim().replace(/\/+$/, '')

export const spUrlsFor = (publicBaseUrl: string): { spAcsUrl: string; spMetadataUrl: string } => {
  const base = normalizePublicBaseUrl(publicBaseUrl)
  return { spAcsUrl: `${base}${ACS_PATH}`, spMetadataUrl: `${base}${SP_METADATA_PATH}` }
}

const readOptionalFile = (path: string): string => {
  const normalized = path.trim()
  if (!normalized) {
    return ''
  }

  try {
    return readFileSync(normalized, 'utf8')
  } catch {
    return ''
  }
}

const parseBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined) {
    return fallback
  }

  const normalized = value.trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true
  }

  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false
  }

  return fallback
}

/**
 * The SSO configuration from the environment and the mounted key files. It is
 * used until a superadmin saves the configuration on the admin page.
 */
export const loadSamlConfig = (environment: NodeJS.ProcessEnv = process.env): SamlConfig => {
  const enabled = parseBoolean(environment.SAML_ENABLED, false)
  const idpMetadataPath = String(environment.SAML_IDP_METADATA_PATH ?? '').trim()

  let parsed: ReturnType<typeof parseIdpMetadata> | null = null
  if (idpMetadataPath) {
    try {
      parsed = parseIdpMetadata(readFileSync(idpMetadataPath, 'utf8'))
    } catch (error) {
      if (enabled) {
        throw error
      }
    }
  }

  const frontendBaseUrl = normalizePublicBaseUrl(String(environment.SAML_FRONTEND_BASE_URL ?? DEFAULT_PUBLIC_BASE_URL))
  const derived = spUrlsFor(frontendBaseUrl)

  return {
    source: 'environment',
    enabled,
    publicBaseUrl: frontendBaseUrl,
    spEntityId: String(environment.SAML_SP_ENTITY_ID ?? derived.spMetadataUrl).trim(),
    spAcsUrl: String(environment.SAML_SP_ACS_URL ?? derived.spAcsUrl).trim(),
    spMetadataUrl: String(environment.SAML_SP_METADATA_URL ?? derived.spMetadataUrl).trim(),
    idpMetadataPath,
    idpMetadataUrl: '',
    idpMetadataXml: parsed?.xml ?? '',
    idpEntityId: parsed?.entityId ?? '',
    idpSsoUrl: parsed?.ssoUrl ?? '',
    idpCert: parsed?.cert ?? '',
    spPrivateKey: readOptionalFile(String(environment.SAML_SP_PRIVATE_KEY_PATH ?? '.certs-saml/sp.key')),
    spCertificate: readOptionalFile(String(environment.SAML_SP_CERT_PATH ?? '.certs-saml/sp.crt')),
    jitProvisioning: parseBoolean(environment.SAML_JIT_PROVISIONING, true),
    frontendBaseUrl,
    validateInResponseTo: parseBoolean(environment.SAML_VALIDATE_IN_RESPONSE_TO, false),
    loginButtonLabel: '',
  }
}

/** SSO is offered on the login page only when the IdP is known as well. */
export const isSamlReady = (config: SamlConfig): boolean =>
  config.enabled && config.idpSsoUrl !== '' && config.idpCert.trim() !== ''
