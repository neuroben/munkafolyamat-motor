type FormValue = Record<string, unknown>

const isPlainObject = (value: unknown): value is FormValue =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Comparable form of a value: key order and empty objects make no difference. */
const canonicalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (!isPlainObject(value)) return value

  const entries = Object.entries(value)
    .map(([key, item]) => [key, canonicalize(item)] as const)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

const isSame = (left: unknown, right: unknown): boolean =>
  JSON.stringify(canonicalize(left)) === JSON.stringify(canonicalize(right))

/** Uploaded files of a field, or null when the value is not a list of files. */
const readFiles = (value: unknown): Array<{ fileId: string }> | null => {
  if (value === undefined) return []
  return Array.isArray(value) && value.every((item) => isPlainObject(item) && typeof item.fileId === 'string')
    ? value as Array<{ fileId: string }>
    : null
}

export interface FieldValue {
  /** Field key, or `group.field` inside a conditional group. */
  path: string
  value: unknown
}

export interface CarriedOverEdits {
  formData: FormValue
  /** Fields that both sides changed. The edit is kept; `value` is the stored one. */
  overlapping: FieldValue[]
  /** Edits of fields that are not writable any more; `value` is the lost edit. */
  dropped: FieldValue[]
}

/**
 * Puts the unsaved edits of an outdated form onto its fresh state, field by
 * field: untouched fields take the fresh value, edited ones keep the edit.
 */
export const carryOverUnsavedEdits = (
  loaded: FormValue,
  edited: FormValue,
  fresh: FormValue,
  isWritable: (fieldKey: string) => boolean,
): CarriedOverEdits => {
  const overlapping: FieldValue[] = []
  const dropped: FieldValue[] = []

  const mergeObjects = (base: FormValue, mine: FormValue, theirs: FormValue, parentPath: string): FormValue => {
    const merged = { ...theirs }
    for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
      const value = mergeValue(base[key], mine[key], theirs[key], parentPath ? `${parentPath}.${key}` : key)
      if (value === undefined) delete merged[key]
      else merged[key] = value
    }
    return merged
  }

  const mergeValue = (base: unknown, mine: unknown, theirs: unknown, path: string): unknown => {
    if (isSame(mine, base) || isSame(mine, theirs)) return theirs

    if ([base, mine, theirs].every((value) => value === undefined || isPlainObject(value))) {
      return mergeObjects((base ?? {}) as FormValue, (mine ?? {}) as FormValue, (theirs ?? {}) as FormValue, path)
    }

    if (!isWritable(path.split('.')[0] ?? path)) {
      dropped.push({ path, value: mine })
      return theirs
    }

    const [baseFiles, myFiles, theirFiles] = [readFiles(base), readFiles(mine), readFiles(theirs)]
    if (baseFiles && myFiles && theirFiles) {
      // Keeping only my list would delete the files that others added.
      const has = (files: Array<{ fileId: string }>, fileId: string): boolean => files.some((file) => file.fileId === fileId)
      return [
        ...theirFiles.filter((file) => has(myFiles, file.fileId) || !has(baseFiles, file.fileId)),
        ...myFiles.filter((file) => !has(baseFiles, file.fileId) && !has(theirFiles, file.fileId)),
      ]
    }

    if (!isSame(theirs, base)) overlapping.push({ path, value: theirs })
    return mine
  }

  return { formData: mergeObjects(loaded, edited, fresh, ''), overlapping, dropped }
}
