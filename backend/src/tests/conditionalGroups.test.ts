import { describe, expect, it } from 'vitest'
import { dropInactiveGroupValues, readConditionalGroup } from '../modules/workflow/conditionalGroups.js'
import { findChangedFieldKey } from '../modules/workflow/templateFieldKeys.js'
import {
  assertApprovableWorkflowFormData,
  assertNoDisallowedFieldChanges,
  findMissingRequiredFieldKeys,
  findMistypedWorkflowFieldKeys,
  getTopLevelSchemaFieldKeys,
} from '../modules/workflow/workflowAccess.js'
import { getWorkflowFilesFieldConfig, listWorkflowFileFieldPaths } from '../modules/workflow/workflowFileFields.js'
import type { TemplateDraftPayload } from '../modules/workflow/types.js'

const buildGroup = (fields: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  title: 'Eszközigény',
  properties: { enabled: { type: 'boolean', title: 'Kérek eszközt' } },
  dependencies: {
    enabled: {
      oneOf: [
        { properties: { enabled: { enum: [true] }, ...fields }, required },
        { properties: { enabled: { enum: [false] } } },
      ],
    },
  },
})

const fields = {
  laptop: { type: 'boolean', title: 'Laptop' },
  indok: { type: 'string', title: 'Indoklás' },
  csatolmany: { type: 'array', title: 'Csatolmány', items: { type: 'object' } },
}
const buildPayload = (group: unknown) => ({
  roles: [],
  states: [],
  schema_json: { type: 'object', properties: { cel: { type: 'string', title: 'Cél' }, eszkoz: group } },
  ui_schema_json: { eszkoz: { csatolmany: { 'ui:field': 'workflow-files', 'ui:options': { allowedMimeTypes: ['application/pdf'] } } } },
}) as unknown as TemplateDraftPayload
const payload = buildPayload(buildGroup(fields, ['indok']))

describe('conditional groups', () => {
  it('are recognised by their shape, and count as one field', () => {
    expect(readConditionalGroup(buildGroup(fields, ['indok']))).toEqual({ switchKey: 'enabled', fields, requiredKeys: ['indok'] })
    expect(readConditionalGroup({ type: 'object', properties: { enabled: { type: 'boolean' } } })).toBeNull()
    expect(readConditionalGroup({ type: 'string' })).toBeNull()
    expect(getTopLevelSchemaFieldKeys(payload)).toEqual(['cel', 'eszkoz'])
  })

  it('require their fields only while they are switched on', () => {
    expect(findMissingRequiredFieldKeys(payload, {})).toEqual([])
    expect(findMissingRequiredFieldKeys(payload, { eszkoz: { enabled: false } })).toEqual([])
    expect(findMissingRequiredFieldKeys(payload, { eszkoz: { enabled: true, indok: ' ' } })).toEqual(['eszkoz.indok'])
    expect(findMistypedWorkflowFieldKeys(payload, { eszkoz: { enabled: true, laptop: 'igen' } })).toEqual(['eszkoz.laptop'])
  })

  it('are not checked for a role that cannot write them', () => {
    const formData = { eszkoz: { enabled: true } }
    expect(() => assertApprovableWorkflowFormData(payload, formData, ['cel'])).not.toThrow()
    expect(() => assertApprovableWorkflowFormData(payload, formData, ['cel', 'eszkoz'])).toThrow(/eszkoz\.indok/)
  })

  it('follow the permission of the group', () => {
    const next = { eszkoz: { enabled: true, laptop: true } }
    expect(() => assertNoDisallowedFieldChanges({}, next, ['eszkoz'])).not.toThrow()
    expect(() => assertNoDisallowedFieldChanges({}, next, ['cel'])).toThrow(/non-writable/)
  })

  it('lose their answers when they are switched off', () => {
    const answers = { cel: 'x', eszkoz: { enabled: false, laptop: true, indok: 'kell' } }
    expect(dropInactiveGroupValues(payload, answers, ['cel', 'eszkoz'])).toEqual({ cel: 'x', eszkoz: { enabled: false } })
    expect(dropInactiveGroupValues(payload, answers, ['cel'])).toEqual(answers)
    const active = { eszkoz: { enabled: true, laptop: true } }
    expect(dropInactiveGroupValues(payload, active, ['eszkoz'])).toEqual(active)
  })

  it('can hold file fields', () => {
    expect(getWorkflowFilesFieldConfig(payload, 'eszkoz.csatolmany')).toMatchObject({ allowedMimeTypes: ['application/pdf'], title: 'Csatolmány' })
    expect(listWorkflowFileFieldPaths(payload, { eszkoz: { enabled: true, csatolmany: [{ fileId: 'f1' }] } })).toEqual(['eszkoz.csatolmany'])
  })

  it('keep the saved keys of their fields', () => {
    const renamedKey = buildPayload(buildGroup({ notebook: fields.laptop }))
    expect(findChangedFieldKey(buildPayload(buildGroup({ laptop: fields.laptop })).schema_json, renamedKey.schema_json))
      .toEqual({ title: 'Laptop', previousKey: 'laptop', nextKey: 'notebook' })
  })
})
