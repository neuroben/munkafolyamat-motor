import { describe, expect, it } from 'vitest'
import { readPermissionSchema, reconcilePermissionSchemaForPayload } from './permissionSchemaUtils'
import { countFieldsHiddenFromEveryone } from './templateRulesUtils'
import type { TemplateDraftPayload, TemplatePermissionSchema } from '../types'

const oldPayload: TemplateDraftPayload = {
  roles: [
    { roleName: 'beado', displayName: 'Beadó', cardinality: 'single', required: true },
    { roleName: 'reviewer', displayName: 'Reviewer', cardinality: 'single', required: true },
    { roleName: 'finance', displayName: 'Finance', cardinality: 'single', required: true },
  ],
  schema_json: { type: 'object', properties: { title: { type: 'string' }, amount: { type: 'number' } } } as never,
  ui_schema_json: {},
  states: [
    { index: 0, name: 'Draft', actor: '', ownerRoleName: 'beado' },
    { index: 1, name: 'Review', actor: '', ownerRoleName: 'reviewer' },
    { index: 2, name: 'Finance', actor: '', ownerRoleName: 'finance' },
  ],
}

const storedSchema: TemplatePermissionSchema = {
  template_id: 'template-1',
  field_rules: [
    { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'write' },
    { roleName: 'finance', stateIndex: 2, fieldKey: 'amount', permission: 'write' },
  ],
  role_transition_settings: [
    { roleName: 'reviewer', allowStatusJump: false },
    { roleName: 'finance', allowStatusJump: true },
  ],
}

describe('fields without a permission rule', () => {
  it('are hidden, as on the server', () => {
    const rules = readPermissionSchema({ permission_schema: storedSchema }, oldPayload)!.field_rules
    expect(rules).toHaveLength(18)
    expect(rules.filter((rule) => rule.permission !== 'hidden')).toEqual(storedSchema.field_rules)
  })

  it('are counted when nobody can see them', () => {
    expect(countFieldsHiddenFromEveryone(oldPayload, storedSchema.field_rules)).toBe(0)
    expect(countFieldsHiddenFromEveryone(oldPayload, storedSchema.field_rules.slice(0, 1))).toBe(1)
    expect(countFieldsHiddenFromEveryone(oldPayload, [])).toBe(2)
  })
})

describe('reconcilePermissionSchemaForPayload', () => {
  it('keeps matching rules untouched when nothing changed', () => {
    const result = reconcilePermissionSchemaForPayload(storedSchema, oldPayload, oldPayload)

    expect(result).toEqual({
      schema: storedSchema,
      droppedRuleCount: 0,
      droppedSettingCount: 0,
    })
  })

  it('returns null schema when nothing was stored', () => {
    const result = reconcilePermissionSchemaForPayload(null, oldPayload, oldPayload)

    expect(result).toEqual({ schema: null, droppedRuleCount: 0, droppedSettingCount: 0 })
  })

  it('drops rules of deleted roles and remaps surviving states by name', () => {
    const newPayload: TemplateDraftPayload = {
      ...oldPayload,
      roles: oldPayload.roles.filter((role) => role.roleName !== 'reviewer'),
      // Finance state moved from index 2 to index 1 after the Review state
      // was deleted; matching by name keeps its rules alive.
      states: [
        { index: 0, name: 'Draft', actor: '', ownerRoleName: 'beado' },
        { index: 1, name: 'Finance', actor: '', ownerRoleName: 'finance' },
      ],
    }

    const result = reconcilePermissionSchemaForPayload(storedSchema, oldPayload, newPayload)

    expect(result.droppedRuleCount).toBe(1)
    expect(result.droppedSettingCount).toBe(1)
    expect(result.schema?.field_rules).toEqual([
      { roleName: 'finance', stateIndex: 1, fieldKey: 'amount', permission: 'write' },
    ])
    expect(result.schema?.role_transition_settings).toEqual([
      { roleName: 'finance', allowStatusJump: true },
    ])
  })

  it('drops rules for deleted fields and renamed states', () => {
    const newPayload: TemplateDraftPayload = {
      ...oldPayload,
      schema_json: { type: 'object', properties: { title: { type: 'string' } } } as never,
      states: [
        { index: 0, name: 'Draft', actor: '', ownerRoleName: 'beado' },
        { index: 1, name: 'Peer review', actor: '', ownerRoleName: 'reviewer' },
        { index: 2, name: 'Finance', actor: '', ownerRoleName: 'finance' },
      ],
    }

    const result = reconcilePermissionSchemaForPayload(storedSchema, oldPayload, newPayload)

    // reviewer rule: state renamed -> dropped; finance rule: field gone -> dropped.
    expect(result.droppedRuleCount).toBe(2)
    expect(result.schema?.field_rules).toEqual([])
  })

  it('does not mutate the stored schema object', () => {
    const newPayload: TemplateDraftPayload = {
      ...oldPayload,
      states: [
        { index: 0, name: 'Draft', actor: '', ownerRoleName: 'beado' },
        { index: 1, name: 'Finance', actor: '', ownerRoleName: 'finance' },
      ],
    }

    reconcilePermissionSchemaForPayload(storedSchema, oldPayload, newPayload)

    expect(storedSchema.field_rules).toEqual([
      { roleName: 'reviewer', stateIndex: 1, fieldKey: 'title', permission: 'write' },
      { roleName: 'finance', stateIndex: 2, fieldKey: 'amount', permission: 'write' },
    ])
  })
})
