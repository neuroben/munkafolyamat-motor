import { gatewayJsonData } from './httpClient'
import { invalidateTemplateListCache } from './getTemplates'

export const createWorkflowTemplateWithVersion = async (payload: {
    templateRawSchema: object
    permissionSchema?: object
    title: string
    description: string
}): Promise<{ id: string; initialVersionId: string; versionNumber: number; problems?: unknown }> => {
    const data = await gatewayJsonData<Record<string, unknown> | null>(
        '/templates',
        'Workflow template create failed',
        payload,
    )
    invalidateTemplateListCache()
    const templateId = String(data?.id ?? '')
    const initialVersion = (data?.initial_version ?? null) as Record<string, unknown> | null
    return {
        id: templateId,
        initialVersionId: String(initialVersion?.id ?? ''),
        versionNumber: Number(initialVersion?.version_number ?? 0),
        problems: data?.problems,
    }
}
