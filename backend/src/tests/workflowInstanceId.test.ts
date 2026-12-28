import { describe, expect, it } from 'vitest'
import { buildInstanceIdPrefix, formatInstanceId, readLastInstanceNumber } from '../modules/workflow/workflowInstanceId.js'

const date = new Date('2026-12-27T10:00:00Z')

describe('workflow instance id', () => {
  it('writes the title without accents, then the year', () => {
    expect(buildInstanceIdPrefix('Továbbképzési kérelem', date)).toBe('tovabbkepzesi-kerelem-2026-')
    expect(buildInstanceIdPrefix('Űrlap: ŐSZI (fű & tű)', date)).toBe('urlap-oszi-fu-tu-2026-')
    expect(buildInstanceIdPrefix('  ', date)).toBe('kerelem-2026-')
  })

  it('uses the local year around midnight', () => {
    expect(buildInstanceIdPrefix('Szabadság', new Date('2026-12-31T23:30:00Z'))).toBe('szabadsag-2027-')
  })

  it('leaves out a year from the title, so two forms never share a prefix', () => {
    expect(buildInstanceIdPrefix('Szabadság 2026 nyári', date)).toBe('szabadsag-nyari-2026-')
    expect(buildInstanceIdPrefix('2026', date)).toBe('kerelem-2026-')
  })

  it('shortens long titles at a word and fits the 64 characters of the column', () => {
    const prefix = buildInstanceIdPrefix('Külföldi kiküldetés és tanulmányút engedélyezése iránti kérelem', date)
    expect(prefix).toBe('kulfoldi-kikuldetes-es-tanulmanyut-2026-')
    expect(formatInstanceId(buildInstanceIdPrefix('á'.repeat(90), date), 12345678).length).toBeLessThanOrEqual(64)
  })

  it('continues after the highest number and skips ids of another form', () => {
    const prefix = 'szabadsag-2026-'
    expect(readLastInstanceNumber(prefix, [])).toBe(0)
    expect(readLastInstanceNumber(prefix, ['szabadsag-2026-0009', 'szabadsag-2026-0012', 'szabadsag-2026-92beeb369525', 'szabadsag-2026-123456789012', null])).toBe(12)
    expect(formatInstanceId(prefix, 13)).toBe('szabadsag-2026-0013')
    expect(formatInstanceId(prefix, readLastInstanceNumber(prefix, ['szabadsag-2026-9999', 'szabadsag-2026-10000']) + 1)).toBe('szabadsag-2026-10001')
  })
})
