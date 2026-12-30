import { expect, it } from 'vitest'
import { collectComments, parseChecklist, report, sourceNote, type ReviewRule } from './pdfReviewRules'
import { evaluateRules } from './pdfSearch'

it('parses one requested change per row and identifies invalid lines', () => {
  expect(parseChecklist('8 点 → 9 点\r\n\r\nOld name\tNew name\nMon -> Tue')).toEqual([
    { old: '8 点', next: '9 点' },
    { old: 'Old name', next: 'New name' },
    { old: 'Mon', next: 'Tue' },
  ])
  for (const input of ['x -> y -> z', 'a\tb\tc', 'a → ', '-> b', 'a']) {
    expect(() => parseChecklist('x -> y\n' + input)).toThrow('2')
  }
})

it('counts unsupported requests and replies separately, excluding links and popup metadata', () => {
  const rules: ReviewRule[] = [],
    skipped: number[] = []
  const text = { subtype: 'Text', contentsObj: { str: '100 -> 120' } }
  collectComments(
    [
      text,
      { ...text, inReplyTo: '91R' },
      { subtype: 'Highlight' },
      { subtype: 'Popup' },
      { subtype: 'Link' },
    ],
    3,
    [],
    rules,
    skipped,
  )
  expect(rules).toEqual([{ old: '100', next: '120', page: 3 }])
  expect(skipped).toEqual([3, 3])
  expect(sourceNote(false, skipped)).toContain('2 unsupported')
  expect(sourceNote(true, skipped)).toContain('not checked')
})

it('infers only full-line replacements on unambiguous horizontal strikeouts', () => {
  const line = { text: 'Shipping', x: 10, y: 20, size: 13, width: 60, angle: 0 }
  const mark = {
    subtype: 'StrikeOut',
    contentsObj: { str: 'Returns' },
    quadPoints: new Float32Array([10, 34, 70, 34, 10, 18, 70, 18]),
  }
  const rules: ReviewRule[] = [],
    skipped: number[] = []
  for (const [n, spans] of [
    [line],
    [line, line],
    [{ ...line, width: 90 }],
    [{ ...line, angle: 1 }],
  ].entries()) {
    collectComments([mark], n + 1, spans, rules, skipped)
  }
  expect(rules).toEqual([{ page: 1, old: 'Shipping', next: 'Returns', inferred: true }])
  expect(skipped).toEqual([2, 3, 4])
})

it('keeps human decisions separate from automatic evidence and escapes Markdown in reports', () => {
  const rule = { old: 'A', next: 'B' }
  const [result] = evaluateRules([['Label A']], [['Label B']], [rule])
  const text = report('[[bad]]\n# heading', 'after.pdf', 'comments', [{ ...result, ...rule }], [2])
  expect(text).toContain('Request fix')
  expect(text).toContain('Text matches')
  expect(text).toContain('p. 1 · Label B')
  expect(text).not.toContain('[[bad]]')
  expect(text).not.toContain('\n# heading')
})
