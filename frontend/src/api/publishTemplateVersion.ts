import { invalidateTemplateCache, invalidateTemplateListCache } from './getTemplates'
import { gatewayJsonData } from './httpClient'

export const publishTemplateVersion = async (templateId: string, payload: {
  expectedCurrentVersionId: string
  templateRawSchema: object
  permissionSchema?: object
  title?: string
  description?: string
}) => {
  const data = await gatewayJsonData<Record<string, unknown> | null>(
    `/templates/${encodeURIComponent(templateId)}/publish`,
    'Template version publish failed',
    payload,
  )
  invalidateTemplateCache(templateId)
  invalidateTemplateListCache()
  return data ?? null
}
