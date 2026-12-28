import { AppError } from '../../shared/errors.js'

export interface ParsedIdpMetadata {
  entityId: string
  ssoUrl: string
  cert: string
  // The EntityDescriptor of the selected IdP, without the rest of an aggregate.
  xml: string
}

export interface IdpEntitySummary {
  entityId: string
  displayName: string
  ssoUrl: string
}

const HTTP_REDIRECT_BINDING = 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect'
const MAX_LISTED_ENTITIES = 5000

// Real-world metadata may use any namespace prefix, or none at all.
const elementName = (name: string): string => `(?:[\\w.-]+:)?${name}`

const readAttribute = (tag: string, name: string): string =>
  tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`))?.[1]?.trim() ?? ''

const decodeXmlText = (value: string): string =>
  value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()

const invalidMetadata = (message: string): AppError => new AppError(400, 'SAML_IDP_METADATA_INVALID', message)

const findSigningCertificate = (xml: string): string => {
  const keyDescriptors = xml.matchAll(
    new RegExp(`<${elementName('KeyDescriptor')}\\b([^>]*)>([\\s\\S]*?)</${elementName('KeyDescriptor')}>`, 'g'),
  )

  for (const [, attributes = '', body = ''] of keyDescriptors) {
    // A descriptor without `use` is valid for both signing and encryption.
    if (readAttribute(attributes, 'use') === 'encryption') {
      continue
    }

    const certificate = body.match(
      new RegExp(`<${elementName('X509Certificate')}>([^<]+)</${elementName('X509Certificate')}>`),
    )
    if (certificate?.[1]) {
      return certificate[1].replace(/\s+/g, '')
    }
  }

  return ''
}

const findRedirectSsoUrl = (xml: string): string => {
  const ssoTags = xml.match(new RegExp(`<${elementName('SingleSignOnService')}\\b[^>]*>`, 'g')) ?? []
  const redirectTag = ssoTags.find((tag) => readAttribute(tag, 'Binding') === HTTP_REDIRECT_BINDING) ?? ''
  return readAttribute(redirectTag, 'Location')
}

const findDisplayName = (xml: string): string => {
  const names = [...xml.matchAll(
    new RegExp(`<${elementName('(?:DisplayName|OrganizationDisplayName)')}\\b([^>]*)>([^<]*)<`, 'g'),
  )].map(([, attributes = '', text = '']) => ({ lang: readAttribute(attributes, 'xml:lang'), text: decodeXmlText(text) }))

  return (names.find((name) => name.lang === 'hu') ?? names.find((name) => name.lang === 'en') ?? names[0])?.text ?? ''
}

// Entity descriptors never nest, so the first closing tag ends each one.
const listIdpEntityBlocks = (xml: string): Array<{ entityId: string; xml: string }> => {
  const blocks = xml.matchAll(
    new RegExp(`<${elementName('EntityDescriptor')}\\b[^>]*>[\\s\\S]*?</${elementName('EntityDescriptor')}>`, 'g'),
  )

  const idps: Array<{ entityId: string; xml: string }> = []
  for (const [block] of blocks) {
    if (!new RegExp(`<${elementName('IDPSSODescriptor')}\\b`).test(block)) {
      continue
    }

    const openingTag = block.match(new RegExp(`^<${elementName('EntityDescriptor')}\\b[^>]*>`))?.[0] ?? ''
    const entityId = readAttribute(openingTag, 'entityID')
    if (entityId) {
      idps.push({ entityId, xml: block })
    }
  }

  return idps
}

const toPemCertificate = (body: string): string =>
  `-----BEGIN CERTIFICATE-----\n${body.replace(/.{64}/g, '$&\n').replace(/\n$/, '')}\n-----END CERTIFICATE-----\n`

/** Lists the identity providers of a single IdP or a federation aggregate. */
export const listIdpEntities = (xml: string): IdpEntitySummary[] =>
  listIdpEntityBlocks(xml)
    .slice(0, MAX_LISTED_ENTITIES)
    .map((block) => ({
      entityId: block.entityId,
      displayName: findDisplayName(block.xml),
      ssoUrl: findRedirectSsoUrl(block.xml),
    }))

/**
 * Reads the IdP that signs in the users. A federation aggregate lists many
 * IdPs: then `entityId` selects one of them.
 */
export const parseIdpMetadata = (xml: string, entityId = ''): ParsedIdpMetadata => {
  const idps = listIdpEntityBlocks(xml)
  const wantedEntityId = entityId.trim()

  const selected = wantedEntityId ? idps.find((idp) => idp.entityId === wantedEntityId) : idps.length === 1 ? idps[0] : undefined
  if (!selected) {
    if (wantedEntityId) {
      throw new AppError(400, 'SAML_IDP_ENTITY_NOT_FOUND', `The metadata has no identity provider "${wantedEntityId}".`)
    }

    throw idps.length === 0
      ? invalidMetadata('The metadata describes no identity provider (IDPSSODescriptor).')
      : new AppError(
        400,
        'SAML_IDP_ENTITY_REQUIRED',
        `The metadata lists ${idps.length} identity providers: select one by its entityID.`,
      )
  }

  const ssoUrl = findRedirectSsoUrl(selected.xml)
  const certBody = findSigningCertificate(selected.xml)
  if (!ssoUrl || !certBody) {
    throw invalidMetadata('The identity provider must have an HTTP-Redirect SSO URL and a signing certificate.')
  }

  return {
    entityId: selected.entityId,
    ssoUrl,
    cert: toPemCertificate(certBody),
    xml: selected.xml,
  }
}
