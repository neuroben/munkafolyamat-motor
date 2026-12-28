import { readConditionalGroup } from './conditionalGroups.js'
import type { TemplateDraftPayload } from './types.js'

export const WORKFLOW_FILES_UI_FIELD = 'workflow-files'

export interface WorkflowFileEntry {
  fileId: string
  filenameDownload: string
  assetUrl: string
  mimeType: string
  size: number
  uploadedAt: string
  uploadedBy: string
  staged?: boolean
}

export type WorkflowFieldPathSegment = string | number

type SchemaPathSegment = string | '*'

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const slugifyFileName = (filenameDownload: string): string => {
  const normalizedFilename = filenameDownload.trim()
  if (!normalizedFilename) {
    return 'file'
  }

  const lastDotIndex = normalizedFilename.lastIndexOf('.')
  const hasExtension = lastDotIndex > 0 && lastDotIndex < normalizedFilename.length - 1
  const baseName = hasExtension ? normalizedFilename.slice(0, lastDotIndex) : normalizedFilename
  const extension = hasExtension
    ? normalizedFilename.slice(lastDotIndex + 1).toLowerCase().replace(/[^a-z0-9]+/g, '')
    : ''

  const slugBase = baseName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    || 'file'

  return extension ? `${slugBase}.${extension}` : slugBase
}

export const parseWorkflowFieldPath = (fieldPath: string): WorkflowFieldPathSegment[] =>
  fieldPath
    .split('.')
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => (/^\d+$/.test(segment) ? Number(segment) : segment))

export const stringifyWorkflowFieldPath = (segments: WorkflowFieldPathSegment[]): string =>
  segments.map((segment) => String(segment)).join('.')

export const getTopLevelWorkflowFieldKey = (fieldPath: string): string => {
  const firstSegment = parseWorkflowFieldPath(fieldPath)[0]
  return typeof firstSegment === 'string' ? firstSegment : String(firstSegment ?? '')
}

export const getValueAtWorkflowFieldPath = (value: unknown, fieldPath: string): unknown => {
  const segments = parseWorkflowFieldPath(fieldPath)
  let currentValue: unknown = value

  for (const segment of segments) {
    if (typeof segment === 'number') {
      if (!Array.isArray(currentValue)) {
        return undefined
      }

      currentValue = currentValue[segment]
      continue
    }

    if (!isPlainObject(currentValue)) {
      return undefined
    }

    currentValue = currentValue[segment]
  }

  return currentValue
}

const cloneContainerForSegment = (
  currentValue: unknown,
  nextSegment: WorkflowFieldPathSegment | undefined,
): Record<string, unknown> | unknown[] => {
  if (Array.isArray(currentValue)) {
    return [...currentValue]
  }

  if (isPlainObject(currentValue)) {
    return { ...currentValue }
  }

  return typeof nextSegment === 'number' ? [] : {}
}

export const setValueAtWorkflowFieldPath = (
  source: Record<string, unknown>,
  fieldPath: string,
  nextValue: unknown,
): Record<string, unknown> => {
  const segments = parseWorkflowFieldPath(fieldPath)
  if (segments.length === 0) {
    return source
  }

  const rootClone = { ...source } as Record<string, unknown>
  let currentTarget: Record<string, unknown> | unknown[] = rootClone
  let currentSource: unknown = source

  segments.forEach((segment, index) => {
    const isLast = index === segments.length - 1
    const nextSegment = segments[index + 1]

    if (typeof segment === 'number') {
      if (!Array.isArray(currentTarget)) {
        throw new Error(`Invalid workflow field path "${fieldPath}" at array segment ${segment}.`)
      }

      if (isLast) {
        currentTarget[segment] = nextValue
        return
      }

      const sourceItem = Array.isArray(currentSource) ? currentSource[segment] : undefined
      const clonedItem = cloneContainerForSegment(sourceItem, nextSegment)
      currentTarget[segment] = clonedItem
      currentTarget = clonedItem
      currentSource = sourceItem
      return
    }

    if (isLast) {
      ;(currentTarget as Record<string, unknown>)[segment] = nextValue
      return
    }

    const sourceItem = isPlainObject(currentSource) ? currentSource[segment] : undefined
    const clonedItem = cloneContainerForSegment(sourceItem, nextSegment)
    ;(currentTarget as Record<string, unknown>)[segment] = clonedItem
    currentTarget = clonedItem
    currentSource = sourceItem
  })

  return rootClone
}

export const buildWorkflowFileAssetUrl = (
  instanceId: string,
  fieldPath: string,
  fileId: string,
  filenameDownload = '',
  cacheKey = '',
): string => {
  const encodedInstanceId = encodeURIComponent(instanceId)
  const encodedFieldPath = encodeURIComponent(fieldPath)
  const encodedFileId = encodeURIComponent(fileId)
  const slug = slugifyFileName(filenameDownload)
  const cacheQuery = cacheKey.trim() ? `?v=${encodeURIComponent(cacheKey.trim())}` : ''

  return slug
    ? `/api/workflow-instances/${encodedInstanceId}/fields/${encodedFieldPath}/files/${encodedFileId}/${encodeURIComponent(slug)}${cacheQuery}`
    : `/api/workflow-instances/${encodedInstanceId}/fields/${encodedFieldPath}/files/${encodedFileId}${cacheQuery}`
}

const readObjectFields = (schema: Record<string, unknown>): Record<string, unknown> => ({
  ...readConditionalGroup(schema)?.fields,
  ...(isPlainObject(schema.properties) ? schema.properties : {}),
})

const collectWorkflowFilesSchemaPaths = (
  schemaNode: unknown,
  uiSchemaNode: unknown,
  currentPath: SchemaPathSegment[],
  result: SchemaPathSegment[][],
): void => {
  const schema = isPlainObject(schemaNode) ? schemaNode : {}
  const uiSchema = isPlainObject(uiSchemaNode) ? uiSchemaNode : {}

  if (schema.type === 'array' && uiSchema['ui:field'] === WORKFLOW_FILES_UI_FIELD) {
    result.push([...currentPath])
    return
  }

  if (schema.type === 'object' && isPlainObject(schema.properties)) {
    Object.entries(readObjectFields(schema)).forEach(([propertyKey, propertyValue]) => {
      collectWorkflowFilesSchemaPaths(
        propertyValue,
        uiSchema[propertyKey],
        [...currentPath, propertyKey],
        result,
      )
    })
    return
  }

  if (schema.type === 'array' && schema.items) {
    collectWorkflowFilesSchemaPaths(
      schema.items,
      uiSchema.items,
      [...currentPath, '*'],
      result,
    )
  }
}

const getWorkflowFilesSchemaPaths = (draftPayload: TemplateDraftPayload): SchemaPathSegment[][] => {
  const result: SchemaPathSegment[][] = []
  collectWorkflowFilesSchemaPaths(draftPayload.schema_json, draftPayload.ui_schema_json, [], result)
  return result
}

const expandSchemaPathAgainstValue = (
  schemaPath: SchemaPathSegment[],
  currentValue: unknown,
  currentPath: WorkflowFieldPathSegment[],
  result: string[],
): void => {
  if (schemaPath.length === 0) {
    result.push(stringifyWorkflowFieldPath(currentPath))
    return
  }

  const segment = schemaPath[0]
  const rest = schemaPath.slice(1)
  if (segment == null) {
    return
  }

  if (segment === '*') {
    if (!Array.isArray(currentValue)) {
      return
    }

    currentValue.forEach((item, index) => {
      expandSchemaPathAgainstValue(rest, item, [...currentPath, index], result)
    })
    return
  }

  const nextValue = isPlainObject(currentValue) ? currentValue[segment] : undefined
  expandSchemaPathAgainstValue(rest, nextValue, [...currentPath, segment], result)
}

export const listWorkflowFileFieldPaths = (
  draftPayload: TemplateDraftPayload,
  formData: Record<string, unknown>,
): string[] => {
  const result: string[] = []
  getWorkflowFilesSchemaPaths(draftPayload).forEach((schemaPath) => {
    if (schemaPath.includes('*')) {
      expandSchemaPathAgainstValue(schemaPath, formData, [], result)
      return
    }

    result.push(stringifyWorkflowFieldPath(schemaPath as WorkflowFieldPathSegment[]))
  })

  return Array.from(new Set(result))
}

const resolveSchemaNodesForFieldPath = (
  draftPayload: TemplateDraftPayload,
  fieldPath: string,
): { schemaNode: Record<string, unknown>; uiSchemaNode: Record<string, unknown> } | null => {
  const segments = parseWorkflowFieldPath(fieldPath)
  let currentSchemaNode: unknown = draftPayload.schema_json
  let currentUiSchemaNode: unknown = draftPayload.ui_schema_json

  for (const segment of segments) {
    const schemaNode = isPlainObject(currentSchemaNode) ? currentSchemaNode : {}
    const uiSchemaNode = isPlainObject(currentUiSchemaNode) ? currentUiSchemaNode : {}

    if (typeof segment === 'number') {
      currentSchemaNode = schemaNode.items
      currentUiSchemaNode = uiSchemaNode.items
      continue
    }

    currentSchemaNode = readObjectFields(schemaNode)[segment]
    currentUiSchemaNode = uiSchemaNode[segment]
  }

  if (!isPlainObject(currentSchemaNode) || !isPlainObject(currentUiSchemaNode)) {
    return null
  }

  return {
    schemaNode: currentSchemaNode,
    uiSchemaNode: currentUiSchemaNode,
  }
}

export const getWorkflowFilesFieldConfig = (
  draftPayload: TemplateDraftPayload,
  fieldPath: string,
): { allowedMimeTypes: string[]; maxFileSize: number; title: string } | null => {
  const nodes = resolveSchemaNodesForFieldPath(draftPayload, fieldPath)
  if (!nodes) {
    return null
  }

  if (nodes.schemaNode.type !== 'array' || nodes.uiSchemaNode['ui:field'] !== WORKFLOW_FILES_UI_FIELD) {
    return null
  }

  const uiOptions = isPlainObject(nodes.uiSchemaNode['ui:options']) ? nodes.uiSchemaNode['ui:options'] as Record<string, unknown> : {}
  const allowedMimeTypes = Array.isArray(uiOptions.allowedMimeTypes)
    ? uiOptions.allowedMimeTypes
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().toLowerCase())
    : []

  const rawMaxFileSize = uiOptions.maxFileSize
  const maxFileSize = typeof rawMaxFileSize === 'number' && Number.isFinite(rawMaxFileSize) && rawMaxFileSize > 0
    ? rawMaxFileSize
    : 0

  return {
    allowedMimeTypes,
    maxFileSize,
    title: typeof nodes.schemaNode.title === 'string' && nodes.schemaNode.title.trim()
      ? nodes.schemaNode.title.trim()
      : fieldPath,
  }
}

export const normalizeWorkflowFileEntries = (value: unknown): WorkflowFileEntry[] => {
  if (!Array.isArray(value)) {
    return []
  }

  return value
    .map((item) => (isPlainObject(item) ? item : null))
    .filter((item): item is Record<string, unknown> => item !== null)
    .map((item) => ({
      fileId: typeof item.fileId === 'string' ? item.fileId.trim() : '',
      filenameDownload: typeof item.filenameDownload === 'string' ? item.filenameDownload.trim() : '',
      assetUrl: typeof item.assetUrl === 'string' ? item.assetUrl.trim() : '',
      mimeType: typeof item.mimeType === 'string' ? item.mimeType.trim() : '',
      size: Number.isFinite(Number(item.size)) ? Number(item.size) : 0,
      uploadedAt: typeof item.uploadedAt === 'string' ? item.uploadedAt.trim() : '',
      uploadedBy: typeof item.uploadedBy === 'string' ? item.uploadedBy.trim() : '',
      ...(item.staged === true ? { staged: true } : {}),
    }))
    .filter((item) => item.fileId.length > 0)
}

export const isMimeTypeAllowed = (mimeType: string, allowedMimeTypes: string[]): boolean => {
  const normalizedMimeType = mimeType.trim().toLowerCase()
  if (!normalizedMimeType) {
    return allowedMimeTypes.length === 0
  }

  if (allowedMimeTypes.length === 0 || allowedMimeTypes.includes('*/*')) {
    return true
  }

  return allowedMimeTypes.some((allowedMimeType) => {
    if (allowedMimeType === normalizedMimeType) {
      return true
    }

    const [allowedType, allowedSubtype] = allowedMimeType.split('/')
    const [mimeTypeType, mimeTypeSubtype] = normalizedMimeType.split('/')
    if (!allowedType || !allowedSubtype || !mimeTypeType || !mimeTypeSubtype) {
      return false
    }

    return allowedType === mimeTypeType && allowedSubtype === '*'
  })
}

const readWorkflowField = (metadata: unknown, field: string): string => {
  if (typeof metadata !== 'object' || metadata === null) {
    return ''
  }

  const workflow = 'workflow' in metadata
    ? (metadata as Record<string, unknown>).workflow
    : null

  if (typeof workflow !== 'object' || workflow === null) {
    return ''
  }

  const value = (workflow as Record<string, unknown>)[field]
  return typeof value === 'string' ? value.trim() : ''
}

export const readRelationId = (value: unknown): string => {
  if (typeof value === 'string') {
    return value.trim()
  }

  if (typeof value === 'object' && value !== null) {
    const nestedId = (value as Record<string, unknown>).id
    return typeof nestedId === 'string' ? nestedId.trim() : ''
  }

  return ''
}

export const readWorkflowFileMetadata = (
  metadata: unknown,
): { instanceId: string; fieldPath: string; uploadedBy: string; status: string; expiresAt: string } => {
  return {
    instanceId: readWorkflowField(metadata, 'instanceId'),
    fieldPath: readWorkflowField(metadata, 'fieldPath'),
    uploadedBy: readWorkflowField(metadata, 'uploadedBy'),
    status: readWorkflowField(metadata, 'status'),
    expiresAt: readWorkflowField(metadata, 'expiresAt'),
  }
}
