import type { Profile } from '@node-saml/node-saml'

export interface NormalizedSamlIdentity {
  eppn: string
  email: string
  firstName: string
  lastName: string
  displayName: string
  affiliation: string
  department: string
  niifPersonOrgID: string
  nameID: string
}

const ATTRIBUTE_CANDIDATES: Record<keyof Omit<NormalizedSamlIdentity, 'nameID'>, string[]> = {
  eppn: ['urn:oid:1.3.6.1.4.1.5923.1.1.1.6', 'eduPersonPrincipalName'],
  email: ['urn:oid:0.9.2342.19200300.100.1.3', 'mail', 'email'],
  firstName: ['urn:oid:2.5.4.42', 'givenName'],
  lastName: ['urn:oid:2.5.4.4', 'sn', 'surname'],
  displayName: ['urn:oid:2.16.840.1.113730.3.1.241', 'displayName'],
  affiliation: ['urn:oid:1.3.6.1.4.1.5923.1.1.1.1', 'eduPersonAffiliation'],
  department: ['urn:oid:2.5.4.11', 'ou', 'organizationalUnitName'],
  niifPersonOrgID: ['urn:oid:1.3.6.1.4.1.99999.2.1', 'niifPersonOrgID'],
}

const firstString = (value: unknown): string => {
  if (typeof value === 'string') {
    return value.trim()
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry === 'string' && entry.trim()) {
        return entry.trim()
      }
    }
  }

  return ''
}

const readAttribute = (profile: Profile, candidates: string[]): string => {
  const record = profile as unknown as Record<string, unknown>

  for (const candidate of candidates) {
    const direct = firstString(record[candidate])
    if (direct) {
      return direct
    }
  }

  return ''
}

const splitDisplayName = (displayName: string): { firstName: string; lastName: string } => {
  const parts = displayName.split(/\s+/).filter(Boolean)
  if (parts.length === 0) {
    return { firstName: '', lastName: '' }
  }

  if (parts.length === 1) {
    return { firstName: parts[0] ?? '', lastName: '' }
  }

  // Hungarian name order: "Family Given".
  return { firstName: parts.slice(1).join(' '), lastName: parts[0] ?? '' }
}

export const resolveSamlIdentity = (profile: Profile): NormalizedSamlIdentity | null => {
  const nameID = typeof profile.nameID === 'string' ? profile.nameID.trim() : ''

  const eppn = readAttribute(profile, ATTRIBUTE_CANDIDATES.eppn) || nameID
  // Directus stores e-mails in lower case; a mixed-case IdP value would miss
  // the first-login match and fail to bind the pre-provisioned account.
  const email = (readAttribute(profile, ATTRIBUTE_CANDIDATES.email) || (eppn.includes('@') ? eppn : '')).toLowerCase()

  if (!eppn || !email) {
    return null
  }

  const displayName = readAttribute(profile, ATTRIBUTE_CANDIDATES.displayName)
  let firstName = readAttribute(profile, ATTRIBUTE_CANDIDATES.firstName)
  let lastName = readAttribute(profile, ATTRIBUTE_CANDIDATES.lastName)

  if ((!firstName || !lastName) && displayName) {
    const split = splitDisplayName(displayName)
    firstName = firstName || split.firstName
    lastName = lastName || split.lastName
  }

  return {
    eppn,
    email,
    firstName,
    lastName,
    displayName,
    affiliation: readAttribute(profile, ATTRIBUTE_CANDIDATES.affiliation),
    department: readAttribute(profile, ATTRIBUTE_CANDIDATES.department),
    niifPersonOrgID: readAttribute(profile, ATTRIBUTE_CANDIDATES.niifPersonOrgID),
    nameID,
  }
}
