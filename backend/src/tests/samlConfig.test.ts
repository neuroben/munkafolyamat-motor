import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { listIdpEntities } from '../modules/saml/idpMetadata.js'
import { parseIdpMetadata } from '../modules/saml/samlConfig.js'
import { sanitizeReturnPath } from '../modules/saml/samlService.js'

const MOCK_METADATA_PATH = resolve(process.cwd(), '../mock-idp/metadata/idp-metadata.xml')

describe('parseIdpMetadata', () => {
  it('extracts entity id, SSO url and certificate from mock IdP metadata', () => {
    const xml = readFileSync(MOCK_METADATA_PATH, 'utf8')
    const parsed = parseIdpMetadata(xml)

    expect(parsed.entityId).toBe('http://localhost:8089/simplesaml/saml2/idp/metadata.php')
    expect(parsed.ssoUrl).toContain('http://localhost:8089/simplesaml/')
    expect(parsed.ssoUrl).toContain('singleSignOnService')
    expect(parsed.cert).toContain('-----BEGIN CERTIFICATE-----')
    expect(parsed.cert).toContain('-----END CERTIFICATE-----')
  })

  it('rejects metadata without entity id, SSO url or certificate', () => {
    expect(() => parseIdpMetadata('<md:EntityDescriptor/>')).toThrow()
  })

  const unprefixedMetadata = `
    <EntityDescriptor xmlns="urn:oasis:names:tc:SAML:2.0:metadata" entityID="https://idp.example.hu/idp">
      <IDPSSODescriptor>
        <KeyDescriptor use="encryption">
          <KeyInfo><X509Data><X509Certificate>ENCRYPTIONCERT</X509Certificate></X509Data></KeyInfo>
        </KeyDescriptor>
        <KeyDescriptor use="signing">
          <KeyInfo><X509Data><X509Certificate>
            SIGNING
            CERT
          </X509Certificate></X509Data></KeyInfo>
        </KeyDescriptor>
        <SingleSignOnService Location="https://idp.example.hu/post" Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST"/>
        <SingleSignOnService Location="https://idp.example.hu/redirect" Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect"/>
      </IDPSSODescriptor>
    </EntityDescriptor>`

  it('accepts unprefixed metadata and any attribute order', () => {
    const parsed = parseIdpMetadata(unprefixedMetadata)

    expect(parsed.entityId).toBe('https://idp.example.hu/idp')
    expect(parsed.ssoUrl).toBe('https://idp.example.hu/redirect')
  })

  it('uses the signing certificate, never an encryption-only one', () => {
    const parsed = parseIdpMetadata(unprefixedMetadata)

    expect(parsed.cert).toContain('SIGNINGCERT')
    expect(parsed.cert).not.toContain('ENCRYPTIONCERT')
  })

  it('accepts a key descriptor without a use attribute', () => {
    const parsed = parseIdpMetadata(unprefixedMetadata.replace('use="signing"', ''))

    expect(parsed.cert).toContain('SIGNINGCERT')
  })

  it('rejects metadata that only has an encryption certificate', () => {
    expect(() => parseIdpMetadata(unprefixedMetadata.replace('use="signing"', 'use="encryption"'))).toThrow()
  })

  const otherIdp = unprefixedMetadata.replaceAll('idp.example.hu', 'idp.other.hu').replace('SIGNING', 'OTHER')
  const serviceProvider = `
    <EntityDescriptor entityID="https://sp.example.hu/sp">
      <SPSSODescriptor><AssertionConsumerService Location="https://sp.example.hu/acs"/></SPSSODescriptor>
    </EntityDescriptor>`
  const aggregate = `<EntitiesDescriptor>${serviceProvider}${unprefixedMetadata}${otherIdp}</EntitiesDescriptor>`

  it('requires a choice in a federation aggregate instead of picking an arbitrary IdP', () => {
    expect(() => parseIdpMetadata(aggregate)).toThrow(expect.objectContaining({ code: 'SAML_IDP_ENTITY_REQUIRED' }))
  })

  it('selects one IdP of an aggregate by its entityID', () => {
    const parsed = parseIdpMetadata(aggregate, 'https://idp.other.hu/idp')

    expect(parsed.ssoUrl).toBe('https://idp.other.hu/redirect')
    expect(parsed.cert).toContain('OTHERCERT')
    expect(parsed.xml).not.toContain('idp.example.hu')
  })

  it('refuses an entityID the metadata does not list', () => {
    expect(() => parseIdpMetadata(aggregate, 'https://idp.missing.hu/idp'))
      .toThrow(expect.objectContaining({ code: 'SAML_IDP_ENTITY_NOT_FOUND' }))
  })

  it('lists only the identity providers of an aggregate', () => {
    expect(listIdpEntities(aggregate).map((entity) => entity.entityId)).toEqual([
      'https://idp.example.hu/idp',
      'https://idp.other.hu/idp',
    ])
  })

  it('picks the Hungarian display name when there is one', () => {
    const named = unprefixedMetadata.replace(
      '<IDPSSODescriptor>',
      '<IDPSSODescriptor><Extensions><mdui:UIInfo><mdui:DisplayName xml:lang="en">Example University</mdui:DisplayName>'
        + '<mdui:DisplayName xml:lang="hu">Példa Egyetem &amp; Kar</mdui:DisplayName></mdui:UIInfo></Extensions>',
    )

    expect(listIdpEntities(named)[0]?.displayName).toBe('Példa Egyetem & Kar')
  })
})

describe('sanitizeReturnPath', () => {
  it.each([
    [null, '/'],
    [undefined, '/'],
    ['', '/'],
    ['/tasks', '/tasks'],
    ['/form-view/instance/abc?x=1', '/form-view/instance/abc?x=1'],
    ['https://evil.example/phish', '/'],
    ['//evil.example/phish', '/'],
    ['javascript:alert(1)', '/'],
  ])('sanitizes %s to %s', (input, expected) => {
    expect(sanitizeReturnPath(input)).toBe(expected)
  })
})
