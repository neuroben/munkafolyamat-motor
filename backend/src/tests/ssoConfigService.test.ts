import { X509Certificate, createPrivateKey } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { loadSamlConfig, type SamlConfig } from '../modules/saml/samlConfig.js'
import { ReloadingSamlRuntime } from '../modules/saml/samlRuntime.js'
import type { SamlClient } from '../modules/saml/samlClient.js'
import { generateSelfSignedCertificate } from '../modules/saml/selfSignedCertificate.js'
import { SSO_CONFIG_KEY, SsoConfigService, type SsoSettingsStore } from '../modules/saml/ssoConfigService.js'

const MOCK_METADATA = readFileSync(resolve(process.cwd(), '../mock-idp/metadata/idp-metadata.xml'), 'utf8')
const MOCK_ENTITY_ID = 'http://localhost:8089/simplesaml/saml2/idp/metadata.php'

const SP_ENTITY = '<EntityDescriptor entityID="https://sp.example.edu/sp"><SPSSODescriptor/></EntityDescriptor>'
const AGGREGATE = `<EntitiesDescriptor>${SP_ENTITY}${MOCK_METADATA.replace(/<\?xml[^>]*>/, '')}${
  MOCK_METADATA.replace(/<\?xml[^>]*>/, '').replaceAll(MOCK_ENTITY_ID, 'https://idp.other.edu/idp')
}</EntitiesDescriptor>`

const environmentConfig = (overrides: NodeJS.ProcessEnv = {}): SamlConfig => loadSamlConfig({
  SAML_SP_PRIVATE_KEY_PATH: '',
  SAML_SP_CERT_PATH: '',
  ...overrides,
})

const createStore = (initial: string | null = null) => {
  let value = initial
  const store: SsoSettingsStore & { writes: number } = {
    writes: 0,
    readInternalSetting: vi.fn(async (key: string) => (key === SSO_CONFIG_KEY ? value : null)),
    writeInternalSetting: vi.fn(async (_key: string, next: string) => {
      value = next
      store.writes += 1
    }),
  }
  return { store, stored: () => (value ? JSON.parse(value) as Record<string, unknown> : null) }
}

const fakeFetch = (body: string, init: { status?: number; url?: string } = {}) =>
  vi.fn(async (url: string) => ({
    ok: (init.status ?? 200) < 400,
    status: init.status ?? 200,
    url: init.url ?? url,
    headers: new Headers(),
    text: async () => body,
  })) as unknown as typeof fetch

describe('generateSelfSignedCertificate', () => {
  it('creates a certificate that belongs to the key and names the host', () => {
    const now = new Date('2026-11-08T10:00:00Z')
    const { privateKeyPem, certificatePem } = generateSelfSignedCertificate('forms.example.edu', 1095, now)
    const certificate = new X509Certificate(certificatePem)

    expect(certificate.subject).toBe('CN=forms.example.edu')
    expect(certificate.issuer).toBe('CN=forms.example.edu')
    expect(certificate.checkPrivateKey(createPrivateKey(privateKeyPem))).toBe(true)
    expect(certificate.verify(certificate.publicKey)).toBe(true)
    expect(certificate.publicKey.asymmetricKeyDetails?.modulusLength).toBe(3072)
    expect(certificate.validToDate.toISOString()).toBe('2029-11-07T10:00:00.000Z')
  })
})

describe('SsoConfigService', () => {
  it('shows the environment configuration until the first save', async () => {
    const { store } = createStore()
    const service = new SsoConfigService(store, environmentConfig({
      SAML_ENABLED: 'true',
      SAML_IDP_METADATA_PATH: resolve(process.cwd(), '../mock-idp/metadata/idp-metadata.xml'),
    }))

    const view = await service.getAdminView()

    expect(view).toMatchObject({
      source: 'environment',
      enabled: true,
      ready: true,
      idpEntityId: MOCK_ENTITY_ID,
      spMetadataUrl: 'http://localhost:8088/api/auth/saml/metadata',
    })
    expect(view.idpCertificateInfo?.fingerprintSha256).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/)
  })

  it('refuses to switch SSO on while a part is missing', async () => {
    const { store } = createStore()
    const service = new SsoConfigService(store, environmentConfig())

    await expect(service.update({ enabled: true, idpMetadataXml: MOCK_METADATA }, 'root')).rejects.toMatchObject({
      code: 'SSO_CONFIG_INCOMPLETE',
      message: expect.stringContaining('SP key pair'),
    })
    expect(store.writes).toBe(0)
  })

  it('sets up SSO completely from the admin page', async () => {
    const { store, stored } = createStore()
    const onChange = vi.fn()
    const service = new SsoConfigService(store, environmentConfig())
    service.onChange(onChange)

    await service.update({ publicBaseUrl: 'https://forms.example.edu/' }, 'root')
    const withKey = await service.generateSpKeyPair('root')
    expect(withKey.spCertificateInfo?.subject).toBe('CN=forms.example.edu')
    expect(withKey).not.toHaveProperty('spPrivateKey')
    expect(withKey.spPrivateKeyPresent).toBe(true)

    const view = await service.update({
      enabled: true,
      idpMetadataXml: MOCK_METADATA,
      jitProvisioning: false,
      loginButtonLabel: 'Bejelentkezés eduID-val',
    }, 'root')

    expect(view).toMatchObject({
      source: 'database',
      enabled: true,
      ready: true,
      spEntityId: 'https://forms.example.edu/api/auth/saml/metadata',
      spAcsUrl: 'https://forms.example.edu/api/auth/saml/acs',
      idpEntityId: MOCK_ENTITY_ID,
      loginButtonLabel: 'Bejelentkezés eduID-val',
      updatedBy: 'root',
    })
    expect(onChange).toHaveBeenCalledTimes(3)
    expect(stored()?.spPrivateKey).toContain('BEGIN PRIVATE KEY')

    const effective = await service.loadEffectiveConfig()
    expect(effective.frontendBaseUrl).toBe('https://forms.example.edu')
    expect(effective.idpSsoUrl).toContain('singleSignOnService')
  })

  it('keeps the mounted SP key pair on the first save', async () => {
    const keyPair = generateSelfSignedCertificate('forms.example.edu', 30)
    const { store, stored } = createStore()
    const service = new SsoConfigService(store, { ...environmentConfig(), spPrivateKey: keyPair.privateKeyPem, spCertificate: keyPair.certificatePem })

    await service.update({ loginButtonLabel: 'Belépés' }, 'root')

    expect(stored()).toMatchObject({ spPrivateKey: keyPair.privateKeyPem, spCertificate: keyPair.certificatePem })
  })

  it.each([
    ['http://forms.example.edu', 'https'],
    ['https://forms.example.edu/app', 'origin only'],
    ['forms.example.edu', 'absolute URL'],
  ])('rejects the public address %s', async (publicBaseUrl, reason) => {
    const service = new SsoConfigService(createStore().store, environmentConfig())

    await expect(service.update({ publicBaseUrl }, 'root')).rejects.toMatchObject({
      code: 'SSO_CONFIG_INVALID',
      message: expect.stringContaining(reason),
    })
  })

  it('downloads an aggregate and keeps only the selected IdP', async () => {
    const { store, stored } = createStore()
    const fetchImpl = fakeFetch(AGGREGATE)
    const service = new SsoConfigService(store, environmentConfig(), fetchImpl)

    const preview = await service.previewIdpMetadata({ url: 'https://metadata.eduid.hu/current/href.xml' })
    expect(preview.entities.map((entity) => entity.entityId)).toEqual([MOCK_ENTITY_ID, 'https://idp.other.edu/idp'])

    const view = await service.update({
      idpMetadataUrl: 'https://metadata.eduid.hu/current/href.xml',
      idpEntityId: 'https://idp.other.edu/idp',
    }, 'root')

    expect(view.idpEntityId).toBe('https://idp.other.edu/idp')
    expect(stored()?.idpMetadataXml).not.toContain(MOCK_ENTITY_ID)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('downloads the metadata again only when asked or when the source changes', async () => {
    const fetchImpl = fakeFetch(MOCK_METADATA)
    const service = new SsoConfigService(createStore().store, environmentConfig(), fetchImpl)
    const url = 'https://idp.example.edu/metadata'

    await service.update({ idpMetadataUrl: url }, 'root')
    await service.update({ idpMetadataUrl: url, loginButtonLabel: 'Belépés' }, 'root')
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    await service.update({ idpMetadataUrl: url, refreshIdpMetadata: true }, 'root')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['http://metadata.example.edu/idp.xml', undefined],
    ['https://metadata.example.edu/idp.xml', 'http://metadata.example.edu/idp.xml'],
  ])('fetches metadata over HTTPS only (%s, redirected to %s)', async (url, redirectedTo) => {
    const service = new SsoConfigService(
      createStore().store,
      environmentConfig(),
      fakeFetch(MOCK_METADATA, { url: redirectedTo }),
    )

    await expect(service.update({ idpMetadataUrl: url }, 'root')).rejects.toMatchObject({
      message: expect.stringContaining('must use https'),
    })
  })

  it('allows plain HTTP for a local container host', async () => {
    const service = new SsoConfigService(createStore().store, environmentConfig(), fakeFetch(MOCK_METADATA))

    await expect(service.previewIdpMetadata({ url: 'http://mock-idp/simplesaml/saml2/idp/metadata.php' }))
      .resolves.toMatchObject({ entities: [expect.objectContaining({ entityId: MOCK_ENTITY_ID })] })
  })

  it('reports a failing metadata URL', async () => {
    const service = new SsoConfigService(createStore().store, environmentConfig(), fakeFetch('', { status: 404 }))

    await expect(service.previewIdpMetadata({ url: 'https://idp.example.edu/metadata' })).rejects.toMatchObject({
      statusCode: 502,
      code: 'SAML_IDP_METADATA_FETCH_FAILED',
    })
  })
})

describe('ReloadingSamlRuntime', () => {
  it('rebuilds the client only when the configuration changes', async () => {
    let now = 0
    let config = environmentConfig()
    const createClient = vi.fn(() => ({}) as SamlClient)
    const runtime = new ReloadingSamlRuntime(async () => config, createClient, () => now)

    const first = await runtime.get()
    now = 61 * 1000
    expect((await runtime.get()).client).toBe(first.client)

    config = { ...config, loginButtonLabel: 'Belépés' }
    runtime.invalidate()
    const second = await runtime.get()

    expect(second.config.loginButtonLabel).toBe('Belépés')
    expect(second.client).not.toBe(first.client)
    expect(createClient).toHaveBeenCalledTimes(2)
  })

  it('keeps the last configuration while the store is unavailable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const load = vi.fn<() => Promise<SamlConfig>>()
      .mockResolvedValueOnce(environmentConfig())
      .mockRejectedValueOnce(new Error('directus down'))
    const runtime = new ReloadingSamlRuntime(load, () => ({}) as SamlClient)

    const first = await runtime.get()
    runtime.invalidate()

    await expect(runtime.get()).resolves.toBe(first)
    warn.mockRestore()
  })
})
