import { describe, expect, it } from 'vitest'
import { parseLimitOffset, parsePage, parsePerPage, toPagination } from '../shared/pagination.js'
import { mapWithConcurrencyLimit } from '../shared/concurrency.js'

describe('pagination helpers', () => {
  it('caps perPage at the maximum instead of full-scan', () => {
    expect(parsePerPage('all', 20, 200)).toBe(200)
    expect(parsePerPage('10000', 20, 200)).toBe(200)
    expect(parsePerPage('', 20, 200)).toBe(20)
    expect(parsePerPage('25', 20, 200)).toBe(25)
  })

  it('normalizes page to minimum 1', () => {
    expect(parsePage('0', 1)).toBe(1)
    expect(parsePage('-3', 1)).toBe(1)
    expect(parsePage('2', 1)).toBe(2)
  })

  it('builds offset from page/perPage', () => {
    expect(toPagination('3', '20', 20, 200)).toEqual({ page: 3, perPage: 20, offset: 40 })
  })

  it('parses limit/offset with caps', () => {
    expect(parseLimitOffset('500', '-5', 50, 200)).toEqual({ limit: 200, offset: 0 })
    expect(parseLimitOffset('', '', 50, 200)).toEqual({ limit: 50, offset: 0 })
  })
})

describe('mapWithConcurrencyLimit', () => {
  it('processes all items with bounded concurrency', async () => {
    let running = 0
    let maxRunning = 0

    const results = await mapWithConcurrencyLimit([1, 2, 3, 4, 5], 2, async (item) => {
      running += 1
      maxRunning = Math.max(maxRunning, running)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running -= 1
      return item * 2
    })

    expect(results).toEqual([2, 4, 6, 8, 10])
    expect(maxRunning).toBeLessThanOrEqual(2)
  })
})
