export interface PdfBlock {
  top: number
  bottom: number
  /** A title must not stay alone at the bottom of a page. */
  keepWithNext?: boolean
}

export interface PdfPage {
  top: number
  bottom: number
}

/** Boxes that stay in one piece, and titles that stay with what follows them. */
const WHOLE_BLOCKS = '.app-print-document__record, .app-print-document__primitive-block'
const TITLES = '.app-print-document__section-header, .app-print-document__label'

/**
 * The measured boxes of tightly set lines reach slightly into each other, so
 * no break would fit between them. A line ends where the next one starts.
 */
export const separateLines = <Line extends { top: number; bottom: number }>(lines: Line[]): PdfBlock[] =>
  lines.map(({ top, bottom }, index) => {
    const next = lines[index + 1]
    return { top, bottom: next && next.top > top ? Math.min(bottom, next.top) : bottom }
  })

/** Measures what a page break must not cut: every line of text, list item and title. */
export const measurePdfBlocks = (element: HTMLElement): PdfBlock[] => {
  const origin = element.getBoundingClientRect().top
  const toBlock = ({ top, bottom }: PdfBlock, keepWithNext = false): PdfBlock =>
    ({ top: top - origin, bottom: bottom - origin, keepWithNext })

  const blocks = [
    ...Array.from(element.querySelectorAll(WHOLE_BLOCKS), (node) => toBlock(node.getBoundingClientRect())),
    ...Array.from(element.querySelectorAll(TITLES), (node) => toBlock(node.getBoundingClientRect(), true)),
  ]

  const texts = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const range = element.ownerDocument.createRange()
  while (texts.nextNode()) {
    range.selectNodeContents(texts.currentNode)
    const lines = Array.from(range.getClientRects()).filter((line) => line.width > 0)
    blocks.push(...separateLines(lines).map((line) => toBlock(line)))
  }

  return blocks.filter((block) => block.bottom > block.top)
}

/** Splits the content into pages, moving each break up to the nearest place that cuts no block. */
export const splitIntoPdfPages = (
  blocks: PdfBlock[],
  firstPageHeight: number,
  nextPageHeight: number
): PdfPage[] => {
  // From the bottom up, so a section title also holds the field title below it.
  const kept: PdfBlock[] = []
  for (const block of [...blocks].sort((left, right) => right.top - left.top)) {
    const next = block.keepWithNext
      ? kept.filter((candidate) => candidate.top >= block.bottom - 1).at(-1)
      : undefined
    kept.push(block)
    if (next) kept.push({ top: block.top, bottom: next.bottom })
  }

  const contentEnd = Math.max(0, ...blocks.map((block) => block.bottom))
  const pages: PdfPage[] = []
  let top = 0

  while (pages.length === 0 || top < contentEnd) {
    const height = pages.length === 0 ? firstPageHeight : nextPageHeight
    let bottom = Math.min(top + height, contentEnd)

    if (bottom < contentEnd) {
      // What is taller than a page has to be cut, but still between two of its lines.
      const movable = kept.filter((block) => block.top > top && block.bottom - block.top <= nextPageHeight)
      for (;;) {
        const limit = bottom
        const cut = movable.filter((block) => block.top < limit && block.bottom > limit)
        if (cut.length === 0) break
        bottom = Math.min(...cut.map((block) => block.top))
      }
    }

    pages.push({ top, bottom })
    top = bottom
  }

  return pages
}

/** Row with the least drawing on it, the one closest to `preferred` when several are equal. */
export const findEmptiestRow = (
  { data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>,
  preferred: number
): number => {
  let best = preferred
  let bestInk = Infinity

  for (let row = 0; row < height; row += 1) {
    let ink = 0
    for (let pixel = row * width * 4; pixel < (row + 1) * width * 4; pixel += 4) {
      if (Math.min(data[pixel]!, data[pixel + 1]!, data[pixel + 2]!) < 250) ink += 1
    }
    if (ink < bestInk || (ink === bestInk && Math.abs(row - preferred) < Math.abs(best - preferred))) {
      best = row
      bestInk = ink
    }
  }

  return best
}

/**
 * The canvas draws the letters a few pixels off their measured place, so the
 * final cut is placed by what is really drawn around the planned break.
 */
export const alignCutToDrawing = (canvas: HTMLCanvasElement, cut: number, reach: number): number => {
  const top = Math.max(0, cut - reach)
  const height = Math.min(canvas.height, cut + reach) - top
  const context = canvas.getContext('2d')
  if (!context || height <= 0) return cut
  return top + findEmptiestRow(context.getImageData(0, top, canvas.width, height), cut - top)
}
