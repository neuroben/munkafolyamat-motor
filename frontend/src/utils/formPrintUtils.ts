import type { RJSFSchema } from '@rjsf/utils'
import type {
  FormPrintQueryState,
  PrintableArrayRenderModel,
  PrintableFieldDescriptor,
  PrintableFieldRenderModel,
  PrintableFieldSection,
  PrintableFieldSummary,
  PrintableRenderSection,
} from '../types'
import { WORKFLOW_FILES_UI_FIELD } from '../types'
import { readActiveFields } from './conditionalGroup'
import { alignCutToDrawing, measurePdfBlocks, splitIntoPdfPages, type PdfBlock } from './pdfPages'

interface BuildPrintableSectionsOptions {
  schema: RJSFSchema
  uiSchema: Record<string, unknown>
  formData: Record<string, unknown>
  generalSectionTitle: string
}

interface PrintValueLabels {
  yesLabel: string
  noLabel: string
  emptyPlaceholder: string
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const toUiSchemaNode = (value: unknown): Record<string, unknown> => {
  return isPlainObject(value) ? value : {}
}

const toSchemaNode = (value: unknown): RJSFSchema => {
  return (isPlainObject(value) ? value : {}) as RJSFSchema
}

const joinPath = (parentPath: string, key: string): string => {
  return parentPath ? `${parentPath}.${key}` : key
}

const humanizeKey = (value: string): string => {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (match) => match.toUpperCase())
}

const normalizeLabel = (value: unknown, fallback: string): string => {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback
}

const getOrderedKeys = (
  properties: Record<string, unknown>,
  uiSchema: Record<string, unknown>
): string[] => {
  const propertyKeys = Object.keys(properties)
  const uiOrder = Array.isArray(uiSchema['ui:order'])
    ? uiSchema['ui:order']
        .filter((item): item is string => typeof item === 'string' && item !== '*')
    : []

  const seen = new Set<string>()
  const ordered: string[] = []

  uiOrder.forEach((key) => {
    if (propertyKeys.includes(key) && !seen.has(key)) {
      seen.add(key)
      ordered.push(key)
    }
  })

  propertyKeys.forEach((key) => {
    if (!seen.has(key)) {
      seen.add(key)
      ordered.push(key)
    }
  })

  return ordered
}

const hasSchemaProperties = (schema: RJSFSchema): boolean => {
  return isPlainObject(schema.properties) && Object.keys(schema.properties).length > 0
}

const isUiHidden = (uiSchema: Record<string, unknown>, schema: RJSFSchema): boolean => {
  const widget = uiSchema['ui:widget']
  const field = uiSchema['ui:field']
  const uiOptions = toUiSchemaNode(uiSchema['ui:options'])

  return widget === 'hidden'
    || field === 'hidden'
    || uiOptions.hidden === true
    || schema.meta?.hidden === true
}

const hasMeaningfulValue = (value: unknown): boolean => {
  if (value === null || typeof value === 'undefined') {
    return false
  }

  if (typeof value === 'string') {
    return value.trim().length > 0
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return true
  }

  if (Array.isArray(value)) {
    return value.some((item) => hasMeaningfulValue(item))
  }

  if (isPlainObject(value)) {
    return Object.values(value).some((item) => hasMeaningfulValue(item))
  }

  return true
}

const getFieldValue = (value: Record<string, unknown>, path: string): unknown => {
  return path.split('.').reduce<unknown>((currentValue, segment) => {
    if (!isPlainObject(currentValue)) {
      return undefined
    }

    return currentValue[segment]
  }, value)
}

const listFields = (sections: PrintableFieldSection[]): PrintableFieldDescriptor[] => {
  return sections.flatMap((section) => section.fields)
}

const createFieldSearchText = (parts: string[]): string => {
  return parts
    .join(' ')
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

const isPrimitiveValue = (value: unknown): value is string | number | boolean | null | undefined => {
  return value === null
    || typeof value === 'undefined'
    || typeof value === 'string'
    || typeof value === 'number'
    || typeof value === 'boolean'
}

const formatScalarValue = (
  value: unknown,
  schema: RJSFSchema,
  labels: PrintValueLabels
): string => {
  if (!hasMeaningfulValue(value)) {
    return labels.emptyPlaceholder
  }

  if (Array.isArray(schema.enum) && schema.enum.some((option) => option === value)) {
    return String(value)
  }

  if (typeof value === 'boolean') {
    return value ? labels.yesLabel : labels.noLabel
  }

  if (typeof value === 'string' || typeof value === 'number') {
    return String(value)
  }

  if (value === null || typeof value === 'undefined') {
    return labels.emptyPlaceholder
  }

  return JSON.stringify(value, null, 2)
}

const formatObjectValue = (
  value: unknown,
  schema: RJSFSchema,
  uiSchema: Record<string, unknown>,
  labels: PrintValueLabels
): string => {
  if (!isPlainObject(value)) {
    return formatScalarValue(value, schema, labels)
  }

  const properties = isPlainObject(schema.properties) ? schema.properties : {}
  const orderedKeys = getOrderedKeys(properties, uiSchema)
  const fallbackKeys = Object.keys(value)
  const keys = orderedKeys.length > 0 ? orderedKeys : fallbackKeys
  const lines = keys.flatMap((key) => {
    const nestedValue = value[key]
    if (!hasMeaningfulValue(nestedValue)) {
      return []
    }

    const nestedSchema = toSchemaNode(properties[key])
    const nestedUiSchema = toUiSchemaNode(uiSchema[key])
    if (isUiHidden(nestedUiSchema, nestedSchema)) {
      return []
    }

    const label = normalizeLabel(nestedSchema.title, humanizeKey(key))
    const renderedValue = formatScalarValue(nestedValue, nestedSchema, labels)
    return `${label}: ${renderedValue}`
  })

  return lines.length > 0 ? lines.join('\n') : labels.emptyPlaceholder
}

const isLongTextUiField = (schema: RJSFSchema, uiSchema: Record<string, unknown>): boolean => {
  const widget = uiSchema['ui:widget']
  const field = uiSchema['ui:field']
  const uiOptions = toUiSchemaNode(uiSchema['ui:options'])
  const rows = uiOptions.rows

  return widget === 'textarea'
    || field === 'textarea'
    || schema.format === 'textarea'
    || schema.format === 'markdown'
    || schema.format === 'html'
    || (typeof rows === 'number' && rows > 2)
}

const isMultilineRenderedValue = (value: string): boolean => {
  return value.includes('\n') || value.length > 120
}

const shouldRenderWideEntry = (
  value: unknown,
  renderedValue: string,
  schema: RJSFSchema,
  uiSchema: Record<string, unknown>
): boolean => {
  return Array.isArray(value)
    || isPlainObject(value)
    || isLongTextUiField(schema, uiSchema)
    || renderedValue.includes('\n')
    || renderedValue.length > 60
}

const formatNestedValue = (
  value: unknown,
  schema: RJSFSchema,
  uiSchema: Record<string, unknown>,
  labels: PrintValueLabels
): string => {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return labels.emptyPlaceholder
    }

    const nestedSchema = toSchemaNode(schema.items)
    const nestedUiSchema = toUiSchemaNode(uiSchema.items)
    return value
      .map((item) => {
        if (isPlainObject(item)) {
          return formatObjectValue(item, nestedSchema, nestedUiSchema, labels)
        }

        return formatScalarValue(item, nestedSchema, labels)
      })
      .join('\n')
  }

  if (isPlainObject(value)) {
    return formatObjectValue(value, schema, uiSchema, labels)
  }

  return formatScalarValue(value, schema, labels)
}

const buildArrayRenderModel = (
  value: unknown,
  schema: RJSFSchema,
  uiSchema: Record<string, unknown>,
  labels: PrintValueLabels
): PrintableArrayRenderModel | null => {
  if (!Array.isArray(value) || value.length === 0) {
    return null
  }

  if (uiSchema['ui:field'] === WORKFLOW_FILES_UI_FIELD) {
    const primitiveRows = value.map((item) => {
      if (isPlainObject(item) && typeof item.filenameDownload === 'string' && item.filenameDownload.trim().length > 0) {
        return item.filenameDownload.trim()
      }

      if (isPlainObject(item) && typeof item.fileId === 'string' && item.fileId.trim().length > 0) {
        return item.fileId.trim()
      }

      return formatScalarValue(item, toSchemaNode(schema.items), labels)
    })

    return {
      mode: 'primitive-list',
      primitiveRows,
      records: [],
    }
  }

  const itemSchema = toSchemaNode(schema.items)
  const itemUiSchema = toUiSchemaNode(uiSchema.items)

  if (value.every((item) => isPrimitiveValue(item))) {
    const primitiveRows = value.map((item) => formatScalarValue(item, itemSchema, labels))
    const useList = primitiveRows.length <= 6 && primitiveRows.every((row) => row.length <= 60 && !row.includes('\n'))

    return {
      mode: useList ? 'primitive-list' : 'primitive-block-list',
      primitiveRows,
      records: [],
    }
  }

  if (value.every((item) => isPlainObject(item))) {
    const objectRows = value as Array<Record<string, unknown>>
    const schemaProperties = isPlainObject(itemSchema.properties) ? itemSchema.properties : {}
    const orderedColumnKeys = getOrderedKeys(schemaProperties, itemUiSchema)
    const fallbackColumnKeys = objectRows.flatMap((row) => Object.keys(row))
    const uniqueColumnKeys = [...new Set([...orderedColumnKeys, ...fallbackColumnKeys])]
    const visibleColumnKeys = uniqueColumnKeys.filter((key) => {
      const columnSchema = toSchemaNode(schemaProperties[key])
      const columnUiSchema = toUiSchemaNode(itemUiSchema[key])
      return !isUiHidden(columnUiSchema, columnSchema)
    })

    if (visibleColumnKeys.length === 0) {
      return {
        mode: 'primitive-block-list',
        primitiveRows: objectRows.map((row) => formatObjectValue(row, itemSchema, itemUiSchema, labels)),
        records: [],
      }
    }

    const records = objectRows.map((row, index) => ({
      id: `row-${index}`,
      entries: visibleColumnKeys.map((key) => {
        const columnSchema = toSchemaNode(schemaProperties[key])
        const columnUiSchema = toUiSchemaNode(itemUiSchema[key])
        const itemValue = row[key]
        const renderedValue = formatNestedValue(itemValue, columnSchema, columnUiSchema, labels)

        return {
          key,
          label: normalizeLabel(columnSchema.title, humanizeKey(key)),
          value: renderedValue,
          multiline: isMultilineRenderedValue(renderedValue),
          wide: shouldRenderWideEntry(itemValue, renderedValue, columnSchema, columnUiSchema),
        }
      }),
    }))

    return {
      mode: 'record-list',
      primitiveRows: [],
      records,
    }
  }

  const primitiveRows = value.map((item) => formatNestedValue(item, itemSchema, itemUiSchema, labels))

  return {
    mode: 'primitive-block-list',
    primitiveRows,
    records: [],
  }
}

const buildFieldRenderModel = (
  descriptor: PrintableFieldDescriptor,
  labels: PrintValueLabels
): PrintableFieldRenderModel => {
  if (descriptor.isArrayField) {
    const arrayModel = buildArrayRenderModel(descriptor.value, descriptor.schema, descriptor.uiSchema, labels)
    return {
      descriptor,
      displayValue: arrayModel ? '' : labels.emptyPlaceholder,
      multiline: true,
      arrayModel,
    }
  }

  if (descriptor.isObjectField) {
    const displayValue = formatObjectValue(descriptor.value, descriptor.schema, descriptor.uiSchema, labels)
    return {
      descriptor,
      displayValue,
      multiline: true,
      arrayModel: null,
    }
  }

  const displayValue = formatScalarValue(descriptor.value, descriptor.schema, labels)
  const multiline = descriptor.isLongText || displayValue.includes('\n') || displayValue.length > 120

  return {
    descriptor,
    displayValue,
    multiline,
    arrayModel: null,
  }
}

export const buildPrintableSections = ({
  schema,
  uiSchema,
  formData,
  generalSectionTitle,
}: BuildPrintableSectionsOptions): PrintableFieldSection[] => {
  const sections: PrintableFieldSection[] = []

  // Fields after a group start a new general section, so the form order is kept.
  const ensureGeneralSection = (): PrintableFieldSection => {
    const lastSection = sections.at(-1)
    if (lastSection?.isGeneral) {
      return lastSection
    }

    const generalSection: PrintableFieldSection = {
      // The colon keeps it apart from the ids of the groups, which are field keys.
      id: `general:${sections.length}`,
      title: generalSectionTitle,
      isGeneral: true,
      fields: [],
    }
    sections.push(generalSection)
    return generalSection
  }

  const visitProperties = (
    parentSchema: RJSFSchema,
    parentUiSchema: Record<string, unknown>,
    parentValue: unknown,
    parentPath: string,
    topLevel: boolean,
    activeSection: PrintableFieldSection | null,
    groupTitles: string[]
  ): void => {
    const properties = readActiveFields(parentSchema, parentValue)

    getOrderedKeys(properties, parentUiSchema).forEach((key) => {
      const fieldSchema = toSchemaNode(properties[key])
      const fieldUiSchema = toUiSchemaNode(parentUiSchema[key])

      if (isUiHidden(fieldUiSchema, fieldSchema)) {
        return
      }

      const path = joinPath(parentPath, key)
      const label = normalizeLabel(fieldSchema.title, humanizeKey(key))
      const fieldValue = isPlainObject(parentValue) ? parentValue[key] : undefined
      const isArrayField = fieldSchema.type === 'array'
      const hasChildren = fieldSchema.type === 'object' && hasSchemaProperties(fieldSchema)

      if (hasChildren) {
        if (topLevel) {
          const nextSection: PrintableFieldSection = {
            id: path,
            title: label,
            isGeneral: false,
            fields: [],
          }

          visitProperties(fieldSchema, fieldUiSchema, fieldValue, path, false, nextSection, [])

          if (nextSection.fields.length > 0) {
            sections.push(nextSection)
          }
          return
        }

        visitProperties(
          fieldSchema,
          fieldUiSchema,
          fieldValue,
          path,
          false,
          activeSection,
          [...groupTitles, label]
        )
        return
      }

      const targetSection = activeSection ?? ensureGeneralSection()
      const fullLabel = [...groupTitles, label].join(' / ')
      const stringValue = typeof fieldValue === 'string' ? fieldValue : ''

      targetSection.fields.push({
        path,
        key,
        label,
        fullLabel: fullLabel || label,
        sectionId: targetSection.id,
        sectionTitle: targetSection.title,
        groupTitles,
        schema: fieldSchema,
        uiSchema: fieldUiSchema,
        value: fieldValue,
        isArrayField,
        isObjectField: fieldSchema.type === 'object',
        isLongText:
          fieldUiSchema['ui:widget'] === 'textarea'
          || stringValue.includes('\n')
          || stringValue.length > 120,
        searchText: createFieldSearchText([targetSection.title, fullLabel || label, path]),
      })
    })
  }

  visitProperties(schema, uiSchema, formData, '', true, null, [])

  return sections.filter((section) => section.fields.length > 0)
}

export const getAllPrintableFieldPaths = (sections: PrintableFieldSection[]): string[] => {
  return listFields(sections).map((field) => field.path)
}

export const sanitizeSelectedFieldPaths = (
  sections: PrintableFieldSection[],
  selectedFieldPaths: string[]
): string[] => {
  const validPaths = new Set(getAllPrintableFieldPaths(sections))
  const uniquePaths = new Set<string>()

  selectedFieldPaths.forEach((path) => {
    if (validPaths.has(path)) {
      uniquePaths.add(path)
    }
  })

  return getAllPrintableFieldPaths(sections).filter((path) => uniquePaths.has(path))
}

export const resolveSelectedFieldPaths = (
  sections: PrintableFieldSection[],
  selectedFieldPaths: string[]
): string[] => {
  const sanitized = sanitizeSelectedFieldPaths(sections, selectedFieldPaths)
  return sanitized.length > 0 ? sanitized : getAllPrintableFieldPaths(sections)
}

export const isPrintableFieldEmpty = (descriptor: PrintableFieldDescriptor): boolean => {
  return !hasMeaningfulValue(descriptor.value)
}

export const buildPrintableFieldSummary = (
  sections: PrintableFieldSection[],
  selectedFieldPaths: string[],
  showEmptyFields: boolean
): PrintableFieldSummary => {
  const selectedPathSet = new Set(resolveSelectedFieldPaths(sections, selectedFieldPaths))
  const selectedFields = listFields(sections).filter((field) => selectedPathSet.has(field.path))
  const selectedSections = sections.filter((section) =>
    !section.isGeneral && section.fields.some((field) => selectedPathSet.has(field.path)))
  const hiddenEmptyFieldCount = showEmptyFields
    ? 0
    : selectedFields.filter((field) => isPrintableFieldEmpty(field)).length

  return {
    selectedFieldCount: selectedFields.length,
    selectedSectionCount: selectedSections.length,
    hiddenEmptyFieldCount,
  }
}

export const filterPrintableSections = (
  sections: PrintableFieldSection[],
  searchQuery: string
): PrintableFieldSection[] => {
  const normalizedQuery = searchQuery.trim().toLocaleLowerCase()
  if (!normalizedQuery) {
    return sections
  }

  return sections
    .map((section) => ({
      ...section,
      fields: section.fields.filter((field) => field.searchText.includes(normalizedQuery)),
    }))
    .filter((section) => section.fields.length > 0)
}

export const parseFormPrintQueryState = (searchParams: URLSearchParams): FormPrintQueryState => {
  const selectedFieldPaths = searchParams
    .getAll('field')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)

  return {
    selectedFieldPaths,
    showEmptyFields: searchParams.get('showEmpty') === '1',
    autoExportPdf: searchParams.get('exportPdf') === '1' || searchParams.get('autoPrint') === '1',
  }
}

export const buildFormPrintSearchParams = (state: FormPrintQueryState): URLSearchParams => {
  const searchParams = new URLSearchParams()

  state.selectedFieldPaths.forEach((path) => {
    searchParams.append('field', path)
  })

  if (state.showEmptyFields) {
    searchParams.set('showEmpty', '1')
  }

  if (state.autoExportPdf) {
    searchParams.set('exportPdf', '1')
  }

  return searchParams
}

const sanitizeFileNameSegment = (value: string): string => {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
}

export const buildPrintableDocumentFileName = (title: string, instanceId: string | null): string => {
  const safeTitle = sanitizeFileNameSegment(title) || 'form-export'
  const safeInstanceId = sanitizeFileNameSegment(instanceId ?? '') || 'instance'
  // The id of a request usually starts with the title already.
  return safeInstanceId.startsWith(`${safeTitle}-`) ? `${safeInstanceId}.pdf` : `${safeTitle}-${safeInstanceId}.pdf`
}

export const exportPrintableElementToPdf = async (
  element: HTMLElement,
  fileName: string
): Promise<void> => {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
  ])

  element.classList.add('is-exporting-pdf')

  try {
    let blocks: PdfBlock[] = []
    const canvas = await html2canvas(element, {
      backgroundColor: '#ffffff',
      scale: Math.max(window.devicePixelRatio, 2),
      useCORS: true,
      logging: false,
      // The copy is what gets drawn, so its layout decides where the pages end.
      onclone: (_document, clonedElement) => {
        blocks = measurePdfBlocks(clonedElement)
      },
    })
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    })
    const pageWidth = 210
    const pageHeight = 297
    // Same as the padding of the sheet, which gives the margin of the first page.
    const margin = 8
    const pixelsPerMm = element.offsetWidth / pageWidth
    const canvasScale = canvas.width / element.offsetWidth
    const pages = splitIntoPdfPages(
      blocks,
      (pageHeight - margin) * pixelsPerMm,
      (pageHeight - 2 * margin) * pixelsPerMm
    )

    const reach = Math.round(6 * canvasScale)
    const cuts = pages.slice(0, -1).map((page) =>
      alignCutToDrawing(canvas, Math.round(page.bottom * canvasScale), reach))

    pages.forEach((_page, index) => {
      const top = cuts[index - 1] ?? 0
      // The last page runs to the end of the drawing, but never past the paper.
      const height = Math.max(1, (cuts[index] ?? Math.min(canvas.height, Math.ceil(top + pageHeight * pixelsPerMm * canvasScale))) - top)
      const pageCanvas = document.createElement('canvas')
      pageCanvas.width = canvas.width
      pageCanvas.height = height
      const context = pageCanvas.getContext('2d')
      if (!context) throw new Error('Canvas is not available.')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, pageCanvas.width, height)
      context.drawImage(canvas, 0, -top)

      if (index > 0) pdf.addPage('a4', 'portrait')
      pdf.addImage(
        pageCanvas.toDataURL('image/png'),
        'PNG',
        0,
        index === 0 ? 0 : margin,
        pageWidth,
        (height * pageWidth) / canvas.width,
        undefined,
        'FAST'
      )
    })

    pdf.save(fileName)
  } finally {
    element.classList.remove('is-exporting-pdf')
  }
}

export const buildPrintableRenderSections = (
  sections: PrintableFieldSection[],
  selectedFieldPaths: string[],
  showEmptyFields: boolean,
  labels: PrintValueLabels
): PrintableRenderSection[] => {
  const selectedPathSet = new Set(resolveSelectedFieldPaths(sections, selectedFieldPaths))

  return sections
    .map((section) => ({
      id: section.id,
      title: section.title,
      isGeneral: section.isGeneral,
      fields: section.fields
        .filter((field) => selectedPathSet.has(field.path))
        .filter((field) => showEmptyFields || !isPrintableFieldEmpty(field))
        .map((field) => buildFieldRenderModel(field, labels)),
    }))
    .filter((section) => section.fields.length > 0)
    // When the group between two general sections is left out, they continue each other.
    .reduce<PrintableRenderSection[]>((merged, section) => {
      const previous = merged.at(-1)
      if (previous?.isGeneral && section.isGeneral) {
        merged[merged.length - 1] = { ...previous, fields: [...previous.fields, ...section.fields] }
      } else {
        merged.push(section)
      }
      return merged
    }, [])
}

export const getPrintFieldValue = (formData: Record<string, unknown>, path: string): unknown => {
  return getFieldValue(formData, path)
}
