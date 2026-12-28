import { describe, expect, it } from 'vitest'
import type { Profile } from '@node-saml/node-saml'
import { resolveSamlIdentity } from '../modules/saml/samlAttributeMap.js'

const EPPN = 'urn:oid:1.3.6.1.4.1.5923.1.1.1.6'
const MAIL = 'urn:oid:0.9.2342.19200300.100.1.3'
const DISPLAY_NAME = 'urn:oid:2.16.840.1.113730.3.1.241'
const GIVEN_NAME = 'urn:oid:2.5.4.42'
const SN = 'urn:oid:2.5.4.4'
const OU = 'urn:oid:2.5.4.11'
const NIIF = 'urn:oid:1.3.6.1.4.1.99999.2.1'

describe('resolveSamlIdentity', () => {
  const profileOf = (attributes: Record<string, unknown>): Profile =>
    ({
      issuer: 'http://mock-idp',
      nameID: '',
      nameIDFormat: '',
      ...attributes,
    }) as unknown as Profile

  it('resolves OID-keyed eduID attributes', () => {
    const identity = resolveSamlIdentity(profileOf({
      nameID: 'anna-subject',
      [EPPN]: ['kovacs.anna@demo.hu'],
      [MAIL]: ['kovacs.anna@demo.hu'],
      [GIVEN_NAME]: ['Anna'],
      [SN]: ['Kovács'],
      [OU]: ['Humán erőforrás'],
      [NIIF]: ['DEMO-HR-001'],
    }))

    expect(identity).toMatchObject({
      eppn: 'kovacs.anna@demo.hu',
      email: 'kovacs.anna@demo.hu',
      firstName: 'Anna',
      lastName: 'Kovács',
      department: 'Humán erőforrás',
      niifPersonOrgID: 'DEMO-HR-001',
      nameID: 'anna-subject',
    })
  })

  it('resolves friendly-name attributes (pysaml2 style)', () => {
    const identity = resolveSamlIdentity(profileOf({
      nameID: 'bela-subject',
      eduPersonPrincipalName: 'nagy.bela@demo.hu',
      mail: 'nagy.bela@demo.hu',
      displayName: 'Nagy Béla',
      niifPersonOrgID: 'DEMO-DEV-002',
    }))

    expect(identity).toMatchObject({
      eppn: 'nagy.bela@demo.hu',
      email: 'nagy.bela@demo.hu',
      firstName: 'Béla',
      lastName: 'Nagy',
      niifPersonOrgID: 'DEMO-DEV-002',
    })
  })

  it('falls back to nameID and display name parts', () => {
    const identity = resolveSamlIdentity(profileOf({
      nameID: 'kiss.daniel@demo.hu',
      [DISPLAY_NAME]: ['Kiss Dániel'],
    }))

    expect(identity).toMatchObject({
      eppn: 'kiss.daniel@demo.hu',
      email: 'kiss.daniel@demo.hu',
      firstName: 'Dániel',
      lastName: 'Kiss',
    })
  })

  it('lower-cases the e-mail but keeps the ePPN unchanged', () => {
    const identity = resolveSamlIdentity(profileOf({
      [EPPN]: ['Kovacs.Anna@demo.hu'],
      [MAIL]: ['Kovacs.Anna@Demo.hu'],
    }))

    expect(identity).toMatchObject({
      eppn: 'Kovacs.Anna@demo.hu',
      email: 'kovacs.anna@demo.hu',
    })
  })

  it('returns null when neither ePPN nor e-mail is available', () => {
    expect(
      resolveSamlIdentity(profileOf({ nameID: 'no-mail-user' })),
    ).toBeNull()

    expect(
      resolveSamlIdentity(profileOf({ nameID: '' })),
    ).toBeNull()
  })
})
