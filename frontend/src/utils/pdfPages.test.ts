import { describe, expect, it } from 'vitest'
import { findEmptiestRow, separateLines, splitIntoPdfPages } from './pdfPages'

const lines = (count: number, from = 0) =>
  Array.from({ length: count }, (_, index) => ({ top: from + index * 10 + 1, bottom: from + index * 10 + 9 }))

describe('splitIntoPdfPages', () => {
  it('keeps short content on one page', () => {
    expect(splitIntoPdfPages(lines(3), 100, 90)).toEqual([{ top: 0, bottom: 29 }])
    expect(splitIntoPdfPages([], 100, 90)).toEqual([{ top: 0, bottom: 0 }])
  })

  it('moves the break above the line it would cut and loses nothing', () => {
    const blocks = lines(30)
    const pages = splitIntoPdfPages(blocks, 105, 95)

    expect(pages[0]).toEqual({ top: 0, bottom: 101 })
    pages.slice(1).forEach((page, index) => expect(page.top).toBe(pages[index]!.bottom))
    expect(pages.at(-1)!.bottom).toBe(299)
    blocks.forEach((line) =>
      expect(pages.filter((page) => line.top >= page.top && line.bottom <= page.bottom)).toHaveLength(1))
  })

  it('fills the page with lines whose boxes reach into each other', () => {
    const tight = Array.from({ length: 40 }, (_, index) => ({ top: index * 10, bottom: index * 10 + 10.4 }))
    const pages = splitIntoPdfPages(separateLines(tight), 105, 95)
    expect(pages.map((page) => page.bottom)).toEqual([100, 190, 280, 370, 400.4])
  })

  it('moves a list item as a whole and keeps the titles with their first value', () => {
    const item = { top: 80, bottom: 120 }
    expect(splitIntoPdfPages([...lines(12), item], 100, 90)[0]!.bottom).toBeLessThanOrEqual(80)

    const section = { top: 71, bottom: 79, keepWithNext: true }
    const label = { top: 81, bottom: 89, keepWithNext: true }
    expect(splitIntoPdfPages([...lines(20), section, label], 95, 90)[0]!.bottom).toBe(71)
  })

  it('cuts what is taller than a page between two of its lines', () => {
    const pages = splitIntoPdfPages([{ top: 0.5, bottom: 250 }, ...lines(25)], 105, 95)
    expect(pages.map((page) => page.bottom)).toEqual([101, 191, 250])
  })
})

describe('findEmptiestRow', () => {
  const draw = (inkPerRow: number[]) => ({
    width: 4,
    height: inkPerRow.length,
    data: new Uint8ClampedArray(inkPerRow.flatMap((ink) =>
      [0, 1, 2, 3].flatMap((column) => (column < ink ? [0, 0, 0, 255] : [255, 255, 255, 255])))),
  })

  it('moves the cut to the nearest empty row, or to the one with the least drawing', () => {
    expect(findEmptiestRow(draw([0, 3, 2, 1, 0, 0, 4]), 2)).toBe(0)
    expect(findEmptiestRow(draw([0, 3, 2, 1, 0, 0, 4]), 3)).toBe(4)
    expect(findEmptiestRow(draw([4, 3, 1, 2, 4]), 0)).toBe(2)
  })
})
