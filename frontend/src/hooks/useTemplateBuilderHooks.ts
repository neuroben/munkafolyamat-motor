import { useCallback, useState } from 'react'
import {
  SaveStatus,
  INITIAL_SCHEMA_JSON,
  INITIAL_UI_SCHEMA_JSON
} from '../utils/TemplateBuilderUtils'

interface UseTemplateBuilderHookResult {
  schema: string
  uischema: string
  saveStatus: SaveStatus | null
  isSchemaValid: boolean
  setSaveStatus: (value: SaveStatus | null) => void
  handleBuilderChange: (newSchema: string, newUiSchema: string) => void
  resetBuilder: () => void
}

export const useTemplateBuilderHook = (): UseTemplateBuilderHookResult => {
  const [schema, setSchema] = useState<string>(INITIAL_SCHEMA_JSON)
  const [uischema, setUiSchema] = useState<string>(INITIAL_UI_SCHEMA_JSON)
  const [saveStatus, setSaveStatus] = useState<SaveStatus | null>(null)
  const isSchemaValid = true

  const resetBuilder = useCallback((): void => {
    setSchema(INITIAL_SCHEMA_JSON)
    setUiSchema(INITIAL_UI_SCHEMA_JSON)
    setSaveStatus(null)
  }, [])

  const handleBuilderChange = useCallback((newSchema: string, newUiSchema: string): void => {
    setSchema(newSchema)
    setUiSchema(newUiSchema)
  }, [])

  return {
    schema,
    uischema,
    saveStatus,
    isSchemaValid,
    setSaveStatus,
    handleBuilderChange,
    resetBuilder
  }
}
