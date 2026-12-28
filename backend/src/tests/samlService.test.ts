import { describe, expect, it, vi } from 'vitest'
import type { Profile } from '@node-saml/node-saml'
import { AppError } from '../shared/errors.js'
import type { LoginAuditEntry, LoginAuditService } from '../modules/saml/loginAuditService.js'
import { SamlService } from '../modules/saml/samlService.js'
import { staticSamlRuntime } from '../modules/saml/samlRuntime.js'
import type { RelayStateStore } from '../modules/saml/relayStateStore.js'
import type { SamlClient } from '../modules/saml/samlClient.js'
import type { SamlConfig } from '../modules/saml/samlConfig.js'
import type { SamlUserService } from '../modules/saml/samlUserService.js'
import type { SessionCookieService } from '../modules/auth-core/sessionCookieService.js'

const config: SamlConfig = {
  source: 'environment',
  enabled: true,
  publicBaseUrl: 'http://localhost:8088',
  spEntityId: 'http://localhost:8088/api/auth/saml/metadata',
  spAcsUrl: 'http://localhost:8088/api/auth/saml/acs',
  spMetadataUrl: 'http://localhost:8088/api/auth/saml/metadata',
  idpMetadataPath: '',
  idpMetadataUrl: '',
  idpMetadataXml: '',
  idpEntityId: 'http://localhost:8089/simplesaml/saml2/idp/metadata.php',
  idpSsoUrl: 'http://localhost:8089/simplesaml/sso',
  idpCert: 'cert',
  spPrivateKey: '',
  spCertificate: '',
  jitProvisioning: true,
  frontendBaseUrl: 'http://localhost:8088',
  validateInResponseTo: false,
  loginButtonLabel: 'Bejelentkezés eduID-val',
}

const profile = {
  issuer: config.idpEntityId,
  nameID: 'anna-subject',
  'urn:oid:1.3.6.1.4.1.5923.1.1.1.6': ['kovacs.anna@demo.hu'],
  'urn:oid:0.9.2342.19200300.100.1.3': ['kovacs.anna@demo.hu'],
} as unknown as Profile

const createService = (overrides?: {
  validateResponse?: (response: string) => Promise<{ profile: Profile }>
  resolveUserId?: (identity: unknown) => Promise<{ userId: string; resolution: 'matched' | 'claimed' | 'jit_created' }>
  auditService?: { record: (entry: LoginAuditEntry) => Promise<void> } | null
}): {
  service: SamlService
  client: SamlClient
  relayStore: RelayStateStore
  auditEntries: LoginAuditEntry[]
} => {
  const client = {
    getLoginUrl: vi.fn(async (relayState: string) => ({ url: `${config.idpSsoUrl}?SAMLRequest=x&RelayState=${relayState}` })),
    validateResponse: vi.fn(overrides?.validateResponse ?? (async () => ({ profile }))),
    getMetadataXml: vi.fn(() => '<xml/>'),
  } as unknown as SamlClient

  const userService = {
    resolveUserId: vi.fn(overrides?.resolveUserId ?? (async () => ({ userId: 'user-anna', resolution: 'claimed' as const }))),
  } as unknown as SamlUserService

  const sessionCookieService = {
    issueUserSession: vi.fn(async (userId: string) => ({
      session: { sessionId: 'sess-1', userId, createdAt: '', expiresAt: '' },
      setCookieHeader: 'formworkflow_session=sess-1; Path=/; HttpOnly',
    })),
    clearSession: vi.fn(async () => ''),
  } as unknown as SessionCookieService

  const relayStore: RelayStateStore = {
    create: vi.fn(async () => 'relay-token-1'),
    consume: vi.fn(async (token: string) => (token === 'relay-token-1' ? { returnPath: '/tasks', remember: true } : null)),
  }

  const auditEntries: LoginAuditEntry[] = []
  const auditService = overrides && 'auditService' in overrides
    ? overrides.auditService
    : { record: vi.fn(async (entry: LoginAuditEntry) => { auditEntries.push(entry) }) }

  return {
    service: new SamlService(
      staticSamlRuntime(config, client),
      userService,
      sessionCookieService,
      relayStore,
      auditService as unknown as LoginAuditService | null,
    ),
    client,
    relayStore,
    auditEntries,
  }
}

describe('SamlService', () => {
  it('builds a login url carrying a relay token', async () => {
    const { service, client, relayStore } = createService()

    const url = await service.buildLoginUrl('/tasks', { remember: false, forceAuthn: true })

    expect(relayStore.create).toHaveBeenCalledWith({ returnPath: '/tasks', remember: false }, 300)
    expect(client.getLoginUrl).toHaveBeenCalledWith('relay-token-1', true)
    expect(url).toContain('RelayState=relay-token-1')
  })

  it('consumes a valid response into a session', async () => {
    const { service, client } = createService()

    const result = await service.consumeLoginResponse('base64response', 'relay-token-1')

    expect(client.validateResponse).toHaveBeenCalledWith('base64response')
    expect(result).toMatchObject({ userId: 'user-anna', returnPath: '/tasks' })
    expect(result.setCookieHeader).toContain('formworkflow_session=sess-1')
    await expect(service.buildPostLoginUrl(result)).resolves.toBe('http://localhost:8088/tasks')
  })

  it('offers SSO on the login page only with a known IdP', async () => {
    await expect(createService().service.getPublicConfig()).resolves.toEqual({
      ssoEnabled: true,
      ssoButtonLabel: 'Bejelentkezés eduID-val',
    })

    const withoutIdp = new SamlService(
      staticSamlRuntime({ ...config, idpCert: '' }, {} as SamlClient),
      {} as SamlUserService,
      {} as SessionCookieService,
      {} as RelayStateStore,
    )
    await expect(withoutIdp.getPublicConfig()).resolves.toMatchObject({ ssoEnabled: false })
  })

  it('rejects unknown relay tokens', async () => {
    const { service } = createService()

    await expect(service.consumeLoginResponse('base64response', 'stale-token')).rejects.toMatchObject({
      code: 'SAML_RELAY_EXPIRED',
    })
  })

  it('rejects responses without a usable identity', async () => {
    const { service } = createService({
      validateResponse: async () => ({
        profile: { issuer: config.idpEntityId, nameID: 'nameless' } as unknown as Profile,
      }),
    })

    await expect(service.consumeLoginResponse('base64response', 'relay-token-1')).rejects.toMatchObject({
      code: 'SAML_IDENTITY_MISSING',
    })
  })

  it('propagates unknown-user denials', async () => {
    const { service } = createService({
      resolveUserId: async () => {
        throw new AppError(403, 'SAML_USER_UNKNOWN', 'unknown')
      },
    })

    await expect(service.consumeLoginResponse('base64response', 'relay-token-1')).rejects.toMatchObject({
      code: 'SAML_USER_UNKNOWN',
    })
  })

  it('builds error redirects', async () => {
    const { service } = createService()

    await expect(service.buildErrorRedirect('saml_user_denied')).resolves.toBe('http://localhost:8088/login?error=saml_user_denied')
  })

  it('records successful logins with the resolution kind and request context', async () => {
    const { service, auditEntries } = createService({
      resolveUserId: async () => ({ userId: 'user-anna', resolution: 'claimed' }),
    })

    await service.consumeLoginResponse('base64response', 'relay-token-1', {
      ipAddress: '10.0.0.9',
      userAgent: 'TestBrowser/1.0',
    })

    expect(auditEntries).toHaveLength(1)
    expect(auditEntries[0]).toMatchObject({
      outcome: 'success',
      resolution: 'claimed',
      eppn: 'kovacs.anna@demo.hu',
      email: 'kovacs.anna@demo.hu',
      userId: 'user-anna',
      idpEntityId: config.idpEntityId,
      remember: true,
      ipAddress: '10.0.0.9',
      userAgent: 'TestBrowser/1.0',
    })
  })

  it('records denied logins without breaking the denial', async () => {
    const { service, auditEntries } = createService({
      resolveUserId: async () => {
        throw new AppError(403, 'SAML_USER_UNKNOWN', 'unknown')
      },
    })

    await expect(service.consumeLoginResponse('base64response', 'relay-token-1')).rejects.toMatchObject({
      code: 'SAML_USER_UNKNOWN',
    })
    expect(auditEntries).toHaveLength(1)
    expect(auditEntries[0]).toMatchObject({
      outcome: 'denied',
      resolution: 'rejected_unknown',
      errorCode: 'SAML_USER_UNKNOWN',
    })
  })

  it('records expired flows and invalid responses', async () => {
    const expired = createService()
    await expect(expired.service.consumeLoginResponse('base64response', 'stale-token')).rejects.toMatchObject({
      code: 'SAML_RELAY_EXPIRED',
    })
    expect(expired.auditEntries).toHaveLength(1)
    expect(expired.auditEntries[0]).toMatchObject({ outcome: 'error', resolution: 'expired_flow' })

    const invalid = createService({
      validateResponse: async () => {
        throw new Error('bad signature')
      },
    })
    await expect(invalid.service.consumeLoginResponse('base64response', 'relay-token-1')).rejects.toMatchObject({
      code: 'SAML_RESPONSE_INVALID',
    })
    expect(invalid.auditEntries).toHaveLength(1)
    expect(invalid.auditEntries[0]).toMatchObject({ outcome: 'error', resolution: 'invalid_response' })
  })

  it('works without an audit service', async () => {
    const { service } = createService({ auditService: null })

    const result = await service.consumeLoginResponse('base64response', 'relay-token-1')

    expect(result).toMatchObject({ userId: 'user-anna', returnPath: '/tasks' })
  })
})
