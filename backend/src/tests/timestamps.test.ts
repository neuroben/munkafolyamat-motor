import { describe, expect, it } from 'vitest'
import { markAsUtc } from '../shared/timestamps.js'

describe('markAsUtc', () => {
  it('marks a timestamp without an offset as UTC', () => {
    expect(markAsUtc('2026-12-25T17:30:16')).toBe('2026-12-25T17:30:16Z')
    expect(markAsUtc('2026-12-25T17:30:16.057')).toBe('2026-12-25T17:30:16.057Z')
  })

  it.each(['2026-12-25T17:30:16Z', '2026-12-25T18:30:16+01:00', '2026-12-25', ''])('keeps %j as it is', (value) => {
    expect(markAsUtc(value)).toBe(value)
  })
})
