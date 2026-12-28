const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isBlank = (option: unknown): boolean => typeof option === 'string' && option.trim() === ''

/** Title of the first field whose options are missing, blank or repeated; null when every list is fine. */
export const findFieldWithInvalidOptions = (schema: unknown, title = ''): string | null => {
  if (Array.isArray(schema)) {
    for (const item of schema) {
      const found = findFieldWithInvalidOptions(item, title)
      if (found !== null) return found
    }
    return null
  }
  if (!isPlainObject(schema)) return null

  // The options of a checkbox group are in the item schema, which has no title.
  const ownTitle = typeof schema.title === 'string' && schema.title.trim() ? schema.title.trim() : title
  const options = schema.enum
  if (Array.isArray(options) && (options.length === 0 || options.some(isBlank) || new Set(options).size < options.length)) {
    return ownTitle
  }

  return findFieldWithInvalidOptions(Object.values(schema), ownTitle)
}

/**
 * Makes a schema under editing usable for the preview. A single empty or
 * repeating option list makes the validator reject the whole schema, and an
 * empty one stays in the shared validator, so no conditional group would open
 * on any form until the page is reloaded.
 */
export const repairOptionLists = <T>(schema: T): T => {
  if (Array.isArray(schema)) return schema.map((item) => repairOptionLists(item)) as T
  if (!isPlainObject(schema)) return schema

  return Object.fromEntries(Object.entries(schema).map(([key, value]) => {
    if (key !== 'enum' || !Array.isArray(value)) return [key, repairOptionLists(value)]
    return [key, value.length > 0 ? [...new Set(value)] : ['']]
  })) as T
}
