import { t } from './i18n'

// Layout is measured in one continuous column. A printable band holds everything
// sharing a baseline, or the entire height of a heading or a table row.
export type Band = {
  top: number
  bottom: number
  section?: number
  heading?: string
  header?: boolean
  table?: number
}

export type Placement = {
  index: number
  y: number
  repeated?: boolean
  moved?: boolean
}

export function paginate(bands: Band[], height: number, breakSections: boolean) {
  const pages: Placement[][] = [[]]
  let page = pages[0],
    cursor = 0,
    header = -1
  const room = (i: number) => bands[i].bottom - bands[i].top

  // Reserve a heading's first line of content, or a table header and first
  // row together. Include adjacent subheadings, but never allocate blank pages.
  const reserve: number[] = []
  for (let i = bands.length - 1; i >= 0; i--) {
    const row = bands[i],
      next = bands[i + 1]
    reserve[i] = room(i)
    if (next && (row.heading || (row.header && row.table === next.table))) {
      const wanted = next.top - row.top + reserve[i + 1]
      if (wanted <= height) reserve[i] = wanted
      // Avoid a final page containing only a couple of lines of a short section.
      const tail = bands.at(-1)!.bottom - row.top
      if (row.heading && tail < height / 4) reserve[i] = tail
    }
  }
  for (const [index, row] of bands.entries()) {
    if (row.header) header = index
    if (row.table === undefined || bands[header]?.table !== row.table) header = -1
    let y = index === 0 ? 0 : cursor + row.top - bands[index - 1].bottom
    let moved = false
    if (page.length && (y + reserve[index] > height || (row.section === 2 && breakSections))) {
      moved = !!row.heading && y + room(index) <= height
      page = []
      pages.push(page)
      y = 0
      if (header >= 0 && header !== index) {
        page.push({ index: header, y: 0, repeated: true })
        y = room(header)
      }
    }
    cursor = y + room(index)
    if (cursor > height + 0.01)
      throw new Error(
        t(
          'A heading or table row is too tall for one page. Split it or reduce the font size.',
          '有标题或表格行高于一页，请拆分内容或调小字号。',
        ),
      )
    page.push({ index, y, moved })
  }
  return pages
}
