import { expect, it } from 'vitest'
import type { PdfRun } from './pdfEngine'
import { fitSize, groupLines } from './pdfText'

function glyph(id: number, text: string, x: number, style: Partial<PdfRun> = {}): PdfRun {
  return {
    id,
    text,
    x,
    y: 100,
    left: x,
    right: x + 12,
    bottom: 98,
    top: 110,
    size: 12,
    color: [0, 0, 0],
    bold: false,
    ...style,
  }
}

it('joins Chinese glyphs in reading order and normalizes compatibility radicals', () => {
  const lines = groupLines([glyph(7, '册', 36), glyph(4, '⼿', 24, { y: 99.5 })], 120)
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatchObject({ original: '手册', ids: [4, 7], x: 24, width: 24 })
})

it('keeps columns and adjacent spans of different weight, color or size separate', () => {
  const lines = groupLines(
    [
      glyph(1, '甲', 12),
      glyph(2, '乙', 72),
      glyph(3, '丙', 84, { bold: true }),
      glyph(4, '丁', 96, { bold: true, color: [32, 0, 0] }),
      glyph(5, '戊', 108, { bold: true, color: [32, 0, 0], size: 15 }),
    ],
    144,
  )
  expect(lines.map((line) => line.original)).toEqual(['甲', '乙', '丙', '丁', '戊'])
  expect(lines[0].x + lines[0].limit).toBeLessThan(lines[1].x)
})

it('shrinks text to the available width without enlarging shorter replacements', () => {
  const [line] = groupLines([glyph(1, '山', 20)], 80)
  expect(line.limit).toBe(60)
  expect(fitSize(line, 30)).toBe(12)
  expect(fitSize(line, 60)).toBe(12)
  expect(fitSize(line, 120)).toBe(6)
})
