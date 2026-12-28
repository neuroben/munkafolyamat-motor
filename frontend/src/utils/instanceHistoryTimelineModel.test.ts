import { describe, expect, it } from 'vitest'
import { buildInstanceHistoryTimelineModel } from './instanceHistoryTimelineModel'

const t = (key: string, params?: Record<string, string | number>): string =>
  key === 'common.yes' ? 'Igen' : key === 'common.no' ? 'Nem' : params?.index ? `${params.index}. elem` : key

describe('buildInstanceHistoryTimelineModel', () => {
  it('builds labelled nested list cards instead of JSON strings', () => {
    const items = buildInstanceHistoryTimelineModel([{
      timestamp: '2026-07-16T19:20:58.448Z',
      user: 'user-1',
      changedFields: {
        kapcsolodo_tetelek: [{
          tetel_nev: 'Teljes neve valakinek',
          aktiv: true,
          tetel_hatarido: '2026-07-18',
        }],
      },
    }], () => 'User', t, 'hu-HU', undefined, {
      type: 'object',
      properties: {
        kapcsolodo_tetelek: {
          type: 'array',
          title: 'Kapcsolódó tételek',
          items: {
            type: 'object',
            properties: {
              tetel_nev: { type: 'string', title: 'Tétel neve' },
              aktiv: { type: 'boolean', title: 'Aktív' },
              tetel_hatarido: { type: 'string', format: 'date', title: 'Határidő' },
            },
          },
        },
      },
    })

    expect(items[0]?.changedFields[0]).toMatchObject({
      label: 'Kapcsolódó tételek',
      value: {
        kind: 'list',
        items: [{
          kind: 'object',
          fields: [
            { label: 'Tétel neve', value: { kind: 'scalar', text: 'Teljes neve valakinek' } },
            { label: 'Aktív', value: { kind: 'scalar', text: 'Igen' } },
            { label: 'Határidő', value: { kind: 'scalar' } },
          ],
        }],
      },
    })
  })

  it('keeps legacy workflow file history readable', () => {
    const items = buildInstanceHistoryTimelineModel([{
      changedFields: {
        melleklet: { workflowFileAction: 'uploaded', filenames: ['a.pdf'] },
      },
    }], () => 'User', t, 'hu-HU')

    expect(items[0]?.changedFields[0]?.value).toEqual({ kind: 'files', added: ['a.pdf'], removed: [] })
  })

  it('shows only the filename for workflow file objects', () => {    const items = buildInstanceHistoryTimelineModel([{
      changedFields: {
        melleklet: [{
          fileId: 'file-1',
          filenameDownload: 'dokumentum.pdf',
          assetUrl: '/api/files/file-1',
          mimeType: 'application/pdf',
          size: 131783,
          uploadedAt: '2026-07-16T19:20:58.448Z',
          uploadedBy: 'user-1',
        }],
      },
    }], () => 'User', t, 'hu-HU')

    expect(items[0]?.changedFields[0]?.value).toEqual({
      kind: 'list',
      items: [{ kind: 'scalar', text: 'dokumentum.pdf' }],
    })
  })

  it('renders a file field once as added/removed diff instead of twice', () => {
    const schema = {
      type: 'object',
      properties: {
        arajanlat: { type: 'array', title: 'Árajánlat' },
        indoklas: { type: 'string', title: 'Indoklás' },
      },
    }
    const items = buildInstanceHistoryTimelineModel([{
      timestamp: '2026-09-05T10:00:00.000Z',
      user: 'user-1',
      changedFields: {
        arajanlat: [{
          fileId: 'file-9',
          filenameDownload: 'ajanlat.pdf',
          assetUrl: '/api/files/file-9',
          mimeType: 'application/pdf',
          size: 1024,
          uploadedAt: '2026-09-05T10:00:00.000Z',
          uploadedBy: 'user-1',
        }],
        indoklas: 'Sürgős',
      },
      fileChanges: [{ fieldPath: 'arajanlat', added: ['ajanlat.pdf'], removed: [] }],
    }], () => 'User', t, 'hu-HU', undefined, schema)

    const fields = items[0]?.changedFields ?? []
    expect(fields).toHaveLength(2)
    expect(fields[0]).toMatchObject({ key: 'indoklas', label: 'Indoklás' })
    expect(fields[1]).toMatchObject({
      key: 'arajanlat',
      label: 'Árajánlat',
      value: { kind: 'files', added: ['ajanlat.pdf'], removed: [] },
    })
  })

  it('keeps the other answers of a group and of a list row beside their changed files', () => {
    const file = { fileId: 'file-9', filenameDownload: 'ajanlat.pdf' }
    const [item] = buildInstanceHistoryTimelineModel([{
      changedFields: {
        eszkoz: { indok: 'Sürgős', csatolmany: [file] },
        sorok: [{ nev: 'Anna', cv: [file] }],
        csak_fajl: { csatolmany: [file] },
      },
      fileChanges: ['eszkoz.csatolmany', 'sorok.0.cv', 'csak_fajl.csatolmany']
        .map((fieldPath) => ({ fieldPath, added: ['ajanlat.pdf'], removed: [] })),
    }], () => 'User', t, 'hu-HU')

    expect(item?.changedFields.map(({ key }) => key)).toEqual(['eszkoz', 'sorok', 'eszkoz.csatolmany', 'sorok.0.cv', 'csak_fajl.csatolmany'])
    expect(item?.changedFields[0]?.value).toMatchObject({ kind: 'object', fields: [{ key: 'indok' }] })
    expect(item?.changedFields[1]?.value).toMatchObject({ kind: 'list', items: [{ kind: 'object', fields: [{ key: 'nev' }] }] })
  })

  it.each([
    ['a saved draft', { fromStateIndex: 0, toStateIndex: 0, changedFields: { cel: 'x' } }, 'transitionSaved', 'neutral'],
    ['a submission', { fromStateIndex: 0, toStateIndex: 1 }, 'transitionSubmitted', 'info'],
    ['a submission that skips an inactive step', { fromStateIndex: 0, toStateIndex: 2 }, 'transitionSubmitted', 'info'],
    ['an approval', { fromStateIndex: 1, toStateIndex: 2, decision: 'approved' }, 'transitionAccepted', 'success'],
    ['one approval of several', { fromStateIndex: 1, toStateIndex: 1, decision: 'approved', changedFields: { cel: 'x' } }, 'transitionAccepted', 'success'],
    ['a return', { fromStateIndex: 2, toStateIndex: 0, decision: 'rejected' }, 'transitionRejected', 'danger'],
    ['the closing', { fromStateIndex: 2, toStateIndex: 3, decision: 'approved', instanceClosed: true }, 'closedState', 'success'],
  ])('names the event and its tone for %s', (_name, entry, label, tone) => {
    const [item] = buildInstanceHistoryTimelineModel([entry], () => 'User', t, 'hu-HU')

    expect(item?.event).toEqual({ label: `instanceHistory.${label}`, tone })
    expect(item?.hasStatusChange).toBe(entry.fromStateIndex !== entry.toStateIndex)
  })

  it('marks a skipped step separately from the decision', () => {
    const [item] = buildInstanceHistoryTimelineModel([
      { fromStateIndex: 1, toStateIndex: 3, decision: 'approved', statusJump: true },
    ], () => 'User', t, 'hu-HU')

    expect(item?.event?.tone).toBe('success')
    expect(item?.jumpEvent).toEqual({ label: 'instanceHistory.transitionJumped', tone: 'warning' })
  })
})
