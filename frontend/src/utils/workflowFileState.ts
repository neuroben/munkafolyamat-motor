import type { WorkflowFileEntry } from '../types'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const getValueAtPath = (source: unknown, fieldPath: string): unknown =>
  fieldPath.split('.').filter(Boolean).reduce<unknown>((value, segment) => {
    if (/^\d+$/.test(segment)) return Array.isArray(value) ? value[Number(segment)] : undefined
    return isObject(value) ? value[segment] : undefined
  }, source)

export const setValueAtPath = (
  source: Record<string, unknown>,
  fieldPath: string,
  nextValue: unknown,
): Record<string, unknown> => {
  const segments = fieldPath.split('.').filter(Boolean)
  const root = structuredClone(source)
  let target: Record<string, unknown> | unknown[] = root
  segments.forEach((segment, index) => {
    const last = index === segments.length - 1
    const numeric = /^\d+$/.test(segment)
    const key = numeric ? Number(segment) : segment
    if (last) {
      ;(target as Record<string | number, unknown>)[key] = nextValue
      return
    }
    const nextNumeric = /^\d+$/.test(segments[index + 1] ?? '')
    const current = (target as Record<string | number, unknown>)[key]
    const clone = Array.isArray(current) ? [...current] : isObject(current) ? { ...current } : nextNumeric ? [] : {}
    ;(target as Record<string | number, unknown>)[key] = clone
    target = clone
  })
  return root
}

export const normalizeFileEntries = (value: unknown): WorkflowFileEntry[] =>
  Array.isArray(value)
    ? value.filter(isObject).flatMap((item) => typeof item.fileId === 'string' ? [{
        fileId: item.fileId,
        filenameDownload: typeof item.filenameDownload === 'string' ? item.filenameDownload : '',
        assetUrl: typeof item.assetUrl === 'string' ? item.assetUrl : '',
        mimeType: typeof item.mimeType === 'string' ? item.mimeType : '',
        size: Number(item.size) || 0,
        uploadedAt: typeof item.uploadedAt === 'string' ? item.uploadedAt : '',
        uploadedBy: typeof item.uploadedBy === 'string' ? item.uploadedBy : '',
        ...(item.staged === true ? { staged: true } : {}),
      }] : [])
    : []

export const collectStagedFiles = (value: unknown, path = ''): Array<{ fieldPath: string; file: WorkflowFileEntry }> => {
  if (Array.isArray(value)) {
    const files = normalizeFileEntries(value)
    if (files.length === value.length && files.some((file) => file.staged)) {
      return files.filter((file) => file.staged).map((file) => ({ fieldPath: path, file }))
    }
    return value.flatMap((item, index) => collectStagedFiles(item, path ? `${path}.${index}` : String(index)))
  }
  if (!isObject(value)) return []
  return Object.entries(value).flatMap(([key, item]) => collectStagedFiles(item, path ? `${path}.${key}` : key))
}
