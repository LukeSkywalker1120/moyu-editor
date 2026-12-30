import { filename } from './lib'
import type { Quote } from './pdfSearch'

// These are normal aliased wiki links. Everything needed for relocation travels
// with the Markdown file (including a small amount of surrounding text).
export type Citation = {
  note: string
  target: string
  offset?: number
  quote: Quote
}
export type PdfLinks = {
  citation?: Citation
  notes: string[]
  pdfs: string[]
  insert: (note: string, link: string) => void
  follow: (citation: Citation, path: string) => void
  update: (citation: Citation, target: string) => void
}
export function quoteTarget(path: string, quote: Quote) {
  if (/[#|\[\]\r\n]/.test(path)) return ''
  const params = new URLSearchParams({ page: String(quote.page), quote: quote.text })
  if (quote.before) params.set('before', quote.before)
  if (quote.after) params.set('after', quote.after)
  return '/' + path + '#' + params
}
function quoteAlias(path: string, quote: Quote) {
  const label = [...quote.text.replace(/[\[\]|\r\n]/g, ' ')]
  return filename(path) + ' · ' + label.slice(0, 72).join('') + (label.length > 72 ? '…' : '')
}
export function quoteLink(path: string, quote: Quote) {
  const target = quoteTarget(path, quote)
  if (!target) return ''
  return '[[' + target + '|' + quoteAlias(path, quote) + ']]'
}
export function parseQuote(target: string): Quote | undefined {
  const hash = target.indexOf('#')
  if (hash < 0 || !/\.pdf$/i.test(target.slice(0, hash))) return
  const params = new URLSearchParams(target.slice(hash + 1))
  const page = Number(params.get('page'))
  if (!Number.isSafeInteger(page) || page < 1) return
  return {
    page,
    text: params.get('quote') || '',
    before: params.get('before') || '',
    after: params.get('after') || '',
  }
}

// A link repair is a single undoable editor transaction, never a document-wide
// string replacement. Re-check the original target on confirmation.
export function repairCitation(text: string, { target, offset, quote }: Citation, next: string) {
  function valid(from: number) {
    if (from < 2 || text.slice(from - 2, from) !== '[[' || !text.startsWith(target, from)) return false
    return text[from + target.length] === '|' || text.startsWith(']]', from + target.length)
  }
  let from = offset
  if (from === undefined) {
    // Reading mode does not expose a CodeMirror position. Refuse an ambiguous
    // edit rather than changing an example inside a code fence or inline code.
    let i = -1
    while ((i = text.indexOf('[[' + target, i + 1)) !== -1) {
      if (!valid(i + 2)) continue
      if (from !== undefined) return
      from = i + 2
    }
  }
  if (from === undefined || !valid(from)) return
  const to = from + target.length
  const standard = '|' + quoteAlias(target.split('#')[0], quote)
  const newQuote = parseQuote(next)
  if (newQuote && text.startsWith(standard + ']]', to)) {
    return {
      from,
      to: to + standard.length,
      insert: next + '|' + quoteAlias(next.split('#')[0], newQuote),
    }
  }
  return { from, to, insert: next } // Keep user-written aliases intact.
}
