import { describe, expect, it } from 'vitest'
import { carryOverUnsavedEdits } from './unsavedEdits'

const all = () => true
const file = (fileId: string, extra: Record<string, unknown> = {}) => ({ fileId, filenameDownload: `${fileId}.pdf`, ...extra })

describe('carryOverUnsavedEdits', () => {
  it('keeps the edits and takes every untouched field from the fresh form', () => {
    expect(carryOverUnsavedEdits(
      { amount: '100', note: 'old' },
      { amount: '100', note: 'typed' },
      { amount: '80', note: 'old', opinion: 'yes' },
      all,
    )).toEqual({ formData: { amount: '80', note: 'typed', opinion: 'yes' }, overlapping: [], dropped: [] })
  })

  it('keeps a cleared field cleared and an added one added', () => {
    expect(carryOverUnsavedEdits({ a: '1' }, { a: undefined, b: '2' }, { a: '1', c: '3' }, all).formData)
      .toEqual({ b: '2', c: '3' })
  })

  it('reports a field that both sides changed with the stored value', () => {
    expect(carryOverUnsavedEdits({ amount: '100' }, { amount: '90' }, { amount: '80' }, all))
      .toEqual({ formData: { amount: '90' }, overlapping: [{ path: 'amount', value: '80' }], dropped: [] })
  })

  it('does not report the same change made on both sides', () => {
    expect(carryOverUnsavedEdits({ amount: '100' }, { amount: '80' }, { amount: '80' }, all))
      .toEqual({ formData: { amount: '80' }, overlapping: [], dropped: [] })
  })

  it('returns the edits of fields that are not writable any more', () => {
    expect(carryOverUnsavedEdits({ note: 'old' }, { note: 'typed' }, { note: 'new' }, (key) => key !== 'note'))
      .toEqual({ formData: { note: 'new' }, overlapping: [], dropped: [{ path: 'note', value: 'typed' }] })
  })

  it('merges the fields of a conditional group one by one', () => {
    expect(carryOverUnsavedEdits(
      { travel: { on: true, from: 'Győr', to: 'Pécs' } },
      { travel: { to: 'Pécs', on: true, from: 'Sopron' } },
      { travel: { on: true, from: 'Győr', to: 'Buda' } },
      all,
    )).toEqual({ formData: { travel: { on: true, from: 'Sopron', to: 'Buda' } }, overlapping: [], dropped: [] })
  })

  it('ignores empty objects that the form adds by itself', () => {
    expect(carryOverUnsavedEdits({}, { travel: {} }, { a: '1' }, () => false))
      .toEqual({ formData: { a: '1' }, overlapping: [], dropped: [] })
  })

  it('keeps the files of both sides and the removals', () => {
    const result = carryOverUnsavedEdits(
      { files: [file('a'), file('b')] },
      { files: [file('b'), file('mine', { staged: true })] },
      { files: [file('a'), file('b'), file('theirs')] },
      all,
    )
    expect(result.formData.files).toEqual([file('b'), file('theirs'), file('mine', { staged: true })])
    expect(result.overlapping).toEqual([])
  })
})
