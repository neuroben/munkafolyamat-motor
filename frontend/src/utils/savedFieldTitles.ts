const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Every field key of a schema with its display name, including the fields of
 * list items, sections and conditional parts.
 */
export const collectFieldTitles = (schema: unknown): Record<string, string> => {
  const titles: Record<string, string> = {}

  const visit = (node: unknown): void => {
    if (!isPlainObject(node)) return

    if (isPlainObject(node.properties)) {
      for (const [key, field] of Object.entries(node.properties)) {
        const title = isPlainObject(field) && typeof field.title === 'string' ? field.title.trim() : ''
        // A conditional part repeats the parent field without its title.
        titles[key] = title || (titles[key] ?? '')
        visit(field)
      }
    }

    visit(node.items)
    if (Array.isArray(node.oneOf)) node.oneOf.forEach(visit)
    if (isPlainObject(node.dependencies)) Object.values(node.dependencies).forEach(visit)
  }

  visit(schema)
  return titles
}
