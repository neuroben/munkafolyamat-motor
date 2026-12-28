import { X509Certificate } from 'node:crypto'
import { AppError } from '../../shared/errors.js'
import { listIdpEntities, parseIdpMetadata, type IdpEntitySummary } from './idpMetadata.js'
import { isSamlReady, normalizePublicBaseUrl, spUrlsFor, type SamlConfig } from './samlConfig.js'
import { generateSelfSignedCertificate } from './selfSignedCertificate.js'

export const SSO_CONFIG_KEY = 'sso.config'

const SP_CERT_VALID_DAYS = 1095
const METADATA_MAX_BYTES = 20 * 1024 * 1024
const METADATA_TIMEOUT_MS = 20 * 1000
const LOGIN_BUTTON_LABEL_MAX_LENGTH = 80

export interface SsoSettingsStore {
  readInternalSetting(key: string): Promise<string | null>
  writeInternalSetting(key: string, value: string, updatedBy: string): Promise<void>
}

/** The SSO configuration saved on the admin page (app_setting `sso.config`). */
interface StoredSsoConfig {
  enabled: boolean
  publicBaseUrl: string
  // Empty: the SP metadata URL is the entityID.
  spEntityId: string
  idpMetadataUrl: string
  idpEntityId: string
  idpMetadataXml: string
  spPrivateKey: string
  spCertificate: string
  jitProvisioning: boolean
  validateInResponseTo: boolean
  loginButtonLabel: string
  updatedAt: string
  updatedBy: string
}

export interface CertificateSummary {
  fingerprintSha256: string
  subject: string
  validTo: string
  expired: boolean
}

/** What the admin page shows. The SP private key never leaves the server. */
export interface SsoAdminView {
  source: SamlConfig['source']
  enabled: boolean
  ready: boolean
  publicBaseUrl: string
  spEntityId: string
  spEntityIdOverride: string
  spAcsUrl: string
  spMetadataUrl: string
  spCertificate: string
  spCertificateInfo: CertificateSummary | null
  spPrivateKeyPresent: boolean
  idpMetadataUrl: string
  idpEntityId: string
  idpSsoUrl: string
  idpCertificateInfo: CertificateSummary | null
  jitProvisioning: boolean
  validateInResponseTo: boolean
  loginButtonLabel: string
  updatedAt: string
  updatedBy: string
}

export interface SsoConfigUpdate {
  enabled?: unknown
  publicBaseUrl?: unknown
  spEntityId?: unknown
  idpMetadataUrl?: unknown
  idpMetadataXml?: unknown
  idpEntityId?: unknown
  refreshIdpMetadata?: unknown
  jitProvisioning?: unknown
  validateInResponseTo?: unknown
  loginButtonLabel?: unknown
}

const invalidInput = (field: string, message: string): AppError =>
  new AppError(400, 'SSO_CONFIG_INVALID', `${field}: ${message}`)

const readBoolean = (value: unknown, field: string): boolean => {
  if (typeof value !== 'boolean') {
    throw invalidInput(field, 'must be true or false.')
  }

  return value
}

const readText = (value: unknown, field: string): string => {
  if (value === null || value === undefined) {
    return ''
  }

  if (typeof value !== 'string') {
    throw invalidInput(field, 'must be text.')
  }

  return value.trim()
}

const isLocalHost = (hostname: string): boolean =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'

const parseUrl = (value: string, field: string): URL => {
  try {
    return new URL(value)
  } catch {
    throw invalidInput(field, 'must be an absolute URL.')
  }
}

// Users reach the application at this origin; plain HTTP only for local use.
const readPublicBaseUrl = (value: unknown): string => {
  const text = readText(value, 'publicBaseUrl')
  const url = parseUrl(text, 'publicBaseUrl')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost(url.hostname))) {
    throw invalidInput('publicBaseUrl', 'must use https (http is allowed for localhost only).')
  }

  if ((url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) {
    throw invalidInput('publicBaseUrl', 'must be the origin only, such as https://forms.example.edu.')
  }

  return normalizePublicBaseUrl(url.origin)
}

const readOptionalUri = (value: unknown, field: string): string => {
  const text = readText(value, field)
  if (text) {
    parseUrl(text, field)
  }

  return text
}

// The metadata decides which certificate is trusted, so it is fetched over
// HTTPS. Plain HTTP is allowed for local and single-label (container) hosts.
const assertMetadataUrlAllowed = (url: URL): void => {
  const internalHost = isLocalHost(url.hostname) || !url.hostname.includes('.')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && internalHost)) {
    throw invalidInput('idpMetadataUrl', 'must use https.')
  }
}

const readMetadataUrl = (value: unknown): string => {
  const text = readText(value, 'idpMetadataUrl')
  if (text) {
    assertMetadataUrlAllowed(parseUrl(text, 'idpMetadataUrl'))
  }

  return text
}

const readLoginButtonLabel = (value: unknown): string => {
  const text = readText(value, 'loginButtonLabel')
  if (text.length > LOGIN_BUTTON_LABEL_MAX_LENGTH) {
    throw invalidInput('loginButtonLabel', `must be at most ${LOGIN_BUTTON_LABEL_MAX_LENGTH} characters.`)
  }

  return text
}

const describeCertificate = (pem: string, now: Date): CertificateSummary | null => {
  if (!pem.trim()) {
    return null
  }

  try {
    const certificate = new X509Certificate(pem)
    return {
      fingerprintSha256: certificate.fingerprint256,
      subject: certificate.subject,
      validTo: certificate.validToDate.toISOString(),
      expired: certificate.validToDate.getTime() < now.getTime(),
    }
  } catch {
    return null
  }
}

const parseStored = (raw: string | null): StoredSsoConfig | null => {
  if (!raw) {
    return null
  }

  let value: Partial<StoredSsoConfig>
  try {
    value = JSON.parse(raw) as Partial<StoredSsoConfig>
  } catch {
    console.warn('[saml] The stored SSO configuration is not valid JSON; the environment configuration is used.')
    return null
  }

  const text = (field: unknown): string => (typeof field === 'string' ? field : '')
  return {
    enabled: value.enabled === true,
    publicBaseUrl: text(value.publicBaseUrl),
    spEntityId: text(value.spEntityId),
    idpMetadataUrl: text(value.idpMetadataUrl),
    idpEntityId: text(value.idpEntityId),
    idpMetadataXml: text(value.idpMetadataXml),
    spPrivateKey: text(value.spPrivateKey),
    spCertificate: text(value.spCertificate),
    jitProvisioning: value.jitProvisioning === true,
    validateInResponseTo: value.validateInResponseTo !== false,
    loginButtonLabel: text(value.loginButtonLabel),
    updatedAt: text(value.updatedAt),
    updatedBy: text(value.updatedBy),
  }
}

const toSamlConfig = (stored: StoredSsoConfig): SamlConfig => {
  const { spAcsUrl, spMetadataUrl } = spUrlsFor(stored.publicBaseUrl)

  let idp = { entityId: '', ssoUrl: '', cert: '' }
  if (stored.idpMetadataXml) {
    try {
      idp = parseIdpMetadata(stored.idpMetadataXml, stored.idpEntityId)
    } catch (error) {
      console.warn(`[saml] The stored IdP metadata is unusable: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  return {
    source: 'database',
    enabled: stored.enabled,
    publicBaseUrl: stored.publicBaseUrl,
    spEntityId: stored.spEntityId || spMetadataUrl,
    spAcsUrl,
    spMetadataUrl,
    idpMetadataPath: '',
    idpMetadataUrl: stored.idpMetadataUrl,
    idpMetadataXml: stored.idpMetadataXml,
    idpEntityId: idp.entityId,
    idpSsoUrl: idp.ssoUrl,
    idpCert: idp.cert,
    spPrivateKey: stored.spPrivateKey,
    spCertificate: stored.spCertificate,
    jitProvisioning: stored.jitProvisioning,
    frontendBaseUrl: stored.publicBaseUrl,
    validateInResponseTo: stored.validateInResponseTo,
    loginButtonLabel: stored.loginButtonLabel,
  }
}

/**
 * The SSO configuration a superadmin manages on the admin page. Until the
 * first save the environment configuration applies; the first save copies it,
 * including the mounted SP key pair, so a registered SP keeps working.
 */
export class SsoConfigService {
  private changeListener: () => void = () => {}

  constructor(
    private readonly store: SsoSettingsStore,
    private readonly environmentConfig: SamlConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  onChange(listener: () => void): void {
    this.changeListener = listener
  }

  async loadEffectiveConfig(): Promise<SamlConfig> {
    const stored = await this.readStored()
    return stored ? toSamlConfig(stored) : this.environmentConfig
  }

  async getAdminView(): Promise<SsoAdminView> {
    const stored = await this.readStored()
    return this.toAdminView(stored ? toSamlConfig(stored) : this.environmentConfig, stored)
  }

  /** Lists the IdPs of a metadata document without saving anything. */
  async previewIdpMetadata(input: { url?: unknown; xml?: unknown }): Promise<{ entities: IdpEntitySummary[] }> {
    const xml = readText(input.xml, 'idpMetadataXml')
    const entities = listIdpEntities(xml || (await this.fetchMetadata(readMetadataUrl(input.url))))
    if (entities.length === 0) {
      throw new AppError(400, 'SAML_IDP_METADATA_INVALID', 'The metadata describes no identity provider (IDPSSODescriptor).')
    }

    return { entities }
  }

  async update(input: SsoConfigUpdate, updatedBy: string): Promise<SsoAdminView> {
    const current = (await this.readStored()) ?? this.fromEnvironment()
    const next: StoredSsoConfig = { ...current }

    if (input.enabled !== undefined) next.enabled = readBoolean(input.enabled, 'enabled')
    if (input.publicBaseUrl !== undefined) next.publicBaseUrl = readPublicBaseUrl(input.publicBaseUrl)
    if (input.spEntityId !== undefined) next.spEntityId = readOptionalUri(input.spEntityId, 'spEntityId')
    if (input.jitProvisioning !== undefined) next.jitProvisioning = readBoolean(input.jitProvisioning, 'jitProvisioning')
    if (input.validateInResponseTo !== undefined) {
      next.validateInResponseTo = readBoolean(input.validateInResponseTo, 'validateInResponseTo')
    }
    if (input.loginButtonLabel !== undefined) next.loginButtonLabel = readLoginButtonLabel(input.loginButtonLabel)

    await this.applyIdpMetadata(next, current, input)

    if (next.enabled) {
      this.assertComplete(next)
    }

    await this.write({ ...next, updatedAt: this.now().toISOString(), updatedBy })
    return this.getAdminView()
  }

  /**
   * Replaces the SP key pair. The IdP trusts the registered certificate, so
   * the new SP metadata has to be registered again.
   */
  async generateSpKeyPair(updatedBy: string): Promise<SsoAdminView> {
    const current = (await this.readStored()) ?? this.fromEnvironment()
    const hostname = parseUrl(current.publicBaseUrl, 'publicBaseUrl').hostname
    const keyPair = generateSelfSignedCertificate(hostname, SP_CERT_VALID_DAYS, this.now())

    await this.write({
      ...current,
      spPrivateKey: keyPair.privateKeyPem,
      spCertificate: keyPair.certificatePem,
      updatedAt: this.now().toISOString(),
      updatedBy,
    })
    return this.getAdminView()
  }

  private async applyIdpMetadata(next: StoredSsoConfig, current: StoredSsoConfig, input: SsoConfigUpdate): Promise<void> {
    const pastedXml = readText(input.idpMetadataXml, 'idpMetadataXml')
    const url = input.idpMetadataUrl !== undefined ? readMetadataUrl(input.idpMetadataUrl) : current.idpMetadataUrl
    const entityId = input.idpEntityId !== undefined ? readText(input.idpEntityId, 'idpEntityId') : current.idpEntityId
    next.idpMetadataUrl = url

    let xml = ''
    if (pastedXml) {
      xml = pastedXml
    } else if (url && (input.refreshIdpMetadata === true || url !== current.idpMetadataUrl || entityId !== current.idpEntityId)) {
      xml = await this.fetchMetadata(url)
    } else if (entityId !== current.idpEntityId) {
      throw new AppError(400, 'SAML_IDP_METADATA_REQUIRED', 'A different IdP needs its metadata: give a URL or paste the XML.')
    } else {
      return
    }

    const parsed = parseIdpMetadata(xml, entityId)
    next.idpMetadataXml = parsed.xml
    next.idpEntityId = parsed.entityId
  }

  private assertComplete(config: StoredSsoConfig): void {
    const missing = [
      !config.publicBaseUrl && 'publicBaseUrl',
      !config.idpMetadataXml && 'IdP metadata',
      (!config.spPrivateKey || !config.spCertificate) && 'SP key pair',
    ].filter(Boolean)

    if (missing.length > 0) {
      throw new AppError(400, 'SSO_CONFIG_INCOMPLETE', `SSO cannot be switched on without: ${missing.join(', ')}.`)
    }
  }

  private async fetchMetadata(url: string): Promise<string> {
    if (!url) {
      throw new AppError(400, 'SAML_IDP_METADATA_REQUIRED', 'Give the IdP metadata URL or paste the XML.')
    }

    let response: Response
    try {
      response = await this.fetchImpl(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
        headers: { Accept: 'application/samlmetadata+xml, application/xml, text/xml' },
      })
    } catch (error) {
      throw new AppError(
        502,
        'SAML_IDP_METADATA_FETCH_FAILED',
        `The IdP metadata could not be downloaded: ${error instanceof Error ? error.message : String(error)}`,
      )
    }

    // A redirect must not lead to an address that would be refused directly.
    if (response.url) {
      assertMetadataUrlAllowed(new URL(response.url))
    }

    if (!response.ok) {
      throw new AppError(502, 'SAML_IDP_METADATA_FETCH_FAILED', `The IdP metadata URL answered HTTP ${response.status}.`)
    }

    const declaredLength = Number(response.headers.get('content-length') ?? '0')
    if (declaredLength > METADATA_MAX_BYTES) {
      throw new AppError(413, 'SAML_IDP_METADATA_TOO_LARGE', 'The IdP metadata is larger than 20 MB.')
    }

    const xml = await response.text()
    if (Buffer.byteLength(xml) > METADATA_MAX_BYTES) {
      throw new AppError(413, 'SAML_IDP_METADATA_TOO_LARGE', 'The IdP metadata is larger than 20 MB.')
    }

    return xml
  }

  private fromEnvironment(): StoredSsoConfig {
    const environment = this.environmentConfig
    const derived = spUrlsFor(environment.publicBaseUrl)
    return {
      enabled: environment.enabled,
      publicBaseUrl: environment.publicBaseUrl,
      spEntityId: environment.spEntityId === derived.spMetadataUrl ? '' : environment.spEntityId,
      idpMetadataUrl: '',
      idpEntityId: environment.idpEntityId,
      idpMetadataXml: environment.idpMetadataXml,
      spPrivateKey: environment.spPrivateKey,
      spCertificate: environment.spCertificate,
      // Without an SSO environment the strict defaults apply: no automatic
      // accounts, and responses must answer a request of this server.
      jitProvisioning: environment.enabled ? environment.jitProvisioning : false,
      validateInResponseTo: environment.enabled ? environment.validateInResponseTo : true,
      loginButtonLabel: '',
      updatedAt: '',
      updatedBy: '',
    }
  }

  private async readStored(): Promise<StoredSsoConfig | null> {
    return parseStored(await this.store.readInternalSetting(SSO_CONFIG_KEY))
  }

  private async write(config: StoredSsoConfig): Promise<void> {
    await this.store.writeInternalSetting(SSO_CONFIG_KEY, JSON.stringify(config), config.updatedBy)
    this.changeListener()
  }

  private toAdminView(config: SamlConfig, stored: StoredSsoConfig | null): SsoAdminView {
    const now = this.now()
    return {
      source: config.source,
      enabled: config.enabled,
      ready: isSamlReady(config),
      publicBaseUrl: config.publicBaseUrl,
      spEntityId: config.spEntityId,
      spEntityIdOverride: config.spEntityId === config.spMetadataUrl ? '' : config.spEntityId,
      spAcsUrl: config.spAcsUrl,
      spMetadataUrl: config.spMetadataUrl,
      spCertificate: config.spCertificate,
      spCertificateInfo: describeCertificate(config.spCertificate, now),
      spPrivateKeyPresent: config.spPrivateKey.trim() !== '',
      idpMetadataUrl: config.idpMetadataUrl,
      idpEntityId: config.idpEntityId,
      idpSsoUrl: config.idpSsoUrl,
      idpCertificateInfo: describeCertificate(config.idpCert, now),
      jitProvisioning: config.jitProvisioning,
      validateInResponseTo: config.validateInResponseTo,
      loginButtonLabel: config.loginButtonLabel,
      updatedAt: stored?.updatedAt ?? '',
      updatedBy: stored?.updatedBy ?? '',
    }
  }
}
