import { AppError } from '../../shared/errors.js'
import { markAsUtc } from '../../shared/timestamps.js'
import { assertDirectusOk, type DirectusApiClient } from '../directus/directusApiClient.js'
import { normalizeWorkflowInstanceClosedFlag } from '../workflow/workflowAccess.js'
import type { WorkflowInstanceService } from '../workflow/workflowInstanceService.js'

export interface InstanceComment {
  id: number
  instanceId: string
  authorUserId: string
  body: string
  createdAt: string
}

interface CommentRowsResponse {
  data?: Array<Record<string, unknown>>
}

interface CommentRowResponse {
  data?: Record<string, unknown>
}

const COLLECTION = 'instance_comment'

const COMMENT_FIELDS = 'id,instance_id,author_user_id,body,date_created'

const MAX_COMMENT_LENGTH = 2000

const normalizeText = (value: unknown): string => (typeof value === 'string' ? value : '')

const toComment = (record: Record<string, unknown>): InstanceComment => {
  const id = typeof record.id === 'number' ? record.id : Number(record.id ?? NaN)
  if (!Number.isInteger(id)) {
    throw new AppError(500, 'WORKFLOW_DATA_INVALID', 'Failed to load instance comments.')
  }
  return {
    id,
    instanceId: normalizeText(record.instance_id),
    authorUserId: normalizeText(record.author_user_id),
    body: normalizeText(record.body),
    createdAt: markAsUtc(normalizeText(record.date_created)),
  }
}

export class CommentService {
  constructor(
    private readonly apiClient: DirectusApiClient,
    private readonly workflowInstanceService: WorkflowInstanceService,
  ) {}

  async listComments(instanceId: string, userId: string): Promise<InstanceComment[]> {
    const target = this.requireInstanceId(instanceId)
    const user = this.requireUserId(userId)
    await this.assertCanOpenInstance(target, user)

    const payload = await this.apiClient.readJson<CommentRowsResponse>(
      `/items/${COLLECTION}`,
      {
        query: {
          fields: COMMENT_FIELDS,
          'filter[instance_id][_eq]': target,
          sort: 'date_created,id',
          limit: -1,
        },
      },
      'Failed to load instance comments',
    )
    const rows = Array.isArray(payload.data) ? payload.data : []
    return rows
      .filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
      .map(toComment)
  }

  async postComment(instanceId: string, userId: string, body: unknown): Promise<InstanceComment> {
    const target = this.requireInstanceId(instanceId)
    const user = this.requireUserId(userId)
    const text = this.validateBody(body)
    const view = await this.assertCanOpenInstance(target, user)

    if (normalizeWorkflowInstanceClosedFlag(view.instance.is_closed)) {
      throw new AppError(403, 'COMMENT_INSTANCE_CLOSED', 'Closed instances are read-only.')
    }

    const response = await this.apiClient.request(`/items/${COLLECTION}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instance_id: target,
        author_user_id: user,
        body: text,
      }),
    })
    await assertDirectusOk(response, 'Failed to save instance comment')
    const payload = (await response.json()) as CommentRowResponse
    if (!payload.data || typeof payload.data !== 'object') {
      throw new AppError(500, 'WORKFLOW_DATA_INVALID', 'Failed to save instance comment')
    }
    return toComment(payload.data)
  }

  private requireUserId(userId: string): string {
    const user = userId.trim()
    if (!user) {
      throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'An authenticated session is required.')
    }
    return user
  }

  private requireInstanceId(instanceId: string): string {
    const target = instanceId.trim()
    if (!target) {
      throw new AppError(400, 'WORKFLOW_INSTANCE_REQUIRED', 'A workflow instance id is required.')
    }
    return target
  }

  private validateBody(body: unknown): string {
    if (typeof body !== 'string' || !body.trim()) {
      throw new AppError(400, 'COMMENT_BODY_REQUIRED', 'Comment text is required.')
    }
    const text = body.trim()
    if (text.length > MAX_COMMENT_LENGTH) {
      throw new AppError(400, 'COMMENT_BODY_TOO_LONG', 'Comment text must be at most 2000 characters.')
    }
    return text
  }

  private async assertCanOpenInstance(instanceId: string, userId: string) {
    return this.workflowInstanceService.getAccessibleInstanceView(instanceId, userId, { recordSeen: false })
  }
}
