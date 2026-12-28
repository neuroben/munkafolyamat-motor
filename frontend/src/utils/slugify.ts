const DIACRITICS_REGEX = /[\u0300-\u036f]/g
const NON_ALNUM_REGEX = /[^a-z0-9]+/g
const EDGE_DASH_REGEX = /^-+|-+$/g
const MULTI_DASH_REGEX = /-{2,}/g

export const slugifyDisplayName = (displayName: string, fallback = 'field'): string => {
  const normalized = displayName
    .normalize('NFD')
    .replace(DIACRITICS_REGEX, '')

  const slug = normalized
    .toLowerCase()
    .trim()
    .replace(NON_ALNUM_REGEX, '-')
    .replace(MULTI_DASH_REGEX, '-')
    .replace(EDGE_DASH_REGEX, '')

  return slug || fallback
}

export const createUniqueSlug = (
  displayName: string,
  existingNames: string[],
  currentName?: string,
  fallback = 'field'
): string => {
  const baseSlug = slugifyDisplayName(displayName, fallback)
  const reservedNames = new Set(
    existingNames
      .filter((name) => name)
      .map((name) => name.toLowerCase())
  )

  if (currentName) {
    reservedNames.delete(currentName.toLowerCase())
  }

  if (!reservedNames.has(baseSlug)) {
    return baseSlug
  }

  let suffix = 2
  let nextCandidate = `${baseSlug}-${suffix}`
  while (reservedNames.has(nextCandidate)) {
    suffix += 1
    nextCandidate = `${baseSlug}-${suffix}`
  }

  return nextCandidate
}
