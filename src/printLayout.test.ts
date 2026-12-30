import { expect, it } from 'vitest'
import { paginate } from './printLayout'

it('moves a stranded heading with its first line and drops the inter-page gap', () => {
  const pages = paginate(
    [
      { top: 0, bottom: 65 },
      { top: 72, bottom: 93, heading: 'H' },
      { top: 99, bottom: 117 },
    ],
    100,
    false,
  )
  expect(pages.map((p) => p.map((r) => r.index))).toEqual([[0], [1, 2]])
  expect(pages[1][0]).toMatchObject({ y: 0, moved: true })
  expect(pages[1][1].y).toBe(27)
})
it('keeps a heading with a table header + first row and repeats only the right header', () => {
  const rows = [
    { top: 0, bottom: 55 },
    { top: 60, bottom: 70, heading: 'Table' },
    { top: 75, bottom: 90, table: 1, header: true },
    { top: 90, bottom: 120, table: 1 },
    { top: 120, bottom: 150, table: 1 },
    { top: 150, bottom: 180, table: 1 },
    { top: 180, bottom: 260 },
  ]
  const pages = paginate(rows, 100, false)
  expect(pages.map((p) => p.map((r) => r.index))).toEqual([[0], [1, 2, 3, 4], [2, 5], [6]])
  expect(pages[2][0].repeated).toBe(true)
})
it('uses manual page breaks before second-level headings without adding a leading blank sheet', () => {
  const rows = [
    { top: 4, bottom: 20, section: 2, heading: 'A' },
    { top: 24, bottom: 30 },
    { top: 42, bottom: 60, section: 2, heading: 'B' },
  ]
  expect(paginate(rows, 100, true).length).toBe(2)
  expect(paginate(rows, 100, false).length).toBe(1)
})
it('never crops an oversized table row or puts it over the footer', () => {
  expect(() =>
    paginate(
      [
        { top: 0, bottom: 20, table: 0, header: true },
        { top: 20, bottom: 110, table: 0 },
      ],
      100,
      false,
    ),
  ).toThrow()
})
