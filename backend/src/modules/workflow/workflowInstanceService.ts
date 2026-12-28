import { AppError, isAppError } from '../../shared/errors.js'
import { markAsUtc } from '../../shared/timestamps.js'
import { randomUUID } from 'node:crypto'
import { assertDirectusOk, DirectusApiClient } from '../directus/directusApiClient.js'
import {
  assertApprovableWorkflowFormData,
  getDueFieldKeys,
  assertNoDisallowedFieldChanges,
  assertValidWorkflowStepIndex,
  buildChangedFields,
  buildWorkflowAccessContext,
  completeUnchangedFields,
  createNoAccessError,
  filterFormDataForAccess,
  filterHistoryEntriesForAccess,
  filterSchemaForAccess,
  filterUiSchemaForAccess,
  getCurrentStepIndex,
  getHistoryFieldName,
  getInstanceActorStates,
  getInstanceHistoryEntries,
  getApprovalsBeforeState,
  getInstanceStateApprovals,
  getLatestFormDataUpToState,
  getLastBusinessState,
  getNextDynamicStateIndex,
  getRuntimeClosedState,
  findWorkflowProblems,
  getSubmitterRoleName,
  getTopLevelSchemaFieldKeys,
  isStateCompletionSatisfied,  isWorkflowInstanceClosed,
  normalizeWorkflowInstanceClosedFlag,
  normalizeTemplateDraftPayload,
  normalizeTemplateDraftPayloadForSave,
  readIdValue,
  resolveInstanceCreatorId,
  resolveUserRolesAtState,
  type LiveRoleActors,
} from './workflowAccess.js'
import {
  buildWorkflowFileAssetUrl,
  getValueAtWorkflowFieldPath,
  listWorkflowFileFieldPaths,
  normalizeWorkflowFileEntries,
  readWorkflowFileMetadata,
  setValueAtWorkflowFieldPath,
  type WorkflowFileEntry,
} from './workflowFileFields.js'
import type { ChangedSinceSeen, InstanceActorState, NoAccessReason, StateApproval, TemplateDraftPayload, TemplateFieldRule, TemplateRoleTransitionSetting, TemplateStateSlot, WorkflowAccessContext } from './types.js'
import { isRoleAssignmentSelection } from './types.js'
import { dropInactiveGroupValues } from './conditionalGroups.js'
import { findChangedFieldKey } from './templateFieldKeys.js'
import { buildInstanceIdPrefix, buildInstanceNumberKey, formatInstanceId, readLastInstanceNumber } from './workflowInstanceId.js'
import type { DirectoryService } from '../directory/directoryService.js'
import type { DirectoryTagKind } from '../directory/directoryService.js'
import type { AppSettingsService } from '../settings/appSettingsService.js'

type RawRecord = Record<string, unknown>

const MAX_INSTANCE_ID_ATTEMPTS = 5

/** The stored version of an instance; null until its first modification. */
const readDateUpdatedValue = (instance: RawRecord): string | null => {
  const value = instance.date_updated
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

const createConcurrentModificationError = (): AppError =>
  new AppError(
    409,
    'WORKFLOW_CONCURRENT_MODIFICATION',
    'The form was changed by someone else. Reload it and try again.',
  )

const isDuplicateRecordError = (error: unknown): boolean => {
  if (!(error instanceof AppError) || error.code !== 'DIRECTUS_REQUEST_FAILED') {
    return false
  }

  return /already exists|duplicate|unique/i.test(error.message)
}

interface DirectusWorkflowFileRecord {
  id?: string
  filename_download?: string
  type?: string
  filesize?: number
  created_on?: string
  uploaded_by?: string | { id?: string }
  metadata?: {
    workflow?: {
      instanceId?: string
      fieldPath?: string
      uploadedBy?: string
      status?: string
      expiresAt?: string
    }
  } | null
}

interface WorkflowInstanceSummary {
  id: string
  templateId: string
  templateTitle: string
  templateRawSchemaVersionId: string
  createdBy: string
  dateCreated: string
  dateUpdated?: string
  currentStepIndex: number
  isClosed: boolean
  actors: unknown
}

interface PaginatedResult<T> {
  data: T[]
  total: number
  limit: number
  offset: number
}

interface CreateWorkflowInstanceInput {
  template_id: string
  assignments: unknown
}

interface WorkflowInstanceView {
  instance: RawRecord
  template: {
    id: string
    title: string
    description: string
  }
  rawSchemaVersion: {
    id: string
    versionNumber: number
  }
  draftPayload: TemplateDraftPayload
  formData: Record<string, unknown>
  accessContext: WorkflowAccessContext
  schemaForRender: Record<string, unknown>
  uiSchemaForRender: Record<string, unknown>
  changedSinceSeen: ChangedSinceSeen
}

interface PreparedWorkflowFiles {
  formData: Record<string, unknown>
  finalizeFileIds: string[]
  deleteFileIds: string[]
  fileChanges: Array<{
    fieldPath: string
    added: string[]
    removed: string[]
  }>
}

export interface WorkflowTransitionNoAccessResult {
  noAccessReason: NoAccessReason
}

export type WorkflowTransitionResult = WorkflowInstanceView | WorkflowTransitionNoAccessResult

const ensurePlainObject = (value: unknown, message: string): Record<string, unknown> => {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }

  throw new AppError(500, 'WORKFLOW_DATA_INVALID', message)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const mergeRecords = (base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> => {
  const result: Record<string, unknown> = { ...base }

  for (const [key, patchValue] of Object.entries(patch)) {
    if (isRecord(patchValue) && isRecord(result[key])) {
      result[key] = mergeRecords(result[key] as Record<string, unknown>, patchValue)
      continue
    }

    result[key] = patchValue
  }

  return result
}

interface TagRoleRef {
  roleName: string
  kind: DirectoryTagKind
  tagId: string
}

/**
 * Collects tag-sourced owner roles from actor states for live membership
 * resolution. Named-user roles are skipped (snapshot stays authoritative);
 * the first occurrence of a role wins across states.
 */
const collectTagRoleRefs = (states: InstanceActorState[]): TagRoleRef[] => {
  const refs: TagRoleRef[] = []
  const seen = new Set<string>()
  for (const state of states) {
    for (const [roleName, source] of Object.entries(state.roleAssignmentSources ?? {})) {
      if (source.type === 'user' || seen.has(roleName)) {
        continue
      }
      seen.add(roleName)
      refs.push({ roleName, kind: source.type, tagId: source.sourceId ?? '' })
    }
  }
  return refs
}

const readAssignmentActorIds = (entry: unknown): string[] => {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    return []
  }

  const actorIds = (entry as { actorIds?: unknown }).actorIds
  if (!Array.isArray(actorIds)) {
    return []
  }

  return Array.from(
    new Set(
      actorIds
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map((id) => id.trim()),
    ),
  )
}

/** The version's permission schema wins over the rules that older drafts carry inside the schema. */
const withPermissionSchema = (draftPayload: TemplateDraftPayload, permissionSchema: unknown): TemplateDraftPayload => {
  const { field_rules: fieldRules, role_transition_settings: transitionSettings } = (permissionSchema ?? {}) as Record<string, unknown>
  return {
    ...draftPayload,
    ...(Array.isArray(fieldRules) ? { field_rules: fieldRules as TemplateFieldRule[] } : {}),
    ...(Array.isArray(transitionSettings) ? { role_transition_settings: transitionSettings as TemplateRoleTransitionSetting[] } : {}),
  }
}

export class WorkflowInstanceService {
  constructor(
    private readonly directusApiClient: DirectusApiClient,
    private readonly directoryService?: DirectoryService,
    private readonly settingsStore?: Pick<AppSettingsService, 'readInternalSetting' | 'writeInternalSetting'>,
  ) {}

  private readonly writeLocks = new Map<string, Promise<void>>()

  /** Runs the writes of one record one after the other within this process. */
  private async withWriteLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.writeLocks.get(key) ?? Promise.resolve()
    let releaseLock: () => void = () => undefined
    const lock = new Promise<void>((resolve) => {
      releaseLock = resolve
    })
    // Chain behind the previous holder; the last one removes the entry.
    const current = previous.then(() => lock)
    this.writeLocks.set(key, current)
    await previous
    try {
      return await operation()
    } finally {
      releaseLock()
      if (this.writeLocks.get(key) === current) this.writeLocks.delete(key)
    }
  }

  async createInstance(userId: string, input: CreateWorkflowInstanceInput): Promise<RawRecord> {
    const templateId = typeof input.template_id === 'string' ? input.template_id.trim() : ''

    if (!templateId) {
      throw new AppError(400, 'WORKFLOW_TEMPLATE_ID_REQUIRED', 'Workflow template id is required.')
    }

    if (!input.assignments || typeof input.assignments !== 'object' || Array.isArray(input.assignments)) {
      throw new AppError(400, 'WORKFLOW_ASSIGNMENTS_REQUIRED', 'Workflow role assignments must be provided.')
    }

    const templateResponse = await this.directusApiClient.readJson<{ data?: RawRecord }>(
      `/items/template/${encodeURIComponent(templateId)}`,
      { query: { fields: 'id,title,raw_schema_version.id,raw_schema_version.version_number,raw_schema_version.template_raw_schema,raw_schema_version.permission_schema' } },
      'Workflow template fetch failed',
    )
    const template = templateResponse.data
    if (!template || typeof template !== 'object') {
      throw new AppError(404, 'WORKFLOW_TEMPLATE_NOT_FOUND', 'Workflow template was not found.')
    }

    const rawSchemaVersion = ensurePlainObject(template.raw_schema_version, 'Workflow template has no active schema version.')
    const rawSchemaVersionId = typeof rawSchemaVersion.id === 'string' ? rawSchemaVersion.id : ''
    if (!rawSchemaVersionId) {
      throw new AppError(400, 'WORKFLOW_TEMPLATE_VERSION_REQUIRED', 'Workflow template has no active schema version.')
    }

    const draftPayload = normalizeTemplateDraftPayload(
      ensurePlainObject(rawSchemaVersion.template_raw_schema, 'Workflow template has an invalid schema.') as unknown as TemplateDraftPayload,
    )
    const problems = findWorkflowProblems(withPermissionSchema(draftPayload, rawSchemaVersion.permission_schema))
    if (problems.length > 0) {
      throw new AppError(
        400,
        'WORKFLOW_TEMPLATE_NOT_STARTABLE',
        `No case of this template could be finished: ${problems.map(({ code, names }) => [code, ...names].join(' ')).join('; ')}.`,
        { problems },
      )
    }
    const assignments = { ...(input.assignments as Record<string, unknown>) }

    // Whoever starts the instance is the submitter: if the client sent no
    // assignment for the submitter role, the authenticated user is added
    // automatically.
    const submitterRoleName = getSubmitterRoleName(draftPayload.roles)
    if (submitterRoleName && readAssignmentActorIds(assignments[submitterRoleName]).length === 0) {
      const previousEntry =
        typeof assignments[submitterRoleName] === 'object' && assignments[submitterRoleName] !== null
          ? (assignments[submitterRoleName] as Record<string, unknown>)
          : {}
      assignments[submitterRoleName] = { ...previousEntry, type: 'user', actorIds: [userId] }
    }

    const roles = new Set(draftPayload.roles.map((role) => role.roleName))
    const parseAssignment = (roleName: string): {
      actorIds: string[]
      assignmentType?: 'user' | 'group' | 'department' | 'project'
      assignmentSourceId: string
      assignmentSourceLabel: string
      assignmentSourceKind?: 'group' | 'department' | 'project'
    } => {
      const entry = assignments[roleName]
      const assignment = typeof entry === 'object' && entry !== null && !Array.isArray(entry)
        ? entry as Record<string, unknown>
        : {}
      const actorIds = readAssignmentActorIds(assignment)
      const assignmentType =
        assignment.type === 'user' || assignment.type === 'group' || assignment.type === 'department' || assignment.type === 'project'
          ? assignment.type
          : undefined
      if (actorIds.length > 0 && !assignmentType) {
        throw new AppError(400, 'WORKFLOW_ASSIGNMENT_TYPE_INVALID', `Workflow role ${roleName} has an invalid assignment type.`)
      }
      const assignmentSourceKind =
        assignment.sourceKind === 'group' || assignment.sourceKind === 'department' || assignment.sourceKind === 'project'
          ? assignment.sourceKind
          : undefined

      return {
        actorIds,
        assignmentType,
        assignmentSourceId: typeof assignment.sourceId === 'string' ? assignment.sourceId.trim() : '',
        assignmentSourceLabel: typeof assignment.sourceLabel === 'string' ? assignment.sourceLabel.trim() : '',
        assignmentSourceKind,
      }
    }

    // Client-asserted assignments are verified against the directory:
    // user ids must exist (and be active), tag sources must exist, and
    // claimed members must actually belong to the tag. Unverified ids,
    // ghost users and cross-tag assignments are rejected here.
    if (!this.directoryService) {
      throw new AppError(503, 'DIRECTORY_UNAVAILABLE', 'The user directory is unavailable for assignment verification.')
    }
    const directoryService = this.directoryService
    const verifiedActorIdsByRole = new Map<string, string[]>()
    for (const role of draftPayload.roles) {
      const parsed = parseAssignment(role.roleName)
      verifiedActorIdsByRole.set(role.roleName, await this.verifyAssignmentActors(directoryService, role.roleName, parsed))
    }

    const assignmentForRole = (roleName: string) => {
      const parsed = parseAssignment(roleName)
      return {
        ...parsed,
        actorIds: verifiedActorIdsByRole.get(roleName) ?? parsed.actorIds,
      }
    }
    const requiredRoleNames = new Set(
      draftPayload.states
        .filter((state) => !state.isTerminal)
        .flatMap((state) => state.ownerRoleNames?.length ? state.ownerRoleNames : [state.ownerRoleName?.trim()]),
    )
    requiredRoleNames.forEach((roleName) => {
      if (!roleName || !roles.has(roleName)) {
        throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Workflow role ${roleName ?? ''} is invalid.`)
      }
      if (assignmentForRole(roleName).actorIds.length === 0) {
        throw new AppError(400, 'WORKFLOW_ASSIGNEE_REQUIRED', `Workflow role ${roleName} has no assignee.`)
      }
    })

    const actors = draftPayload.states.map((state) => {
      const ownerRoleName = state.ownerRoleName?.trim() ?? ''
      const ownerRoleNames = state.ownerRoleNames?.length ? state.ownerRoleNames : (ownerRoleName ? [ownerRoleName] : [])
      if (!state.isTerminal && (ownerRoleNames.length === 0 || ownerRoleNames.some((name) => !roles.has(name)))) {
        throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Workflow state ${state.index} has an invalid owner role.`)
      }
      // Parallel states resolve actors per owner role; the flat `actor`
      // stays the union for backward-compatible access checks.
      // `roleAssignmentSources` records the declarative source per role so
      // later access checks can resolve tag membership live (see
      // resolveLiveRoleActors); the snapshot stays as audit/fallback.
      const roleActors: Record<string, string[]> = {}
      const roleAssignmentSources: Record<string, {
        type: 'user' | 'group' | 'department' | 'project'
        sourceId?: string
        sourceLabel?: string
        sourceKind?: 'group' | 'department' | 'project'
      }> = {}
      const flatActorIds: string[] = []
      for (const roleName of state.isTerminal ? [] : ownerRoleNames) {
        const assignment = assignmentForRole(roleName)
        const ids = assignment.actorIds
        if (ids.length > 0) {
          roleActors[roleName] = ids
          flatActorIds.push(...ids)
        }
        if (assignment.assignmentType) {
          roleAssignmentSources[roleName] = {
            type: assignment.assignmentType,
            ...(assignment.assignmentSourceId ? { sourceId: assignment.assignmentSourceId } : {}),
            ...(assignment.assignmentSourceLabel ? { sourceLabel: assignment.assignmentSourceLabel } : {}),
            ...(assignment.assignmentSourceKind ? { sourceKind: assignment.assignmentSourceKind } : {}),
          }
        }
      }
      const uniqueFlatActorIds = Array.from(new Set(flatActorIds))
      if (!state.isTerminal && state.index > 0 && uniqueFlatActorIds.length === 0) {
        throw new AppError(400, 'WORKFLOW_ASSIGNEE_REQUIRED', `Workflow state ${state.index} has no assignee.`)
      }
      const firstRoleAssignment = !state.isTerminal && ownerRoleNames.length > 0
        ? assignmentForRole(ownerRoleNames[0] as string)
        : undefined
      return {
        index: state.index,
        name: state.name,
        ownerRoleName,
        isTerminal: state.isTerminal === true,
        ownerRoleNames,
        ...(state.completionPolicy ? { completionPolicy: state.completionPolicy } : {}),
        ...(Object.keys(roleActors).length > 0 ? { roleActors } : {}),
        ...(Object.keys(roleAssignmentSources).length > 0 ? { roleAssignmentSources } : {}),
        actor: uniqueFlatActorIds.length <= 1 ? (uniqueFlatActorIds[0] ?? '') : uniqueFlatActorIds,
        ...(!state.isTerminal && firstRoleAssignment?.assignmentType ? {
          assignmentType: firstRoleAssignment.assignmentType,
          ...(firstRoleAssignment.assignmentSourceId ? { assignmentSourceId: firstRoleAssignment.assignmentSourceId } : {}),
          ...(firstRoleAssignment.assignmentSourceLabel ? { assignmentSourceLabel: firstRoleAssignment.assignmentSourceLabel } : {}),
          ...(firstRoleAssignment.assignmentSourceKind ? { assignmentSourceKind: firstRoleAssignment.assignmentSourceKind } : {}),
        } : {}),
      }
    })
    // The initiator may never occupy a downstream approver seat: otherwise
    // anyone could create an instance on any template and approve their own
    // request. Rework loops back to step 0 are unaffected (that is the
    // initiator's own submitter role).
    const selfApprovedDownstream = actors.some((state) => {
      if (state.index <= 0 || state.isTerminal) {
        return false
      }
      const actorValue = state.actor
      const actorList = Array.isArray(actorValue) ? actorValue : [actorValue]
      return actorList.includes(userId)
    })
    if (selfApprovedDownstream) {
      throw new AppError(403, 'WORKFLOW_SELF_APPROVAL_FORBIDDEN', 'The initiator cannot be assigned to a downstream approver role.')
    }
    const idPrefix = buildInstanceIdPrefix(String(template.title ?? ''))

    const payload: Record<string, unknown> = {
      template_id: templateId,
      current_step_index: 0,
      created_by: userId,
      actors: { states: actors, approvals: [] },
      date_created: new Date().toISOString(),
    }

    if (rawSchemaVersionId) {
      payload.template_raw_schema_version_id = rawSchemaVersionId
    }

    // One start at a time per form, so simultaneous starts get consecutive
    // numbers. Another API process may still take the number first; the
    // primary key refuses that and the next number is tried.
    return this.withWriteLock(`instance-id:${idPrefix}`, async () => {
      let number = 0
      for (let attempt = 0; attempt < MAX_INSTANCE_ID_ATTEMPTS; attempt += 1) {
        number = Math.max(number, await this.loadLastInstanceNumber(idPrefix)) + 1
        let response: Response
        try {
          // Kept before the request exists, so the number is never given out
          // again, not even after the request was deleted.
          await this.settingsStore?.writeInternalSetting(buildInstanceNumberKey(idPrefix), String(number), userId)
          response = await this.directusApiClient.request('/items/instance', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ id: formatInstanceId(idPrefix, number), ...payload }),
          })
          await assertDirectusOk(response, 'Workflow instance create failed')
        } catch (error) {
          if (attempt < MAX_INSTANCE_ID_ATTEMPTS - 1 && isDuplicateRecordError(error)) {
            continue
          }
          throw error
        }

        const created = (await response.json()) as { data?: RawRecord }

        if (!created.data || typeof created.data !== 'object') {
          throw new AppError(502, 'WORKFLOW_INSTANCE_CREATE_FAILED', 'Workflow instance create failed: invalid response.')
        }

        return created.data
      }

      throw new AppError(502, 'WORKFLOW_INSTANCE_CREATE_FAILED', 'Workflow instance create failed: could not allocate an id.')
    })
  }

  private async loadLastInstanceNumber(idPrefix: string): Promise<number> {
    const [payload, storedNumber] = await Promise.all([
      this.directusApiClient.readJson<{ data?: Array<{ id?: unknown }> }>(
        '/items/instance',
        {
          // The newest few are enough: the numbers grow with the creation date.
          query: { 'filter[id][_starts_with]': idPrefix, fields: 'id', sort: '-date_created', limit: 20 },
        },
        'Workflow instance list fetch failed',
      ),
      this.settingsStore?.readInternalSetting(buildInstanceNumberKey(idPrefix)),
    ])
    // The stored requests also count, in case the kept number is missing or behind.
    const lastUsed = readLastInstanceNumber(idPrefix, Array.isArray(payload.data) ? payload.data.map((record) => record.id) : [])
    const lastKept = Number(storedNumber ?? 0)
    return Number.isSafeInteger(lastKept) ? Math.max(lastUsed, lastKept) : lastUsed
  }

  async createTemplate(
    userId: string,
    input: { templateRawSchema: unknown; permissionSchema?: unknown; title?: string; description?: string },
  ): Promise<RawRecord> {
    if (!userId) {
      throw new AppError(400, 'USER_ID_REQUIRED', 'User id is required.')
    }
    const templateRawSchema = this.validateTemplateDraftPayload(input.templateRawSchema, input.permissionSchema)

    const versionId = randomUUID()
    const templateId = randomUUID()
    const versionResponse = await this.directusApiClient.request('/items/template_raw_schema_version', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: versionId,
        template_raw_schema: templateRawSchema,
        permission_schema: input.permissionSchema,
        version_number: 0,
        template_version: templateId,
        user_created: userId,
      }),
    })
    await assertDirectusOk(versionResponse, 'Template schema version create failed')
    const createdVersion = (await versionResponse.json()) as { data?: RawRecord }

    try {
      const templateResponse = await this.directusApiClient.request('/items/template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: templateId,
          title: typeof input.title === 'string' && input.title.trim() ? input.title.trim() : 'Untitled template',
          description: typeof input.description === 'string' ? input.description : '',
          raw_schema_version: versionId,
          user_created: userId,
        }),
      })
      await assertDirectusOk(templateResponse, 'Workflow template create failed')
      const createdTemplate = (await templateResponse.json()) as { data?: RawRecord }
      return {
        ...(createdTemplate.data ?? { id: templateId }),
        initial_version: createdVersion.data ?? { id: versionId },
        problems: findWorkflowProblems(withPermissionSchema(templateRawSchema, input.permissionSchema)),
      }
    } catch (error) {
      await this.directusApiClient.request(`/items/template_raw_schema_version/${encodeURIComponent(versionId)}`, {
        method: 'DELETE',
      }).catch(() => undefined)
      throw error
    }
  }

  /**
   * Resolves on whose behalf a parallel-state approval counts. Callers with
   * a single pending role need no disambiguation; ambiguous callers must
   * name their role explicitly.
   */
  private resolveApproverRole(requestedRoleName: unknown, userPendingRoles: string[]): string {
    const requested = typeof requestedRoleName === 'string' ? requestedRoleName.trim() : ''
    if (requested) {
      if (!userPendingRoles.includes(requested)) {
        throw new AppError(400, 'WORKFLOW_ROLE_NOT_PENDING', `Role ${requested} has no pending approval for this user in the current state.`)
      }

      return requested
    }

    if (userPendingRoles.length === 1 && userPendingRoles[0]) {
      return userPendingRoles[0]
    }

    throw new AppError(400, 'WORKFLOW_APPROVER_ROLE_REQUIRED', 'Specify roleName: several roles are waiting for this user in the current state.')
  }

  private async verifyAssignmentActors(
    directoryService: DirectoryService,
    roleName: string,
    parsed: {
      actorIds: string[]
      assignmentType?: 'user' | 'group' | 'department' | 'project'
      assignmentSourceId: string
      assignmentSourceKind?: 'group' | 'department' | 'project'
    },
  ): Promise<string[]> {
    // Nothing claimed at all (assignments without a type were already
    // rejected at parse time when they carry actor ids).
    if (!parsed.assignmentType) {
      return []
    }

    if (parsed.assignmentType === 'user') {
      if (parsed.actorIds.length === 0) {
        return []
      }
      const existing = await directoryService.resolveExistingActiveUserIds(parsed.actorIds)
      const unknown = parsed.actorIds.filter((id) => !existing.has(id))
      if (unknown.length > 0) {
        throw new AppError(400, 'WORKFLOW_ASSIGNEE_UNKNOWN', `Workflow role ${roleName} lists unknown users: ${unknown.join(', ')}.`)
      }
      return parsed.actorIds
    }

    const tagKind: DirectoryTagKind = parsed.assignmentType
    if (parsed.assignmentSourceKind && parsed.assignmentSourceKind !== tagKind) {
      throw new AppError(400, 'WORKFLOW_ASSIGNMENT_SOURCE_INVALID', `Workflow role ${roleName} mixes assignment type ${tagKind} with source ${parsed.assignmentSourceKind}.`)
    }
    if (!parsed.assignmentSourceId) {
      throw new AppError(400, 'WORKFLOW_ASSIGNMENT_SOURCE_REQUIRED', `Workflow role ${roleName} needs a ${tagKind} source.`)
    }

    const memberIds = await directoryService.resolveTagMemberUserIds(tagKind, parsed.assignmentSourceId)
    if (memberIds === null) {
      throw new AppError(400, 'WORKFLOW_ASSIGNMENT_SOURCE_UNKNOWN', `Workflow role ${roleName} references an unknown ${tagKind}.`)
    }

    // Empty claim means "the whole tag"; a non-empty claim must be a
    // subset of the actual tag members.
    const claimed = parsed.actorIds
    if (claimed.length === 0) {
      return memberIds
    }
    const memberSet = new Set(memberIds)
    const outsiders = claimed.filter((id) => !memberSet.has(id))
    if (outsiders.length > 0) {
      throw new AppError(400, 'WORKFLOW_ASSIGNEE_NOT_A_MEMBER', `Workflow role ${roleName} lists users outside the selected ${tagKind}: ${outsiders.join(', ')}.`)
    }
    return claimed
  }

  /**
   * Resolves current tag membership for the given refs, batched by tag kind
   * (one junction query per kind via `_in`, no full-directory load, no
   * cache). Fail-closed: kinds that fail to load (or a missing directory)
   * simply yield no entry, and `buildLiveRoleActors` denies those roles.
   * Availability note: named-user roles never consult this map, so they
   * keep working even during a directory outage.
   */
  private async loadTagMemberships(refs: TagRoleRef[]): Promise<Map<DirectoryTagKind, Map<string, string[]>>> {
    const memberships = new Map<DirectoryTagKind, Map<string, string[]>>()
    if (!this.directoryService || refs.length === 0) {
      return memberships
    }

    const tagIdsByKind = new Map<DirectoryTagKind, string[]>()
    for (const ref of refs) {
      if (!ref.tagId) {
        continue
      }
      const tagIds = tagIdsByKind.get(ref.kind) ?? []
      if (!tagIds.includes(ref.tagId)) {
        tagIds.push(ref.tagId)
      }
      tagIdsByKind.set(ref.kind, tagIds)
    }

    for (const [kind, tagIds] of tagIdsByKind) {
      try {
        memberships.set(kind, await this.directoryService.resolveActiveMembersForTags(kind, tagIds))
      } catch {
        // Fail-closed: roles of this kind resolve to empty (deny) below.
      }
    }
    return memberships
  }

  /**
   * Builds the live actor map for tag-sourced roles: resolved members win,
   * unknown/deleted tags and unloadable kinds resolve to empty (deny).
   * Roles without an entry keep snapshot semantics in the access layer.
   */
  private buildLiveRoleActors(
    states: InstanceActorState[],
    memberships: Map<DirectoryTagKind, Map<string, string[]>>,
  ): LiveRoleActors {
    const live = new Map<string, string[]>()
    for (const ref of collectTagRoleRefs(states)) {
      if (live.has(ref.roleName)) {
        continue
      }
      const members = ref.tagId
        ? memberships.get(ref.kind)?.get(ref.tagId) ?? []
        : []
      live.set(ref.roleName, members)
    }
    return live
  }

  private validateTemplateDraftPayload(
    templateRawSchema: unknown,
    permissionSchema?: unknown,
    options?: { requireFieldRules?: boolean },
  ): TemplateDraftPayload {
    if (!templateRawSchema || typeof templateRawSchema !== 'object' || Array.isArray(templateRawSchema)) {
      throw new AppError(400, 'TEMPLATE_SCHEMA_INVALID', 'Template schema must be an object.')
    }
    // Pre-normalize checks: normalize dedupes owner lists and repairs
    // policy modes, which would hide authoring mistakes from validation.
    const rawDraft = templateRawSchema as TemplateDraftPayload
    const rawRoleNames = Array.isArray(rawDraft.roles)
      ? rawDraft.roles.map((role) => role?.roleName?.trim() ?? '')
      : []
    const rawStates = Array.isArray(rawDraft.states) ? rawDraft.states : []
    rawStates.forEach((rawState, rawIndex) => {
      if (!rawState || typeof rawState !== 'object' || (rawState as { isTerminal?: unknown }).isTerminal === true) {
        return
      }

      const slot = rawState as TemplateStateSlot
      if (Array.isArray(slot.ownerRoleNames)) {
        const names = slot.ownerRoleNames
          .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
          .map((name) => name.trim())
        if (new Set(names).size !== names.length) {
          throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Workflow state ${rawIndex} lists a duplicate owner role.`)
        }
        const unknownOwner = names.find((name) => !rawRoleNames.includes(name))
        if (unknownOwner) {
          throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Workflow state ${rawIndex} has an invalid owner role ${unknownOwner}.`)
        }
      }

      const policy = slot.completionPolicy
      if (policy !== undefined && policy !== null) {
        if (policy.mode !== 'all-of' && policy.mode !== 'any-of' && policy.mode !== 'at-least') {
          throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Workflow state ${rawIndex} has an invalid completion policy.`)
        }
        if (policy.mode === 'at-least') {
          const ownerCount = Array.isArray(slot.ownerRoleNames)
            ? slot.ownerRoleNames.filter((name) => typeof name === 'string' && name.trim().length > 0).length
            : 1
          const threshold = Number(policy.threshold)
          if (!Number.isInteger(threshold) || threshold < 1 || threshold > Math.max(ownerCount, 1)) {
            throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Workflow state ${rawIndex} has an invalid approval threshold.`)
          }
        }
      }
    })

    const normalized = normalizeTemplateDraftPayloadForSave(templateRawSchema as TemplateDraftPayload)

    const roleNames = normalized.roles.map((role) => role.roleName?.trim() ?? '')
    if (roleNames.some((name) => !name)) {
      throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', 'Every workflow role needs a name.')
    }
    if (new Set(roleNames).size !== roleNames.length) {
      throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', 'Workflow role names must be unique.')
    }
    if (normalized.states.length === 0) {
      throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', 'At least one workflow state is required.')
    }
    const knownRoleNames = new Set(roleNames)
    const invalidState = normalized.states.find((state) => {
      const ownerRoleName = state.ownerRoleName?.trim() ?? ''
      return !ownerRoleName || !knownRoleNames.has(ownerRoleName)
    })
    if (invalidState) {
      throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Workflow state ${invalidState.index} has an invalid owner role.`)
    }
    for (const state of normalized.states) {
      if (state.isTerminal) {
        continue
      }

      const owners = state.ownerRoleNames ?? []
      const unknownOwner = owners.find((name) => !knownRoleNames.has(name))
      if (unknownOwner) {
        throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Workflow state ${state.index} has an invalid owner role ${unknownOwner}.`)
      }
      if (new Set(owners).size !== owners.length) {
        throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Workflow state ${state.index} lists a duplicate owner role.`)
      }

      const policy = state.completionPolicy ?? { mode: 'all-of' as const }
      if (policy.mode !== 'all-of' && policy.mode !== 'any-of' && policy.mode !== 'at-least') {
        throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Workflow state ${state.index} has an invalid completion policy.`)
      }
      if (policy.mode === 'at-least') {
        const threshold = Number(policy.threshold)
        if (!Number.isInteger(threshold) || threshold < 1 || threshold > owners.length) {
          throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Workflow state ${state.index} has an invalid approval threshold.`)
        }
      }
    }

    this.validatePermissionSchema(normalized, permissionSchema, options)
    this.validateDefaultAssignments(normalized)

    return normalized
  }

  private validateDefaultAssignments(draft: TemplateDraftPayload): void {
    const defaults = draft.defaultAssignments
    if (defaults === undefined) {
      return
    }
    if (!defaults || typeof defaults !== 'object' || Array.isArray(defaults)) {
      throw new AppError(400, 'TEMPLATE_DEFAULT_ASSIGNMENTS_INVALID', 'Template default assignments must be an object keyed by role name.')
    }

    const knownRoleNames = new Set(draft.roles.map((role) => role.roleName?.trim() ?? ''))
    for (const [roleName, selection] of Object.entries(defaults)) {
      if (!knownRoleNames.has(roleName)) {
        throw new AppError(400, 'WORKFLOW_CONFIGURATION_INVALID', `Template default assignment targets unknown role ${roleName}.`)
      }
      if (!isRoleAssignmentSelection(selection)) {
        throw new AppError(400, 'TEMPLATE_DEFAULT_ASSIGNMENTS_INVALID', `Template default assignment for role ${roleName} is invalid.`)
      }
    }
  }

  /**
   * The permission schema was stored unvalidated: a typo'd role, state or
   * field silently failed open (or closed, since A3). Reject it at publish
   * time instead of persisting dead rules. A schema with fields but zero
   * field rules is rejected outright: with an empty permission map no
   * instance of the template could ever be opened (always
   * `no_visible_fields`), so persisting it only bricks the template.
   * Initial creation stays exempt by design: rules are configured on the
   * permissions page after the first save, so a fresh draft legitimately
   * has none yet — every later publish must carry them.
   */
  private validatePermissionSchema(
    draft: TemplateDraftPayload,
    permissionSchema: unknown,
    options?: { requireFieldRules?: boolean },
  ): void {
    const knownFieldKeys = new Set(getTopLevelSchemaFieldKeys(draft))
    const requireFieldRules = options?.requireFieldRules === true && knownFieldKeys.size > 0
    if (permissionSchema === undefined || permissionSchema === null) {
      if (requireFieldRules) {
        throw new AppError(400, 'TEMPLATE_PERMISSION_SCHEMA_REQUIRED', 'Permission schema with at least one field rule is required: without rules no workflow instance can be opened.')
      }
      return
    }
    if (typeof permissionSchema !== 'object' || Array.isArray(permissionSchema)) {
      throw new AppError(400, 'TEMPLATE_PERMISSION_SCHEMA_INVALID', 'Permission schema must be an object.')
    }

    const schema = permissionSchema as { field_rules?: unknown; role_transition_settings?: unknown }
    const knownRoleNames = new Set(draft.roles.map((role) => role.roleName))
    const knownStateIndexes = new Set(draft.states.map((state) => state.index))

    const fieldRules = schema.field_rules ?? []
    if (!Array.isArray(fieldRules)) {
      throw new AppError(400, 'TEMPLATE_PERMISSION_SCHEMA_INVALID', 'field_rules must be an array.')
    }
    if (knownFieldKeys.size > 0 && fieldRules.length === 0 && options?.requireFieldRules === true) {
      throw new AppError(400, 'TEMPLATE_PERMISSION_SCHEMA_REQUIRED', 'Permission schema with at least one field rule is required: without rules no workflow instance can be opened.')
    }
    fieldRules.forEach((rule, ruleIndex) => {
      const entry = (typeof rule === 'object' && rule !== null ? rule : {}) as Record<string, unknown>
      const roleName = typeof entry.roleName === 'string' ? entry.roleName.trim() : ''
      const stateIndex = Number(entry.stateIndex)
      const fieldKey = typeof entry.fieldKey === 'string' ? entry.fieldKey.trim() : ''
      const permission = entry.permission
      if (!roleName || !knownRoleNames.has(roleName)) {
        throw new AppError(400, 'TEMPLATE_PERMISSION_SCHEMA_INVALID', `field_rules[${ruleIndex}] references an unknown role.`)
      }
      if (!Number.isInteger(stateIndex) || !knownStateIndexes.has(stateIndex)) {
        throw new AppError(400, 'TEMPLATE_PERMISSION_SCHEMA_INVALID', `field_rules[${ruleIndex}] references an unknown state.`)
      }
      if (!fieldKey || !knownFieldKeys.has(fieldKey)) {
        throw new AppError(400, 'TEMPLATE_PERMISSION_SCHEMA_INVALID', `field_rules[${ruleIndex}] references an unknown field.`)
      }
      if (permission !== 'hidden' && permission !== 'read' && permission !== 'write') {
        throw new AppError(400, 'TEMPLATE_PERMISSION_SCHEMA_INVALID', `field_rules[${ruleIndex}] has an invalid permission.`)
      }
    })

    const transitionSettings = schema.role_transition_settings ?? []
    if (!Array.isArray(transitionSettings)) {
      throw new AppError(400, 'TEMPLATE_PERMISSION_SCHEMA_INVALID', 'role_transition_settings must be an array.')
    }
    transitionSettings.forEach((setting, settingIndex) => {
      const entry = (typeof setting === 'object' && setting !== null ? setting : {}) as Record<string, unknown>
      const roleName = typeof entry.roleName === 'string' ? entry.roleName.trim() : ''
      if (!roleName || !knownRoleNames.has(roleName)) {
        throw new AppError(400, 'TEMPLATE_PERMISSION_SCHEMA_INVALID', `role_transition_settings[${settingIndex}] references an unknown role.`)
      }
      if (typeof entry.allowStatusJump !== 'boolean') {
        throw new AppError(400, 'TEMPLATE_PERMISSION_SCHEMA_INVALID', `role_transition_settings[${settingIndex}].allowStatusJump must be a boolean.`)
      }
    })
  }

  async publishTemplateVersion(
    userId: string,
    templateId: string,
    input: { expectedCurrentVersionId: string; templateRawSchema: unknown; permissionSchema?: unknown; title?: string; description?: string },
  ): Promise<RawRecord> {
    if (!templateId || !input.expectedCurrentVersionId) {
      throw new AppError(400, 'TEMPLATE_VERSION_INPUT_INVALID', 'Template id and current version id are required.')
    }
    // Re-publishing must carry field rules (see validatePermissionSchema):
    // initial creation stays exempt since rules are configured afterwards.
    const templateRawSchema = this.validateTemplateDraftPayload(input.templateRawSchema, input.permissionSchema, { requireFieldRules: true })

    // Serializes concurrent publishers of the same template inside this
    // process so the read-check-insert-patch sequence cannot interleave
    // (duplicate version_number, orphaned loser version). Cross-process
    // deployments additionally need a unique constraint on version_number.
    return this.withWriteLock(`template:${templateId}`, async () => {
      const templateResponse = await this.directusApiClient.readJson<{ data?: RawRecord }>(
        `/items/template/${encodeURIComponent(templateId)}`,
        { query: { fields: 'id,raw_schema_version.id,raw_schema_version.version_number,raw_schema_version.template_raw_schema' } },
        'Workflow template fetch failed',
      )
      const currentVersion = ensurePlainObject(templateResponse.data?.raw_schema_version, 'Workflow template has no active schema version.')
      if (String(currentVersion.id ?? '') !== input.expectedCurrentVersionId) {
        throw new AppError(409, 'TEMPLATE_VERSION_CONFLICT', 'The template has changed. Reload it before publishing.')
      }

      const currentSchema = currentVersion.template_raw_schema as Partial<TemplateDraftPayload> | undefined
      const changedKey = findChangedFieldKey(currentSchema?.schema_json, templateRawSchema.schema_json)
      if (changedKey) {
        throw new AppError(
          400,
          'TEMPLATE_FIELD_KEY_CHANGED',
          `The key of the saved field "${changedKey.title}" cannot change (${changedKey.previousKey} -> ${changedKey.nextKey}).`,
          changedKey,
        )
      }

      const versionId = randomUUID()
      const response = await this.directusApiClient.request('/items/template_raw_schema_version', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: versionId,
          template_raw_schema: templateRawSchema,
          permission_schema: input.permissionSchema,
          version_number: Number(currentVersion.version_number ?? -1) + 1,
          template_version: templateId,
          user_created: userId,
        }),
      })
      await assertDirectusOk(response, 'Template schema version create failed')
      const created = (await response.json()) as { data?: RawRecord }

      try {
        const updateResponse = await this.directusApiClient.request(`/items/template/${encodeURIComponent(templateId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            raw_schema_version: versionId,
            ...(typeof input.title === 'string' ? { title: input.title } : {}),
            ...(typeof input.description === 'string' ? { description: input.description } : {}),
          }),
        })
        await assertDirectusOk(updateResponse, 'Template current version update failed')
      } catch (error) {
        await this.directusApiClient.request(`/items/template_raw_schema_version/${encodeURIComponent(versionId)}`, {
          method: 'DELETE',
        }).catch(() => undefined)
        throw error
      }

      return {
        ...(created.data ?? { id: versionId }),
        problems: findWorkflowProblems(withPermissionSchema(templateRawSchema, input.permissionSchema)),
      }
    })
  }

  async listAccessibleInstancesForUser(userId: string, limit = 50, offset = 0): Promise<PaginatedResult<WorkflowInstanceSummary>> {
    const response = await this.directusApiClient.readJson<{ data?: RawRecord[] }>(
      '/items/instance',
      {
        query: {
          fields: [
            'id',
            'created_by',
            'user_created',
            'date_created',
            'date_updated',
            'template_id.id',
            'template_id.title',
            'template_raw_schema_version_id.id',
            'current_step_index',
            'actors',
            'is_closed',
          ].join(','),
          sort: 'date_created,id',
          limit: -1,
        },
      },
      'Workflow instances fetch failed',
    )

    const rawInstances = Array.isArray(response.data) ? response.data : []
    // One batched membership resolution for the whole list (union of all
    // referenced tags), then per-instance live maps for the summary filter.
    const statesByInstance = new Map<string, InstanceActorState[]>()
    const allTagRefs: TagRoleRef[] = []
    for (const instance of rawInstances) {
      const instanceId = String(instance.id ?? '')
      if (!instanceId) {
        continue
      }
      const states = getInstanceActorStates(instance, null)
      statesByInstance.set(instanceId, states)
      allTagRefs.push(...collectTagRoleRefs(states))
    }
    const tagMemberships = await this.loadTagMemberships(allTagRefs)
    const accessible = rawInstances
      .filter((instance) => this.canUserAccessInstanceSummary(
        instance,
        userId,
        this.buildLiveRoleActors(statesByInstance.get(String(instance.id ?? '')) ?? [], tagMemberships),
      ))
      .map((instance) => ({
        id: String(instance.id ?? ''),
        templateId: readIdValue(instance.template_id),
        templateTitle: this.readNestedTitle(instance.template_id),
        templateRawSchemaVersionId: readIdValue(instance.template_raw_schema_version_id),
        createdBy: resolveInstanceCreatorId(instance),
        dateCreated: String(instance.date_created ?? ''),
        dateUpdated: typeof instance.date_updated === 'string' ? instance.date_updated : undefined,
        currentStepIndex: Number(instance.current_step_index ?? 0),
        isClosed: normalizeWorkflowInstanceClosedFlag(instance.is_closed),
        actors: instance.actors ?? { states: [] },
      }))
      .filter((instance) => instance.id && instance.templateId)

    const total = accessible.length
    const paged = accessible.slice(offset, offset + limit)

    return { data: paged, total, limit, offset }
  }

  async getAccessibleInstanceView(instanceId: string, userId: string): Promise<WorkflowInstanceView> {
    const state = await this.loadAuthorizedInstanceState(instanceId, userId)
    return this.toAccessibleView(state)
  }

  private toAccessibleView(state: WorkflowInstanceView): WorkflowInstanceView {
    const filteredInstance: RawRecord = { ...state.instance }
    for (const fieldName of ['instance_history', 'state_history'] as const) {
      const rawEntries = filteredInstance[fieldName]
      if (Array.isArray(rawEntries)) {
        filteredInstance[fieldName] = filterHistoryEntriesForAccess(rawEntries, state.accessContext)
      }
    }

    return {
      ...state,
      instance: filteredInstance,
      formData: filterFormDataForAccess(state.formData, state.accessContext),
    }
  }

  /**
   * Full-fidelity authorized state for server-side enforcement (diff base,
   * file handling). Never returned to HTTP clients directly — use
   * getAccessibleInstanceView for responses.
   *
   * `expectedDateUpdated` is the version the client worked from (null: never
   * modified). Any other stored version is refused, so nobody overwrites or
   * decides on data they have not seen. Undefined skips the check.
   */
  private async loadAuthorizedInstanceState(
    instanceId: string,
    userId: string,
    expectedDateUpdated?: string | null,
  ): Promise<WorkflowInstanceView> {
    const instance = await this.loadInstanceRecord(instanceId)
    const rawSchemaVersion = ensurePlainObject(instance.template_raw_schema_version_id, 'Missing raw schema version relation on workflow instance.')
    const template = ensurePlainObject(instance.template_id, 'Missing template relation on workflow instance.')
    const draftPayload = withPermissionSchema(
      normalizeTemplateDraftPayload(
        ensurePlainObject(rawSchemaVersion.template_raw_schema, 'Missing template raw schema.') as unknown as TemplateDraftPayload,
      ),
      rawSchemaVersion.permission_schema,
    )
    assertValidWorkflowStepIndex(instance, draftPayload)
    // Live tag resolution: tag-sourced roles check current directory
    // membership on every read; snapshot roles and legacy states fall back
    // to the stored actor lists inside buildWorkflowAccessContext.
    const actorStates = getInstanceActorStates(instance, draftPayload)
    const tagMemberships = await this.loadTagMemberships(collectTagRoleRefs(actorStates))
    const accessContext = buildWorkflowAccessContext(
      draftPayload,
      instance,
      userId,
      this.buildLiveRoleActors(actorStates, tagMemberships),
    )

    if (!accessContext.canOpenForm) {
      throw createNoAccessError(accessContext.noAccessReason ?? 'not_assigned')
    }

    // Checked before the read receipt below: the reload that follows must
    // still report what changed since the user last saw the form.
    if (expectedDateUpdated !== undefined && expectedDateUpdated !== readDateUpdatedValue(instance)) {
      throw createConcurrentModificationError()
    }

    const formData = this.canonicalizeWorkflowFileAssetUrls(instanceId, draftPayload, getLatestFormDataUpToState(instance))

    // Read-receipt tracking is best-effort: it must never break the view,
    // e.g. on deployments where the instance_view collection is missing.
    let changedSinceSeen: ChangedSinceSeen = { seenAt: null, fields: [] }
    try {
      const lastSeenAt = await this.loadInstanceLastSeenAt(instanceId, userId)
      changedSinceSeen = this.buildChangedSinceSeen(instance, draftPayload, formData, accessContext, userId, lastSeenAt)
      await this.recordInstanceSeenAt(instanceId, userId)
    } catch {
      changedSinceSeen = { seenAt: null, fields: [] }
    }

    return {
      instance,
      template: {
        id: String(template.id ?? ''),
        title: String(template.title ?? ''),
        description: typeof template.description === 'string' ? template.description : '',
      },
      rawSchemaVersion: {
        id: String(rawSchemaVersion.id ?? ''),
        versionNumber: Number(rawSchemaVersion.version_number ?? 0),
      },
      draftPayload,
      formData,
      accessContext,
      schemaForRender: filterSchemaForAccess(draftPayload, accessContext),
      uiSchemaForRender: filterUiSchemaForAccess(draftPayload, accessContext),
      changedSinceSeen,
    }
  }

  async saveDraft(
    instanceId: string,
    userId: string,
    formData: Record<string, unknown>,
    expectedDateUpdated?: string | null,
  ): Promise<WorkflowInstanceView> {
    const view = await this.loadAuthorizedInstanceState(instanceId, userId, expectedDateUpdated)

    if (!view.accessContext.canSaveDraft) {
      throw new AppError(403, 'WORKFLOW_PERMISSION_DENIED', 'You do not have permission to save this form.')
    }

    const completedFormData = completeUnchangedFields(
      view.formData,
      dropInactiveGroupValues(view.draftPayload, formData, view.accessContext.writableFieldKeys),
      view.accessContext.writableFieldKeys,
    )
    assertNoDisallowedFieldChanges(view.formData, completedFormData, view.accessContext.writableFieldKeys)
    const preparedFiles = await this.prepareWorkflowFileChanges(instanceId, userId, view, completedFormData)
    const sanitizedFormData = preparedFiles.formData

    const changedFields = buildChangedFields(view.formData, sanitizedFormData)
    if (Object.keys(changedFields).length === 0) {
      return this.toAccessibleView(view)
    }

    const historyEntry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      user: userId,
      fromStateIndex: view.accessContext.currentStepIndex,
      toStateIndex: view.accessContext.currentStepIndex,
      changedFields,
      formData: sanitizedFormData,
    }
    if (preparedFiles.fileChanges.length > 0) historyEntry.fileChanges = preparedFiles.fileChanges

    const historyFieldName = getHistoryFieldName(view.instance)
    const payload: Record<string, unknown> = {
      [historyFieldName]: [...getInstanceHistoryEntries(view.instance), historyEntry],
    }

    const finalizedFiles = await this.finalizeWorkflowFiles(preparedFiles.finalizeFileIds)
    try {
      await this.patchInstance(instanceId, payload, readDateUpdatedValue(view.instance))
    } catch (error) {
      await this.restoreStagedWorkflowFiles(finalizedFiles)
      throw error
    }
    await this.deleteRemovedWorkflowFiles(preparedFiles.deleteFileIds)

    return this.getAccessibleInstanceView(instanceId, userId)
  }

  async transitionInstance(
    instanceId: string,
    userId: string,
    action: string,
    options: {
      formData?: Record<string, unknown>
      targetStateIndex?: number
      comment?: string
      roleName?: string
      expectedDateUpdated?: string | null
    },
  ): Promise<WorkflowTransitionResult> {
    const view = await this.loadAuthorizedInstanceState(instanceId, userId, options.expectedDateUpdated)
    const instance = view.instance
    const completeSubmittedFormData = (): Record<string, unknown> | undefined =>
      options.formData
        ? completeUnchangedFields(
            view.formData,
            dropInactiveGroupValues(view.draftPayload, options.formData, view.accessContext.writableFieldKeys),
            view.accessContext.writableFieldKeys,
          )
        : undefined
    const currentStepIndex = getCurrentStepIndex(instance)
    // Defense in depth for the initiator-downstream rule (also enforced via
    // the access context): the initiator can never decide past step 0, even
    // if live tag membership would now seat them downstream.
    if (
      view.accessContext.isCreator
      && currentStepIndex > 0
      && (action === 'approve' || action === 'reject' || action === 'close-approve')
    ) {
      throw new AppError(403, 'WORKFLOW_SELF_APPROVAL_FORBIDDEN', 'The initiator cannot decide on downstream steps.')
    }
    let targetStateIndex: number
    let decision: 'approved' | 'rejected' | undefined
    let statusJump = false
    let closesInstance = false
    let recordedApproval: StateApproval | null = null
    let nextApprovals: StateApproval[] | null = null

    // Parallel states: which owner roles may this caller still approve?
    const userPendingRoles = view.accessContext.activeRoleNames.filter((roleName) =>
      view.accessContext.pendingRoleNames.includes(roleName),
    )

    if (action === 'start') {
      if (!view.accessContext.canStart) {
        throw new AppError(403, 'WORKFLOW_PERMISSION_DENIED', 'You do not have permission to start this workflow.')
      }

      const nextStateIndex = getNextDynamicStateIndex(instance, view.draftPayload, currentStepIndex)
      if (nextStateIndex === null) {
        throw new AppError(400, 'WORKFLOW_INVALID_TRANSITION', 'No next workflow state is available.')
      }
      targetStateIndex = nextStateIndex
      // A resubmission is always decided afresh. Returns already void these
      // approvals; this covers instances returned before they did.
      const validApprovals = getApprovalsBeforeState(instance, targetStateIndex)
      if (validApprovals.length !== getInstanceStateApprovals(instance).length) {
        nextApprovals = validApprovals
      }
    } else if (action === 'reject') {
      // Reject stays available while assigned to the step (even after
      // approving): it voids approvals from the target state on (see below).
      if (!view.accessContext.isAssignedToCurrentStep || isWorkflowInstanceClosed(instance)) {
        throw new AppError(403, 'WORKFLOW_PERMISSION_DENIED', 'You do not have permission to transition this workflow.')
      }

      {
        targetStateIndex = Number(options.targetStateIndex)
        if (!Number.isFinite(targetStateIndex) || targetStateIndex < 0 || targetStateIndex >= currentStepIndex) {
          throw new AppError(400, 'WORKFLOW_INVALID_TRANSITION', 'The requested reject target state is invalid.')
        }
        const rejectTargetState = view.draftPayload.states.find((state) => state.index === targetStateIndex)
        if (!rejectTargetState || rejectTargetState.isTerminal === true) {
          throw new AppError(400, 'WORKFLOW_INVALID_TRANSITION', 'The reject target must be an existing workflow state.')
        }
        // Multi-step rewinds are recorded honestly in the audit trail.
        statusJump = currentStepIndex - targetStateIndex > 1
        decision = 'rejected'
        // A reject voids every approval from the target state on, from every
        // role: the rework invalidates all sign-offs the case will pass again.
        nextApprovals = getApprovalsBeforeState(instance, targetStateIndex)
      }
    } else {
      if (action === 'approve' && view.accessContext.isAssignedToCurrentStep && !view.accessContext.canTransition) {
        if (isWorkflowInstanceClosed(instance)) {
          throw new AppError(403, 'WORKFLOW_PERMISSION_DENIED', 'You do not have permission to transition this workflow.')
        }

        // Changes sent along are not stored here, so they must not be
        // reported as accepted: another member of the role was faster.
        const repeatedFormData = completeSubmittedFormData()
        if (repeatedFormData && Object.keys(buildChangedFields(view.formData, repeatedFormData)).length > 0) {
          throw createConcurrentModificationError()
        }

        // Idempotent repeat: the caller's role(s) already approved and the
        // state is still waiting for others. Report success without writing
        // a duplicate approval.
        return this.getAccessibleInstanceView(instanceId, userId)
      }

      if (!view.accessContext.canTransition) {
        throw new AppError(403, 'WORKFLOW_PERMISSION_DENIED', 'You do not have permission to transition this workflow.')
      }

      const approverRole = this.resolveApproverRole(options.roleName, userPendingRoles)

      if (action === 'approve') {
        const nextDefaultStateIndex = getNextDynamicStateIndex(instance, view.draftPayload, currentStepIndex)
        const requestedTargetStateIndex = Number.isFinite(options.targetStateIndex)
          ? Number(options.targetStateIndex)
          : nextDefaultStateIndex ?? Number.NaN
        const requestedTargetState = view.draftPayload.states.find((state) => state.index === requestedTargetStateIndex)
        // Audit honesty: the jump is evaluated against what was requested,
        // before the legacy-terminal redirect below rewrites the target.
        statusJump = nextDefaultStateIndex === null || requestedTargetStateIndex !== nextDefaultStateIndex
        recordedApproval = {
          stateIndex: currentStepIndex,
          roleName: approverRole,
          userId,
          decidedAt: new Date().toISOString(),
        }
        nextApprovals = [...getInstanceStateApprovals(instance), recordedApproval]

        const satisfied = isStateCompletionSatisfied(
          view.accessContext.stateOwnerRoleNames,
          view.accessContext.completionPolicy,
          nextApprovals.filter((approval) => approval.stateIndex === currentStepIndex),
        )
        if (!satisfied) {
          // Record the approval and wait for the remaining roles. An
          // explicit jump target is ignored until the satisfying approval;
          // the state does not advance yet.
          targetStateIndex = currentStepIndex
        } else {
          targetStateIndex = requestedTargetState?.isTerminal === true
            ? getLastBusinessState(instance, view.draftPayload)?.index ?? Number.NaN
            : requestedTargetStateIndex
          if (!Number.isFinite(targetStateIndex)) {
            throw new AppError(400, 'WORKFLOW_INVALID_TRANSITION', 'No forward target state is available.')
          }

          const allowStatusJump = view.draftPayload.role_transition_settings
            ?.find((setting) => setting.roleName === approverRole)
            ?.allowStatusJump === true
          if (statusJump && !allowStatusJump) {
            throw new AppError(403, 'WORKFLOW_STATUS_JUMP_FORBIDDEN', 'You do not have permission to skip workflow states.')
          }

          const targetState = view.draftPayload.states.find((state) => state.index === targetStateIndex)
          if (!targetState || targetStateIndex <= currentStepIndex) {
            throw new AppError(400, 'WORKFLOW_INVALID_TRANSITION', 'The requested forward target state is invalid.')
          }
        }
        decision = 'approved'
      } else if (action === 'close-approve') {
        if (getLastBusinessState(instance, view.draftPayload)?.index !== currentStepIndex) {
          throw new AppError(400, 'WORKFLOW_INVALID_TRANSITION', 'Close and approve is only allowed on the last workflow step.')
        }
        recordedApproval = {
          stateIndex: currentStepIndex,
          roleName: approverRole,
          userId,
          decidedAt: new Date().toISOString(),
        }
        nextApprovals = [...getInstanceStateApprovals(instance), recordedApproval]

        const satisfied = isStateCompletionSatisfied(
          view.accessContext.stateOwnerRoleNames,
          view.accessContext.completionPolicy,
          nextApprovals.filter((approval) => approval.stateIndex === currentStepIndex),
        )
        if (!satisfied) {
          targetStateIndex = currentStepIndex
        } else {
          targetStateIndex = getRuntimeClosedState(instance, view.draftPayload).index
          closesInstance = true
        }
        decision = 'approved'
      } else {
        throw new AppError(400, 'WORKFLOW_INVALID_TRANSITION', `Unsupported workflow action: ${action}`)
      }
    }

    const submittedFormData = completeSubmittedFormData()
    if (submittedFormData) {
      assertNoDisallowedFieldChanges(view.formData, submittedFormData, view.accessContext.writableFieldKeys)
    }

    const preparedFiles = submittedFormData
      ? await this.prepareWorkflowFileChanges(instanceId, userId, view, submittedFormData)
      : { formData: view.formData, finalizeFileIds: [], deleteFileIds: [], fileChanges: [] }
    const nextFormData = preparedFiles.formData
    if (decision === 'approved') {
      // An approval that waits for other roles keeps the case in its state.
      const enteredStateIndex = Math.max(targetStateIndex, currentStepIndex + 1)
      assertApprovableWorkflowFormData(
        view.draftPayload,
        nextFormData,
        getDueFieldKeys(view.draftPayload, enteredStateIndex, closesInstance),
      )
    } else if (action === 'start') {
      assertApprovableWorkflowFormData(view.draftPayload, nextFormData, view.accessContext.writableFieldKeys)
    }
    const changedFields = buildChangedFields(view.formData, nextFormData)
    const historyEntry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      user: userId,
      actorUserId: userId,
      fromStateIndex: currentStepIndex,
      toStateIndex: targetStateIndex,
      changedFields,
      formData: nextFormData,
    }
    if (decision) historyEntry.decision = decision
    if (action === 'approve' || action === 'reject') historyEntry.statusJump = statusJump
    if (recordedApproval) {
      historyEntry.approval = {
        roleName: recordedApproval.roleName,
        userId: recordedApproval.userId,
        decidedAt: recordedApproval.decidedAt,
      }
    }
    if (preparedFiles.fileChanges.length > 0) historyEntry.fileChanges = preparedFiles.fileChanges
    if (options.comment?.trim()) historyEntry.comment = options.comment.trim()
    const actorsRecord = typeof instance.actors === 'object' && instance.actors !== null
      ? (instance.actors as Record<string, unknown>)
      : {}
    const payload: Record<string, unknown> = {
      current_step_index: targetStateIndex,
      ...(nextApprovals !== null ? { actors: { ...actorsRecord, approvals: nextApprovals } } : {}),
      [getHistoryFieldName(instance)]: [...getInstanceHistoryEntries(instance), historyEntry],
    }

    if (closesInstance) {
      const closedAt = new Date().toISOString()
      payload.is_closed = true
      payload.closed_at = closedAt
      historyEntry.instanceClosed = true
      historyEntry.closedAt = closedAt
    }

    const finalizedFiles = await this.finalizeWorkflowFiles(preparedFiles.finalizeFileIds)
    try {
      await this.patchInstance(instanceId, payload, readDateUpdatedValue(instance))
    } catch (error) {
      await this.restoreStagedWorkflowFiles(finalizedFiles)
      throw error
    }
    await this.deleteRemovedWorkflowFiles(preparedFiles.deleteFileIds)
    return this.getTransitionResult(instanceId, userId)
  }

  private async loadInstanceRecord(instanceId: string): Promise<RawRecord> {
    const response = await this.directusApiClient.request(`/items/instance/${encodeURIComponent(instanceId)}`, {
      query: {
        fields: [
          'id',
          'date_created',
          'date_updated',
          'created_by',
          'user_created',
          'current_step_index',
          'actors',
          'is_closed',
          'closed_at',
          'template_id.id',
          'template_id.title',
          'template_id.description',
          'template_raw_schema_version_id.id',
          'template_raw_schema_version_id.version_number',
          'template_raw_schema_version_id.permission_schema',
          'template_raw_schema_version_id.template_raw_schema',
        ].join(','),
      },
    })

    await assertDirectusOk(response, 'Workflow instance fetch failed')
    const payload = (await response.json()) as { data?: RawRecord }
    const instance = payload.data
    if (!instance || typeof instance !== 'object') {
      throw new AppError(404, 'WORKFLOW_INSTANCE_NOT_FOUND', 'Workflow instance was not found.')
    }

    const instanceWithHistory = await this.attachHistoryField(instanceId, instance)

    return {
      ...instanceWithHistory,
      is_closed: normalizeWorkflowInstanceClosedFlag(instanceWithHistory.is_closed),
      closed_at: typeof instanceWithHistory.closed_at === 'string'
        ? markAsUtc(instanceWithHistory.closed_at)
        : instanceWithHistory.closed_at,
    }
  }

  private async getTransitionResult(instanceId: string, userId: string): Promise<WorkflowTransitionResult> {
    try {
      return await this.getAccessibleInstanceView(instanceId, userId)
    } catch (error) {
      if (
        isAppError(error)
        && error.statusCode === 403
        && error.code === 'WORKFLOW_ACCESS_DENIED'
        && (error.details as { noAccessReason?: unknown } | undefined)?.noAccessReason === 'no_visible_fields'
      ) {
        return { noAccessReason: 'no_visible_fields' }
      }

      throw error
    }
  }

  private async loadInstanceLastSeenAt(instanceId: string, userId: string): Promise<string | null> {
    const payload = await this.directusApiClient.readJson<{ data?: Array<{ last_seen_at?: unknown }> }>(
      '/items/instance_view',
      {
        query: {
          'filter[instance_id][_eq]': instanceId,
          'filter[user_id][_eq]': userId,
          fields: 'last_seen_at',
          limit: 1,
        },
      },
      'Failed to load instance view receipt',
    )
    const raw = Array.isArray(payload.data) ? payload.data[0]?.last_seen_at : null
    return typeof raw === 'string' && raw.trim().length > 0 ? markAsUtc(raw) : null
  }

  private async recordInstanceSeenAt(instanceId: string, userId: string): Promise<void> {
    const now = new Date().toISOString()
    const payload = await this.directusApiClient.readJson<{ data?: Array<{ id?: unknown }> }>(
      '/items/instance_view',
      {
        query: {
          'filter[instance_id][_eq]': instanceId,
          'filter[user_id][_eq]': userId,
          fields: 'id',
          limit: 1,
        },
      },
      'Failed to load instance view receipt',
    )
    const existingId = Array.isArray(payload.data) && payload.data[0]?.id != null
      ? String(payload.data[0]?.id)
      : ''

    if (existingId) {
      const response = await this.directusApiClient.request(`/items/instance_view/${encodeURIComponent(existingId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ last_seen_at: now }),
      })
      await assertDirectusOk(response, 'Failed to update instance view receipt')
      return
    }

    const response = await this.directusApiClient.request('/items/instance_view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instance_id: instanceId, user_id: userId, last_seen_at: now }),
    })
    await assertDirectusOk(response, 'Failed to create instance view receipt')
  }

  private buildChangedSinceSeen(
    instance: RawRecord,
    draftPayload: TemplateDraftPayload,
    currentFormData: Record<string, unknown>,
    accessContext: WorkflowAccessContext,
    userId: string,
    lastSeenAt: string | null,
  ): ChangedSinceSeen {
    if (!lastSeenAt) {
      return { seenAt: null, fields: [] }
    }

    const seenTime = Date.parse(lastSeenAt)
    if (!Number.isFinite(seenTime)) {
      return { seenAt: lastSeenAt, fields: [] }
    }

    const entries = getInstanceHistoryEntries(instance)
    const newerEntries = entries.filter((entry) => {
      const timestamp = Date.parse(String(entry.timestamp ?? ''))
      if (!Number.isFinite(timestamp) || timestamp <= seenTime) {
        return false
      }

      const writer = readIdValue(entry.user) || readIdValue(entry.actorUserId)
      return writer !== userId
    })

    if (newerEntries.length === 0) {
      return { seenAt: lastSeenAt, fields: [] }
    }

    const changedKeys = new Set<string>()
    for (const entry of newerEntries) {
      if (isRecord(entry.changedFields)) {
        Object.keys(entry.changedFields).forEach((key) => changedKeys.add(key))
      }

      if (Array.isArray(entry.fileChanges)) {
        entry.fileChanges.forEach((change) => {
          if (isRecord(change) && typeof change.fieldPath === 'string') {
            const topLevelKey = change.fieldPath.split('.')[0] ?? ''
            if (topLevelKey) {
              changedKeys.add(topLevelKey)
            }
          }
        })
      }
    }

    const properties = isRecord(draftPayload.schema_json) && isRecord(draftPayload.schema_json.properties)
      ? draftPayload.schema_json.properties as Record<string, unknown>
      : {}
    const visibleKeys = new Set(accessContext.visibleFieldKeys)
    const pastFormData = this.replayFormDataUpTo(entries, seenTime)

    const fields = Array.from(changedKeys)
      .filter((key) => visibleKeys.has(key))
      .map((key) => {
        const fieldSchema = isRecord(properties[key]) ? properties[key] as Record<string, unknown> : {}
        const title = typeof fieldSchema.title === 'string' && fieldSchema.title.trim()
          ? fieldSchema.title.trim()
          : key

        return { key, label: title, previous: pastFormData[key], current: currentFormData[key] }
      })

    return { seenAt: lastSeenAt, fields }
  }

  private replayFormDataUpTo(entries: RawRecord[], cutoffTime: number): Record<string, unknown> {
    let mergedData: Record<string, unknown> = {}

    for (const entry of entries) {
      const timestamp = Date.parse(String(entry.timestamp ?? ''))
      if (!Number.isFinite(timestamp) || timestamp > cutoffTime) {
        continue
      }

      if (isRecord(entry.formData)) {
        mergedData = { ...entry.formData }
        continue
      }

      if (isRecord(entry.changedFields)) {
        mergedData = mergeRecords(mergedData, entry.changedFields)
      }
    }

    return mergedData
  }

  private async attachHistoryField(instanceId: string, instance: RawRecord): Promise<RawRecord> {    // A két history-mező független — párhuzamosan töltjük, 2 RTT helyett ~1.
    const [instanceHistory, stateHistory] = await Promise.all([
      this.tryLoadHistoryField(instanceId, 'instance_history'),
      this.tryLoadHistoryField(instanceId, 'state_history'),
    ])

    if (instanceHistory !== null) {
      return {
        ...instance,
        instance_history: instanceHistory,
      }
    }

    if (stateHistory !== null) {
      return {
        ...instance,
        state_history: stateHistory,
      }
    }

    return {
      ...instance,
      state_history: [],
    }
  }

  private async tryLoadHistoryField(
    instanceId: string,
    fieldName: 'instance_history' | 'state_history',
  ): Promise<Array<Record<string, unknown>> | null> {
    try {
      const response = await this.directusApiClient.request(`/items/instance/${encodeURIComponent(instanceId)}`, {
        query: {
          fields: `id,${fieldName}`,
        },
      })

      await assertDirectusOk(response, 'Workflow instance fetch failed')
      const payload = (await response.json()) as { data?: RawRecord }
      const rawHistory = payload.data?.[fieldName]

      return Array.isArray(rawHistory)
        ? rawHistory.filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null)
        : []
    } catch (error) {
      if (this.isUnavailableHistoryFieldError(error, fieldName)) {
        return null
      }

      throw error
    }
  }

  private isUnavailableHistoryFieldError(error: unknown, fieldName: string): boolean {
    if (!(error instanceof AppError) || error.code !== 'DIRECTUS_REQUEST_FAILED') {
      return false
    }

    const normalizedMessage = error.message.toLowerCase()
    const normalizedFieldName = fieldName.toLowerCase()

    return normalizedMessage.includes(normalizedFieldName)
      && (normalizedMessage.includes('does not exist') || normalizedMessage.includes('permission to access field'))
  }

  private async patchInstance(
    instanceId: string,
    payload: Record<string, unknown>,
    expectedDateUpdated: string | null,
  ): Promise<void> {
    // Optimistic concurrency: the write only applies if the row is still as
    // it was read. Directus has no single-item conditional PATCH, so this
    // uses the bulk update endpoint with an id + date_updated filter; zero
    // affected rows means a concurrent writer won the race. `date_updated`
    // is null until the first modification. Directus selects the rows first
    // and updates them afterwards, so simultaneous writes have to queue up.
    const response = await this.withWriteLock(`instance:${instanceId}`, () => this.directusApiClient.request('/items/instance', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        data: payload,
        query: {
          filter: {
            id: { _eq: instanceId },
            date_updated: expectedDateUpdated === null ? { _null: true } : { _eq: expectedDateUpdated },
          },
          limit: 1,
        },
      }),
    }))

    await assertDirectusOk(response, 'Workflow instance update failed')
    const parsed = (await response.json()) as { data?: unknown }
    if (!Array.isArray(parsed.data) || parsed.data.length === 0) {
      throw createConcurrentModificationError()
    }
  }

  private canUserAccessInstanceSummary(
    instance: RawRecord,
    userId: string,
    liveRoleActors?: LiveRoleActors,
  ): boolean {
    if (resolveInstanceCreatorId(instance) === userId) {
      return true
    }

    return getInstanceActorStates(instance, null)
      .some((state) => resolveUserRolesAtState(state, userId, liveRoleActors).length > 0)
  }

  private readNestedTitle(value: unknown): string {
    if (typeof value === 'object' && value !== null && typeof (value as { title?: unknown }).title === 'string') {
      return String((value as { title: string }).title)
    }

    return ''
  }

  private async prepareWorkflowFileChanges(
    instanceId: string,
    userId: string,
    view: WorkflowInstanceView,
    submittedFormData: Record<string, unknown>,
  ): Promise<PreparedWorkflowFiles> {
    const workflowFileFieldPaths = Array.from(
      new Set([
        ...listWorkflowFileFieldPaths(view.draftPayload, view.formData),
        ...listWorkflowFileFieldPaths(view.draftPayload, submittedFormData),
      ]),
    )

    if (workflowFileFieldPaths.length === 0) {
      return { formData: submittedFormData, finalizeFileIds: [], deleteFileIds: [], fileChanges: [] }
    }

    let sanitizedFormData: Record<string, unknown> = { ...submittedFormData }
    const finalizeFileIds: string[] = []
    const deleteFileIds: string[] = []
    const fileChanges: PreparedWorkflowFiles['fileChanges'] = []

    for (const fieldPath of workflowFileFieldPaths) {
      const previousEntries = normalizeWorkflowFileEntries(getValueAtWorkflowFieldPath(view.formData, fieldPath))
      const submittedValue = getValueAtWorkflowFieldPath(submittedFormData, fieldPath)
      const submittedEntries = normalizeWorkflowFileEntries(submittedValue)

      const previousFileIds = new Set(previousEntries.map((entry) => entry.fileId))
      const submittedFileIds = new Set(submittedEntries.map((entry) => entry.fileId))
      const removedFileIds = previousEntries
        .map((entry) => entry.fileId)
        .filter((fileId) => !submittedFileIds.has(fileId))
      deleteFileIds.push(...removedFileIds)

      // One batched metadata read instead of one per file (1 round trip instead of N).
      const metadataByFileId = await this.readWorkflowFileRecords(
        submittedEntries.map((entry) => entry.fileId),
      )

      const pendingFieldUpdates: Array<{ fileId: string; payload: Record<string, unknown> }> = []
      const canonicalEntries: WorkflowFileEntry[] = []
      const addedNames: string[] = []
      submittedEntries.forEach((entry) => {
        const metadata = metadataByFileId.get(entry.fileId)
        if (!metadata) {
          throw new AppError(404, 'WORKFLOW_FILE_NOT_FOUND', 'Workflow file was not found.')
        }
        const workflowMetadata = readWorkflowFileMetadata(metadata.metadata)
        const metadataInstanceId = workflowMetadata.instanceId
        const metadataFieldKey = workflowMetadata.fieldPath

        if (metadataInstanceId !== instanceId) {
          throw new AppError(403, 'WORKFLOW_FILE_ACCESS_DENIED', 'Workflow file data contains a file that does not belong to the target field.', {
            fieldPath,
            fileId: entry.fileId,
          })
        }

        const isPreviousFile = previousFileIds.has(entry.fileId)
        if (!isPreviousFile) {
          if (workflowMetadata.status !== 'staged' || workflowMetadata.uploadedBy !== userId) {
            throw new AppError(403, 'WORKFLOW_FILE_ACCESS_DENIED', 'Only your staged workflow files can be attached.', {
              fieldPath,
              fileId: entry.fileId,
            })
          }
          finalizeFileIds.push(entry.fileId)
          addedNames.push(metadata.filename_download?.trim() || entry.filenameDownload || 'file')
        }

        if (metadataFieldKey !== fieldPath) {
          pendingFieldUpdates.push({
            fileId: entry.fileId,
            payload: {
              metadata: {
                workflow: {
                  instanceId,
                  fieldPath,
                  uploadedBy: workflowMetadata.uploadedBy || readIdValue(metadata.uploaded_by) || entry.uploadedBy,
                  status: workflowMetadata.status || (isPreviousFile ? 'committed' : 'staged'),
                  expiresAt: workflowMetadata.expiresAt,
                },
              },
            },
          })
        }

        canonicalEntries.push({
          fileId: entry.fileId,
          filenameDownload: metadata.filename_download?.trim() || entry.filenameDownload || 'file',
          assetUrl: buildWorkflowFileAssetUrl(
            instanceId,
            fieldPath,
            entry.fileId,
            metadata.filename_download?.trim() || entry.filenameDownload || 'file',
            metadata.created_on?.trim() || entry.uploadedAt || entry.fileId,
          ),
          mimeType: metadata.type?.trim() || entry.mimeType,
          size: Number.isFinite(Number(metadata.filesize)) ? Number(metadata.filesize) : entry.size,
          uploadedAt: typeof metadata.created_on === 'string' ? metadata.created_on : entry.uploadedAt,
          uploadedBy: workflowMetadata.uploadedBy || readIdValue(metadata.uploaded_by) || entry.uploadedBy,
        })
      })

      if (pendingFieldUpdates.length > 0) {
        await Promise.all(
          pendingFieldUpdates.map(({ fileId, payload }) => this.updateWorkflowFileRecord(fileId, payload)),
        )
      }

      // A missing field stays missing: its conditional group may be switched
      // off, or the user may not be allowed to write it.
      if (submittedValue !== undefined) {
        sanitizedFormData = setValueAtWorkflowFieldPath(sanitizedFormData, fieldPath, canonicalEntries)
      }

      if (submittedValue !== undefined && previousEntries.length === canonicalEntries.length && previousFileIds.size === submittedFileIds.size) {
        const previousIds = previousEntries.map((entry) => entry.fileId).join(',')
        const nextIds = canonicalEntries.map((entry) => entry.fileId).join(',')
        if (previousIds === nextIds) {
          sanitizedFormData = setValueAtWorkflowFieldPath(sanitizedFormData, fieldPath, previousEntries)
        }
      }

      const removedNames = previousEntries
        .filter((entry) => removedFileIds.includes(entry.fileId))
        .map((entry) => entry.filenameDownload || entry.fileId)
      if (addedNames.length > 0 || removedNames.length > 0) {
        fileChanges.push({ fieldPath, added: addedNames, removed: removedNames })
      }
    }

    return { formData: sanitizedFormData, finalizeFileIds, deleteFileIds, fileChanges }
  }

  private async finalizeWorkflowFiles(fileIds: string[]): Promise<Array<{ fileId: string; workflow: ReturnType<typeof readWorkflowFileMetadata> }>> {
    const metadataByFileId = await this.readWorkflowFileRecords(fileIds)
    return Promise.all(fileIds.map(async (fileId) => {
      const metadata = metadataByFileId.get(fileId)
      if (!metadata) {
        throw new AppError(404, 'WORKFLOW_FILE_NOT_FOUND', 'Workflow file was not found.')
      }

      const workflow = readWorkflowFileMetadata(metadata.metadata)
      await this.updateWorkflowFileRecord(fileId, {
        metadata: { workflow: { ...workflow, status: 'committed', expiresAt: '' } },
      })
      return { fileId, workflow }
    }))
  }

  private async restoreStagedWorkflowFiles(
    files: Array<{ fileId: string; workflow: ReturnType<typeof readWorkflowFileMetadata> }>,
  ): Promise<void> {
    await Promise.allSettled(files.map(({ fileId, workflow }) =>
      this.updateWorkflowFileRecord(fileId, { metadata: { workflow } })
    ))
  }

  private async deleteRemovedWorkflowFiles(fileIds: string[]): Promise<void> {
    await Promise.allSettled(fileIds.map(async (fileId) => {
      const response = await this.directusApiClient.request(`/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' })
      await assertDirectusOk(response, 'Failed to delete removed workflow file')
    }))
  }

  private canonicalizeWorkflowFileAssetUrls(
    instanceId: string,
    draftPayload: TemplateDraftPayload,
    sourceFormData: Record<string, unknown>,
  ): Record<string, unknown> {
    const workflowFileFieldPaths = listWorkflowFileFieldPaths(draftPayload, sourceFormData)
    if (workflowFileFieldPaths.length === 0) {
      return sourceFormData
    }

    let nextFormData: Record<string, unknown> = { ...sourceFormData }
    for (const fieldPath of workflowFileFieldPaths) {
      const entries = normalizeWorkflowFileEntries(getValueAtWorkflowFieldPath(nextFormData, fieldPath))
      if (entries.length === 0) {
        continue
      }

      const canonicalEntries = entries.map((entry) => ({
        ...entry,
        assetUrl: buildWorkflowFileAssetUrl(
          instanceId,
          fieldPath,
          entry.fileId,
          entry.filenameDownload || 'file',
          entry.uploadedAt || entry.fileId,
        ),
      }))

      nextFormData = setValueAtWorkflowFieldPath(nextFormData, fieldPath, canonicalEntries)
    }

    return nextFormData
  }

  private async readWorkflowFileRecords(fileIds: string[]): Promise<Map<string, DirectusWorkflowFileRecord>> {
    const uniqueIds = Array.from(new Set(fileIds.map((fileId) => fileId.trim()).filter(Boolean)))
    const records = new Map<string, DirectusWorkflowFileRecord>()
    if (uniqueIds.length === 0) {
      return records
    }

    const payload = await this.directusApiClient.readJson<{ data?: DirectusWorkflowFileRecord[] }>(
      '/files',
      {
        query: {
          'filter[id][_in]': uniqueIds,
          fields: [
            'id',
            'filename_download',
            'type',
            'filesize',
            'created_on',
            'uploaded_by',
            'metadata',
          ].join(','),
          limit: -1,
        },
      },
      'Failed to load workflow file metadata',
    )

    for (const record of payload.data ?? []) {
      if (record?.id) {
        records.set(record.id, record)
      }
    }

    return records
  }

  private async updateWorkflowFileRecord(fileId: string, payload: Record<string, unknown>): Promise<void> {
    const response = await this.directusApiClient.request(`/files/${encodeURIComponent(fileId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })

    await assertDirectusOk(response, 'Failed to update workflow file metadata')
  }
}
