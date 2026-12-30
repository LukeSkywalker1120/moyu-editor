import { expect, it } from 'vitest'
import { parseQuote, quoteLink, quoteTarget, repairCitation } from './pdfLinks'
import { resolver, wikiLinks } from './lib'

const path = '资料/Trail Guide.pdf'
const quote = { text: '山谷 & [Day 1] + 50% | 🚃', before: '路线 / #1', after: 'Stay for 3h.', page: 2 }
const target = quoteTarget(path, quote)
const citation = { target, note: 'My Notes.md', quote }
const link = quoteLink(path, quote)
const updated = { ...quote, page: 4, text: 'Changed copy' }
const next = quoteTarget('修订.pdf', updated)

it('keeps a normal vault link while preserving international text, context and delimiters', () => {
  expect(parseQuote(target)).toEqual(quote)
  const keys = wikiLinks(link)
  expect(keys).toEqual(['/' + path])
  expect(resolver([{ path, kind: 'pdf', size: 100 }])('book/notes.md', keys[0])).toBe(path)
  expect(link.split('|')).toHaveLength(2)
})

it('repairs the chosen target and refreshes its automatic label without touching identical links', () => {
  const text = link + ' and ' + link
  expect(repairCitation(text, citation, next)).toBeUndefined()
  const change = repairCitation(text, { ...citation, offset: text.lastIndexOf('[[') + 2 }, next)!
  expect(text.slice(0, change.from) + change.insert + text.slice(change.to)).toBe(
    link + ' and ' + quoteLink('修订.pdf', updated),
  )
})
it('preserves user-written labels and refuses to write over changed text', () => {
  const text = '[[' + target + '|My own label]]'
  const change = repairCitation(text, citation, next)!
  expect(text.slice(0, change.from) + change.insert + text.slice(change.to)).toBe(
    '[[' + next + '|My own label]]',
  )
  expect(repairCitation(text, { ...citation, offset: 4 }, next)).toBeUndefined()
  expect(repairCitation(text.replace(target, next), citation, next)).toBeUndefined()
})
it('leaves non-PDF heading links alone and validates the page number', () => {
  for (const url of ['Guide.md#page=1', 'book.pdf#fragments', 'book.pdf#page=0', 'book.pdf#page=NaN']) {
    expect(parseQuote(url)).toBeUndefined()
  }
  expect(parseQuote('Trail Guide.pdf#page=4')?.page).toBe(4)
  expect(quoteLink('unrepresentable|path.pdf', quote)).toBe('')
})
