import { describe, expect, it } from 'vitest'
import { findChangedFieldKey } from '../modules/workflow/templateFieldKeys.js'

const schema = (properties: Record<string, unknown>) => ({ type: 'object', properties })

describe('findChangedFieldKey', () => {
  const saved = schema({ zaro_nap: { type: 'string', format: 'date', title: 'Befejezés' }, cel: { type: 'string', title: 'Cél' } })

  it('reports a saved field that got a new key', () => {
    expect(findChangedFieldKey(saved, schema({
      befejezes: { type: 'string', format: 'date', title: 'Befejezés' },
      cel: { type: 'string', title: 'Cél' },
    }))).toEqual({ title: 'Befejezés', previousKey: 'zaro_nap', nextKey: 'befejezes' })
  })

  it('allows renaming, deleting, adding and reordering fields', () => {
    expect(findChangedFieldKey(saved, schema({
      megjegyzes: { type: 'string', title: 'Megjegyzés' },
      zaro_nap: { type: 'string', format: 'date', title: 'Utolsó nap' },
    }))).toBeNull()
  })

  it('checks the fields of list items too', () => {
    const list = (key: string) => schema({
      tetelek: { type: 'array', title: 'Tételek', items: schema({ [key]: { type: 'number', title: 'Összeg' } }) },
    })
    expect(findChangedFieldKey(list('osszeg_ft'), list('osszeg'))).toMatchObject({ previousKey: 'osszeg_ft', nextKey: 'osszeg' })
    expect(findChangedFieldKey(list('osszeg'), list('osszeg'))).toBeNull()
  })

  it('ignores a missing previous schema', () => {
    expect(findChangedFieldKey(undefined, saved)).toBeNull()
  })
})
