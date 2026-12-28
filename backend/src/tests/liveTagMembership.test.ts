import { describe, expect, it, vi } from 'vitest'
import { DirectusApiClient } from '../modules/directus/directusApiClient.js'
import type { DirectusTokenProvider } from '../modules/directus/directusTokenProvider.js'
import type { DirectoryService } from '../modules/directory/directoryService.js'
import { DirectoryService as RealDirectoryService } from '../modules/directory/directoryService.js'
import type { DirectusApiClient as DirectusApiClientType } from '../modules/directus/directusApiClient.js'
import {
  buildWorkflowAccessContext,
  getEffectiveRoleActorIds,
  resolveUserRolesAtState,
} from '../modules/workflow/workflowAccess.js'
import type { InstanceActorState } from '../modules/workflow/types.js'
import { normalizeTemplateDraftPayload } from '../modules/workflow/workflowAccess.js'
import type { TemplateDraftPayload } from '../modules/workflow/types.js'
import { WorkflowInstanceService } from '../modules/workflow/workflowInstanceService.js'

const tokenProvider: DirectusTokenProvider = {
  getAdminAuthorizationHeader: vi.fn(async () => 'Bearer test-token'),
  invalidate: vi.fn(() => {}),
}

// ---------------------------------------------------------------------------
// Pure access-layer tests: live membership plumbing, no I/O.
// ---------------------------------------------------------------------------

const taggedState: InstanceActorState = {
  index: 1,
  name: 'Review',
  actor: ['departed-1'],
  ownerRoleName: 'reviewer',
  isTerminal: false,
  ownerRoleNames: ['reviewer'],
  roleActors: { reviewer: ['departed-1'] },
  roleAssignmentSources: {
    reviewer: { type: 'group', sourceId: 'group-1', sourceLabel: 'Reviewers', sourceKind: 'group' },
  },
}

/** One field that each role sees in its own step: the least a startable template needs. */
const visibleForm = (...rolesByStep: string[][]) => ({
  schema_json: { type: 'object', properties: { note: { type: 'string', title: 'Note' } } },
  ui_schema_json: {},
  field_rules: rolesByStep.flatMap((roleNames, stateIndex) =>
    roleNames.map((roleName) => ({ roleName, stateIndex, fieldKey: 'note', permission: 'read' }))),
})

describe('live tag membership (pure access layer)', () => {
  it('prefers the live member list over the creation snapshot', () => {
    const live = new Map([['reviewer', ['newcomer-9']]])

    expect(getEffectiveRoleActorIds(taggedState, 'reviewer', live)).toEqual(['newcomer-9'])
    expect(resolveUserRolesAtState(taggedState, 'newcomer-9', live)).toEqual(['reviewer'])
    expect(resolveUserRolesAtState(taggedState, 'departed-1', live)).toEqual([])
  })

  it('falls back to the snapshot for roles without a live entry', () => {
    expect(getEffectiveRoleActorIds(taggedState, 'reviewer')).toEqual(['departed-1'])
    expect(getEffectiveRoleActorIds(taggedState, 'reviewer', new Map())).toEqual(['departed-1'])
    expect(resolveUserRolesAtState(taggedState, 'departed-1')).toEqual(['reviewer'])
  })

  it('keeps the legacy flat-actor fallback when no per-role data exists', () => {
    const legacy: InstanceActorState = {
      index: 1,
      name: 'Review',
      actor: ['user-1', 'user-2'],
      ownerRoleName: 'reviewer',
      isTerminal: false,
    }

    expect(getEffectiveRoleActorIds(legacy, 'reviewer')).toEqual(['user-1', 'user-2'])
    expect(resolveUserRolesAtState(legacy, 'user-2')).toEqual(['reviewer'])
  })

  it('denies a departed member while keeping named-user snapshots intact', () => {
    const payload = normalizeTemplateDraftPayload({
      roles: [
        { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
        { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
      ],
      schema_json: { type: 'object', properties: { title: { type: 'string' } } },
      ui_schema_json: {},
      states: [
        { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
        { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
      ],
      field_rules: [
        { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'write' },
      ],
    } satisfies TemplateDraftPayload)
    const instance = {
      current_step_index: 1,
      created_by: 'creator-0',
      actors: { states: [taggedState] },
      is_closed: false,
    }

    const departed = buildWorkflowAccessContext(payload, instance, 'departed-1', new Map([['reviewer', ['newcomer-9']]]))
    expect(departed.canOpenForm).toBe(false)
    expect(departed.noAccessReason).toBe('not_assigned')

    const newcomer = buildWorkflowAccessContext(payload, instance, 'newcomer-9', new Map([['reviewer', ['newcomer-9']]]))
    expect(newcomer.canOpenForm).toBe(true)
    expect(newcomer.activeRoleNames).toEqual(['reviewer'])
    expect(newcomer.canTransition).toBe(true)
  })

  it('keeps the initiator read-only downstream even when live membership seats them there', () => {
    const payload = normalizeTemplateDraftPayload({
      roles: [
        { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
        { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
      ],
      schema_json: { type: 'object', properties: { title: { type: 'string' } } },
      ui_schema_json: {},
      states: [
        { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
        { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
      ],
      field_rules: [
        { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'write' },
      ],
    } satisfies TemplateDraftPayload)
    const instance = {
      current_step_index: 1,
      created_by: 'boss-1',
      actors: { states: [taggedState] },
      is_closed: false,
    }

    const access = buildWorkflowAccessContext(payload, instance, 'boss-1', new Map([['reviewer', ['boss-1']]]))
    expect(access.canOpenForm).toBe(true)
    expect(access.activeRoleNames).toEqual([])
    expect(access.isAssignedToCurrentStep).toBe(false)
    expect(access.canTransition).toBe(false)
    expect(access.canSaveDraft).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Service tests: end-to-end through loadAuthorizedInstanceState with a stub
// directory. Snapshot holds departed-1; the live group holds newcomer-9.
// ---------------------------------------------------------------------------

const templateRawSchema = {
  roles: [
    { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
    { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
  ],
  schema_json: { type: 'object', properties: { title: { type: 'string' } } },
  ui_schema_json: {},
  states: [
    { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
    { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
    { index: 2, name: 'Closed', actor: '', isTerminal: true },
  ],
  field_rules: [
    { roleName: 'submitter', stateIndex: 0, fieldKey: 'title', permission: 'write' },
    { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'write' },
  ],
}

const buildLiveHarness = (options: {
  liveGroupMembers?: string[]
  withDirectory?: boolean
  approvals?: Array<Record<string, unknown>>
  createdBy?: string
  directoryFails?: boolean
} = {}) => {
  const {
    liveGroupMembers = ['newcomer-9'],
    withDirectory = true,
    approvals = [],
    createdBy = 'creator-0',
    directoryFails = false,
  } = options
  const patchPayloads: Record<string, unknown>[] = []
  const instance: Record<string, unknown> = {
    id: 'instance-1',
    created_by: createdBy,
    current_step_index: 1,
    actors: {
      states: [
        {
          index: 0,
          name: 'Draft',
          ownerRoleName: 'submitter',
          ownerRoleNames: ['submitter'],
          actor: ['creator-0'],
          roleActors: { submitter: ['creator-0'] },
          roleAssignmentSources: {
            submitter: { type: 'user', sourceId: 'creator-0', sourceLabel: 'Creator' },
          },
        },
        {
          index: 1,
          name: 'Review',
          ownerRoleName: 'reviewer',
          ownerRoleNames: ['reviewer'],
          actor: ['departed-1'],
          roleActors: { reviewer: ['departed-1'] },
          roleAssignmentSources: {
            reviewer: { type: 'group', sourceId: 'group-1', sourceLabel: 'Reviewers', sourceKind: 'group' },
          },
        },
        { index: 2, name: 'Closed', ownerRoleName: '', actor: [], isTerminal: true },
      ],
      approvals,
    },
    is_closed: false,
    closed_at: null,
    state_history: [],
    template_id: { id: 'template-1', title: 'Test template', description: 'Desc' },
    template_raw_schema_version_id: {
      id: 'version-1',
      version_number: 1,
      template_raw_schema: templateRawSchema,
    },
  }
  const resolveActiveMembersForTags = vi.fn(async (kind: string, tagIds: string[]) => {
    const result = new Map<string, string[]>()
    for (const tagId of tagIds) {
      if (kind === 'group' && tagId === 'group-1') {
        result.set(tagId, [...liveGroupMembers])
      }
    }
    return result
  })
  const directory = {
    resolveExistingActiveUserIds: vi.fn(async (ids: string[]) => new Set(ids)),
    resolveTagMemberUserIds: vi.fn(async () => ['departed-1']),
    resolveActiveMembersForTags,
    listActiveTagIdsForUser: vi.fn(async (kind: string, userId: string) => {
      if (directoryFails) throw new Error('directory down')
      return kind === 'group' && liveGroupMembers.includes(userId) ? ['group-1'] : []
    }),
  } as unknown as DirectoryService
  const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
    const url = String(input)
    if (init?.method === 'PATCH') {
      const payload = (JSON.parse(String(init.body)) as { data: Record<string, unknown> }).data
      patchPayloads.push(payload)
      Object.assign(instance, payload)
      return new Response(JSON.stringify({ data: [{ id: 'instance-1' }] }), { status: 200 })
    }
    if (url.includes('/items/instance_view')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 })
    }
    if (url.includes('/items/instance?')) {
      return new Response(JSON.stringify({ data: [instance] }), { status: 200 })
    }
    return new Response(JSON.stringify({ data: instance }), { status: 200 })
  }) as typeof fetch
  const service = new WorkflowInstanceService(
    new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
    withDirectory ? directory : undefined,
  )

  return { service, instance, patchPayloads, resolveActiveMembersForTags, fetchImplementation }
}

describe('live tag membership (service)', () => {
  it('grants a new group member access even though the snapshot predates them', async () => {
    const { service, resolveActiveMembersForTags } = buildLiveHarness()

    const view = await service.getAccessibleInstanceView('instance-1', 'newcomer-9')

    expect(view.accessContext.canOpenForm).toBe(true)
    expect(view.accessContext.activeRoleNames).toEqual(['reviewer'])
    expect(resolveActiveMembersForTags).toHaveBeenCalledTimes(1)
    const [, tagIds] = resolveActiveMembersForTags.mock.calls[0] as [string, string[]]
    expect(tagIds).toEqual(['group-1'])
  })

  it('denies a departed member immediately with not_assigned', async () => {
    const { service } = buildLiveHarness()

    await expect(service.getAccessibleInstanceView('instance-1', 'departed-1'))
      .rejects.toMatchObject({
        statusCode: 403,
        code: 'WORKFLOW_ACCESS_DENIED',
        details: { noAccessReason: 'not_assigned' },
      })
  })

  it('keeps approvals recorded by a departed member valid', async () => {
    const { service } = buildLiveHarness({
      approvals: [{
        stateIndex: 1,
        roleName: 'reviewer',
        userId: 'departed-1',
        decidedAt: '2026-09-06T10:00:00.000Z',
      }],
    })

    const view = await service.getAccessibleInstanceView('instance-1', 'newcomer-9')
    expect(view.accessContext.approvedRoleNames).toEqual(['reviewer'])
  })

  it('lets the newcomer decide the step with a fresh close-approval', async () => {
    const { service, patchPayloads } = buildLiveHarness()

    await service.transitionInstance('instance-1', 'newcomer-9', 'close-approve', {})

    expect(patchPayloads[0]).toMatchObject({ is_closed: true })
    const approvals = (patchPayloads[0]?.actors as { approvals: Array<Record<string, unknown>> }).approvals
    expect(approvals).toMatchObject([{ stateIndex: 1, roleName: 'reviewer', userId: 'newcomer-9' }])
  })

  it('denies everyone when the assigned group no longer exists', async () => {
    const { service } = buildLiveHarness({ liveGroupMembers: [] })

    await expect(service.getAccessibleInstanceView('instance-1', 'newcomer-9'))
      .rejects.toMatchObject({ statusCode: 403, code: 'WORKFLOW_ACCESS_DENIED' })
    await expect(service.getAccessibleInstanceView('instance-1', 'departed-1'))
      .rejects.toMatchObject({ statusCode: 403, code: 'WORKFLOW_ACCESS_DENIED' })
  })

  it('denies tag-seated users fail-closed when the directory is unavailable', async () => {
    const { service } = buildLiveHarness({ withDirectory: false })

    await expect(service.getAccessibleInstanceView('instance-1', 'newcomer-9'))
      .rejects.toMatchObject({
        statusCode: 403,
        code: 'WORKFLOW_ACCESS_DENIED',
        details: { noAccessReason: 'not_assigned' },
      })

    // The snapshot/creator path behaves exactly as before: the creator is
    // still assigned (submitter), only without visible fields at step 1.
    await expect(service.getAccessibleInstanceView('instance-1', 'creator-0'))
      .rejects.toMatchObject({
        statusCode: 403,
        code: 'WORKFLOW_ACCESS_DENIED',
        details: { noAccessReason: 'no_visible_fields' },
      })
  })

  it('keeps the initiator read-only downstream when live membership seats them there', async () => {
    const { service } = buildLiveHarness({ liveGroupMembers: ['boss-1'], createdBy: 'boss-1' })

    const view = await service.getAccessibleInstanceView('instance-1', 'boss-1')
    expect(view.accessContext.canOpenForm).toBe(true)

    await expect(service.transitionInstance('instance-1', 'boss-1', 'approve', {}))
      .rejects.toMatchObject({ statusCode: 403, code: 'WORKFLOW_SELF_APPROVAL_FORBIDDEN' })
  })

  it('hides the instance from the departed member in the mine list and shows it to the newcomer', async () => {
    const { service } = buildLiveHarness()

    const departed = await service.listAccessibleInstancesForUser('departed-1')
    expect(departed.total).toBe(0)

    const newcomer = await service.listAccessibleInstancesForUser('newcomer-9')
    expect(newcomer.total).toBe(1)
    expect(newcomer.data[0]?.id).toBe('instance-1')
  })

  it('asks the database only for the instances that may concern the user', async () => {
    const { service, fetchImplementation } = buildLiveHarness()

    await service.listAccessibleInstancesForUser('newcomer-9')

    const urls = vi.mocked(fetchImplementation).mock.calls.map(([input]) => new URL(String(input)))
    expect(urls).toHaveLength(1)
    expect(JSON.parse(urls[0]?.searchParams.get('filter') ?? '')).toEqual({
      _or: [
        { created_by: { _eq: 'newcomer-9' } },
        { _and: [{ created_by: { _null: true } }, { user_created: { _eq: 'newcomer-9' } }] },
        { participant_refs: { _null: true } },
        { participant_refs: { _contains: '|user:newcomer-9|' } },
        { participant_refs: { _contains: '|group:group-1|' } },
      ],
    })
  })

  it('lists only named roles and own instances when the memberships cannot be loaded', async () => {
    const { service } = buildLiveHarness({ directoryFails: true })

    expect((await service.listAccessibleInstancesForUser('newcomer-9')).total).toBe(0)
    expect((await service.listAccessibleInstancesForUser('creator-0')).total).toBe(1)
  })

  it('stores per-role assignment sources at creation, including parallel states', async () => {
    let createdPayload: Record<string, unknown> | undefined
    const directory = {
      resolveExistingActiveUserIds: vi.fn(async (ids: string[]) => new Set(ids)),
      resolveTagMemberUserIds: vi.fn(async (_kind: string, tagId: string) =>
        tagId === 'group-1' ? ['user-2', 'user-3'] : null),
    } as unknown as DirectoryService
    const fetchImplementation: typeof fetch = vi.fn(async (_input, init) => {
      if (init?.method === 'POST') {
        createdPayload = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ data: createdPayload }), { status: 200 })
      }
      return new Response(JSON.stringify({
        data: {
          id: 'template-1',
          title: 'Test template',
          raw_schema_version: {
            id: 'version-1',
            version_number: 1,
            template_raw_schema: {
              roles: [
                { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
                { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
                { roleName: 'finance', displayName: 'Finance', cardinality: 'single', required: true },
              ],
              ...visibleForm(['submitter'], ['reviewer', 'finance']),
              states: [
                { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
                { index: 1, name: 'Joint review', actor: '', ownerRoleNames: ['reviewer', 'finance'] },
                { index: 2, name: 'Completed', actor: '', isTerminal: true },
              ],
            },
          },
        },
      }), { status: 200 })
    }) as typeof fetch
    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
      directory,
    )

    await service.createInstance('user-1', {
      template_id: 'template-1',
      assignments: {
        reviewer: { type: 'group', sourceId: 'group-1', sourceLabel: 'Reviewers', sourceKind: 'group', actorIds: ['user-2'] },
        finance: { type: 'user', sourceId: 'user-2', sourceLabel: 'Finance', actorIds: ['user-2'] },
      },
    })

    const refs = String(createdPayload?.participant_refs)
    expect(refs).toContain('|group:group-1|')
    expect(refs).toContain('|user:user-2|')

    const states = (createdPayload?.actors as { states: Array<Record<string, unknown>> }).states
    expect(states[1]).toMatchObject({
      roleActors: { reviewer: ['user-2'], finance: ['user-2'] },
      roleAssignmentSources: {
        reviewer: { type: 'group', sourceId: 'group-1', sourceLabel: 'Reviewers', sourceKind: 'group' },
        finance: { type: 'user', sourceId: 'user-2', sourceLabel: 'Finance' },
      },
    })
  })
})

// ---------------------------------------------------------------------------
// Directory: one batched junction query per tag kind, active members only.
// ---------------------------------------------------------------------------

describe('DirectoryService.resolveActiveMembersForTags', () => {
  const buildService = (rows: Array<Record<string, unknown>>) => {
    const calls: Array<{ path: string; query: Record<string, unknown> }> = []
    const readJson = vi.fn(async (path: string, options: { query?: Record<string, unknown> }) => {
      calls.push({ path, query: options.query ?? {} })
      return { data: rows }
    })
    const client = { readJson } as unknown as DirectusApiClientType
    return { service: new RealDirectoryService(client), calls, readJson }
  }

  const junctionRow = (userId: string, status: string | undefined, tagId: string | number) => ({
    directus_user_id: status === undefined ? userId : { id: userId, status },
    workflow_user_group_id: { id: tagId },
  })

  it('batches referenced tags into a single _in-filtered query and returns active members per tag', async () => {
    const { service, calls, readJson } = buildService([
      junctionRow('u-active', 'active', 'group-1'),
      junctionRow('u-inactive', 'inactive', 'group-1'),
      junctionRow('u-other-tag', 'active', 'group-9'),
      junctionRow('u-second', 'active', 'group-2'),
    ])

    const result = await service.resolveActiveMembersForTags('group', ['group-1', 'group-2', 'group-missing'])

    expect(readJson).toHaveBeenCalledTimes(1)
    expect(calls[0]?.path).toBe('/items/user_group_member')
    expect(calls[0]?.query['filter[workflow_user_group_id][_in]']).toEqual(['group-1', 'group-2', 'group-missing'])
    // Deactivated tags are excluded server-side (fail-closed).
    expect(calls[0]?.query['filter[workflow_user_group_id][is_active][_eq]']).toBe(true)
    expect(result.get('group-1')).toEqual(['u-active'])
    expect(result.get('group-2')).toEqual(['u-second'])
    expect(result.has('group-missing')).toBe(false)
  })

  it('matches integer primary keys returned by Directus junction collections', async () => {
    const { service } = buildService([
      junctionRow('u-active', 'active', 4),
    ])

    const result = await service.resolveActiveMembersForTags('group', ['4'])

    expect(result.get('4')).toEqual(['u-active'])
  })

  it('resolves a deactivated tag to nobody, keeping unknown tags distinct', async () => {
    const calls: string[] = []
    const readJson = vi.fn(async (path: string) => {
      calls.push(path)
      if (path === '/items/user_group') {
        return { data: [{ id: 4, name: 'Off', slug: 'off', is_active: false }] }
      }
      return { data: [] }
    })
    const client = { readJson } as unknown as DirectusApiClientType
    const service = new RealDirectoryService(client)

    // [] (not null): the tag exists but grants nothing — creation fails
    // with ASSIGNEE_REQUIRED instead of SOURCE_UNKNOWN.
    await expect(service.resolveTagMemberUserIds('group', '4')).resolves.toEqual([])
    // No user-directory load happened: the tag was rejected up front.
    expect(calls).toEqual(['/items/user_group'])
  })

  it('skips the query entirely when no tag ids are given', async () => {
    const { service, readJson } = buildService([])

    const result = await service.resolveActiveMembersForTags('group', [])

    expect(readJson).not.toHaveBeenCalled()
    expect(result.size).toBe(0)
  })
})

describe('DirectoryService.listActiveTagIdsForUser', () => {
  it('returns the ids of the active tags the user belongs to', async () => {
    const fetchImplementation: typeof fetch = vi.fn(async () => new Response(JSON.stringify({
      data: [{ workflow_department_id: { id: 5 } }, { workflow_department_id: { id: 5 } }, { workflow_department_id: null }],
    }), { status: 200 })) as typeof fetch
    const service = new RealDirectoryService(new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation))

    await expect(service.listActiveTagIdsForUser('department', 'user-1')).resolves.toEqual(['5'])

    const url = new URL(String(vi.mocked(fetchImplementation).mock.calls[0]?.[0]))
    expect(url.pathname).toBe('/items/department_member')
    expect(url.searchParams.get('filter[directus_user_id][id][_eq]')).toBe('user-1')
    expect(url.searchParams.get('filter[directus_user_id][status][_eq]')).toBe('active')
    expect(url.searchParams.get('filter[workflow_department_id][is_active][_eq]')).toBe('true')
  })
})
