import { describe, expect, it } from 'vitest'
import { buildConditionalGroup, getFieldLabelByPath, readActiveFields, readConditionalGroup } from './conditionalGroup'
import { buildPrintableFieldSummary, buildPrintableRenderSections, buildPrintableSections } from './formPrintUtils'
import { buildInstanceHistoryTimelineModel } from './instanceHistoryTimelineModel'
import { collectFieldTitles } from './savedFieldTitles'

const fields = { laptop: { type: 'boolean', title: 'Laptop' }, indok: { type: 'string', title: 'Indoklás' } }
const group = { switchKey: 'enabled', switchTitle: 'Kérek eszközt', fields, requiredKeys: ['indok'] }
const schema = { type: 'object' as const, properties: { eszkoz: { ...buildConditionalGroup(group), title: 'Eszközigény' } } }

const printedPaths = (eszkoz: Record<string, unknown>): string[] =>
  buildPrintableSections({
    schema: schema as never,
    uiSchema: { eszkoz: { 'ui:order': ['enabled', 'indok', 'laptop'] } },
    formData: { eszkoz },
    generalSectionTitle: 'Általános',
  }).flatMap((section) => section.fields.map((field) => field.path))

describe('conditional group', () => {
  it('reads back what it builds, and leaves other objects alone', () => {
    expect(readConditionalGroup(schema.properties.eszkoz)).toEqual(group)
    expect(readConditionalGroup({ type: 'object', properties: { laptop: { type: 'boolean' } } })).toBeNull()
    expect(readConditionalGroup({ type: 'object', properties: fields })).toBeNull()
  })

  it('has only its checkbox while it is off', () => {
    expect(Object.keys(readActiveFields(schema.properties.eszkoz, { enabled: true }))).toEqual(['enabled', 'laptop', 'indok'])
    expect(Object.keys(readActiveFields(schema.properties.eszkoz, undefined))).toEqual(['enabled'])
  })

  it('is printed with the fields that the form shows', () => {
    expect(printedPaths({ enabled: true, laptop: true })).toEqual(['eszkoz.enabled', 'eszkoz.indok', 'eszkoz.laptop'])
    expect(printedPaths({ enabled: false })).toEqual(['eszkoz.enabled'])
  })

  it('is printed where the form has it, between the fields around it', () => {
    const text = (title: string) => ({ type: 'string', title })
    const around = { type: 'object', properties: { cel: text('Cél'), eszkoz: schema.properties.eszkoz, datum: text('Dátum') } }
    const formData = { cel: 'Győr', eszkoz: { enabled: true, indok: 'Kell' }, datum: '2027-01-10' }
    const sections = buildPrintableSections({ schema: around as never, uiSchema: {}, formData, generalSectionTitle: 'Általános' })
    const paths = sections.flatMap((section) => section.fields.map((field) => field.path))
    const labels = { yesLabel: 'Igen', noLabel: 'Nem', emptyPlaceholder: '-' }
    const printed = (selected: string[]) => buildPrintableRenderSections(sections, selected, false, labels)
      .map((section) => [section.isGeneral ? '' : section.title, ...section.fields.map((field) => field.descriptor.label)])

    expect(printed(paths)).toEqual([['', 'Cél'], ['Eszközigény', 'Kérek eszközt', 'Indoklás'], ['', 'Dátum']])
    expect(new Set(sections.map((section) => section.id)).size).toBe(3)
    expect(buildPrintableFieldSummary(sections, paths, false).selectedSectionCount).toBe(1)
    // Without the group the fields around it form one block again.
    expect(printed(['cel', 'datum'])).toEqual([['', 'Cél', 'Dátum']])
  })

  it('prints and lists every ticked answer of a checkbox group', () => {
    const cel = { type: 'array', title: 'Célpontok', items: { type: 'string', enum: ['Athén', 'Budapest', 'Bukarest'] }, uniqueItems: true }
    const trip = { type: 'object', properties: { ut: { ...buildConditionalGroup({ ...group, fields: { cel }, requiredKeys: [] }), title: 'Utazás' } } }
    const formData = { ut: { enabled: true, cel: ['Athén', 'Bukarest'] } }
    const sections = buildPrintableSections({
      schema: trip as never, uiSchema: { ut: { cel: { 'ui:widget': 'checkboxes' } } }, formData, generalSectionTitle: 'Általános',
    })
    const paths = sections.flatMap((section) => section.fields.map((field) => field.path))
    const labels = { yesLabel: 'Igen', noLabel: 'Nem', emptyPlaceholder: '-' }
    expect(paths).toEqual(['ut.enabled', 'ut.cel'])
    expect(JSON.stringify(buildPrintableRenderSections(sections, paths, true, labels as never))).toContain('"primitiveRows":["Athén","Bukarest"]')

    const history = JSON.stringify(buildInstanceHistoryTimelineModel(
      [{ timestamp: '2026-12-25T10:00:00Z', user: 'u1', changedFields: formData }] as never,
      () => 'Anna', (key: string) => key, 'hu', () => 'Beadás', trip as never,
    ))
    expect(history).toContain('"label":"Célpontok"')
    expect(history).toMatch(/Athén.*Bukarest/)
  })

  it('names its fields in the history and in the error messages', () => {
    const [item] = buildInstanceHistoryTimelineModel(
      [{ timestamp: '2026-12-25T10:00:00Z', user: 'u1', changedFields: { eszkoz: { enabled: true, laptop: true } } }] as never,
      () => 'Anna', (key: string) => key, 'hu', () => 'Beadás', schema as never,
    )
    expect(JSON.stringify(item)).toContain('"label":"Laptop"')
    expect(getFieldLabelByPath(schema, 'eszkoz.indok')).toBe('Eszközigény / Indoklás')
    expect(getFieldLabelByPath(schema, 'ismeretlen')).toBe('ismeretlen')
    expect(collectFieldTitles(schema)).toEqual({ eszkoz: 'Eszközigény', enabled: 'Kérek eszközt', laptop: 'Laptop', indok: 'Indoklás' })
  })
})
