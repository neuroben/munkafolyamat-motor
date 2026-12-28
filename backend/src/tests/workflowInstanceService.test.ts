import { describe, expect, it, vi } from 'vitest'
import { DirectusApiClient } from '../modules/directus/directusApiClient.js'
import type { DirectusTokenProvider } from '../modules/directus/directusTokenProvider.js'
import type { DirectoryService } from '../modules/directory/directoryService.js'
import { getApprovalsBeforeState, getInstanceHistoryEntries } from '../modules/workflow/workflowAccess.js'
import { WorkflowInstanceService } from '../modules/workflow/workflowInstanceService.js'

const tokenProvider: DirectusTokenProvider = {
  getAdminAuthorizationHeader: vi.fn(async () => 'Bearer test-token'),
  invalidate: vi.fn(() => {}),
}

const KNOWN_USER_IDS = ['user-1', 'user-2', 'user-3', 'initiator-9']

const stubDirectoryService = {
  resolveExistingActiveUserIds: vi.fn(async (ids: string[]) =>
    new Set(ids.filter((id) => KNOWN_USER_IDS.includes(id)))),
  resolveTagMemberUserIds: vi.fn(async (_kind: string, tagId: string) =>
    tagId === 'group-1' ? ['user-2', 'user-3'] : null),
} as unknown as DirectoryService

/** One field that each role sees in its own step: the least a startable template needs. */
const visibleForm = (...rolesByStep: string[][]) => ({
  schema_json: { type: 'object', properties: { note: { type: 'string', title: 'Note' } } },
  ui_schema_json: {},
  field_rules: rolesByStep.flatMap((roleNames, stateIndex) =>
    roleNames.map((roleName) => ({ roleName, stateIndex, fieldKey: 'note', permission: 'read' }))),
})

describe('WorkflowInstanceService', () => {
  const createInstance = async (reviewerAssignment: Record<string, unknown>) => {
    let createdPayload: Record<string, unknown> | undefined
    const fetchImplementation: typeof fetch = vi.fn(async (_input, init) => {
      if (init?.method === 'POST') {
        createdPayload = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ data: createdPayload }), { status: 200 })
      }

      return new Response(
        JSON.stringify({
          data: {
            id: 'template-1',
            title: 'Test template',
            raw_schema_version: {
              id: 'version-1',
              version_number: 1,
              template_raw_schema: {
                roles: [
                  { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
                  { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'multi', required: true },
                ],
                ...visibleForm(['submitter'], ['reviewer']),
                states: [
                  { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
                  { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
                  { index: 2, name: 'Completed', actor: '', isTerminal: true },
                ],
              },
            },
          },
        }),
        { status: 200 },
      )
    }) as typeof fetch
    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
      stubDirectoryService,
    )

    await service.createInstance('user-1', {
      template_id: 'template-1',
      assignments: {
        submitter: {
          type: 'user',
          sourceId: ' user-1 ',
          sourceLabel: ' Submitter ',
          actorIds: ['user-1'],
        },
        reviewer: reviewerAssignment,
      },
    })

    return createdPayload
  }

  const createTransitionHarness = ({
    currentStepIndex,
    allowStatusJump = false,
    currentActorId = 'user-1',
    includeLegacyTerminal = true,
  }: {
    currentStepIndex: number
    allowStatusJump?: boolean
    currentActorId?: string
    includeLegacyTerminal?: boolean
  }) => {
    const patchPayloads: Record<string, unknown>[] = []
    const actors: Array<Record<string, unknown>> = [
      { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['user-1'] },
      { index: 1, name: 'Review', ownerRoleName: 'reviewer', actor: ['user-1'] },
      { index: 2, name: 'Finance', ownerRoleName: 'finance', actor: ['user-1'] },
    ]
    if (includeLegacyTerminal) {
      actors.push({ index: 3, name: 'Closed', ownerRoleName: '', actor: [], isTerminal: true })
    }
    const currentActor = actors[currentStepIndex]
    if (currentActor) actors[currentStepIndex] = { ...currentActor, actor: [currentActorId] }
    const instance: Record<string, unknown> = {
      id: 'instance-1',
      // Distinct creator: the acting user must be a pure assignee, because
      // creation forbids seating the initiator downstream
      // (WORKFLOW_SELF_APPROVAL_FORBIDDEN) and decisions enforce it too.
      created_by: 'creator-0',
      current_step_index: currentStepIndex,
      actors: { states: actors },
      is_closed: false,
      closed_at: null,
      instance_history: [],
      template_id: { id: 'template-1', title: 'Test template', description: 'Desc' },
      template_raw_schema_version_id: {
        id: 'version-1',
        version_number: 1,
        template_raw_schema: {
          roles: [
            { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
            { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
            { roleName: 'finance', displayName: 'Finance', cardinality: 'single', required: true },
          ],
          schema_json: { type: 'object', properties: { title: { type: 'string' } } },
          ui_schema_json: {},
          states: [
            { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
            { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
            { index: 2, name: 'Finance', actor: '', ownerRoleName: 'finance' },
            ...(includeLegacyTerminal ? [{ index: 3, name: 'Closed', actor: '', isTerminal: true }] : []),
          ],
          role_transition_settings: [
            { roleName: 'reviewer', allowStatusJump },
            { roleName: 'finance', allowStatusJump },
          ],
          field_rules: [
            { roleName: 'submitter', stateIndex: 0, fieldKey: 'title', permission: 'write' },
            { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'write' },
            { roleName: 'finance', stateIndex: 2, fieldKey: 'title', permission: 'write' },
          ],
        },
      },
    }
    const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
      if (init?.method === 'PATCH') {
        const payload = (JSON.parse(String(init.body)) as { data: Record<string, unknown> }).data
        patchPayloads.push(payload)
        Object.assign(instance, payload)
        return new Response(JSON.stringify({ data: [{ id: 'instance-1' }] }), { status: 200 })
      }

      if (String(input).includes('fields=id%2Cinstance_history')) {
        return new Response(JSON.stringify({
          data: { id: 'instance-1', instance_history: instance.instance_history },
        }), { status: 200 })
      }

      return new Response(JSON.stringify({ data: instance }), { status: 200 })
    }) as typeof fetch

    return {
      patchPayloads,
      service: new WorkflowInstanceService(
        new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
      ),
    }
  }

  it('preserves group assignment metadata and all resolved members', async () => {
    const payload = await createInstance({
      type: 'group',
      sourceId: ' group-1 ',
      sourceLabel: ' Reviewers ',
      sourceKind: 'group',
      actorIds: ['user-2', ' user-3 ', 'user-2'],
    })
    const states = (payload?.actors as { states: Array<Record<string, unknown>> }).states

    expect(states[1]).toMatchObject({
      actor: ['user-2', 'user-3'],
      assignmentType: 'group',
      assignmentSourceId: 'group-1',
      assignmentSourceLabel: 'Reviewers',
      assignmentSourceKind: 'group',
    })
    expect(states[2]).not.toHaveProperty('assignmentType')
    expect(states[2]).not.toHaveProperty('assignmentSourceId')
  })

  it('preserves direct user assignment metadata', async () => {
    const payload = await createInstance({
      type: 'user',
      sourceId: ' user-2 ',
      sourceLabel: ' Reviewer ',
      sourceKind: 'invalid',
      actorIds: ['user-2'],
    })
    const states = (payload?.actors as { states: Array<Record<string, unknown>> }).states

    expect(states[1]).toMatchObject({
      actor: 'user-2',
      assignmentType: 'user',
      assignmentSourceId: 'user-2',
      assignmentSourceLabel: 'Reviewer',
    })
    expect(states[1]).not.toHaveProperty('assignmentSourceKind')
  })

  it('rejects unsupported assignment types', async () => {
    await expect(createInstance({
      type: 'team',
      actorIds: ['user-2'],
    })).rejects.toMatchObject({
      statusCode: 400,
      code: 'WORKFLOW_ASSIGNMENT_TYPE_INVALID',
    })
  })

  it('assigns the initiating user as submitter when the client omits it', async () => {
    let createdPayload: Record<string, unknown> | undefined
    const fetchImplementation: typeof fetch = vi.fn(async (_input, init) => {
      if (init?.method === 'POST') {
        createdPayload = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ data: createdPayload }), { status: 200 })
      }

      return new Response(
        JSON.stringify({
          data: {
            id: 'template-1',
            title: 'Test template',
            raw_schema_version: {
              id: 'version-1',
              version_number: 1,
              template_raw_schema: {
                roles: [
                  { roleName: 'beado', displayName: 'Beadó', cardinality: 'single', required: true },
                  { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'multi', required: true },
                ],
                ...visibleForm(['beado'], ['reviewer']),
                states: [
                  { index: 0, name: 'Draft', actor: '', ownerRoleName: 'beado' },
                  { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
                  { index: 2, name: 'Completed', actor: '', isTerminal: true },
                ],
              },
            },
          },
        }),
        { status: 200 },
      )
    }) as typeof fetch
    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
      stubDirectoryService,
    )

    await service.createInstance('initiator-9', {
      template_id: 'template-1',
      assignments: {
        reviewer: { type: 'user', actorIds: ['user-2'] },
      },
    })

    const states = (createdPayload?.actors as { states: Array<Record<string, unknown>> }).states
    expect(states[0]).toMatchObject({ actor: 'initiator-9', assignmentType: 'user' })
  })

  it('retries instance creation with the next number on primary-key collision', async () => {
    const postedIds: string[] = []
    const fetchImplementation: typeof fetch = vi.fn(async (requestInput, init) => {
      if (init?.method !== 'POST' && new URL(String(requestInput)).pathname === '/items/instance') {
        // The first request is only stored after the number was read.
        return new Response(JSON.stringify({ data: postedIds.length < 2 ? [] : postedIds.map((id) => ({ id })) }), { status: 200 })
      }

      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        postedIds.push(String(body.id))
        if (postedIds.length === 1) {
          return new Response(JSON.stringify({ errors: [{ message: 'Item already exists.' }] }), { status: 400 })
        }
        return new Response(JSON.stringify({ data: body }), { status: 200 })
      }

      return new Response(
        JSON.stringify({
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
                ],
                ...visibleForm(['submitter'], ['reviewer']),
                states: [
                  { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
                  { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
                  { index: 2, name: 'Completed', actor: '', isTerminal: true },
                ],
              },
            },
          },
        }),
        { status: 200 },
      )
    }) as typeof fetch
    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
      stubDirectoryService,
    )

    const input = {
      template_id: 'template-1',
      assignments: {
        submitter: { type: 'user', actorIds: ['user-1'] },
        reviewer: { type: 'user', actorIds: ['user-2'] },
      },
    }
    const created = await service.createInstance('user-1', input)

    const year = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Budapest', year: 'numeric' }).format(new Date())
    expect(postedIds).toEqual([`test-template-${year}-0001`, `test-template-${year}-0002`])
    expect(created).toMatchObject({ id: postedIds[1] })

    // The numbering goes on from the stored requests, also when several start at once.
    const results = await Promise.all([1, 2, 3].map(() => service.createInstance('user-1', input)))
    expect(results.map((result) => result.id)).toEqual(['0003', '0004', '0005'].map((number) => `test-template-${year}-${number}`))
    expect(postedIds).toHaveLength(5)
  })

  it('never gives out the number of a deleted request again', async () => {
    const stored: string[] = []
    const settings = new Map<string, string>()
    const steps: string[] = []
    const fetchImplementation: typeof fetch = vi.fn(async (requestInput, init) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        steps.push(`create ${String(body.id).slice(-4)}`)
        stored.push(String(body.id))
        return new Response(JSON.stringify({ data: body }), { status: 200 })
      }
      if (new URL(String(requestInput)).pathname === '/items/instance') {
        return new Response(JSON.stringify({ data: stored.map((id) => ({ id })) }), { status: 200 })
      }
      return new Response(JSON.stringify({
        data: {
          id: 'template-1',
          title: 'Szabadság',
          raw_schema_version: {
            id: 'version-1',
            version_number: 1,
            template_raw_schema: {
              roles: [
                { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
                { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
              ],
              ...visibleForm(['submitter'], ['reviewer']),
              states: [
                { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
                { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
              ],
            },
          },
        },
      }), { status: 200 })
    })
    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
      stubDirectoryService,
      {
        readInternalSetting: async (key) => settings.get(key) ?? null,
        writeInternalSetting: async (key, value) => {
          steps.push(`keep ${value}`)
          settings.set(key, value)
        },
      },
    )
    const start = async () => String((await service.createInstance('user-1', {
      template_id: 'template-1',
      assignments: { submitter: { type: 'user', actorIds: ['user-1'] }, reviewer: { type: 'user', actorIds: ['user-2'] } },
    })).id).slice(-4)

    expect([await start(), await start()]).toEqual(['0001', '0002'])
    stored.pop()
    expect(await start()).toBe('0003')
    stored.length = 0
    expect(await start()).toBe('0004')
    expect(steps.slice(0, 2)).toEqual(['keep 1', 'create 0001'])
    expect(Array.from(settings.keys())).toEqual([expect.stringMatching(/^instance_number\.szabadsag-\d{4}$/)])

    // Without the kept number the stored requests still protect their own.
    settings.clear()
    expect(await start()).toBe('0005')
  })

  it('refuses to start a case that could never be finished', async () => {
    const post = vi.fn()
    const version = {
      id: 'version-1',
      version_number: 1,
      template_raw_schema: {
        roles: [
          { roleName: 'beado', displayName: 'Beadó', cardinality: 'single', required: true },
          { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
        ],
        ...visibleForm(['beado'], ['reviewer']),
        states: [
          { index: 0, name: 'Draft', actor: '', ownerRoleName: 'beado' },
          { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
        ],
      },
      // The published permissions win over the rules inside the schema.
      permission_schema: { field_rules: [{ roleName: 'beado', stateIndex: 0, fieldKey: 'note', permission: 'write' }] },
    }
    const fetchImplementation = vi.fn(async (_input: unknown, init?: RequestInit) => {
      if (init?.method === 'POST') post()
      return new Response(JSON.stringify({ data: { id: 'template-1', title: 'Test', raw_schema_version: version } }), { status: 200 })
    }) as unknown as typeof fetch
    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
      stubDirectoryService,
    )

    await expect(service.createInstance('user-1', {
      template_id: 'template-1',
      assignments: { reviewer: { type: 'user', actorIds: ['user-2'] } },
    })).rejects.toMatchObject({
      statusCode: 400,
      code: 'WORKFLOW_TEMPLATE_NOT_STARTABLE',
      details: { problems: [{ code: 'STEP_NOT_VISIBLE', names: ['Review'] }] },
    })
    expect(post).not.toHaveBeenCalled()
    expect(String((fetchImplementation as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0])).toContain('permission_schema')
  })

  describe('assignment verification', () => {    const buildCreateHarness = (directory: DirectoryService | undefined) => {
      let createdPayload: Record<string, unknown> | undefined
      const fetchImplementation: typeof fetch = vi.fn(async (_input, init) => {
        if (init?.method === 'POST') {
          createdPayload = JSON.parse(String(init.body)) as Record<string, unknown>
          return new Response(JSON.stringify({ data: createdPayload }), { status: 200 })
        }

        return new Response(
          JSON.stringify({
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
                  ],
                  ...visibleForm(['submitter'], ['reviewer']),
                  states: [
                    { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
                    { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
                    { index: 2, name: 'Completed', actor: '', isTerminal: true },
                  ],
                },
              },
            },
          }),
          { status: 200 },
        )
      }) as typeof fetch
      const service = new WorkflowInstanceService(
        new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
        directory,
      )

      return {
        getCreatedPayload: () => createdPayload,
        create: (userId: string, assignments: Record<string, unknown>) =>
          service.createInstance(userId, { template_id: 'template-1', assignments }),
      }
    }

    it('rejects unknown user ids instead of snapshotting ghosts', async () => {
      const harness = buildCreateHarness(stubDirectoryService)

      await expect(harness.create('user-1', {
        submitter: { type: 'user', actorIds: ['user-1'] },
        reviewer: { type: 'user', actorIds: ['ghost-1'] },
      })).rejects.toMatchObject({ statusCode: 400, code: 'WORKFLOW_ASSIGNEE_UNKNOWN' })
    })

    it('rejects unknown tag sources', async () => {
      const harness = buildCreateHarness(stubDirectoryService)

      await expect(harness.create('user-1', {
        submitter: { type: 'user', actorIds: ['user-1'] },
        reviewer: { type: 'group', sourceId: 'ghost-group', actorIds: [] },
      })).rejects.toMatchObject({ statusCode: 400, code: 'WORKFLOW_ASSIGNMENT_SOURCE_UNKNOWN' })
    })

    it('rejects claimed members outside the tag', async () => {
      const harness = buildCreateHarness(stubDirectoryService)

      await expect(harness.create('user-1', {
        submitter: { type: 'user', actorIds: ['user-1'] },
        reviewer: { type: 'group', sourceId: 'group-1', actorIds: ['user-2', 'ghost-1'] },
      })).rejects.toMatchObject({ statusCode: 400, code: 'WORKFLOW_ASSIGNEE_NOT_A_MEMBER' })
    })

    it('assigns the whole tag when no members are claimed', async () => {
      const harness = buildCreateHarness(stubDirectoryService)

      await harness.create('user-1', {
        submitter: { type: 'user', actorIds: ['user-1'] },
        reviewer: { type: 'group', sourceId: 'group-1', actorIds: [] },
      })

      const states = (harness.getCreatedPayload()?.actors as { states: Array<Record<string, unknown>> }).states
      expect(states[1]).toMatchObject({ actor: ['user-2', 'user-3'], assignmentSourceId: 'group-1' })
    })

    it('forbids the initiator from occupying a downstream approver seat', async () => {
      const harness = buildCreateHarness(stubDirectoryService)

      await expect(harness.create('user-1', {
        submitter: { type: 'user', actorIds: ['user-1'] },
        reviewer: { type: 'user', actorIds: ['user-1'] },
      })).rejects.toMatchObject({ statusCode: 403, code: 'WORKFLOW_SELF_APPROVAL_FORBIDDEN' })
    })

    it('fails closed when the directory is unavailable', async () => {
      const harness = buildCreateHarness(undefined)

      await expect(harness.create('user-1', {
        submitter: { type: 'user', actorIds: ['user-1'] },
        reviewer: { type: 'user', actorIds: ['user-2'] },
      })).rejects.toMatchObject({ statusCode: 503, code: 'DIRECTORY_UNAVAILABLE' })
    })
  })

  it('strips legacy transitions and state ids when publishing a template version', async () => {    let createdVersion: Record<string, unknown> | undefined
    const fetchImplementation: typeof fetch = vi.fn(async (_input, init) => {
      if (init?.method === 'POST') {
        createdVersion = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ data: { id: 'version-2' } }), { status: 200 })
      }
      if (init?.method === 'PATCH') {
        return new Response(JSON.stringify({ data: {} }), { status: 200 })
      }
      return new Response(JSON.stringify({
        data: { id: 'template-1', raw_schema_version: { id: 'version-1', version_number: 1 } },
      }), { status: 200 })
    }) as typeof fetch
    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
    )

    await service.publishTemplateVersion('user-1', 'template-1', {
      expectedCurrentVersionId: 'version-1',
      templateRawSchema: {
        roles: [
          { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
          { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
        ],
        schema_json: { type: 'object', properties: {} },
        ui_schema_json: {},
        states: [
          { id: 'draft', index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
          { id: 'closed', index: 1, name: 'Closed', actor: '', isTerminal: true },
          { id: 'review', index: 2, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
        ],
        field_rules: [{ roleName: 'reviewer', stateIndex: 2, fieldKey: 'amount', permission: 'write' }],
        transitions: [{ id: 'legacy-transition' }],
      },
    })

    const schema = createdVersion?.template_raw_schema as Record<string, unknown>
    expect(schema).not.toHaveProperty('transitions')
    expect((schema.states as Array<Record<string, unknown>>)[0]).not.toHaveProperty('id')
    expect(schema.states).toHaveLength(2)
    expect((schema.states as Array<Record<string, unknown>>)[0]).not.toHaveProperty('isTerminal')
    expect((schema.states as Array<Record<string, unknown>>)[1]).toMatchObject({ index: 1, name: 'Review' })
    expect(schema.field_rules).toEqual([
      { roleName: 'reviewer', stateIndex: 1, fieldKey: 'amount', permission: 'write' },
    ])
  })

  describe('template payload validation', () => {
    const buildPublishHarness = (currentSchema?: unknown) => {
      const posts: Array<Record<string, unknown>> = []
      const fetchImplementation: typeof fetch = vi.fn(async (_input, init) => {
        if (init?.method === 'POST') {
          posts.push(JSON.parse(String(init.body)) as Record<string, unknown>)
          return new Response(JSON.stringify({ data: { id: 'version-2' } }), { status: 200 })
        }
        if (init?.method === 'PATCH') {
          return new Response(JSON.stringify({ data: {} }), { status: 200 })
        }
        return new Response(JSON.stringify({
          data: { id: 'template-1', raw_schema_version: { id: 'version-1', version_number: 1, template_raw_schema: currentSchema } },
        }), { status: 200 })
      }) as typeof fetch
      return {
        posts,
        service: new WorkflowInstanceService(
          new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
        ),
      }
    }

    const validDraft = {
      roles: [
        { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
        { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
      ],
      schema_json: { type: 'object', properties: { amount: { type: 'number' } } },
      ui_schema_json: {},
      states: [
        { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
        { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
      ],
    }

    it('rejects duplicate role names before any write', async () => {
      const { service, posts } = buildPublishHarness()

      await expect(service.publishTemplateVersion('user-1', 'template-1', {
        expectedCurrentVersionId: 'version-1',
        templateRawSchema: {
          ...validDraft,
          roles: [
            { roleName: 'reviewer', displayName: 'One', cardinality: 'single', required: true },
            { roleName: 'reviewer', displayName: 'Two', cardinality: 'single', required: true },
          ],
        },
      })).rejects.toMatchObject({ statusCode: 400, code: 'WORKFLOW_CONFIGURATION_INVALID' })
      expect(posts).toHaveLength(0)
    })

    it('rejects a new key for a saved field but accepts a new title', async () => {
      const draftWith = (properties: Record<string, unknown>) => ({ ...validDraft, schema_json: { type: 'object', properties } })
      const publish = (service: WorkflowInstanceService, properties: Record<string, unknown>) =>
        service.publishTemplateVersion('user-1', 'template-1', {
          expectedCurrentVersionId: 'version-1',
          templateRawSchema: draftWith(properties),
          permissionSchema: {
            field_rules: [{ roleName: 'reviewer', stateIndex: 1, fieldKey: Object.keys(properties)[0], permission: 'read' }],
          },
        })

      const saved = draftWith({ amount_huf: { type: 'number', title: 'Amount' } })
      const { service, posts } = buildPublishHarness(saved)
      await expect(publish(service, { amount: { type: 'number', title: 'Amount' } })).rejects.toMatchObject({
        statusCode: 400,
        code: 'TEMPLATE_FIELD_KEY_CHANGED',
        details: { title: 'Amount', previousKey: 'amount_huf', nextKey: 'amount' },
      })
      expect(posts).toHaveLength(0)

      await publish(service, { amount_huf: { type: 'number', title: 'Total' } })
      expect(posts).toHaveLength(1)
    })

    it('persists valid template default assignments', async () => {
      const { service, posts } = buildPublishHarness()

      await service.publishTemplateVersion('user-1', 'template-1', {
        expectedCurrentVersionId: 'version-1',
        templateRawSchema: {
          ...validDraft,
          defaultAssignments: {
            reviewer: { type: 'user', sourceId: 'user-2', sourceLabel: 'Reviewer', actorIds: ['user-2'] },
          },
        },
        permissionSchema: {
          field_rules: [{ roleName: 'reviewer', stateIndex: 1, fieldKey: 'amount', permission: 'read' }],
        },
      })

      expect(posts).toHaveLength(1)
      expect(posts[0]?.template_raw_schema as Record<string, unknown>).toMatchObject({
        defaultAssignments: {
          reviewer: { type: 'user', sourceId: 'user-2', actorIds: ['user-2'] },
        },
      })
    })

    it('rejects default assignments for unknown roles or malformed selections', async () => {
      const basePermissionSchema = {
        field_rules: [{ roleName: 'reviewer', stateIndex: 1, fieldKey: 'amount', permission: 'read' }],
      }
      const { service: ghostService, posts: ghostPosts } = buildPublishHarness()
      await expect(ghostService.publishTemplateVersion('user-1', 'template-1', {
        expectedCurrentVersionId: 'version-1',
        templateRawSchema: {
          ...validDraft,
          defaultAssignments: {
            ghost: { type: 'user', sourceId: 'user-2', sourceLabel: 'Ghost', actorIds: ['user-2'] },
          },
        },
        permissionSchema: basePermissionSchema,
      })).rejects.toMatchObject({ statusCode: 400, code: 'WORKFLOW_CONFIGURATION_INVALID' })
      expect(ghostPosts).toHaveLength(0)

      const { service: malformedService, posts: malformedPosts } = buildPublishHarness()
      await expect(malformedService.publishTemplateVersion('user-1', 'template-1', {
        expectedCurrentVersionId: 'version-1',
        templateRawSchema: {
          ...validDraft,
          defaultAssignments: {
            reviewer: { type: 'user', sourceId: 'user-2', sourceLabel: 'Reviewer', actorIds: [] },
          },
        },
        permissionSchema: basePermissionSchema,
      })).rejects.toMatchObject({ statusCode: 400, code: 'TEMPLATE_DEFAULT_ASSIGNMENTS_INVALID' })
      expect(malformedPosts).toHaveLength(0)
    })

    it('rejects permission schemas with unknown roles, states, fields or permissions', async () => {
      const cases: Array<{ permissionSchema: Record<string, unknown>; hint: string }> = [
        {
          permissionSchema: { field_rules: [{ roleName: 'ghost', stateIndex: 1, fieldKey: 'amount', permission: 'read' }] },
          hint: 'unknown role',
        },
        {
          permissionSchema: { field_rules: [{ roleName: 'reviewer', stateIndex: 7, fieldKey: 'amount', permission: 'read' }] },
          hint: 'unknown state',
        },
        {
          permissionSchema: { field_rules: [{ roleName: 'reviewer', stateIndex: 1, fieldKey: 'nope', permission: 'read' }] },
          hint: 'unknown field',
        },
        {
          permissionSchema: { field_rules: [{ roleName: 'reviewer', stateIndex: 1, fieldKey: 'amount', permission: 'admin' }] },
          hint: 'bad permission',
        },
        {
          permissionSchema: {
            field_rules: [{ roleName: 'reviewer', stateIndex: 1, fieldKey: 'amount', permission: 'read' }],
            role_transition_settings: [{ roleName: 'ghost', allowStatusJump: true }],
          },
          hint: 'unknown transition role',
        },
        {
          permissionSchema: {
            field_rules: [{ roleName: 'reviewer', stateIndex: 1, fieldKey: 'amount', permission: 'read' }],
            role_transition_settings: [{ roleName: 'reviewer', allowStatusJump: 'yes' }],
          },
          hint: 'non-boolean flag',
        },
      ]

      for (const { permissionSchema, hint } of cases) {
        const { service, posts } = buildPublishHarness()
        await expect(service.publishTemplateVersion('user-1', 'template-1', {
          expectedCurrentVersionId: 'version-1',
          templateRawSchema: validDraft,
          permissionSchema,
        }), hint).rejects.toMatchObject({ statusCode: 400, code: 'TEMPLATE_PERMISSION_SCHEMA_INVALID' })
        expect(posts).toHaveLength(0)
      }
    })

    it('rejects invalid parallel state configuration', async () => {
      const cases: Array<{ states: Array<Record<string, unknown>>; hint: string }> = [
        {
          states: [
            { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
            { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer', ownerRoleNames: ['reviewer', 'ghost'] },
          ],
          hint: 'unknown parallel owner',
        },
        {
          states: [
            { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
            { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer', ownerRoleNames: ['reviewer', 'reviewer'] },
          ],
          hint: 'duplicate parallel owner',
        },
        {
          states: [
            { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
            {
              index: 1,
              name: 'Review',
              actor: '',
              ownerRoleName: 'reviewer',
              ownerRoleNames: ['submitter', 'reviewer'],
              completionPolicy: { mode: 'majority' },
            },
          ],
          hint: 'unknown policy mode',
        },
        {
          states: [
            { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
            {
              index: 1,
              name: 'Review',
              actor: '',
              ownerRoleName: 'reviewer',
              ownerRoleNames: ['submitter', 'reviewer'],
              completionPolicy: { mode: 'at-least', threshold: 0 },
            },
          ],
          hint: 'zero threshold',
        },
        {
          states: [
            { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
            {
              index: 1,
              name: 'Review',
              actor: '',
              ownerRoleName: 'reviewer',
              ownerRoleNames: ['submitter', 'reviewer'],
              completionPolicy: { mode: 'at-least', threshold: 3 },
            },
          ],
          hint: 'threshold above owner count',
        },
      ]

      for (const { states, hint } of cases) {
        const { service, posts } = buildPublishHarness()
        await expect(service.publishTemplateVersion('user-1', 'template-1', {
          expectedCurrentVersionId: 'version-1',
          templateRawSchema: { ...validDraft, states },
        }), hint).rejects.toMatchObject({ statusCode: 400, code: 'WORKFLOW_CONFIGURATION_INVALID' })
        expect(posts).toHaveLength(0)
      }
    })

    it('accepts a valid parallel state configuration', async () => {
      const { service, posts } = buildPublishHarness()

      await service.publishTemplateVersion('user-1', 'template-1', {
        expectedCurrentVersionId: 'version-1',
        templateRawSchema: {
          ...validDraft,
          states: [
            { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
            {
              index: 1,
              name: 'Review',
              actor: '',
              ownerRoleName: 'reviewer',
              ownerRoleNames: ['submitter', 'reviewer'],
              completionPolicy: { mode: 'at-least', threshold: 2 },
            },
          ],
        },
        permissionSchema: {
          field_rules: [{ roleName: 'reviewer', stateIndex: 1, fieldKey: 'amount', permission: 'read' }],
        },
      })

      expect(posts).toHaveLength(1)
    })

    it('rejects publishing a template with fields but no field rules', async () => {
      // A rule-less version bricks the template: with an empty permission
      // map no instance could ever be opened (always no_visible_fields).
      const { service, posts } = buildPublishHarness()
      await expect(service.publishTemplateVersion('user-1', 'template-1', {
        expectedCurrentVersionId: 'version-1',
        templateRawSchema: validDraft,
      })).rejects.toMatchObject({ statusCode: 400, code: 'TEMPLATE_PERMISSION_SCHEMA_REQUIRED' })
      expect(posts).toHaveLength(0)

      const { service: emptyRulesService, posts: emptyRulesPosts } = buildPublishHarness()
      await expect(emptyRulesService.publishTemplateVersion('user-1', 'template-1', {
        expectedCurrentVersionId: 'version-1',
        templateRawSchema: validDraft,
        permissionSchema: { field_rules: [] },
      })).rejects.toMatchObject({ statusCode: 400, code: 'TEMPLATE_PERMISSION_SCHEMA_REQUIRED' })
      expect(emptyRulesPosts).toHaveLength(0)
    })

    it('allows initial creation without field rules (they are configured after the first save)', async () => {
      const requests: Array<{ method?: string; url: string; body?: Record<string, unknown> }> = []
      const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
        const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined
        requests.push({ method: init?.method, url: String(input), body })
        if (String(input).endsWith('/items/template_raw_schema_version')) {
          return new Response(JSON.stringify({ data: { id: body?.id, version_number: 0 } }), { status: 200 })
        }
        return new Response(JSON.stringify({ data: { id: body?.id, title: body?.title } }), { status: 200 })
      }) as typeof fetch
      const service = new WorkflowInstanceService(
        new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
      )

      const result = await service.createTemplate('admin-1', {
        templateRawSchema: {
          roles: [
            { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
            { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
          ],
          schema_json: { type: 'object', properties: { amount: { type: 'number' } } },
          ui_schema_json: {},
          states: [
            { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
            { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
          ],
        },
        title: 'Rule-less draft',
      })

      expect(result).toMatchObject({ id: requests[1]?.body?.id })
      expect(requests).toHaveLength(2)
    })

    it('accepts a fully valid permission schema', async () => {      const { service, posts } = buildPublishHarness()

      await service.publishTemplateVersion('user-1', 'template-1', {
        expectedCurrentVersionId: 'version-1',
        templateRawSchema: validDraft,
        permissionSchema: {
          field_rules: [{ roleName: 'reviewer', stateIndex: 1, fieldKey: 'amount', permission: 'write' }],
          role_transition_settings: [{ roleName: 'reviewer', allowStatusJump: false }],
        },
      })

      expect(posts).toHaveLength(1)
    })
  })

  it('creates a template with its initial schema version through the service', async () => {
    const requests: Array<{ method?: string; url: string; body?: Record<string, unknown> }> = []
    const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined
      requests.push({ method: init?.method, url: String(input), body })
      if (String(input).endsWith('/items/template_raw_schema_version')) {
        return new Response(JSON.stringify({ data: { id: body?.id, version_number: 0 } }), { status: 200 })
      }
      return new Response(JSON.stringify({ data: { id: body?.id, title: body?.title } }), { status: 200 })
    }) as typeof fetch
    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
    )

    const result = await service.createTemplate('admin-1', {
      templateRawSchema: {
        roles: [
          { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
          { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
        ],
        ...visibleForm(['submitter'], ['reviewer']),
        states: [
          { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
          { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
        ],
      },
      title: '  New template  ',
      description: 'Desc',
    })

    expect(requests).toHaveLength(2)
    expect(requests[0]?.url).toContain('/items/template_raw_schema_version')
    expect(requests[0]?.body).toMatchObject({ version_number: 0, user_created: 'admin-1' })
    expect(requests[1]?.url).toContain('/items/template')
    expect(requests[1]?.body).toMatchObject({ title: 'New template', description: 'Desc' })
    expect(requests[1]?.body?.raw_schema_version).toBe(requests[0]?.body?.id)
    expect(result).toMatchObject({ id: requests[1]?.body?.id })
    expect(result.initial_version).toMatchObject({ id: requests[0]?.body?.id })
  })

  it('rejects template creation with an invalid owner role before any write', async () => {
    const fetchImplementation: typeof fetch = vi.fn(async () => (
      new Response(JSON.stringify({ data: {} }), { status: 200 })
    )) as typeof fetch
    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
    )

    await expect(service.createTemplate('admin-1', {
      templateRawSchema: {
        roles: [{ roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true }],
        schema_json: {},
        ui_schema_json: {},
        states: [
          { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
          { index: 1, name: 'Review', actor: '', ownerRoleName: 'ghost' },
        ],
      },
    })).rejects.toMatchObject({ code: 'WORKFLOW_CONFIGURATION_INVALID' })

    expect(fetchImplementation).not.toHaveBeenCalled()
  })

  it('deletes the orphaned schema version when template creation fails', async () => {
    const deletedUrls: string[] = []
    const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
      if (String(input).endsWith('/items/template_raw_schema_version')) {
        return new Response(JSON.stringify({ data: { id: 'version-new' } }), { status: 200 })
      }
      if (init?.method === 'DELETE') {
        deletedUrls.push(String(input))
        return new Response(JSON.stringify({}), { status: 200 })
      }
      return new Response(JSON.stringify({ error: { message: 'conflict' } }), { status: 409 })
    }) as typeof fetch
    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
    )

    await expect(service.createTemplate('admin-1', {
      templateRawSchema: {
        roles: [{ roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true }],
        schema_json: {},
        ui_schema_json: {},
        states: [{ index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' }],
      },
    })).rejects.toBeTruthy()

    expect(deletedUrls).toHaveLength(1)
  })

  it('returns isClosed true when instance is closed', async () => {    const fetchImplementation: typeof fetch = vi.fn(async () => (
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'instance-1',
              created_by: 'user-1',
              current_step_index: 0,
              actors: {
                states: [],
              },
              is_closed: true,
              template_id: {
                id: 'template-1',
                title: 'Test template',
              },
              template_raw_schema_version_id: {
                id: 'version-1',
              },
              date_created: '2026-06-23T10:00:00.000Z',
            },
          ],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    )) as typeof fetch

    const apiClient = new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation)
    const service = new WorkflowInstanceService(apiClient)

    const result = await service.listAccessibleInstancesForUser('user-1')

    expect(result.data).toHaveLength(1)
    expect(result.total).toBe(1)
    expect(result.data[0]?.isClosed).toBe(true)
  })

  it('falls back to state_history when instance_history is unavailable', async () => {
    const fetchImplementation: typeof fetch = vi.fn(async (input) => {
      const url = String(input)

      if (url.includes('fields=id%2Cinstance_history')) {
        return new Response(
          JSON.stringify({
            errors: [
              {
                message: 'You don\'t have permission to access field "instance_history" in collection "instance" or it does not exist. Queried in root.',
              },
            ],
          }),
          {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          },
        )
      }

      if (url.includes('fields=id%2Cstate_history')) {
        return new Response(
          JSON.stringify({
            data: {
              id: 'instance-1',
              state_history: [
                {
                  changedFields: {
                    title: 'Hello',
                  },
                },
              ],
            },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        )
      }

      return new Response(
        JSON.stringify({
          data: {
            id: 'instance-1',
            created_by: 'user-1',
            current_step_index: 0,
            actors: {
              states: [],
            },
            is_closed: false,
            template_id: {
              id: 'template-1',
              title: 'Test template',
              description: 'Desc',
            },
            template_raw_schema_version_id: {
              id: 'version-1',
              version_number: 1,
              template_raw_schema: {
                roles: [
                  {
                    roleName: 'submitter',
                    displayName: 'Submitter',
                    cardinality: 'single',
                    required: true,
                  },
                ],
                schema_json: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                  },
                },
                ui_schema_json: {},
                states: [
                  {
                    index: 0,
                    name: 'Draft',
                    actor: '',
                    ownerRoleName: 'submitter',
                  },
                ],
                field_rules: [
                  {
                    roleName: 'submitter',
                    stateIndex: 0,
                    fieldKey: 'title',
                    permission: 'write',
                  },
                ],
                role_transition_settings: [],
              },
            },
          },
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }) as typeof fetch

    const apiClient = new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation)
    const service = new WorkflowInstanceService(apiClient)

    const view = await service.getAccessibleInstanceView('instance-1', 'user-1')

    expect(view.formData).toEqual({ title: 'Hello' })
    expect(view.instance.state_history).toEqual([
      {
        changedFields: {
          title: 'Hello',
        },
      },
    ])
  })

  it('returns is_closed true when instance is closed in view', async () => {
    const fetchImplementation: typeof fetch = vi.fn(async (input) => {
      const url = String(input)

      if (url.includes('fields=id%2Cinstance_history')) {
        return new Response(
          JSON.stringify({
            data: {
              id: 'instance-1',
              instance_history: [],
            },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        )
      }

      return new Response(
        JSON.stringify({
          data: {
            id: 'instance-1',
            created_by: 'user-1',
            current_step_index: 0,
            actors: {
              states: [],
            },
            is_closed: true,
            template_id: {
              id: 'template-1',
              title: 'Test template',
              description: 'Desc',
            },
            template_raw_schema_version_id: {
              id: 'version-1',
              version_number: 1,
              template_raw_schema: {
                roles: [
                  {
                    roleName: 'submitter',
                    displayName: 'Submitter',
                    cardinality: 'single',
                    required: true,
                  },
                ],
                schema_json: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                  },
                },
                ui_schema_json: {},
                states: [
                  {
                    index: 0,
                    name: 'Draft',
                    actor: '',
                    ownerRoleName: 'submitter',
                  },
                ],
                field_rules: [
                  {
                    roleName: 'submitter',
                    stateIndex: 0,
                    fieldKey: 'title',
                    permission: 'write',
                  },
                ],
                role_transition_settings: [],
              },
            },
          },
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }) as typeof fetch

    const apiClient = new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation)
    const service = new WorkflowInstanceService(apiClient)

    const view = await service.getAccessibleInstanceView('instance-1', 'user-1')

    expect(view.instance.is_closed).toBe(true)
    expect(view.accessContext.canStart).toBe(false)
    expect(view.accessContext.canSaveDraft).toBe(false)
  })

  it('reports no_visible_fields as a successful transition result after the state is updated', async () => {
    let transitioned = false
    const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input)

      if (init?.method === 'PATCH') {
        transitioned = true
        return new Response(JSON.stringify({ data: [{ id: 'instance-1' }] }), { status: 200 })
      }

      if (url.includes('fields=id%2Cinstance_history')) {
        return new Response(JSON.stringify({ data: { id: 'instance-1', instance_history: [] } }), { status: 200 })
      }

      return new Response(
        JSON.stringify({
          data: {
            id: 'instance-1',
            created_by: 'user-1',
            current_step_index: transitioned ? 1 : 0,
            actors: {
              states: [
                { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['user-1'] },
                { index: 1, name: 'Review', ownerRoleName: 'reviewer', actor: ['user-2'] },
              ],
            },
            is_closed: false,
            template_id: { id: 'template-1', title: 'Test template', description: 'Desc' },
            template_raw_schema_version_id: {
              id: 'version-1',
              version_number: 1,
              template_raw_schema: {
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
              },
              permission_schema: {
                field_rules: [
                  { roleName: 'submitter', stateIndex: 0, fieldKey: 'title', permission: 'write' },
                  { roleName: 'submitter', stateIndex: 1, fieldKey: 'title', permission: 'hidden' },
                  { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'write' },
                ],
              },
            },
          },
        }),
        { status: 200 },
      )
    }) as typeof fetch

    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
    )

    await expect(service.transitionInstance('instance-1', 'user-1', 'start', {})).resolves.toEqual({
      noAccessReason: 'no_visible_fields',
    })
    expect(transitioned).toBe(true)
  })

  it('strips hidden field values from the view but still accepts them unchanged on save', async () => {
    const patchBodies: Array<Record<string, unknown>> = []
    const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input)

      if (init?.method === 'PATCH') {
        patchBodies.push((JSON.parse(String(init.body)) as { data: Record<string, unknown> }).data)
        return new Response(JSON.stringify({ data: [{ id: 'instance-1' }] }), { status: 200 })
      }

      if (url.includes('fields=id%2Cinstance_history')) {
        return new Response(JSON.stringify({
          data: {
            id: 'instance-1',
            instance_history: [
              {
                timestamp: '2026-09-04T10:00:00.000Z',
                user: 'user-1',
                fromStateIndex: 0,
                toStateIndex: 0,
                changedFields: { title: 'Hello', secret: 's3cr3t' },
                formData: { title: 'Hello', secret: 's3cr3t' },
              },
            ],
          },
        }), { status: 200 })
      }

      return new Response(
        JSON.stringify({
          data: {
            id: 'instance-1',
            created_by: 'user-1',
            current_step_index: 0,
            actors: {
              states: [
                { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['user-1'] },
              ],
            },
            is_closed: false,
            template_id: { id: 'template-1', title: 'Test template', description: 'Desc' },
            template_raw_schema_version_id: {
              id: 'version-1',
              version_number: 1,
              permission_schema: {
                field_rules: [
                  { roleName: 'submitter', stateIndex: 0, fieldKey: 'title', permission: 'write' },
                  { roleName: 'submitter', stateIndex: 0, fieldKey: 'secret', permission: 'hidden' },
                ],
              },
              template_raw_schema: {
                roles: [
                  { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
                ],
                schema_json: { type: 'object', properties: { title: { type: 'string' }, secret: { type: 'string' } } },
                ui_schema_json: {},
                states: [
                  { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
                ],
              },
            },
          },
        }),
        { status: 200 },
      )
    }) as typeof fetch

    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
    )

    const view = await service.getAccessibleInstanceView('instance-1', 'user-1')

    expect(view.formData).toEqual({ title: 'Hello' })
    const historyEntries = getInstanceHistoryEntries(view.instance)
    expect(historyEntries).toHaveLength(1)
    expect(historyEntries[0]).toMatchObject({ changedFields: { title: 'Hello' }, formData: { title: 'Hello' } })
    expect(historyEntries[0]?.changedFields).not.toHaveProperty('secret')
    expect(historyEntries[0]?.formData).not.toHaveProperty('secret')

    // Echoing the hidden value back unchanged must not trip the write guard.
    await service.saveDraft('instance-1', 'user-1', { title: 'Hello world', secret: 's3cr3t' })
    expect(patchBodies.length).toBeGreaterThan(0)

    // A filtered client omits hidden fields entirely: omission must mean
    // "unchanged" (no false 403) and the stored snapshot must keep them.
    await service.saveDraft('instance-1', 'user-1', { title: 'Hello again' })
    const lastHistory = (patchBodies[patchBodies.length - 1]?.instance_history ?? []) as Array<Record<string, unknown>>
    const lastEntry = lastHistory[lastHistory.length - 1] as Record<string, unknown>
    expect(lastEntry?.formData).toMatchObject({ title: 'Hello again', secret: 's3cr3t' })
    expect(lastEntry?.changedFields).toEqual({ title: 'Hello again' })
  })

  it('starts in the next dynamic state using only current_step_index', async () => {
    const { service, patchPayloads } = createTransitionHarness({ currentStepIndex: 0 })

    await service.transitionInstance('instance-1', 'user-1', 'start', {})

    expect(patchPayloads[0]).toMatchObject({ current_step_index: 1 })
    expect(patchPayloads[0]).not.toHaveProperty('active_state_ids')
    expect(patchPayloads[0]).not.toHaveProperty('completed_state_ids')
  })

  it('approves to the next state and records the legacy decision fields', async () => {
    const { service, patchPayloads } = createTransitionHarness({ currentStepIndex: 1 })

    await service.transitionInstance('instance-1', 'user-1', 'approve', {})

    const history = patchPayloads[0]?.instance_history as Array<Record<string, unknown>>
    expect(patchPayloads[0]).toMatchObject({ current_step_index: 2 })
    expect(history[0]).toMatchObject({
      fromStateIndex: 1,
      toStateIndex: 2,
      decision: 'approved',
      statusJump: false,
    })
    expect(history[0]).not.toHaveProperty('transitionId')
    expect(history[0]).not.toHaveProperty('evaluatedConditions')
  })

  it('forbids a legacy terminal jump without status-jump permission', async () => {
    const { service, patchPayloads } = createTransitionHarness({ currentStepIndex: 1 })

    await expect(service.transitionInstance('instance-1', 'user-1', 'approve', {
      targetStateIndex: 3,
    })).rejects.toMatchObject({ statusCode: 403, code: 'WORKFLOW_STATUS_JUMP_FORBIDDEN' })
    expect(patchPayloads).toHaveLength(0)
  })

  it('redirects a permitted legacy terminal jump to the last business state and audits the jump', async () => {
    const { service, patchPayloads } = createTransitionHarness({
      currentStepIndex: 1,
      allowStatusJump: true,
    })

    await service.transitionInstance('instance-1', 'user-1', 'approve', { targetStateIndex: 3 })

    const history = patchPayloads[0]?.instance_history as Array<Record<string, unknown>>
    expect(patchPayloads[0]).toMatchObject({ current_step_index: 2 })
    expect(patchPayloads[0]).not.toHaveProperty('is_closed')
    expect(history[0]).toMatchObject({ decision: 'approved', statusJump: true })
  })

  it('rejects to any earlier state and keeps the comment optional', async () => {
    const { service, patchPayloads } = createTransitionHarness({ currentStepIndex: 2 })

    await service.transitionInstance('instance-1', 'user-1', 'reject', {
      targetStateIndex: 0,
      comment: 'Needs correction',
    })

    const history = patchPayloads[0]?.instance_history as Array<Record<string, unknown>>
    expect(patchPayloads[0]).toMatchObject({ current_step_index: 0 })
    expect(history[0]).toMatchObject({
      fromStateIndex: 2,
      toStateIndex: 0,
      decision: 'rejected',
      statusJump: true,
      comment: 'Needs correction',
    })
  })

  it('records no status jump on a single-step reject', async () => {
    const { service, patchPayloads } = createTransitionHarness({ currentStepIndex: 1 })

    await service.transitionInstance('instance-1', 'user-1', 'reject', { targetStateIndex: 0 })

    const history = patchPayloads[0]?.instance_history as Array<Record<string, unknown>>
    expect(history[0]).toMatchObject({ decision: 'rejected', statusJump: false })
  })

  it('rejects reject targets that are terminal states', async () => {
    // Legacy templates can carry an explicit terminal state below the
    // current step; rewinding into it must stay invalid.
    const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
      if (init?.method === 'PATCH') {
        return new Response(JSON.stringify({ data: [{ id: 'instance-1' }] }), { status: 200 })
      }
      if (String(input).includes('fields=id%2Cinstance_history')) {
        return new Response(JSON.stringify({ data: { id: 'instance-1', instance_history: [] } }), { status: 200 })
      }
      return new Response(JSON.stringify({
        data: {
          id: 'instance-1',
          // Distinct creator so the acting user is a pure downstream
          // assignee (creation forbids seating the initiator downstream).
          created_by: 'creator-0',
          current_step_index: 2,
          actors: {
            states: [
              { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['user-1'] },
              { index: 1, name: 'Closed', ownerRoleName: '', actor: [], isTerminal: true },
              { index: 2, name: 'Finance', ownerRoleName: 'finance', actor: ['user-1'] },
            ],
          },
          is_closed: false,
          template_id: { id: 'template-1', title: 'Test template', description: 'Desc' },
          template_raw_schema_version_id: {
            id: 'version-1',
            version_number: 1,
            permission_schema: {
              field_rules: [
                { roleName: 'finance', stateIndex: 2, fieldKey: 'title', permission: 'write' },
              ],
            },
            template_raw_schema: {
              roles: [
                { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
                { roleName: 'finance', displayName: 'Finance', cardinality: 'single', required: true },
              ],
              schema_json: { type: 'object', properties: { title: { type: 'string' } } },
              ui_schema_json: {},
              states: [
                { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
                { index: 1, name: 'Closed', actor: '', isTerminal: true },
                { index: 2, name: 'Finance', actor: '', ownerRoleName: 'finance' },
              ],
            },
          },
        },
      }), { status: 200 })
    }) as typeof fetch
    const service = new WorkflowInstanceService(
      new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
    )

    await expect(service.transitionInstance('instance-1', 'user-1', 'reject', { targetStateIndex: 1 }))
      .rejects.toMatchObject({ statusCode: 400, code: 'WORKFLOW_INVALID_TRANSITION' })
    // Rewinding to the surviving state still works.
    await expect(service.transitionInstance('instance-1', 'user-1', 'reject', { targetStateIndex: 0 }))
      .resolves.toBeTruthy()
  })

  it('closes only from the last dynamic state', async () => {
    const invalid = createTransitionHarness({ currentStepIndex: 1 })
    await expect(invalid.service.transitionInstance('instance-1', 'user-1', 'close-approve', {}))
      .rejects.toMatchObject({ code: 'WORKFLOW_INVALID_TRANSITION' })

    const valid = createTransitionHarness({ currentStepIndex: 2 })
    await valid.service.transitionInstance('instance-1', 'user-1', 'close-approve', {})
    expect(valid.patchPayloads[0]).toMatchObject({ current_step_index: 3, is_closed: true })
  })

  it('closes a new workflow into the virtual system state and records closure history', async () => {
    const { service, patchPayloads } = createTransitionHarness({
      currentStepIndex: 2,
      includeLegacyTerminal: false,
    })

    await service.transitionInstance('instance-1', 'user-1', 'close-approve', {})

    const history = patchPayloads[0]?.instance_history as Array<Record<string, unknown>>
    expect(patchPayloads[0]).toMatchObject({
      current_step_index: 3,
      is_closed: true,
    })
    expect(patchPayloads[0]?.closed_at).toEqual(expect.any(String))
    expect(history[0]).toMatchObject({
      fromStateIndex: 2,
      toStateIndex: 3,
      decision: 'approved',
      instanceClosed: true,
      closedAt: expect.any(String),
    })
  })
  it('denies transitions to users not assigned to the current state', async () => {
    const { service, patchPayloads } = createTransitionHarness({
      currentStepIndex: 1,
      currentActorId: 'user-2',
    })

    await expect(service.transitionInstance('instance-1', 'user-1', 'approve', {}))
      .rejects.toMatchObject({ statusCode: 403, code: 'WORKFLOW_ACCESS_DENIED' })
    expect(patchPayloads).toHaveLength(0)
  })

  describe('forward-transition form validation', () => {
    const buildValidationHarness = (schema: Record<string, unknown>, currentStepIndex = 1, uiSchema: Record<string, unknown> = {}) => {
      const patchPayloads: Record<string, unknown>[] = []
      const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
        if (init?.method === 'PATCH') {
          patchPayloads.push((JSON.parse(String(init.body)) as { data: Record<string, unknown> }).data)
          return new Response(JSON.stringify({ data: [{ id: 'instance-1' }] }), { status: 200 })
        }
        if (String(input).includes('fields=id%2Cinstance_history')) {
          return new Response(JSON.stringify({ data: { id: 'instance-1', instance_history: [] } }), { status: 200 })
        }
        return new Response(JSON.stringify({
          data: {
            id: 'instance-1',
            // Distinct creator so the acting user is a pure downstream
            // assignee (creation forbids seating the initiator downstream).
            created_by: 'creator-0',
            current_step_index: currentStepIndex,
            actors: {
              states: [
                { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['user-1'] },
                { index: 1, name: 'Review', ownerRoleName: 'reviewer', actor: ['user-1'] },
                { index: 2, name: 'Finance', ownerRoleName: 'finance', actor: ['user-1'] },
              ],
            },
            is_closed: false,
            template_id: { id: 'template-1', title: 'Test template', description: 'Desc' },
            template_raw_schema_version_id: {
              id: 'version-1',
              version_number: 1,
              permission_schema: {
                field_rules: [
                  { roleName: 'submitter', stateIndex: 0, fieldKey: 'title', permission: 'write' },
                  { roleName: 'submitter', stateIndex: 0, fieldKey: 'count', permission: 'read' },
                  { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'write' },
                  { roleName: 'reviewer', stateIndex: 1, fieldKey: 'count', permission: 'write' },
                ],
              },
              template_raw_schema: {
                roles: [
                  { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
                  { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
                  { roleName: 'finance', displayName: 'Finance', cardinality: 'single', required: true },
                ],
                schema_json: schema,
                ui_schema_json: uiSchema,
                states: [
                  { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
                  { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
                  { index: 2, name: 'Finance', actor: '', ownerRoleName: 'finance' },
                ],
              },
            },
          },
        }), { status: 200 })
      }) as typeof fetch
      return {
        patchPayloads,
        service: new WorkflowInstanceService(
          new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
        ),
      }
    }

    const schemaWithRequired = {
      type: 'object',
      properties: { title: { type: 'string' }, count: { type: 'integer' } },
      required: ['title'],
    }

    it('blocks approve while a required field is empty', async () => {
      const { service, patchPayloads } = buildValidationHarness(schemaWithRequired)

      await expect(service.transitionInstance('instance-1', 'user-1', 'approve', {}))
        .rejects.toMatchObject({
          statusCode: 400,
          code: 'WORKFLOW_REQUIRED_FIELDS_MISSING',
          details: { missingFieldKeys: ['title'] },
        })
      expect(patchPayloads).toHaveLength(0)
    })

    it('approves once the required field is filled', async () => {
      const { service, patchPayloads } = buildValidationHarness(schemaWithRequired)

      await service.transitionInstance('instance-1', 'user-1', 'approve', { formData: { title: 'Hello' } })

      expect(patchPayloads[0]).toMatchObject({ current_step_index: 2 })
    })

    it('blocks approve on a mistyped field value', async () => {
      const { service, patchPayloads } = buildValidationHarness(schemaWithRequired)

      await expect(service.transitionInstance('instance-1', 'user-1', 'approve', {
        formData: { title: 'Hello', count: 'not-a-number' },
      })).rejects.toMatchObject({
        statusCode: 400,
        code: 'WORKFLOW_FIELD_TYPE_INVALID',
        details: { invalidFieldKeys: ['count'] },
      })
      expect(patchPayloads).toHaveLength(0)
    })

    // `count` is required too, but only the reviewer can fill it.
    const schemaWithLaterField = { ...schemaWithRequired, required: ['title', 'count'] }

    it('blocks start while a required field of the submitter is empty', async () => {
      const { service, patchPayloads } = buildValidationHarness(schemaWithLaterField, 0)

      await expect(service.transitionInstance('instance-1', 'user-1', 'start', { formData: { title: ' ' } }))
        .rejects.toMatchObject({
          statusCode: 400,
          code: 'WORKFLOW_REQUIRED_FIELDS_MISSING',
          details: { missingFieldKeys: ['title'] },
        })
      expect(patchPayloads).toHaveLength(0)
    })

    it('starts without the required fields of later roles', async () => {
      const { service, patchPayloads } = buildValidationHarness(schemaWithLaterField, 0)

      await service.transitionInstance('instance-1', 'user-1', 'start', { formData: { title: 'Hello' } })

      expect(patchPayloads[0]).toMatchObject({ current_step_index: 1 })
    })

    it('blocks start on a mistyped field value', async () => {
      const { service, patchPayloads } = buildValidationHarness(schemaWithLaterField, 0)

      await expect(service.transitionInstance('instance-1', 'user-1', 'start', { formData: { title: 5 } }))
        .rejects.toMatchObject({ statusCode: 400, code: 'WORKFLOW_FIELD_TYPE_INVALID' })
      expect(patchPayloads).toHaveLength(0)
    })

    it('still saves an incomplete draft', async () => {
      const { service, patchPayloads } = buildValidationHarness(schemaWithLaterField, 0)

      await service.saveDraft('instance-1', 'user-1', { title: '' })

      expect(patchPayloads).toHaveLength(1)
    })

    it('stores no file list for a conditional group that is switched off or not writable', async () => {
      const files = { type: 'array', items: { type: 'object' } }
      const schema = {
        type: 'object',
        properties: {
          title: { type: 'string' },
          count: {
            type: 'object',
            properties: { enabled: { type: 'boolean' } },
            dependencies: { enabled: { oneOf: [{ properties: { enabled: { enum: [true] }, files } }, { properties: { enabled: { enum: [false] } } }] } },
          },
        },
      }
      const uiSchema = { count: { files: { 'ui:field': 'workflow-files' } } }
      const readSavedForm = (patch: Record<string, unknown> | undefined) =>
        (patch?.instance_history as Array<Record<string, unknown>>).at(-1)?.formData

      const readOnly = buildValidationHarness(schema, 0, uiSchema)
      await readOnly.service.saveDraft('instance-1', 'user-1', { title: 'A' })
      expect(readSavedForm(readOnly.patchPayloads[0])).toEqual({ title: 'A' })

      const switchedOff = buildValidationHarness(schema, 1, uiSchema)
      await switchedOff.service.saveDraft('instance-1', 'user-1', { title: 'A', count: { enabled: false, files: [] } })
      expect(readSavedForm(switchedOff.patchPayloads[0])).toEqual({ title: 'A', count: { enabled: false } })
    })

    it('still allows reject with an incomplete form', async () => {
      const { service, patchPayloads } = buildValidationHarness(schemaWithRequired)

      await service.transitionInstance('instance-1', 'user-1', 'reject', { targetStateIndex: 0 })

      expect(patchPayloads[0]).toMatchObject({ current_step_index: 0 })
    })
  })

  describe('parallel state approvals', () => {
    const buildParallelHarness = ({
      ownerRoleNames,
      completionPolicy,
      roleActors,
      currentStepIndex = 1,
      includeLegacyTerminal = true,
      lastStateOwners,
      lastStateRoleActors,
      initialApprovals = [],
      requiredFieldWriters = {},
    }: {
      ownerRoleNames: string[]
      completionPolicy: { mode: 'all-of' | 'any-of' | 'at-least'; threshold?: number }
      roleActors: Record<string, string[]>
      currentStepIndex?: number
      includeLegacyTerminal?: boolean
      lastStateOwners?: string[]
      lastStateRoleActors?: Record<string, string[]>
      initialApprovals?: Array<Record<string, unknown>>
      /** Extra required text fields, with the role and state that may write them. */
      requiredFieldWriters?: Record<string, { roleName: string; stateIndex: number }>
    }) => {
      const patchPayloads: Record<string, unknown>[] = []
      let serverDateUpdated = '2026-01-01T00:00:00.000Z'
      let serverStepIndex = currentStepIndex
      let serverApprovals: Array<Record<string, unknown>> = initialApprovals
      const lastOwners = lastStateOwners ?? ['finance']
      const lastActors = lastStateRoleActors ?? { finance: ['user-9'] }
      const allOwnerRoles = Array.from(new Set([...ownerRoleNames, ...lastOwners]))
      const businessStates: Array<Record<string, unknown>> = [
        { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
        {
          index: 1,
          name: 'Review',
          actor: '',
          ownerRoleName: ownerRoleNames[0],
          ownerRoleNames,
          completionPolicy,
        },
        {
          index: 2,
          name: 'Last',
          actor: '',
          ownerRoleName: lastOwners[0],
          ...(lastOwners.length > 1 ? { ownerRoleNames: lastOwners, completionPolicy: { mode: 'all-of' } } : {}),
        },
      ]
      if (includeLegacyTerminal) {
        businessStates.push({ index: 3, name: 'Closed', actor: '', isTerminal: true })
      }
      const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
        const url = String(input)
        if (init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>
          if (url.endsWith('/items/instance')) {
            const condition = (body?.query as { filter?: { date_updated?: { _eq?: unknown } } } | undefined)
              ?.filter?.date_updated?._eq
            if (condition !== serverDateUpdated) {
              return new Response(JSON.stringify({ data: [] }), { status: 200 })
            }
            const data = (body?.data ?? {}) as Record<string, unknown>
            if (typeof data.current_step_index === 'number') {
              serverStepIndex = data.current_step_index
            }
            const actors = data.actors as { approvals?: Array<Record<string, unknown>> } | undefined
            if (Array.isArray(actors?.approvals)) {
              serverApprovals = actors.approvals
            }
            serverDateUpdated = '2026-02-02T00:00:00.000Z'
            patchPayloads.push(data)
            return new Response(JSON.stringify({ data: [{ id: 'instance-1' }] }), { status: 200 })
          }
          patchPayloads.push(body)
          return new Response(JSON.stringify({ data: {} }), { status: 200 })
        }
        if (String(input).includes('fields=id%2Cinstance_history')) {
          return new Response(JSON.stringify({ data: { id: 'instance-1', instance_history: [] } }), { status: 200 })
        }
        const flatActors = Array.from(new Set(Object.values(roleActors).flat()))
        const flatLastActors = Array.from(new Set(Object.values(lastActors).flat()))
        return new Response(JSON.stringify({
          data: {
            id: 'instance-1',
            created_by: 'user-1',
            current_step_index: serverStepIndex,
            date_updated: serverDateUpdated,
            actors: {
              states: [
                { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['user-1'] },
                {
                  index: 1,
                  name: 'Review',
                  ownerRoleName: ownerRoleNames[0],
                  ownerRoleNames,
                  completionPolicy,
                  actor: flatActors,
                  roleActors,
                },
                {
                  index: 2,
                  name: 'Last',
                  ownerRoleName: lastOwners[0],
                  ...(lastOwners.length > 1 ? { ownerRoleNames: lastOwners, completionPolicy: { mode: 'all-of' } } : {}),
                  actor: flatLastActors,
                  ...(lastOwners.length > 1 ? { roleActors: lastActors } : {}),
                },
                ...(includeLegacyTerminal
                  ? [{ index: 3, name: 'Closed', ownerRoleName: '', actor: [], isTerminal: true }]
                  : []),
              ],
              approvals: serverApprovals,
            },
            is_closed: false,
            template_id: { id: 'template-1', title: 'Test template', description: 'Desc' },
            template_raw_schema_version_id: {
              id: 'version-1',
              version_number: 1,
              permission_schema: {
                field_rules: [
                  { roleName: 'submitter', stateIndex: 0, fieldKey: 'title', permission: 'write' },
                  ...ownerRoleNames.map((roleName) => (
                    { roleName, stateIndex: 1, fieldKey: 'title', permission: 'write' }
                  )),
                  ...lastOwners.map((roleName) => (
                    { roleName, stateIndex: 2, fieldKey: 'title', permission: 'write' }
                  )),
                  ...Object.entries(requiredFieldWriters).map(([fieldKey, writer]) => (
                    { ...writer, fieldKey, permission: 'write' }
                  )),
                ],
              },
              template_raw_schema: {
                roles: [
                  { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
                  ...allOwnerRoles.map((roleName) => (
                    { roleName, displayName: roleName, cardinality: 'single', required: true }
                  )),
                ],
                schema_json: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    ...Object.fromEntries(Object.keys(requiredFieldWriters).map((key) => [key, { type: 'string' }])),
                  },
                  required: Object.keys(requiredFieldWriters),
                },
                ui_schema_json: {},
                states: businessStates,
              },
            },
          },
        }), { status: 200 })
      }) as typeof fetch
      return {
        patchPayloads,
        getApprovals: () => serverApprovals,
        getStepIndex: () => serverStepIndex,
        service: new WorkflowInstanceService(
          new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
        ),
      }
    }

    it('all-of: first approval waits, second approval advances', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer', 'lead'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-2'], lead: ['user-3'] },
      })

      await harness.service.transitionInstance('instance-1', 'user-2', 'approve', {})
      expect(harness.getStepIndex()).toBe(1)
      expect(harness.getApprovals()).toMatchObject([{ stateIndex: 1, roleName: 'reviewer', userId: 'user-2' }])
      expect(harness.patchPayloads[0]).toMatchObject({ current_step_index: 1 })

      await harness.service.transitionInstance('instance-1', 'user-3', 'approve', {})
      expect(harness.getStepIndex()).toBe(2)
      expect(harness.getApprovals()).toHaveLength(2)
      expect(harness.patchPayloads[1]).toMatchObject({ current_step_index: 2 })
    })

    it('a required field of a later role does not block earlier approvals', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-2'] },
        requiredFieldWriters: { budget: { roleName: 'finance', stateIndex: 2 } },
      })

      await harness.service.transitionInstance('instance-1', 'user-2', 'approve', {})
      expect(harness.getStepIndex()).toBe(2)

      await expect(harness.service.transitionInstance('instance-1', 'user-9', 'close-approve', {}))
        .rejects.toMatchObject({ code: 'WORKFLOW_REQUIRED_FIELDS_MISSING', details: { missingFieldKeys: ['budget'] } })

      await harness.service.transitionInstance('instance-1', 'user-9', 'close-approve', { formData: { budget: '100' } })
      expect(harness.patchPayloads.at(-1)).toMatchObject({ is_closed: true })
    })

    it('the approver must fill in the required fields of their own state', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-2'] },
        requiredFieldWriters: { opinion: { roleName: 'reviewer', stateIndex: 1 } },
      })

      await expect(harness.service.transitionInstance('instance-1', 'user-2', 'approve', {}))
        .rejects.toMatchObject({ code: 'WORKFLOW_REQUIRED_FIELDS_MISSING', details: { missingFieldKeys: ['opinion'] } })
      expect(harness.getStepIndex()).toBe(1)

      await harness.service.transitionInstance('instance-1', 'user-2', 'approve', { formData: { opinion: 'ok' } })
      expect(harness.getStepIndex()).toBe(2)
    })

    it('any-of: first approval advances immediately', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer', 'lead'],
        completionPolicy: { mode: 'any-of' },
        roleActors: { reviewer: ['user-2'], lead: ['user-3'] },
      })

      await harness.service.transitionInstance('instance-1', 'user-2', 'approve', {})

      expect(harness.getStepIndex()).toBe(2)
      expect(harness.getApprovals()).toHaveLength(1)
    })

    it('at-least: advances once the threshold is reached', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer', 'lead', 'auditor'],
        completionPolicy: { mode: 'at-least', threshold: 2 },
        roleActors: { reviewer: ['user-2'], lead: ['user-3'], auditor: ['user-4'] },
      })

      await harness.service.transitionInstance('instance-1', 'user-2', 'approve', {})
      expect(harness.getStepIndex()).toBe(1)

      await harness.service.transitionInstance('instance-1', 'user-3', 'approve', {})
      expect(harness.getStepIndex()).toBe(2)
    })

    it('repeat approval by the same role is an idempotent no-op', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer', 'lead'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-2'], lead: ['user-3'] },
      })

      await harness.service.transitionInstance('instance-1', 'user-2', 'approve', {})
      const patchCount = harness.patchPayloads.length

      const view = await harness.service.transitionInstance('instance-1', 'user-2', 'approve', {})

      expect(harness.patchPayloads).toHaveLength(patchCount)
      expect(harness.getApprovals()).toHaveLength(1)
      if (!('accessContext' in view)) {
        throw new Error('Expected an accessible view from the idempotent repeat.')
      }
      expect(view.accessContext.pendingRoleNames).toEqual(['lead'])
    })

    it('reject clears every approval recorded in the state', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer', 'lead'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-2'], lead: ['user-3'] },
      })

      await harness.service.transitionInstance('instance-1', 'user-2', 'approve', {})
      expect(harness.getApprovals()).toHaveLength(1)

      await harness.service.transitionInstance('instance-1', 'user-2', 'reject', { targetStateIndex: 0 })

      expect(harness.getStepIndex()).toBe(0)
      expect(harness.getApprovals()).toHaveLength(0)
    })

    it('asks for a new approval after a later state returns the case to the submitter', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-2'] },
      })

      await harness.service.transitionInstance('instance-1', 'user-2', 'approve', {})
      await harness.service.transitionInstance('instance-1', 'user-9', 'reject', { targetStateIndex: 0 })
      expect(harness.getApprovals()).toEqual([])

      await harness.service.transitionInstance('instance-1', 'user-1', 'start', {})
      expect(harness.getStepIndex()).toBe(1)
      const view = await harness.service.getAccessibleInstanceView('instance-1', 'user-2')
      expect(view.accessContext).toMatchObject({ canTransition: true, pendingRoleNames: ['reviewer'] })

      await harness.service.transitionInstance('instance-1', 'user-2', 'approve', {})
      expect(harness.getStepIndex()).toBe(2)
    })

    it('voids the approvals of the state a case is returned to', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-2'] },
      })

      await harness.service.transitionInstance('instance-1', 'user-2', 'approve', {})
      await harness.service.transitionInstance('instance-1', 'user-9', 'reject', { targetStateIndex: 1 })

      expect(harness.getStepIndex()).toBe(1)
      expect(harness.getApprovals()).toEqual([])
      const view = await harness.service.getAccessibleInstanceView('instance-1', 'user-2')
      expect(view.accessContext.canTransition).toBe(true)
    })

    it('at-least: approvals given before a return do not count towards the threshold', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer', 'lead', 'auditor'],
        completionPolicy: { mode: 'at-least', threshold: 2 },
        roleActors: { reviewer: ['user-2'], lead: ['user-3'], auditor: ['user-4'] },
      })

      await harness.service.transitionInstance('instance-1', 'user-2', 'approve', {})
      await harness.service.transitionInstance('instance-1', 'user-3', 'approve', {})
      await harness.service.transitionInstance('instance-1', 'user-9', 'reject', { targetStateIndex: 0 })
      await harness.service.transitionInstance('instance-1', 'user-1', 'start', {})

      await harness.service.transitionInstance('instance-1', 'user-4', 'approve', {})
      expect(harness.getStepIndex()).toBe(1)
      expect(harness.getApprovals()).toMatchObject([{ stateIndex: 1, roleName: 'auditor', userId: 'user-4' }])
    })

    it('start drops downstream approvals left behind by an earlier return', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-2'] },
        currentStepIndex: 0,
        initialApprovals: [
          { stateIndex: 1, roleName: 'reviewer', userId: 'user-2', decidedAt: '2026-01-01T00:00:00.000Z' },
        ],
      })

      await harness.service.transitionInstance('instance-1', 'user-1', 'start', {})

      expect(harness.getStepIndex()).toBe(1)
      expect(harness.getApprovals()).toEqual([])
      // The seats must survive the rewrite of the actors record.
      expect(harness.patchPayloads[0]?.actors).toHaveProperty('states')
      const view = await harness.service.getAccessibleInstanceView('instance-1', 'user-2')
      expect(view.accessContext.canTransition).toBe(true)
    })

    it('start leaves the actors record alone when there is nothing to drop', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-2'] },
        currentStepIndex: 0,
      })

      await harness.service.transitionInstance('instance-1', 'user-1', 'start', {})

      expect(harness.getStepIndex()).toBe(1)
      expect(harness.patchPayloads[0]).not.toHaveProperty('actors')
    })

    it('getApprovalsBeforeState keeps only the approvals of earlier states', () => {
      const approvals = [1, 2, 3].map((stateIndex) => ({
        stateIndex,
        roleName: 'reviewer',
        userId: 'user-2',
        decidedAt: '2026-01-01T00:00:00.000Z',
      }))

      expect(getApprovalsBeforeState({ id: 'instance-1', actors: { states: [], approvals } }, 2))
        .toEqual([approvals[0]])
      expect(getApprovalsBeforeState(null, 2)).toEqual([])
    })

    it('requires an explicit roleName when several roles wait for the caller', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer', 'lead'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-9'], lead: ['user-9'] },
      })

      await expect(harness.service.transitionInstance('instance-1', 'user-9', 'approve', {}))
        .rejects.toMatchObject({ statusCode: 400, code: 'WORKFLOW_APPROVER_ROLE_REQUIRED' })

      await harness.service.transitionInstance('instance-1', 'user-9', 'approve', { roleName: 'lead' })

      expect(harness.getStepIndex()).toBe(1)
      expect(harness.getApprovals()).toMatchObject([{ roleName: 'lead', userId: 'user-9' }])
    })

    it('rejects approvals for roles the caller does not hold', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer', 'lead'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-2'], lead: ['user-3'] },
      })

      await expect(harness.service.transitionInstance('instance-1', 'user-2', 'approve', { roleName: 'lead' }))
        .rejects.toMatchObject({ statusCode: 400, code: 'WORKFLOW_ROLE_NOT_PENDING' })
    })

    it('close-approve waits for the remaining roles before closing', async () => {
      const harness = buildParallelHarness({
        ownerRoleNames: ['reviewer', 'lead'],
        completionPolicy: { mode: 'all-of' },
        roleActors: { reviewer: ['user-2'], lead: ['user-3'] },
        currentStepIndex: 2,
        includeLegacyTerminal: false,
        lastStateOwners: ['reviewer', 'lead'],
        lastStateRoleActors: { reviewer: ['user-2'], lead: ['user-3'] },
      })

      await harness.service.transitionInstance('instance-1', 'user-2', 'close-approve', {})
      expect(harness.getStepIndex()).toBe(2)

      await harness.service.transitionInstance('instance-1', 'user-3', 'close-approve', {})
      // No legacy terminal: the virtual closed index is last business + 1.
      expect(harness.getStepIndex()).toBe(3)
    })
  })

  describe('step index integrity', () => {
    const buildStepHarness = (currentStepIndex: unknown) => {
      const fetchImplementation: typeof fetch = vi.fn(async (input) => {
        if (String(input).includes('fields=id%2Cinstance_history')) {
          return new Response(JSON.stringify({ data: { id: 'instance-1', instance_history: [] } }), { status: 200 })
        }
        return new Response(JSON.stringify({
          data: {
            id: 'instance-1',
            created_by: 'user-1',
            current_step_index: currentStepIndex,
            actors: { states: [{ index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['user-1'] }] },
            is_closed: false,
            template_id: { id: 'template-1', title: 'Test template', description: 'Desc' },
            template_raw_schema_version_id: {
              id: 'version-1',
              version_number: 1,
              permission_schema: {
                field_rules: [
                  { roleName: 'submitter', stateIndex: 0, fieldKey: 'title', permission: 'write' },
                ],
              },
              template_raw_schema: {
                roles: [{ roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true }],
                schema_json: { type: 'object', properties: { title: { type: 'string' } } },
                ui_schema_json: {},
                states: [{ index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' }],
              },
            },
          },
        }), { status: 200 })
      }) as typeof fetch
      return new WorkflowInstanceService(
        new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
      )
    }

    it('rejects a non-numeric step index instead of bricking the instance', async () => {
      await expect(buildStepHarness('garbage').getAccessibleInstanceView('instance-1', 'user-1'))
        .rejects.toMatchObject({ statusCode: 500, code: 'WORKFLOW_DATA_INVALID' })
    })

    it('rejects an out-of-range step index', async () => {
      await expect(buildStepHarness(99).getAccessibleInstanceView('instance-1', 'user-1'))
        .rejects.toMatchObject({ statusCode: 500, code: 'WORKFLOW_DATA_INVALID' })
    })
  })

  describe('instance view read receipts', () => {
    const buildViewHarness = (receiptRows: Array<Record<string, unknown>>, historyUser = 'other-1') => {
      const postedBodies: Array<{ url: string; body: Record<string, unknown> }> = []
      const patchedBodies: Array<{ url: string; body: Record<string, unknown> }> = []
      const historyEntry = {
        timestamp: '2026-09-04T10:00:00.000Z',
        user: historyUser,
        fromStateIndex: 0,
        toStateIndex: 0,
        changedFields: { megjegyzes: 'Friss megjegyzés' },
        formData: { megjegyzes: 'Friss megjegyzés' },
      }
      const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
        const url = String(input)

        if (url.includes('/items/instance_view')) {
          if (init?.method === 'POST') {
            postedBodies.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> })
            return new Response(JSON.stringify({ data: { id: 7 } }), { status: 200 })
          }

          if (init?.method === 'PATCH') {
            patchedBodies.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> })
            return new Response(JSON.stringify({ data: { id: 7 } }), { status: 200 })
          }

          return new Response(JSON.stringify({ data: receiptRows }), { status: 200 })
        }

        if (url.includes('fields=id%2Cinstance_history')) {
          return new Response(JSON.stringify({ data: { id: 'instance-9', instance_history: [historyEntry] } }), { status: 200 })
        }

        if (url.includes('fields=id%2Cstate_history')) {
          return new Response(JSON.stringify({ data: { id: 'instance-9', state_history: [] } }), { status: 200 })
        }

        return new Response(JSON.stringify({
          data: {
            id: 'instance-9',
            created_by: 'viewer-1',
            current_step_index: 0,
            actors: { states: [{ index: 0, name: 'Benyújtás', ownerRoleName: 'beado', actor: 'viewer-1' }] },
            is_closed: false,
            template_id: { id: 'template-9', title: 'T', description: '' },
            template_raw_schema_version_id: {
              id: 'version-9',
              version_number: 1,
              permission_schema: {
                field_rules: [
                  { roleName: 'beado', stateIndex: 0, fieldKey: 'megjegyzes', permission: 'write' },
                ],
              },
              template_raw_schema: {
                roles: [{ roleName: 'beado', displayName: 'Beadó', cardinality: 'single', required: false }],
                schema_json: {
                  type: 'object',
                  properties: { megjegyzes: { type: 'string', title: 'Megjegyzés' } },
                },
                ui_schema_json: {},
                states: [{ index: 0, name: 'Benyújtás', actor: '', ownerRoleName: 'beado' }],
              },
            },
          },
        }), { status: 200 })
      }) as typeof fetch
      const service = new WorkflowInstanceService(
        new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
      )

      return { service, postedBodies, patchedBodies }
    }

    it('creates a receipt on first view and reports no changes', async () => {
      const { service, postedBodies, patchedBodies } = buildViewHarness([])

      const view = await service.getAccessibleInstanceView('instance-9', 'viewer-1')

      expect(view.changedSinceSeen).toEqual({ seenAt: null, fields: [] })
      expect(postedBodies).toHaveLength(1)
      expect(postedBodies[0]?.body).toMatchObject({ instance_id: 'instance-9', user_id: 'viewer-1' })
      expect(patchedBodies).toHaveLength(0)
    })

    it('reports fields changed by others since the last view and touches the receipt', async () => {
      const { service, postedBodies, patchedBodies } = buildViewHarness([
        { id: 7, last_seen_at: '2026-09-04T09:00:00.000' },
      ])

      const view = await service.getAccessibleInstanceView('instance-9', 'viewer-1')

      expect(view.changedSinceSeen.seenAt).toBe('2026-09-04T09:00:00.000Z')
      expect(view.changedSinceSeen.fields).toEqual([{
        key: 'megjegyzes',
        label: 'Megjegyzés',
        previous: undefined,
        current: 'Friss megjegyzés',
      }])
      expect(postedBodies).toHaveLength(0)
      expect(patchedBodies).toHaveLength(1)
    })

    it('ignores the viewer’s own writes after the last view', async () => {
      const harness = buildViewHarness([{ id: 7, last_seen_at: '2026-09-04T09:00:00.000Z' }], 'viewer-1')
      const view = await harness.service.getAccessibleInstanceView('instance-9', 'viewer-1')

      expect(view.changedSinceSeen).toEqual({ seenAt: '2026-09-04T09:00:00.000Z', fields: [] })
    })
  })

  describe('optimistic concurrency', () => {
    const draftPayload = {
      roles: [
        { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
      ],
      schema_json: { type: 'object', properties: { note: { type: 'string' } } },
      ui_schema_json: {},
      states: [{ index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' }],
      field_rules: [
        { roleName: 'submitter', stateIndex: 0, fieldKey: 'note', permission: 'write' },
      ],
    }

    const buildConcurrencyHarness = () => {
      // Simulates a Directus server: reads always return the last committed
      // snapshot, conditional bulk PATCH applies only on date_updated match.
      let serverDateUpdated = '2026-01-01T00:00:00.000Z'
      const committedHistory: Array<Record<string, unknown>> = []
      const patchRequests: Array<{ url: string; body: Record<string, unknown> }> = []
      const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
        const url = String(input)
        if (init?.method === 'PATCH' && url.endsWith('/items/instance')) {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>
          patchRequests.push({ url, body })
          const condition = (body?.query as { filter?: { date_updated?: { _eq?: unknown } } } | undefined)
            ?.filter?.date_updated?._eq
          if (condition !== serverDateUpdated) {
            return new Response(JSON.stringify({ data: [] }), { status: 200 })
          }

          const data = (body?.data ?? {}) as Record<string, unknown>
          const historyKey = 'instance_history' in data ? 'instance_history' : 'state_history'
          const entries = (data as Record<string, unknown>)[historyKey]
          if (Array.isArray(entries)) {
            committedHistory.length = 0
            committedHistory.push(...(entries as Array<Record<string, unknown>>))
          }
          serverDateUpdated = '2026-02-02T00:00:00.000Z'
          return new Response(JSON.stringify({ data: [{ id: 'instance-1' }] }), { status: 200 })
        }

        return new Response(JSON.stringify({
          data: {
            id: 'instance-1',
            created_by: 'user-1',
            current_step_index: 0,
            date_updated: serverDateUpdated,
            actors: { states: [{ index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['user-1'] }] },
            is_closed: false,
            closed_at: null,
            instance_history: committedHistory,
            template_id: { id: 'template-1', title: 'Test template', description: 'Desc' },
            template_raw_schema_version_id: {
              id: 'version-1',
              version_number: 1,
              permission_schema: null,
              template_raw_schema: draftPayload,
            },
          },
        }), { status: 200 })
      }) as typeof fetch

      return {
        patchRequests,
        service: new WorkflowInstanceService(
          new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
        ),
      }
    }

    it('writes drafts through a conditional bulk PATCH guarded by date_updated', async () => {
      const { service, patchRequests } = buildConcurrencyHarness()

      await service.saveDraft('instance-1', 'user-1', { note: 'hello' })

      expect(patchRequests).toHaveLength(1)
      expect(patchRequests[0]?.url).toBe('http://directus:8055/items/instance')
      expect(patchRequests[0]?.body).toMatchObject({
        query: { filter: { id: { _eq: 'instance-1' }, date_updated: { _eq: '2026-01-01T00:00:00.000Z' } } },
      })
    })

    it('rejects a stale draft write instead of silently dropping the winner history', async () => {
      const firstTab = buildConcurrencyHarness()

      await firstTab.service.saveDraft('instance-1', 'user-1', { note: 'winner' })

      // Simulate the stale tab: a harness whose reads are frozen at the old
      // date_updated while the server already moved on.
      const staleFetch: typeof fetch = vi.fn(async (input, init) => {
        const url = String(input)
        if (init?.method === 'PATCH' && url.endsWith('/items/instance')) {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>
          const condition = (body?.query as { filter?: { date_updated?: { _eq?: unknown } } } | undefined)
            ?.filter?.date_updated?._eq
          if (condition !== '2026-02-02T00:00:00.000Z') {
            return new Response(JSON.stringify({ data: [] }), { status: 200 })
          }
          return new Response(JSON.stringify({ data: [{ id: 'instance-1' }] }), { status: 200 })
        }

        return new Response(JSON.stringify({
          data: {
            id: 'instance-1',
            created_by: 'user-1',
            current_step_index: 0,
            date_updated: '2026-01-01T00:00:00.000Z',
            actors: { states: [{ index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['user-1'] }] },
            is_closed: false,
            closed_at: null,
            instance_history: [],
            template_id: { id: 'template-1', title: 'Test template', description: 'Desc' },
            template_raw_schema_version_id: {
              id: 'version-1',
              version_number: 1,
              permission_schema: null,
              template_raw_schema: draftPayload,
            },
          },
        }), { status: 200 })
      }) as typeof fetch
      const staleService = new WorkflowInstanceService(
        new DirectusApiClient('http://directus:8055', tokenProvider, staleFetch),
      )

      await expect(staleService.saveDraft('instance-1', 'user-1', { note: 'loser' })).rejects.toMatchObject({
        statusCode: 409,
        code: 'WORKFLOW_CONCURRENT_MODIFICATION',
      })
    })

    describe('the version the client worked from', () => {
      // Two roles decide on the same step; `amount` is shared, `opinion` is
      // only read by finance, `note` belongs to finance.
      const sharedPayload = {
        roles: ['submitter', 'lead', 'finance'].map((roleName) => (
          { roleName, displayName: roleName, cardinality: 'single', required: true }
        )),
        schema_json: {
          type: 'object',
          properties: { amount: { type: 'string' }, opinion: { type: 'string' }, note: { type: 'string' } },
        },
        ui_schema_json: {},
        states: [
          { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
          { index: 1, name: 'Review', actor: '', ownerRoleName: 'lead', ownerRoleNames: ['lead', 'finance'], completionPolicy: { mode: 'all-of' } },
        ],
        field_rules: [
          { roleName: 'submitter', stateIndex: 0, fieldKey: 'amount', permission: 'write' },
          { roleName: 'lead', stateIndex: 1, fieldKey: 'amount', permission: 'write' },
          { roleName: 'lead', stateIndex: 1, fieldKey: 'opinion', permission: 'write' },
          { roleName: 'finance', stateIndex: 1, fieldKey: 'amount', permission: 'write' },
          { roleName: 'finance', stateIndex: 1, fieldKey: 'opinion', permission: 'read' },
          { roleName: 'finance', stateIndex: 1, fieldKey: 'note', permission: 'write' },
        ],
      }

      const buildSharedHarness = (dateUpdated: string | null = '2026-01-01T00:00:00.000Z') => {
        const row: Record<string, unknown> = {
          id: 'instance-1',
          created_by: 'user-1',
          current_step_index: 1,
          date_updated: dateUpdated,
          actors: {
            states: [
              { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['user-1'] },
              {
                index: 1,
                name: 'Review',
                ownerRoleName: 'lead',
                ownerRoleNames: ['lead', 'finance'],
                completionPolicy: { mode: 'all-of' },
                actor: ['lead-1', 'lead-2', 'finance-1'],
                roleActors: { lead: ['lead-1', 'lead-2'], finance: ['finance-1'] },
              },
            ],
          },
          is_closed: false,
          closed_at: null,
          instance_history: [{ timestamp: '2026-01-01T00:00:00.000Z', user: 'user-1', fromStateIndex: 0, toStateIndex: 1, formData: { amount: '100' } }],
        }
        const receiptWrites: string[] = []
        let writes = 0
        const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
          const url = String(input)
          if (url.includes('/items/instance_view')) {
            if (init?.method) receiptWrites.push(init.method)
            return new Response(JSON.stringify({ data: [] }), { status: 200 })
          }
          if (init?.method === 'PATCH') {
            const { data, query } = JSON.parse(String(init.body)) as {
              data: Record<string, unknown>
              query: { filter: { date_updated: { _eq?: string; _null?: boolean } } }
            }
            const condition = query.filter.date_updated
            const matches = condition._null === true ? row.date_updated === null : condition._eq === row.date_updated
            if (!matches) return new Response(JSON.stringify({ data: [] }), { status: 200 })
            // Directus selects first and updates later; not one atomic step.
            await new Promise((resolve) => { setTimeout(resolve, 5) })
            writes += 1
            Object.assign(row, data, { date_updated: `2026-01-02T00:00:0${writes}.000Z` })
            return new Response(JSON.stringify({ data: [{ id: 'instance-1' }] }), { status: 200 })
          }
          return new Response(JSON.stringify({
            data: {
              ...row,
              template_id: { id: 'template-1', title: 'Test template', description: 'Desc' },
              template_raw_schema_version_id: {
                id: 'version-1', version_number: 1, permission_schema: null, template_raw_schema: sharedPayload,
              },
            },
          }), { status: 200 })
        }) as typeof fetch
        const service = new WorkflowInstanceService(
          new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
        )
        const open = async (userId: string) => {
          const view = await service.getAccessibleInstanceView('instance-1', userId)
          return { formData: view.formData, expectedDateUpdated: view.instance.date_updated as string | null }
        }
        const storedFormData = () =>
          (row.instance_history as Array<{ formData: Record<string, unknown> }>).at(-1)?.formData
        return { service, open, row, storedFormData, receiptWrites }
      }
      const conflict = { statusCode: 409, code: 'WORKFLOW_CONCURRENT_MODIFICATION' }

      it('refuses an approval from an outdated page instead of restoring its old values', async () => {
        const { service, open, row, storedFormData } = buildSharedHarness()
        const outdated = await open('finance-1')
        const current = await open('lead-1')
        await service.transitionInstance('instance-1', 'lead-1', 'close-approve', { ...current, formData: { ...current.formData, amount: '80' } })

        await expect(service.transitionInstance('instance-1', 'finance-1', 'close-approve', outdated)).rejects.toMatchObject(conflict)
        expect(storedFormData()).toEqual({ amount: '80' })
        expect(row.is_closed).toBe(false)

        await service.transitionInstance('instance-1', 'finance-1', 'close-approve', await open('finance-1'))
        expect(row.is_closed).toBe(true)
        expect(storedFormData()).toEqual({ amount: '80' })
      })

      it('reports a conflict, not a permission error, when a read-only field changed meanwhile', async () => {
        const { service, open, storedFormData } = buildSharedHarness()
        const outdated = await open('finance-1')
        const current = await open('lead-1')
        await service.saveDraft('instance-1', 'lead-1', { ...current.formData, opinion: 'yes' }, current.expectedDateUpdated)

        await expect(service.saveDraft('instance-1', 'finance-1', { ...outdated.formData, note: 'ok' }, outdated.expectedDateUpdated))
          .rejects.toMatchObject(conflict)
        expect(storedFormData()).toEqual({ amount: '100', opinion: 'yes' })
      })

      it('refuses a return and a changed repeat of an approval from an outdated page', async () => {
        const { service, open, row } = buildSharedHarness()
        const outdated = await open('lead-2')
        const current = await open('lead-1')
        await service.transitionInstance('instance-1', 'lead-1', 'approve', { ...current, formData: { ...current.formData, opinion: 'yes' } })

        await expect(service.transitionInstance('instance-1', 'lead-2', 'reject', { ...outdated, targetStateIndex: 0 })).rejects.toMatchObject(conflict)
        // Also for API clients that do not send the version.
        await expect(service.transitionInstance('instance-1', 'lead-2', 'approve', { formData: { ...outdated.formData, opinion: 'no' } }))
          .rejects.toMatchObject(conflict)
        await expect(service.transitionInstance('instance-1', 'lead-2', 'approve', {})).resolves.toBeDefined()
        expect(row.current_step_index).toBe(1)
        expect(row.instance_history).toHaveLength(2)
      })

      it('does not mark the form as seen when it refuses an outdated page', async () => {
        const { service, receiptWrites } = buildSharedHarness()

        await expect(service.saveDraft('instance-1', 'finance-1', { note: 'ok' }, '2025-12-31T00:00:00.000Z')).rejects.toMatchObject(conflict)
        expect(receiptWrites).toEqual([])
      })

      it('protects an instance that was never modified as well', async () => {
        const { service, open } = buildSharedHarness(null)
        const outdated = await open('finance-1')
        const current = await open('lead-1')
        expect(outdated.expectedDateUpdated).toBeNull()

        await service.saveDraft('instance-1', 'lead-1', { ...current.formData, amount: '80' }, current.expectedDateUpdated)
        await expect(service.saveDraft('instance-1', 'finance-1', { ...outdated.formData, note: 'ok' }, outdated.expectedDateUpdated))
          .rejects.toMatchObject(conflict)
      })

      it('lets only one of two simultaneous first writes through', async () => {
        const { service, open, row } = buildSharedHarness(null)
        const lead = await open('lead-1')
        const finance = await open('finance-1')

        const results = await Promise.allSettled([
          service.saveDraft('instance-1', 'lead-1', { ...lead.formData, opinion: 'yes' }, lead.expectedDateUpdated),
          service.saveDraft('instance-1', 'finance-1', { ...finance.formData, note: 'ok' }, finance.expectedDateUpdated),
        ])
        expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
        expect(row.instance_history).toHaveLength(2)
      })
    })

    it('serializes concurrent publishers so the loser sees a version conflict', async () => {
      let serverVersionId = 'version-1'
      let serverVersionNumber = 1
      const createdVersions: number[] = []
      const fetchImplementation: typeof fetch = vi.fn(async (input, init) => {
        const url = String(input)
        if (url.endsWith('/items/template_raw_schema_version') && init?.method === 'POST') {
          // Force the two publishers to overlap: yield before recording.
          await new Promise((resolve) => setTimeout(resolve, 5))
          const body = JSON.parse(String(init.body)) as Record<string, unknown>
          createdVersions.push(Number(body.version_number))
          return new Response(JSON.stringify({ data: { id: `version-new-${createdVersions.length}` } }), { status: 200 })
        }
        if (url.includes('/items/template/') && init?.method === 'PATCH') {
          serverVersionId = `version-new-${createdVersions.length}`
          serverVersionNumber += 1
          return new Response(JSON.stringify({ data: {} }), { status: 200 })
        }
        return new Response(JSON.stringify({
          data: { id: 'template-1', raw_schema_version: { id: serverVersionId, version_number: serverVersionNumber } },
        }), { status: 200 })
      }) as typeof fetch
      const service = new WorkflowInstanceService(
        new DirectusApiClient('http://directus:8055', tokenProvider, fetchImplementation),
      )
      const draft = {
        roles: [{ roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true }],
        schema_json: {},
        ui_schema_json: {},
        states: [{ index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' }],
      }

      const [first, second] = await Promise.allSettled([
        service.publishTemplateVersion('user-1', 'template-1', {
          expectedCurrentVersionId: 'version-1',
          templateRawSchema: draft,
        }),
        service.publishTemplateVersion('user-1', 'template-1', {
          expectedCurrentVersionId: 'version-1',
          templateRawSchema: draft,
        }),
      ])

      const fulfilled = [first, second].filter((result) => result.status === 'fulfilled')
      const rejected = [first, second].filter((result) => result.status === 'rejected')
      expect(fulfilled).toHaveLength(1)
      expect(rejected).toHaveLength(1)
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'TEMPLATE_VERSION_CONFLICT' })
      // No duplicate version_number: the loser never inserted.
      expect(createdVersions).toEqual([2])
    })
  })
})
