import { gatewayData, gatewayJson } from './httpClient'
import type { Template } from '../types'

export interface TemplatePage {
  data: Template[]
  total: number
  page: number
  perPage: number
}

export interface TemplateVersionData extends Record<string, unknown> {
  id: string
  version_number: number
  template_raw_schema: Record<string, unknown>
  permission_schema?: Record<string, unknown> | null
}

export interface TemplateData extends Record<string, unknown> {
  id: string
  title: string
  description: string
  raw_schema_version: TemplateVersionData | null
}

const templateCache = new Map<string, TemplateData>()
const editorTemplateCache = new Map<string, TemplateData>()
const templateListCache = new Map<string, TemplatePage>()
const templateListPromises = new Map<string, Promise<TemplatePage>>()
let listGeneration = 0
const templateFetchPromises = new Map<string, Promise<TemplateData>>()
const editorTemplateFetchPromises = new Map<string, Promise<TemplateData>>()

const fetchCached = (
  path: string,
  id: string,
  cache: Map<string, TemplateData>,
  inFlight: Map<string, Promise<TemplateData>>,
): Promise<TemplateData> => {
  const cached = cache.get(id)
  if (cached !== undefined) {
    return Promise.resolve(cached)
  }

  const pending = inFlight.get(id)
  if (pending !== undefined) {
    return pending
  }

  const promise = gatewayData<TemplateData>(path, 'Workflow template fetch failed')
    .then((data) => {
      cache.set(id, data)
      return data
    })
    .finally(() => {
      inFlight.delete(id)
    })

  inFlight.set(id, promise)
  return promise
}

export const getTemplates = async ({ page = 1, search = '' }: { page?: number; search?: string } = {}): Promise<TemplatePage> => {
  const key = new URLSearchParams({ page: String(page), perPage: '20', search: search.trim() }).toString()
  const cached = templateListCache.get(key)
  if (cached) return cached
  const pending = templateListPromises.get(key)
  if (pending) return pending
  const generation = listGeneration
  const promise = gatewayJson<TemplatePage>(`/templates?${key}`, 'Template get failed')
    .then((result) => {
      if (generation === listGeneration) templateListCache.set(key, result)
      return result
    }).finally(() => {
      if (generation === listGeneration) templateListPromises.delete(key)
    })
  templateListPromises.set(key, promise)
  return promise
}

/** The template and its active version, without permission rules. */
export const getWorkflowTemplate = (id: string): Promise<TemplateData> =>
  fetchCached(`/templates/${encodeURIComponent(id)}`, id, templateCache, templateFetchPromises)

/** Includes the permission rules; needs the `templates:edit` capability. */
export const getTemplateForEditing = (id: string): Promise<TemplateData> =>
  fetchCached(`/templates/${encodeURIComponent(id)}/editor`, id, editorTemplateCache, editorTemplateFetchPromises)

export const invalidateTemplateCache = (id?: string) => {
  if (id) {
    templateCache.delete(id)
    editorTemplateCache.delete(id)
  } else {
    templateCache.clear()
    editorTemplateCache.clear()
  }
}

export const invalidateTemplateListCache = () => {
  listGeneration += 1
  templateListCache.clear()
  templateListPromises.clear()
}
