import { describe, expect, it } from 'vitest'
import { buildTemplateDraftPayload, parseTemplateDraftImport } from './templateDraftImportExport'

describe('template draft import/export', () => {
  it('ignores legacy explicit transitions during import', () => {
    const imported = parseTemplateDraftImport(JSON.stringify({
      roles: [
        { roleName: 'beado', displayName: 'Beadó', cardinality: 'single', required: false },
        { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
      ],
      schema_json: { type: 'object', properties: {} },
      ui_schema_json: {},
      states: [
        { id: 'draft', index: 0, name: 'Piszkozat', ownerRoleName: 'beado' },
        { id: 'review', index: 1, name: 'Ellenőrzés', ownerRoleName: 'reviewer' },
      ],
      transitions: [
        {
          id: 'conditional',
          fromStateId: 'draft',
          toStateId: 'review',
          action: 'start',
          conditions: { type: 'empty', field: 'amount', value: false },
        },
      ],
    }))

    expect(imported.payload).not.toHaveProperty('transitions')
    expect(imported.payload.states[0]).not.toHaveProperty('id')
  })

  it('does not emit transitions when building a draft payload', () => {
    const payload = buildTemplateDraftPayload({
      roleSlots: [
        { name: 'beado', label: 'Beadó', cardinality: 'single', required: false },
        { name: 'reviewer', label: 'Reviewer', cardinality: 'single', required: true },
      ],
      stateSlots: [
        { index: 0, name: 'Piszkozat', actor: '', ownerRoleName: 'beado' },
        { index: 1, name: 'Ellenőrzés', actor: '', ownerRoleName: 'reviewer' },
      ],
      schemaText: JSON.stringify({ type: 'object', properties: {} }),
      uiSchemaText: '{}',
    })

    expect(payload).not.toHaveProperty('transitions')
    expect(payload.states.every((state) => !Object.prototype.hasOwnProperty.call(state, 'isTerminal'))).toBe(true)
  })

  it('removes a legacy terminal state and reindexes business states during import', () => {
    const imported = parseTemplateDraftImport(JSON.stringify({
      roles: [
        { roleName: 'beado', displayName: 'Beadó', cardinality: 'single', required: false },
        { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
      ],
      schema_json: { type: 'object', properties: {} },
      ui_schema_json: {},
      states: [
        { index: 0, name: 'Piszkozat', ownerRoleName: 'beado' },
        { index: 1, name: 'Lezárt', isTerminal: true },
        { index: 2, name: 'Ellenőrzés', ownerRoleName: 'reviewer' },
      ],
      field_rules: [
        { roleName: 'reviewer', stateIndex: 2, fieldKey: 'amount', permission: 'write' },
      ],
    }))

    expect(imported.stateSlots.map((state) => ({ index: state.index, name: state.name }))).toEqual([
      { index: 0, name: 'Piszkozat' },
      { index: 1, name: 'Ellenőrzés' },
    ])
    expect(imported.payload.states.every((state) => !Object.prototype.hasOwnProperty.call(state, 'isTerminal'))).toBe(true)
    expect(imported.payload.field_rules).toEqual([
      { roleName: 'reviewer', stateIndex: 1, fieldKey: 'amount', permission: 'write' },
    ])
  })

  it('keeps an ownerless business state visible for builder validation', () => {    const imported = parseTemplateDraftImport(JSON.stringify({
      roles: [
        { roleName: 'beado', displayName: 'Beadó', cardinality: 'single', required: false },
      ],
      schema_json: { type: 'object', properties: {} },
      ui_schema_json: {},
      states: [
        { index: 0, name: 'Piszkozat', ownerRoleName: 'beado' },
        { index: 1, name: 'Jóváhagyás' },
      ],
    }))

    expect(imported.stateSlots).toHaveLength(2)
    expect(imported.stateSlots[1]).toMatchObject({ index: 1, name: 'Jóváhagyás', ownerRoleName: '' })
  })

  it('reports submitter replacement, dropped rules and dropped terminals', () => {
    const imported = parseTemplateDraftImport(JSON.stringify({
      roles: [
        { roleName: 'author', displayName: 'Author', cardinality: 'single', required: true },
        { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
      ],
      schema_json: { type: 'object', properties: {} },
      ui_schema_json: {},
      states: [
        { index: 0, name: 'Draft', ownerRoleName: 'author' },
        { index: 1, name: 'Closed', isTerminal: true },
        { index: 2, name: 'Review', ownerRoleName: 'reviewer' },
      ],
      field_rules: [
        { roleName: 'reviewer', stateIndex: 2, fieldKey: 'amount', permission: 'write' },
        { roleName: 'ghost', stateIndex: 9, fieldKey: 'amount', permission: 'write' },
        { roleName: 'reviewer', stateIndex: 2, fieldKey: 'amount', permission: 'bogus' },
      ],
    }))

    expect(imported.importWarnings).toEqual({
      submitterReplaced: true,
      droppedRuleCount: 2,
      droppedTerminalCount: 1,
      droppedDefaultCount: 0,
    })
    // The surviving rule is remapped to the reindexed business state.
    expect(imported.payload.field_rules).toEqual([
      { roleName: 'reviewer', stateIndex: 1, fieldKey: 'amount', permission: 'write' },
    ])
  })

  it('round-trips parallel owners and completion policies', () => {
    const payload = buildTemplateDraftPayload({
      roleSlots: [
        { name: 'beado', label: 'Beadó', cardinality: 'single', required: true },
        { name: 'reviewer', label: 'Reviewer', cardinality: 'single', required: true },
        { name: 'lead', label: 'Lead', cardinality: 'single', required: true },
      ],
      stateSlots: [
        { index: 0, name: 'Draft', actor: '', ownerRoleName: 'beado', ownerRoleNames: ['beado'], completionPolicy: { mode: 'all-of' } },
        {
          index: 1,
          name: 'Review',
          actor: '',
          ownerRoleName: 'reviewer',
          ownerRoleNames: ['reviewer', 'lead'],
          completionPolicy: { mode: 'at-least', threshold: 2 },
        },
      ],
      schemaText: JSON.stringify({ type: 'object', properties: {} }),
      uiSchemaText: '{}',
    })

    expect(payload.states[1]).toMatchObject({
      ownerRoleName: 'reviewer',
      ownerRoleNames: ['reviewer', 'lead'],
      completionPolicy: { mode: 'at-least', threshold: 2 },
    })

    const reimported = parseTemplateDraftImport(JSON.stringify(payload))

    expect(reimported.stateSlots[1]).toMatchObject({
      ownerRoleNames: ['reviewer', 'lead'],
      completionPolicy: { mode: 'at-least', threshold: 2 },
    })
    expect(reimported.importWarnings.droppedTerminalCount).toBe(0)
  })

  it('reports no warnings for a clean import', () => {    const imported = parseTemplateDraftImport(JSON.stringify({
      roles: [
        { roleName: 'beado', displayName: 'Beadó', cardinality: 'single', required: false },
      ],
      schema_json: { type: 'object', properties: {} },
      ui_schema_json: {},
      states: [
        { index: 0, name: 'Piszkozat', ownerRoleName: 'beado' },
      ],
    }))

    expect(imported.importWarnings).toEqual({
      submitterReplaced: false,
      droppedRuleCount: 0,
      droppedTerminalCount: 0,
      droppedDefaultCount: 0,
    })
  })

  it('round-trips default assignments and drops malformed entries', () => {
    const payload = buildTemplateDraftPayload({
      roleSlots: [
        { name: 'beado', label: 'Beadó', cardinality: 'single', required: true },
        { name: 'reviewer', label: 'Reviewer', cardinality: 'single', required: true },
      ],
      stateSlots: [
        { index: 0, name: 'Draft', actor: '', ownerRoleName: 'beado' },
        { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
      ],
      schemaText: JSON.stringify({ type: 'object', properties: {} }),
      uiSchemaText: '{}',
      defaultAssignments: {
        reviewer: { type: 'user', sourceId: 'user-1', sourceLabel: 'Reviewer', actorIds: ['user-1'] },
      },
    })

    expect(payload.defaultAssignments).toMatchObject({
      reviewer: { type: 'user', sourceId: 'user-1' },
    })

    const reimported = parseTemplateDraftImport(JSON.stringify({
      ...payload,
      defaultAssignments: {
        reviewer: { type: 'user', sourceId: 'user-1', sourceLabel: 'Reviewer', actorIds: ['user-1'] },
        ghost: { type: 'user', sourceId: '', sourceLabel: '', actorIds: [] },
      },
    }))

    expect(reimported.payload.defaultAssignments).toMatchObject({
      reviewer: { type: 'user', sourceId: 'user-1' },
    })
    expect(reimported.importWarnings.droppedDefaultCount).toBe(1)
  })
})
