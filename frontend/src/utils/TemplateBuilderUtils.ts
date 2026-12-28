export interface SaveStatus {
  type: 'success' | 'error'
  message: string
  templateId?: string
}

export const INITIAL_SCHEMA_JSON = JSON.stringify({ type: 'object', properties: {} })
export const INITIAL_UI_SCHEMA_JSON = JSON.stringify({})

export const formatJsonForDisplay = (value: string): string => {
  try {
    return JSON.stringify(JSON.parse(value), null, 2)
  } catch {
    return value
  }
}

export const isValidJson = (value: string): boolean => {
  try {
    JSON.parse(value)
    return true
  } catch {
    return false
  }
}
