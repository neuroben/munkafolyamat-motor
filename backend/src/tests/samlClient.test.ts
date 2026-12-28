import { describe, expect, it } from 'vitest'
import { inflateRawSync, inflateSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SamlClient } from '../modules/saml/samlClient.js'
import { parseIdpMetadata } from '../modules/saml/samlConfig.js'
import { generateSelfSignedCertificate } from '../modules/saml/selfSignedCertificate.js'
import type { SamlConfig } from '../modules/saml/samlConfig.js'

const baseConfig: SamlConfig = {
  source: 'environment',
  enabled: true,
  publicBaseUrl: 'http://localhost:8088',
  spEntityId: 'http://localhost:8088/api/auth/saml/metadata',
  spAcsUrl: 'http://localhost:8088/api/auth/saml/acs',
  spMetadataUrl: 'http://localhost:8088/api/auth/saml/metadata',
  idpMetadataPath: '',
  idpMetadataUrl: '',
  idpMetadataXml: '',
  idpEntityId: '',
  idpSsoUrl: '',
  idpCert: '',
  spPrivateKey: '',
  spCertificate: '',
  jitProvisioning: true,
  frontendBaseUrl: 'http://localhost:8088',
  validateInResponseTo: false,
  loginButtonLabel: '',
}

const loadConfigWithMockIdp = (): SamlConfig => {
  const xml = readFileSync(resolve(process.cwd(), '../mock-idp/metadata/idp-metadata.xml'), 'utf8')
  const parsed = parseIdpMetadata(xml)
  return { ...baseConfig, idpEntityId: parsed.entityId, idpSsoUrl: parsed.ssoUrl, idpCert: parsed.cert }
}

const decodeAuthnRequest = (url: string): string => {
  const raw = new URL(url).searchParams.get('SAMLRequest') ?? ''
  const buffer = Buffer.from(raw, 'base64')
  try {
    return inflateRawSync(buffer).toString('utf8')
  } catch {
    return inflateSync(buffer).toString('utf8')
  }
}

describe('SamlClient login requests', () => {
  it('requests fresh authentication when forced', async () => {
    const client = new SamlClient(loadConfigWithMockIdp())

    const { url } = await client.getLoginUrl('relay-token', true)
    const xml = decodeAuthnRequest(url)

    expect(xml).toContain('ForceAuthn="true"')
  })

  it('omits ForceAuthn for regular logins', async () => {
    const client = new SamlClient(loadConfigWithMockIdp())

    const { url } = await client.getLoginUrl('relay-token', false)
    const xml = decodeAuthnRequest(url)

    expect(xml).not.toContain('ForceAuthn="true"')
  })

  it.each([true, false])('recognises the answer to its own request (forced: %s)', async (forceAuthn) => {
    const client = new SamlClient({ ...loadConfigWithMockIdp(), validateInResponseTo: true })
    const { url } = await client.getLoginUrl('relay-token', forceAuthn)
    const requestId = /\bID="([^"]+)"/.exec(decodeAuthnRequest(url))?.[1] ?? ''
    const respondTo = (id: string) => client.validateResponse(Buffer.from(
      `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="_r" Version="2.0" InResponseTo="${id}"/>`,
    ).toString('base64'))

    // The unsigned answer is refused either way, but only a foreign one for its request id.
    await expect(respondTo('_foreign')).rejects.toThrow('InResponseTo is not valid')
    await expect(respondTo(requestId)).rejects.toThrow(/signature/i)
  })
})

describe('SamlClient SP metadata', () => {
  it('is available before the IdP is configured or SSO is switched on', () => {
    const client = new SamlClient({ ...baseConfig, enabled: false })

    const xml = client.getMetadataXml()

    expect(xml).toContain('entityID="http://localhost:8088/api/auth/saml/metadata"')
    expect(xml).toContain('Location="http://localhost:8088/api/auth/saml/acs"')
  })

  it('publishes the SP certificate for signed requests', () => {
    const keyPair = generateSelfSignedCertificate('localhost', 30)
    const client = new SamlClient({ ...baseConfig, spPrivateKey: keyPair.privateKeyPem, spCertificate: keyPair.certificatePem })

    const xml = client.getMetadataXml().replace(/\s/g, '')

    expect(xml).toContain('AuthnRequestsSigned="true"')
    expect(xml).toContain(keyPair.certificatePem.replace(/-----[A-Z ]+-----|\s/g, ''))
    expect(xml).not.toContain('PRIVATEKEY')
  })
})
