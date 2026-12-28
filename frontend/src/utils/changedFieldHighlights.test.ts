import { describe, expect, it } from 'vitest'
import { applyChangedHighlights, CHANGED_FIELD_CLASS } from './changedFieldHighlights'

const changedFields = [
  { key: 'megjegyzes', label: 'Megjegyzés', previous: 'régi', current: 'új' },
]

describe('applyChangedHighlights', () => {
  it('adds the highlight class and note to changed fields only', () => {
    const result = applyChangedHighlights(
      { megjegyzes: {}, masik: { 'ui:classNames': 'keep-me' } },
      changedFields,
      'Megváltozott',
    )

    expect(result.megjegyzes).toMatchObject({
      'ui:classNames': [CHANGED_FIELD_CLASS],
      'ui:help': 'Megváltozott',
    })
    expect(result.masik).toEqual({ 'ui:classNames': 'keep-me' })
  })

  it('merges with existing classes and keeps existing help text', () => {
    const result = applyChangedHighlights(
      { megjegyzes: { 'ui:classNames': ['keep-me', CHANGED_FIELD_CLASS], 'ui:help': 'Eredeti súgó' } },
      changedFields,
      'Megváltozott',
    )

    expect(result.megjegyzes).toMatchObject({
      'ui:classNames': ['keep-me', CHANGED_FIELD_CLASS],
      'ui:help': 'Eredeti súgó',
    })
  })

  it('ignores unknown field keys', () => {
    const uiSchema = { megjegyzes: {} }
    const result = applyChangedHighlights(
      uiSchema,
      [{ key: 'nemletezo', label: 'x', previous: null, current: null }],
      'Megváltozott',
    )

    expect(result).toEqual(uiSchema)
  })
})
