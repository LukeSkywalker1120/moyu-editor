import { describe, expect, it } from 'vitest'
import { evaluateRules, locateQuote, makeQuote, type Rule } from './pdfSearch'

describe('checking requested PDF changes', () => {
  const check = (before: string[][], after: string[][], old: string, next: string, page?: number) =>
    evaluateRules(before, after, [{ old, next, page }])[0]

  it('reports original coordinates, including whitespace-only rows, after a page move', () => {
    const result = check(
      [['第1章', ' ', '型号为甲型。']],
      [['目录'], ['第1章', '型号为乙型。']],
      '甲型',
      '乙型',
      1,
    )
    expect(result.status).toBe('match')
    expect(result.before).toEqual([{ page: 1, line: 3, text: '型号为甲型。' }])
    expect(result.after).toEqual([{ page: 2, line: 2, text: '型号为乙型。' }])
  })

  it('checks a mixture of omissions, moves, duplicate phrases, and rewrites in one pass', () => {
    const before = [
      ['Shipping / 48 hours', 'Returns / 30 days'],
      ['Pack weight / 640 g', 'Color / Pine green', 'Capacity / 18 liters'],
      ['Color / Pine green'],
    ]
    const after = [
      ['Shipping / 48 hours', 'Returns / Six weeks'],
      ['Color / Pine green'],
      ['Pack weight / 590 g', 'Color / Pine green', 'Capacity / 22 liters'],
    ]
    const rules: Rule[] = [
      { old: '48 hours', next: '72 hours', page: 1 },
      { old: '640 g', next: '590 g', page: 2 },
      { old: 'Pine green', next: 'Moss green', page: 2 },
      { old: '18 liters', next: '22 liters', page: 2 },
      { old: '30 days', next: '45 days', page: 1 },
    ]
    const results = evaluateRules(before, after, rules)
    expect(results.map((r) => r.status)).toEqual(['missed', 'match', 'review', 'match', 'review'])
    expect(results[2].after.map((r) => r.page)).toEqual([2, 3])
    expect(results[4].after).toEqual([])
  })

  it('uses literal text and normalizes whitespace when comparing context', () => {
    expect(
      check([[' Product:   Green tea']], [['Product: Blue  tea']], 'Green  tea', 'Blue tea').status,
    ).toBe('match')
    expect(check([['Price $100']], [['Price $&']], '$100', '$&').status).toBe('match')
    expect(check([['Part (.*)']], [['Part $1']], '(.*)', '$1').status).toBe('match')
    expect(check([['Ship A']], [['Ship A']], 'A', 'C').status).toBe('missed')
  })

  it('requires a reliable anchor for changes which move', () => {
    expect(check([['Shipping code A']], [['New section'], ['Shipping code B']], 'A', 'B', 1).status).toBe(
      'match',
    )
    expect(
      check([['Country', 'Japan']], [['Cover'], ['Country', 'Korea']], 'Japan', 'Korea').status,
    ).toBe('match')
    expect(check([['A']], [['Section'], ['B']], 'A', 'B').status).toBe('review')
    expect(check([['Header'], ['Price 30']], [['Price 31']], '30', '31', 1).status).toBe('review')
    expect(check([['Header 30']], [['Header 31']], '30', '31', 0).status).toBe('review')
  })

  it.each([
    ['missing original', 'Ship A', 'Ship C', 'B', 'C'],
    ['different context', 'Ship A', 'Return C', 'A', 'C'],
    ['retained elsewhere', 'Ship A', 'Return A', 'A', 'C'],
    ['partial identifier', 'Ομάδα ΑΒΓ', 'Ομάδα ΑΚΓ', 'Β', 'Κ'],
    ['prefix', 'Model X7', 'Model X7 Pro', 'X7', 'X7 Pro'],
    ['suffix', 'Model X7 Pro', 'Model X7', 'X7 Pro', 'X7'],
    ['partial ID', 'Model X70', 'Model X80', 'X7', 'X8'],
    ['partial retained ID', 'Model X7', 'Model X70', 'X7', 'X8'],
    ['partial replacement', 'Model X7', 'Model X80', 'X7', 'X8'],
    ['repeated original', 'A A', 'B', 'A', 'B'],
    ['repeated replacement', 'A', 'B B', 'A', 'B'],
    ['overlapping phrase', 'aaa', 'bb', 'aa', 'bb'],
    ['missing replacement', 'A', 'B', 'A', ' '],
    ['missing old text', 'A', 'B', '', 'B'],
    ['unchanged request', 'A', 'A', 'A', 'A'],
  ])('defers to the reviewer for %s', (_, before, after, old, next) => {
    const result = check([[before]], [[after]], old, next)
    expect(result.status).toBe('review')
    expect(result.reason).toBeTruthy()
  })

  it('rejects conflicting changes and ambiguous prior occurrences', () => {
    for (const [old, next] of [
      ['A', 'C'],
      ['D', 'B'],
      ['B', 'C'],
    ]) {
      const results = evaluateRules(
        [['A']],
        [['B']],
        [
          { old: 'A', next: 'B' },
          { old, next },
        ],
      )
      expect(results.map((r) => r.status)).toEqual(['review', 'review'])
    }
    expect(check([['Ship A', 'Return C']], [['Ship C']], 'A', 'C').status).toBe('review')
    expect(check([['Ship A']], [['Ship A', 'Return C']], 'A', 'C').status).toBe('review')
    expect(check([['A'], ['A']], [['B']], 'A', 'B', 1).status).toBe('review')
    expect(check([['A']], [Array(10).fill('B')], 'A', 'B').after).toHaveLength(5)
  })

  it('does not pass a document with pages that could not be searched', () => {
    expect(check([['Ship A'], []], [['Ship C']], 'A', 'C').status).toBe('review')
    expect(check([['Ship A']], [['Ship C'], ['  ']], 'A', 'C').status).toBe('review')
    expect(check([], [], 'A', 'C').status).toBe('review')
  })
})

describe('finding a quoted PDF passage', () => {
  const page = ['Hiking notes', ' ', 'The path to the lake', 'Day 3']
  const quote = makeQuote([page], { page: 1, line: 3, text: page[2] })

  it('captures context without leaking the previous or next page', () => {
    expect(quote).toEqual({ before: 'Hiking notes', text: page[2], after: 'Day 3', page: 1 })
    const separate = makeQuote([['A'], ['B'], ['C']], { page: 2, line: 1, text: 'B' })
    expect(separate).toEqual({ page: 2, text: 'B', before: '', after: '' })
  })

  it('keeps surrounding text short and safe to encode', () => {
    const s = 'x'.repeat(63)
    const q = makeQuote([['🧭' + s, 'B', s + '🧭']], { page: 1, line: 2, text: 'B' })
    expect(q.before).toBe(s)
    expect(q.after).toBe(s)
    expect(() => encodeURIComponent(q.before + q.after)).not.toThrow()
  })

  it('locates exact text across changed pages and spacing', () => {
    expect(locateQuote([['Cover'], ['Section', 'The  path to the lake']], quote)).toEqual({
      status: 'exact',
      hits: [{ page: 2, line: 2, text: 'The  path to the lake' }],
    })
  })

  it('ranks duplicate matches by context without silently selecting one', () => {
    const pages = [...Array(10).fill([page[2]]), page]
    const result = locateQuote(pages, quote)
    expect(result.status).toBe('ambiguous')
    expect(result.hits).toHaveLength(5)
    expect(result.hits[0]).toEqual({ page: 11, line: 3, text: page[2] })
    expect(locateQuote([[page[2] + ' / ' + page[2]]], quote).status).toBe('ambiguous')
  })

  it('offers changed lines only as approximate candidates, including Chinese', () => {
    expect(locateQuote([['Avoid the fork. The path to the lake']], quote).status).toBe('approximate')
    expect(locateQuote([['The path to a lake']], quote).status).toBe('approximate')
    const cn = { ...quote, text: '双桥沟的晨光与倒影' }
    expect(locateQuote([['双桥沟的晨光和倒影']], cn).status).toBe('approximate')
    expect(locateQuote([['The path to a lake', 'The path to the lakes']], quote).status).toBe('ambiguous')
  })

  it('does not guess when a passage is missing or the query is empty', () => {
    expect(locateQuote([['Unrelated']], quote)).toEqual({ status: 'missing', hits: [] })
    expect(locateQuote([page], { ...quote, text: '  ' }).status).toBe('missing')
    expect(locateQuote([['X70']], { ...quote, text: 'X7' }).status).toBe('missing')
    expect(locateQuote([], quote).status).toBe('missing')
  })
})
