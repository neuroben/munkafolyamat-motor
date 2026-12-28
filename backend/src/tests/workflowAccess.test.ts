import { describe, expect, it } from 'vitest'
import {
  assertApprovableWorkflowFormData,
  assertNoDisallowedFieldChanges,
  assertValidWorkflowStepIndex,
  buildParticipantRefs,
  buildWorkflowAccessContext,
  filterHistoryEntriesForAccess,
  findWorkflowProblems,
  getDueFieldKeys,
  getLatestFormDataUpToState,
  getRuntimeClosedState,
  mergeHistoryEntries,
  normalizeWorkflowInstanceClosedFlag,
  normalizeTemplateDraftPayload,
  SYSTEM_CLOSED_STATE_ID,
} from '../modules/workflow/workflowAccess.js'
import type { TemplateDraftPayload } from '../modules/workflow/types.js'

const basePayload = normalizeTemplateDraftPayload({
  roles: [
    { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
    { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
    { roleName: 'observer', displayName: 'Observer', cardinality: 'single', required: false },
  ],
  schema_json: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      secret: { type: 'string' },
    },
  },
  ui_schema_json: {},
  states: [
    { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
    { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
    { index: 2, name: 'Observe', actor: '', ownerRoleName: 'observer' },
  ],
  field_rules: [],
  role_transition_settings: [],
} satisfies TemplateDraftPayload)

describe('buildWorkflowAccessContext', () => {
  it('prevents actions when instance is closed', () => {
    const access = buildWorkflowAccessContext(basePayload, {
      current_step_index: 0,
      created_by: 'creator-1',
      actors: {
        states: [
          { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['creator-1'] },
        ],
      },
      is_closed: true,
    }, 'creator-1')

    expect(access.canSaveDraft).toBe(false)
    expect(access.canStart).toBe(false)
    expect(access.canTransition).toBe(false)
  })

  it('keeps a virtually closed instance readable using last-business-state permissions', () => {
    const payload = {
      ...basePayload,
      field_rules: [
        { roleName: 'observer', stateIndex: 2, fieldKey: 'title', permission: 'read' as const },
        { roleName: 'observer', stateIndex: 2, fieldKey: 'secret', permission: 'hidden' as const },
      ],
    }
    const access = buildWorkflowAccessContext(payload, {
      current_step_index: 3,
      created_by: 'creator-1',
      actors: {
        states: [
          { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['creator-1'] },
          { index: 2, name: 'Observe', ownerRoleName: 'observer', actor: ['user-1'] },
        ],
      },
      is_closed: true,
    }, 'user-1')

    expect(access.canOpenForm).toBe(true)
    expect(access.currentStepIndex).toBe(3)
    expect(access.canTransition).toBe(false)
  })

  it('uses only the active role permissions when the user owns the current step', () => {
    const payload = {
      ...basePayload,
      field_rules: [
        { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'read' as const },
        { roleName: 'reviewer', stateIndex: 1, fieldKey: 'secret', permission: 'hidden' as const },
        { roleName: 'observer', stateIndex: 1, fieldKey: 'title', permission: 'hidden' as const },
        { roleName: 'observer', stateIndex: 1, fieldKey: 'secret', permission: 'write' as const },
      ],
    }
    const instance = {
      current_step_index: 1,
      created_by: 'creator-1',
      actors: {
        states: [
          { index: 1, name: 'Review', ownerRoleName: 'reviewer', actor: ['user-1'] },
          { index: 2, name: 'Observe', ownerRoleName: 'observer', actor: ['user-1'] },
        ],
      },
      is_closed: false,
    }

    const access = buildWorkflowAccessContext(payload, instance, 'user-1')

    expect(access.assignedRoles).toEqual(['reviewer', 'observer'])
    expect(access.effectiveRoles).toEqual(['reviewer'])
    expect(access.permissionMap).toEqual({
      title: 'read',
      secret: 'hidden',
    })
    expect(access.visibleFieldKeys).toEqual(['title'])
    expect(access.canTransition).toBe(true)
  })

  it('merges non-active participant roles with write > read > hidden precedence', () => {
    const payload = {
      ...basePayload,
      field_rules: [
        { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'read' as const },
        { roleName: 'reviewer', stateIndex: 1, fieldKey: 'secret', permission: 'hidden' as const },
        { roleName: 'observer', stateIndex: 1, fieldKey: 'title', permission: 'hidden' as const },
        { roleName: 'observer', stateIndex: 1, fieldKey: 'secret', permission: 'write' as const },
      ],
    }
    const instance = {
      current_step_index: 1,
      created_by: 'creator-1',
      actors: {
        states: [
          { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['creator-1'] },
          { index: 1, name: 'Review', ownerRoleName: 'reviewer', actor: ['someone-else'] },
          { index: 2, name: 'Observe', ownerRoleName: 'observer', actor: ['user-1'] },
          { index: 3, name: 'Review 2', ownerRoleName: 'reviewer', actor: ['user-1'] },
        ],
      },
      is_closed: false,
    }

    const access = buildWorkflowAccessContext(payload, instance, 'user-1')

    expect(access.effectiveRoles.sort()).toEqual(['observer', 'reviewer'])
    expect(access.permissionMap).toEqual({
      title: 'read',
      secret: 'write',
    })
    expect(access.writableFieldKeys).toEqual(['secret'])
    expect(access.canOpenForm).toBe(true)
    expect(access.canTransition).toBe(false)
  })

  it('denies visibility when no field rule matches (fail-closed default)', () => {
    const access = buildWorkflowAccessContext(basePayload, {
      current_step_index: 1,
      created_by: 'creator-1',
      actors: {
        states: [
          { index: 1, name: 'Review', ownerRoleName: 'reviewer', actor: ['user-1'] },
        ],
      },
      is_closed: false,
    }, 'user-1')

    expect(access.permissionMap).toEqual({ title: 'hidden', secret: 'hidden' })
    expect(access.visibleFieldKeys).toEqual([])
    expect(access.canOpenForm).toBe(false)
    expect(access.noAccessReason).toBe('no_visible_fields')
  })

  it('ignores malformed rules instead of opening access', () => {
    const payload = {
      ...basePayload,
      field_rules: [
        { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'write' as const },
        { roleName: 'ghost', stateIndex: 1, fieldKey: 'title', permission: 'write' as const },
        { roleName: 'reviewer', stateIndex: 99, fieldKey: 'title', permission: 'write' as const },
        { roleName: 'reviewer', stateIndex: 1, fieldKey: 'nope', permission: 'write' as const },
        { roleName: 'reviewer', stateIndex: 1, fieldKey: 'secret', permission: 'admin' as never },
      ],
    }
    const instance = {
      current_step_index: 1,
      created_by: 'creator-1',
      actors: {
        states: [
          { index: 1, name: 'Review', ownerRoleName: 'reviewer', actor: ['user-1'] },
        ],
      },
      is_closed: false,
    }

    const access = buildWorkflowAccessContext(payload, instance, 'user-1')

    expect(access.permissionMap).toEqual({ title: 'write', secret: 'hidden' })
    expect(access.visibleFieldKeys).toEqual(['title'])
  })

  it('lets an assigned non-creator start step 0', () => {
    const access = buildWorkflowAccessContext(basePayload, {
      current_step_index: 0,
      created_by: 'creator-1',
      actors: {
        states: [
          { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['user-9'] },
        ],
      },
      is_closed: false,
    }, 'user-9')

    expect(access.isCreator).toBe(false)
    expect(access.isAssignedToCurrentStep).toBe(true)
    expect(access.canStart).toBe(true)
  })

  it('denies start to unassigned non-creators on step 0', () => {
    const access = buildWorkflowAccessContext(basePayload, {
      current_step_index: 0,
      created_by: 'creator-1',
      actors: {
        states: [
          { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['someone-else'] },
        ],
      },
      is_closed: false,
    }, 'user-9')

    expect(access.canStart).toBe(false)
  })

  it('returns no_visible_fields for assigned users without visible fields', () => {
    const payload = {
      ...basePayload,
      field_rules: [
        { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'hidden' as const },
        { roleName: 'reviewer', stateIndex: 1, fieldKey: 'secret', permission: 'hidden' as const },
      ],
    }
    const instance = {
      current_step_index: 1,
      created_by: 'creator-1',
      actors: {
        states: [
          { index: 1, name: 'Review', ownerRoleName: 'reviewer', actor: ['user-1'] },
        ],
      },
      is_closed: false,
    }

    const access = buildWorkflowAccessContext(payload, instance, 'user-1')

    expect(access.canOpenForm).toBe(false)
    expect(access.noAccessReason).toBe('no_visible_fields')
  })
})

describe('filterHistoryEntriesForAccess', () => {
  const change = (fieldPath: unknown) => ({ fieldPath, added: ['file.pdf'], removed: [] })
  const filterFileChanges = (fileChanges: unknown) =>
    filterHistoryEntriesForAccess([{ changedFields: {}, fileChanges }], { visibleFieldKeys: ['cv', 'rows'] })[0]

  it('drops file names of hidden fields, also inside repeated rows', () => {
    const entry = filterFileChanges([
      change('cv'),
      change('salary'),
      change('rows.0.cv'),
      change('salary.0.cv'),
    ])

    expect(entry?.fileChanges).toEqual([change('cv'), change('rows.0.cv')])
  })

  it('leaves the property out when nothing visible remains', () => {
    expect(filterFileChanges([change('salary')])).not.toHaveProperty('fileChanges')
    expect(filterFileChanges(undefined)).not.toHaveProperty('fileChanges')
  })

  it('hides entries it cannot attribute to a field', () => {
    expect(filterFileChanges([change(undefined), 'salary.pdf', null])).not.toHaveProperty('fileChanges')
    expect(filterFileChanges({ fieldPath: 'salary' })).not.toHaveProperty('fileChanges')
  })
})

describe('mergeHistoryEntries', () => {
  it('merges legacy and current entries, legacy first, without exact duplicates', () => {
    const legacy = [
      { timestamp: '2026-01-01T00:00:00.000Z', user: 'a', changedFields: { x: 1 } },
      { timestamp: '2026-01-02T00:00:00.000Z', user: 'b', changedFields: { y: 2 } },
    ]
    const current = [
      { timestamp: '2026-01-02T00:00:00.000Z', user: 'b', changedFields: { y: 2 } },
      { timestamp: '2026-01-03T00:00:00.000Z', user: 'c', changedFields: { z: 3 } },
    ]

    expect(mergeHistoryEntries(legacy, current)).toEqual([legacy[0], legacy[1], current[1]])
  })

  it('ignores non-array and non-object inputs', () => {
    expect(mergeHistoryEntries(null, undefined)).toEqual([])
    expect(mergeHistoryEntries(['nope', 42], null)).toEqual([])
  })
})

describe('assertValidWorkflowStepIndex', () => {
  const instanceAt = (currentStepIndex: unknown) => ({
    current_step_index: currentStepIndex,
    created_by: 'creator-1',
    actors: {
      states: [
        { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['creator-1'] },
      ],
    },
    is_closed: false,
  })

  it('accepts known indexes', () => {
    expect(() => assertValidWorkflowStepIndex(instanceAt(0), basePayload)).not.toThrow()
  })

  it('rejects NaN and out-of-range indexes', () => {
    expect(() => assertValidWorkflowStepIndex(instanceAt('garbage'), basePayload)).toThrow(/invalid step index/i)
    expect(() => assertValidWorkflowStepIndex(instanceAt(99), basePayload)).toThrow(/does not exist/i)
  })
})

describe('getDueFieldKeys', () => {
  const payload: TemplateDraftPayload = {
    roles: [
      { roleName: 'submitter', displayName: 'Submitter', cardinality: 'single', required: true },
      { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
      { roleName: 'finance', displayName: 'Finance', cardinality: 'single', required: true },
    ],
    schema_json: {
      type: 'object',
      properties: Object.fromEntries(
        ['title', 'opinion', 'budget', 'side_note', 'unreachable'].map((key) => [key, { type: 'string' }]),
      ),
    },
    ui_schema_json: {},
    states: [
      { index: 0, name: 'Draft', actor: '', ownerRoleName: 'submitter' },
      { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
      { index: 2, name: 'Finance', actor: '', ownerRoleName: 'finance' },
    ],
    field_rules: [
      { roleName: 'submitter', stateIndex: 0, fieldKey: 'title', permission: 'write' },
      { roleName: 'reviewer', stateIndex: 1, fieldKey: 'opinion', permission: 'write' },
      { roleName: 'finance', stateIndex: 2, fieldKey: 'budget', permission: 'write' },
      // Finance is not responsible for state 1.
      { roleName: 'finance', stateIndex: 1, fieldKey: 'side_note', permission: 'write' },
      { roleName: 'reviewer', stateIndex: 1, fieldKey: 'unreachable', permission: 'read' },
    ],
  }

  it('expects what the responsible roles could write before the entered state', () => {
    expect(getDueFieldKeys(payload, 1)).toEqual(['title'])
    expect(getDueFieldKeys(payload, 2).sort()).toEqual(['opinion', 'title'])
  })

  it('includes the fields of a skipped state', () => {
    expect(getDueFieldKeys(payload, 3).sort()).toEqual(['budget', 'opinion', 'title'])
  })

  it('expects every writable field on closing, but none that nobody can write', () => {
    expect(getDueFieldKeys(payload, 3, true).sort()).toEqual(['budget', 'opinion', 'side_note', 'title'])
  })
})

describe('assertApprovableWorkflowFormData', () => {
  const payloadWithRequired = normalizeTemplateDraftPayload({
    ...basePayload,
    schema_json: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        count: { type: 'integer' },
      },
      required: ['title'],
    },
  })

  it('passes on complete, well-typed data', () => {
    expect(() => assertApprovableWorkflowFormData(payloadWithRequired, { title: 'Hi', count: 3 })).not.toThrow()
  })

  it('rejects empty required fields', () => {
    expect(() => assertApprovableWorkflowFormData(payloadWithRequired, { title: '  ', count: 3 }))
      .toThrow(/required fields are empty/i)
  })

  it('ignores required keys missing from the schema properties', () => {
    const payload = normalizeTemplateDraftPayload({
      ...basePayload,
      schema_json: { type: 'object', properties: { title: { type: 'string' } }, required: ['ghost'] },
    })

    expect(() => assertApprovableWorkflowFormData(payload, { title: 'Hi' })).not.toThrow()
  })

  it('rejects mistyped values', () => {
    expect(() => assertApprovableWorkflowFormData(payloadWithRequired, { title: 'Hi', count: 'three' }))
      .toThrow(/invalid type/i)
  })
})

describe('normalizeWorkflowInstanceClosedFlag', () => {
  it('treats only strict true as closed', () => {
    expect(normalizeWorkflowInstanceClosedFlag(true)).toBe(true)
    expect(normalizeWorkflowInstanceClosedFlag(false)).toBe(false)
    expect(normalizeWorkflowInstanceClosedFlag('true')).toBe(false)
    expect(normalizeWorkflowInstanceClosedFlag('1')).toBe(false)
    expect(normalizeWorkflowInstanceClosedFlag(1)).toBe(false)
    expect(normalizeWorkflowInstanceClosedFlag(0)).toBe(false)
    expect(normalizeWorkflowInstanceClosedFlag(null)).toBe(false)
    expect(normalizeWorkflowInstanceClosedFlag(undefined)).toBe(false)
  })
})

describe('getRuntimeClosedState', () => {
  it('creates the reserved virtual state after the last business state', () => {
    expect(getRuntimeClosedState({
      actors: {
        states: [
          { index: 0, name: 'Draft', ownerRoleName: 'submitter', actor: ['creator-1'] },
          { index: 2, name: 'Observe', ownerRoleName: 'observer', actor: ['user-1'] },
        ],
      },
    }, basePayload)).toEqual({
      id: SYSTEM_CLOSED_STATE_ID,
      index: 3,
    })
  })
})

describe('getLatestFormDataUpToState', () => {
  it('uses the full form snapshot when a history entry has concise audit fields', () => {
    expect(getLatestFormDataUpToState({
      instance_history: [
        {
          changedFields: {
            attachments: {
              workflowFileAction: 'uploaded',
              filenames: ['document.pdf'],
            },
          },
          formData: {
            title: 'Unsaved title',
            attachments: [{ fileId: 'file-1' }],
          },
        },
      ],
    })).toEqual({
      title: 'Unsaved title',
      attachments: [{ fileId: 'file-1' }],
    })
  })

  it('keeps merging legacy history entries without form snapshots', () => {
    expect(getLatestFormDataUpToState({
      state_history: [
        {
          changedFields: {
            title: 'First title',
            details: { note: 'Keep me' },
          },
        },
        {
          changedFields: {
            title: 'Updated title',
            details: { status: 'ready' },
          },
        },
      ],
    })).toEqual({
      title: 'Updated title',
      details: {
        note: 'Keep me',
        status: 'ready',
      },
    })
  })
})

describe('assertNoDisallowedFieldChanges', () => {
  it('rejects nested modifications under non-writable top-level keys', () => {
    expect(() =>
      assertNoDisallowedFieldChanges(
        { nested: { value: 'before' }, writable: 'ok' },
        { nested: { value: 'after' }, writable: 'ok' },
        ['writable']
      )
    ).toThrow(/non-writable fields/i)
  })
})

describe('findWorkflowProblems', () => {
  type Rule = [roleName: string, stateIndex: number, fieldKey: string, permission: 'read' | 'write']
  const find = ({ owners, policy, rules, required = [] }: {
    owners: string[][]
    policy?: { mode: 'all-of' | 'any-of' | 'at-least'; threshold?: number }
    rules: Rule[]
    required?: string[]
  }) => findWorkflowProblems({
    roles: ['beado', 'a', 'b', 'c'].map((roleName) => ({ roleName, displayName: roleName, cardinality: 'single', required: true })),
    states: [
      { index: 0, name: 'Beadás', actor: '', ownerRoleName: 'beado' },
      ...owners.map((names, index) => ({
        index: index + 1, name: `Lépés ${index + 1}`, actor: '', ownerRoleName: names[0], ownerRoleNames: names, completionPolicy: policy,
      })),
    ],
    schema_json: { type: 'object', properties: { f: { type: 'string', title: 'Indoklás' }, g: { type: 'string' } }, required },
    ui_schema_json: {},
    field_rules: rules.map(([roleName, stateIndex, fieldKey, permission]) => ({ roleName, stateIndex, fieldKey, permission })),
  } as TemplateDraftPayload)
  const submit: Rule = ['beado', 0, 'f', 'write']

  it('accepts a template whose steps are all visible to their owners', () => {
    expect(find({ owners: [['a'], ['b']], rules: [submit, ['a', 1, 'f', 'read'], ['b', 2, 'g', 'write']], required: ['f', 'g'] })).toEqual([])
  })

  it('names the steps nobody can open', () => {
    expect(find({ owners: [['a'], ['b']], rules: [['a', 1, 'f', 'read']] })).toEqual([{ code: 'STEP_NOT_VISIBLE', names: ['Beadás', 'Lépés 2'] }])
  })

  it('needs as many seeing roles as the step needs approvals', () => {
    const owners = [['a', 'b', 'c']]
    const rules: Rule[] = [submit, ['a', 1, 'f', 'read'], ['b', 1, 'f', 'read']]
    expect(find({ owners, rules, policy: { mode: 'any-of' } })).toEqual([])
    expect(find({ owners, rules, policy: { mode: 'at-least', threshold: 2 } })).toEqual([])
    expect(find({ owners, rules, policy: { mode: 'at-least', threshold: 3 } })).toMatchObject([{ code: 'STEP_NOT_VISIBLE' }])
    expect(find({ owners, rules, policy: { mode: 'all-of' } })).toMatchObject([{ code: 'STEP_NOT_VISIBLE' }])
  })

  it('reports a template without a step after the submission', () => {
    expect(find({ owners: [], rules: [submit] })).toEqual([{ code: 'NO_DECISION_STEP', names: [] }])
  })

  it('reports the submitter as the owner of a later step', () => {
    expect(find({ owners: [['a', 'beado']], rules: [submit, ['a', 1, 'f', 'read'], ['beado', 1, 'f', 'read']] }))
      .toEqual([{ code: 'SUBMITTER_DECIDES', names: ['Lépés 1'] }])
  })

  it('reports a required field that nobody can fill in', () => {
    const owners = [['a']]
    const seen: Rule[] = [submit, ['a', 1, 'f', 'read']]
    expect(find({ owners, rules: [...seen, ['beado', 1, 'g', 'write']], required: ['g'] })).toEqual([{ code: 'REQUIRED_FIELD_UNREACHABLE', names: ['g'] }])
    // A role without any step has no members.
    expect(find({ owners, rules: [...seen, ['b', 1, 'g', 'write']], required: ['g'] })).toMatchObject([{ code: 'REQUIRED_FIELD_UNREACHABLE' }])
    expect(find({ owners, rules: [...seen, ['beado', 1, 'g', 'write']] })).toEqual([])
    // Nobody may write it, so closing does not ask for it either.
    expect(find({ owners, rules: seen, required: ['g'] })).toEqual([])
  })
})

describe('buildParticipantRefs', () => {
  it('names every actor and assignment source once', () => {
    expect(buildParticipantRefs({
      states: [
        { index: 0, ownerRoleName: 'submitter', actor: 'user-1' },
        {
          index: 1,
          ownerRoleNames: ['reviewer', 'finance'],
          actor: ['user-2', 'user-3'],
          roleActors: { reviewer: ['user-2'], finance: ['user-3'] },
          roleAssignmentSources: {
            reviewer: { type: 'group', sourceId: '3' },
            finance: { type: 'user', sourceId: 'user-3' },
          },
        },
        { index: 2, ownerRoleName: '', actor: '', isTerminal: true },
      ],
    })).toBe('|user:user-1|user:user-2|user:user-3|group:3|')
  })

  it('stays searchable without any participant', () => {
    expect(buildParticipantRefs(null)).toBe('|')
  })
})
