import { slugifyValue } from '../../shared/url.js'

const MAX_NAME_LENGTH = 40
const NUMBER_LENGTH = 4
/** A year in the title would make the ids of two templates look alike. */
const YEAR_PATTERN = /^(19|20)\d{2}$/

const readBudapestYear = (date: Date): string =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Budapest', year: 'numeric' }).format(date)

/**
 * The part of the id shared by the requests of one form in one year:
 * "Továbbképzési kérelem" gives `tovabbkepzesi-kerelem-2026-`.
 */
export const buildInstanceIdPrefix = (templateTitle: string, date = new Date()): string => {
  const words = slugifyValue(templateTitle, '').split('-').filter((word) => word && !YEAR_PATTERN.test(word))
  let name = ''
  for (const word of words) {
    const longer = name ? `${name}-${word}` : word
    if (longer.length > MAX_NAME_LENGTH) break
    name = longer
  }

  return `${name || words[0]?.slice(0, MAX_NAME_LENGTH) || 'kerelem'}-${readBudapestYear(date)}-`
}

/** Setting that keeps the last number given out, for example `instance_number.szabadsag-2026`. */
export const buildInstanceNumberKey = (prefix: string): string => `instance_number.${prefix.replace(/-$/, '')}`

export const formatInstanceId = (prefix: string, number: number): string =>
  `${prefix}${String(number).padStart(NUMBER_LENGTH, '0')}`

/** Highest number among the ids of the prefix. Ids of the earlier, random form are skipped. */
export const readLastInstanceNumber = (prefix: string, ids: unknown[]): number =>
  ids.reduce<number>((last, id) => {
    const number = typeof id === 'string' && id.startsWith(prefix) ? id.slice(prefix.length) : ''
    return /^\d{4,8}$/.test(number) ? Math.max(last, Number(number)) : last
  }, 0)
