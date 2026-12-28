import type { RJSFSchema } from '@rjsf/utils'

export interface FormPrintQueryState {
  selectedFieldPaths: string[]
  showEmptyFields: boolean
  autoExportPdf: boolean
}

export interface PrintableFieldDescriptor {
  path: string
  key: string
  label: string
  fullLabel: string
  sectionId: string
  sectionTitle: string
  groupTitles: string[]
  schema: RJSFSchema
  uiSchema: Record<string, unknown>
  value: unknown
  isArrayField: boolean
  isObjectField: boolean
  isLongText: boolean
  searchText: string
}

export interface PrintableFieldSection {
  id: string
  title: string
  /** Holds fields outside any group. There may be several, one before and one after a group. */
  isGeneral: boolean
  fields: PrintableFieldDescriptor[]
}

export interface PrintableFieldSummary {
  selectedFieldCount: number
  selectedSectionCount: number
  hiddenEmptyFieldCount: number
}

export type PrintArrayRenderMode =
  | 'primitive-list'
  | 'primitive-block-list'
  | 'record-list'

export interface PrintableArrayRecordEntry {
  key: string
  label: string
  value: string
  multiline: boolean
  wide: boolean
}

export interface PrintableArrayRenderModel {
  mode: PrintArrayRenderMode
  primitiveRows: string[]
  records: Array<{
    id: string
    entries: PrintableArrayRecordEntry[]
  }>
}

export interface PrintableFieldRenderModel {
  descriptor: PrintableFieldDescriptor
  displayValue: string
  multiline: boolean
  arrayModel: PrintableArrayRenderModel | null
}

export interface PrintableRenderSection {
  id: string
  title: string
  isGeneral: boolean
  fields: PrintableFieldRenderModel[]
}
