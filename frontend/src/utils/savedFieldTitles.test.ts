import { describe, expect, it } from 'vitest'
import { getKeyForTitle } from '../vendor/react-json-schema-form-builder/src/formBuilder/fieldKey'
import { collectFieldTitles } from './savedFieldTitles'

describe('saved field keys', () => {
  it('collects the fields of lists and conditional parts too', () => {
    expect(collectFieldTitles({
      properties: {
        utazas: { type: 'string', title: ' Utazás ' },
        tetelek: { type: 'array', title: 'Tételek', items: { type: 'object', properties: { osszeg_ft: { title: 'Összeg' } } } },
      },
      dependencies: { utazas: { oneOf: [{ properties: { utazas: { enum: ['autó'] }, rendszam: { title: 'Rendszám' } } }] } },
    })).toEqual({ utazas: 'Utazás', tetelek: 'Tételek', osszeg_ft: 'Összeg', rendszam: 'Rendszám' })
  })

  it('keeps saved keys, and makes unique ones for new fields', () => {
    const saved = { savedFields: { zaro_nap: 'Befejezés', cel: 'Cél' } }
    expect(getKeyForTitle('Utolsó nap', 'zaro_nap', ['zaro_nap', 'cel'], saved)).toBe('zaro_nap')
    expect(getKeyForTitle('Cel', 'uj-mezo-3', ['uj-mezo-3', 'cel'], saved)).toBe('cel-2')
    // The field was deleted and added again under the same name.
    expect(getKeyForTitle('Befejezés', 'uj-mezo-3', ['uj-mezo-3', 'cel'], saved)).toBe('zaro_nap')
  })

  it('never gives the key of the group checkbox to a field of the group', () => {
    const mods = { savedFields: { enabled: 'Kérek eszközt' }, reservedFieldNames: ['enabled'] }
    expect(getKeyForTitle('Enabled', 'uj-mezo-1', ['uj-mezo-1'], mods)).toBe('enabled-2')
    expect(getKeyForTitle('Kérek eszközt', 'uj-mezo-1', ['uj-mezo-1'], mods)).toBe('kerek-eszkozt')
  })
})
