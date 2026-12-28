import { AppError } from '../../shared/errors.js'
import { toPagination } from '../../shared/pagination.js'
import { isDirectusNotFound, type DirectusApiClient } from '../directus/directusApiClient.js'

type RawRecord = Record<string, unknown>

export interface TemplateSummary {
  id: string
  title: string
  description: string
  user_created: string | null
  date_created: string | null
}

export interface TemplateVersionDetail {
  id: string
  version_number: number
  template_raw_schema: RawRecord
  permission_schema?: RawRecord | null
}

export interface TemplateDetail extends TemplateSummary {
  raw_schema_version: TemplateVersionDetail | null
}

const SUMMARY_FIELDS = ['id', 'title', 'description', 'user_created', 'date_created']

const DETAIL_FIELDS = [
  ...SUMMARY_FIELDS,
  'raw_schema_version.id',
  'raw_schema_version.version_number',
  'raw_schema_version.template_raw_schema',
  'raw_schema_version.permission_schema',
].join(',')

// Older drafts also carry the rules inside the schema, not only in permission_schema.
const PERMISSION_KEYS = ['field_rules', 'role_transition_settings']

const isPlainObject = (value: unknown): value is RawRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const readString = (value: unknown): string => (typeof value === 'string' ? value : '')

const readOptionalString = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

const toSummary = (raw: RawRecord): TemplateSummary => ({
  id: String(raw.id ?? ''),
  title: readString(raw.title),
  description: readString(raw.description),
  user_created: readOptionalString(raw.user_created),
  date_created: readOptionalString(raw.date_created),
})

const withoutPermissionData = (schema: RawRecord): RawRecord =>
  Object.fromEntries(Object.entries(schema).filter(([key]) => !PERMISSION_KEYS.includes(key)))

/**
 * The only read path for templates. Queries are fixed here, so a client can
 * never choose fields or filters for a request that runs with the admin token.
 */
export class TemplateReadService {
  constructor(private readonly directusApiClient: DirectusApiClient) {}

  async listTemplates(params: { page?: number; perPage?: number; search?: string } = {}) {
    const pagination = toPagination(params.page, params.perPage, 20, 100)
    const page = pagination.page
    const perPage = Math.max(1, pagination.perPage)
    const offset = (page - 1) * perPage
    if (!Number.isSafeInteger(offset)) throw new AppError(400, 'PAGINATION_INVALID', 'Page is out of range.')
    const search = params.search?.trim().slice(0, 200) ?? ''
    const payload = await this.directusApiClient.readJson<{ data?: RawRecord[]; meta?: { filter_count?: number } }>(
      '/items/template',
      { query: {
        fields: SUMMARY_FIELDS.join(','), limit: Math.max(1, perPage), offset,
        sort: 'title,id', meta: 'filter_count',
        ...(search ? { filter: JSON.stringify({ _or: [
          { title: { _icontains: search } }, { description: { _icontains: search } },
        ] }) } : {}),
      } },
      'Workflow templates fetch failed',
    )

    const data = (payload.data ?? []).map(toSummary)
    return { data, total: payload.meta?.filter_count ?? data.length, page, perPage: Math.max(1, perPage) }
  }

  /** Enough to preview and start a template, without its permission rules. */
  async getTemplate(templateId: string): Promise<TemplateDetail> {
    const raw = await this.loadTemplate(templateId)
    const version = raw.raw_schema_version

    return {
      ...toSummary(raw),
      raw_schema_version: isPlainObject(version)
        ? {
          id: String(version.id ?? ''),
          version_number: Number(version.version_number ?? 0),
          template_raw_schema: withoutPermissionData(
            isPlainObject(version.template_raw_schema) ? version.template_raw_schema : {},
          ),
        }
        : null,
    }
  }

  async getTemplateForEditing(templateId: string): Promise<TemplateDetail> {
    const raw = await this.loadTemplate(templateId)
    const version = raw.raw_schema_version

    return {
      ...toSummary(raw),
      raw_schema_version: isPlainObject(version)
        ? {
          id: String(version.id ?? ''),
          version_number: Number(version.version_number ?? 0),
          template_raw_schema: isPlainObject(version.template_raw_schema) ? version.template_raw_schema : {},
          permission_schema: isPlainObject(version.permission_schema) ? version.permission_schema : null,
        }
        : null,
    }
  }

  private async loadTemplate(templateId: string): Promise<RawRecord> {
    try {
      const payload = await this.directusApiClient.readJson<{ data?: RawRecord }>(
        `/items/template/${encodeURIComponent(templateId)}`,
        { query: { fields: DETAIL_FIELDS } },
        'Workflow template fetch failed',
      )

      if (isPlainObject(payload.data)) {
        return payload.data
      }
    } catch (error) {
      if (!isDirectusNotFound(error)) {
        throw error
      }
    }

    throw new AppError(404, 'WORKFLOW_TEMPLATE_NOT_FOUND', 'Workflow template was not found.')
  }
}
