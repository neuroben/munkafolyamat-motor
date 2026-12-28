import { retrieveSchema, type RJSFSchema } from '@rjsf/utils'
import validator from '@rjsf/validator-ajv8'
import { describe, expect, it } from 'vitest'
import { buildConditionalGroup } from './conditionalGroup'
import { findFieldWithInvalidOptions, repairOptionLists } from './optionLists'

const group = buildConditionalGroup({
  switchKey: 'enabled', switchTitle: 'Kérek', fields: { eszkoz: { type: 'string', title: 'Eszköz' } }, requiredKeys: [],
})
const createSchema = (options: string[]) => ({
  type: 'object',
  properties: { group, celpontok: { type: 'array', title: 'Célpontok', items: { type: 'string', enum: options } } },
})

describe('option lists', () => {
  it('finds missing, blank and repeated options by the title of the field', () => {
    expect(findFieldWithInvalidOptions(createSchema(['Athén', 'Bukarest']))).toBeNull()
    for (const options of [[], ['Athén', ' '], ['Athén', 'Athén']]) {
      expect(findFieldWithInvalidOptions(createSchema(options))).toBe('Célpontok')
    }
  })

  it('keeps conditional groups working while an option list is unfinished', () => {
    for (const options of [[], ['Athén', 'Athén'], ['Athén']]) {
      const rootSchema = repairOptionLists(createSchema(options)) as RJSFSchema
      const active = retrieveSchema(validator, group as RJSFSchema, rootSchema, { enabled: true })
      expect(Object.keys(active.properties ?? {})).toEqual(['enabled', 'eszkoz'])
    }
  })
})
