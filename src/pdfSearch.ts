import { t } from './i18n'

// Both coordinates are one-based and always refer to the original extracted
// page, even when blank lines are skipped during matching.
export type PdfHit = { page: number; line: number; text: string }
export type Rule = { old: string; next: string; page?: number | null }
export type RuleResult = {
  status: 'match' | 'missed' | 'review'
  reason: string
  before: PdfHit[]
  after: PdfHit[]
}
export type Quote = { text: string; before: string; after: string; page: number }
export type QuoteResult = {
  status: 'exact' | 'approximate' | 'ambiguous' | 'missing'
  hits: PdfHit[]
}

const limit = 5
type Row = PdfHit & { value: string; position: number }
const hit = ({ page, line, text }: Row): PdfHit => ({ page, line, text })
const normalize = (s: string) => s.trim().replace(/\s+/gu, ' ')

function index(pages: string[][]) {
  const rows: Row[] = []
  const frequencies = new Map<string, number>()
  let blank = !pages.length
  pages.forEach((lines, p) => {
    const start = rows.length
    lines.forEach((text, i) => {
      const value = normalize(text)
      if (!value) return
      rows.push({ page: p + 1, line: i + 1, text, value, position: rows.length })
      frequencies.set(value, (frequencies.get(value) ?? 0) + 1)
    })
    if (start === rows.length) blank = true
  })
  return { rows, frequencies, blank }
}
type Index = ReturnType<typeof index>

function neighbor(doc: Index, row: Row, delta: number) {
  const other = doc.rows[row.position + delta]
  return other?.page === row.page ? other.value : ''
}

// User input is always literal, even when it looks like a regular expression.
// "aaa" contains two overlapping instances of "aa" on a single display line.
function* occurrences(doc: Index, term: string, page?: number | null) {
  if (!term) return
  for (const row of doc.rows) {
    if (page != null && page !== row.page) continue
    const offset = row.value.indexOf(term)
    if (offset < 0) continue
    yield { row, repeated: row.value.indexOf(term, offset + 1) >= 0 }
  }
}

// A fragment inside a larger word or identifier is unsafe, e.g. X7 in X70.
// CJK phrases, on the other hand, aren't usually surrounded by spaces.
function partial(row: Row, term: string) {
  const offset = row.value.indexOf(term)
  const word = (c?: string) =>
    /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}_]/u.test(c || '')
  return (
    (word(term[0]) && word(row.value[offset - 1])) ||
    (word(term.at(-1)) && word(row.value[offset + term.length]))
  )
}

function find(doc: Index, term: string, page?: number | null) {
  const rows: Row[] = []
  let multiple = false
  for (const { row, repeated } of occurrences(doc, term, page)) {
    rows.push(row)
    if (repeated || rows.length > 1) multiple = true
    if (rows.length === limit) break
  }
  return { rows, multiple }
}

function snippets(first: Row[], second: Row[]) {
  return [...new Set([...first, ...second])].slice(0, limit).map(hit)
}

function anchored(source: Index, target: Index, a: Row, b: Row, old: string) {
  const context = a.value.replace(old, '').replace(/[^\p{L}\p{N}]/gu, '')
  if (context.length >= 3 || /\p{Script=Han}{2}/u.test(context)) return true
  if (a.page === b.page && a.line === b.line) return true
  // Whole-line or very short edits that moved need another unique anchor.
  return [-1, 1].some((delta) => {
    const value = neighbor(source, a, delta)
    return (
      /\p{L}/u.test(value) &&
      value === neighbor(target, b, delta) &&
      source.frequencies.get(value) === 1 &&
      target.frequencies.get(value) === 1
    )
  })
}

// A match is evidence for one specific literal replacement, never an approval.
// In particular, fuzzy results from link repair must not pass a proof check.
export function evaluateRules(before: string[][], after: string[][], rules: Rule[]): RuleResult[] {
  const source = index(before)
  const target = index(after)
  const edits = rules.map(({ old, next, page }) => ({ old: normalize(old), next: normalize(next), page }))
  const uses = new Map<string, number>()
  for (const edit of edits) {
    for (const term of new Set([edit.old, edit.next])) {
      uses.set(term, (uses.get(term) ?? 0) + 1)
    }
  }
  return edits.map(({ old, next, page }) => {
    const from = find(source, old, page)
    const prior = find(source, next)
    const retained = find(target, old)
    const changed = find(target, next)
    function result(status: RuleResult['status'], reason: string): RuleResult {
      return {
        status,
        reason,
        before: snippets(from.rows, prior.rows),
        after: snippets(changed.rows, retained.rows),
      }
    }
    const review = (en: string, zh: string) => result('review', t(en, zh))
    if (!old || !next) return review('Missing original or replacement text.', '缺少原文或替换文字。')
    if (old === next) return review('Both terms are identical.', '原文与替换文字相同。')
    if (old.includes(next) || next.includes(old))
      return review('One term contains the other.', '新旧文字互相包含，需核对边界。')
    if (uses.get(old)! > 1 || uses.get(next)! > 1)
      return review('Multiple requests use the same text.', '多条要求使用相同文字，可能冲突。')
    if (source.blank || target.blank)
      return review('Some pages have no extractable text.', '存在未提取出文字的页面，需人工检查。')
    if (page != null && (!Number.isInteger(page) || page < 1 || page > before.length))
      return review('Invalid original page number.', '指定的原稿页码无效。')
    const a = from.rows[0]
    if (!a)
      return page == null
        ? review('Text not found in the original.', '原稿未找到指定文字。')
        : review('Text not found on the specified page.', '指定原稿页未找到文字。')
    if (from.multiple || (page != null && find(source, old).multiple))
      return review('Original text occurs more than once.', '原文在原稿中重复，需确认位置。')
    if (prior.rows.length)
      return review('The original already contains the replacement.', '原稿已含替换文字，无法确定来源。')
    if (retained.multiple || changed.multiple)
      return review('Multiple candidates in the revision.', '新版有多处候选，需确认位置。')
    const retainedRow = retained.rows[0]
    const b = changed.rows[0]
    if (b && retainedRow) return review('Both terms occur in the revision.', '新版同时含有新旧文字。')
    if (partial(a, old))
      return review('Partial word or ID in the original.', '原文只匹配到词或编号的一部分。')
    if (retainedRow) {
      if (partial(retainedRow, old))
        return review('Partial word or ID in the revision.', '新版仅有部分匹配。')
      if (a.value !== retainedRow.value || !anchored(source, target, a, retainedRow, old))
        return review('Old text found in a different context.', '新版仍有原文，但上下文有变化。')
      return result(
        'missed',
        t('Old text remains. Replacement not found.', '新版仍有原文，未找到替换文字。'),
      )
    }
    if (!b)
      return review(
        'Neither term found. Check for rewrites or deletions.',
        '新版未找到新旧文字，可能已改写或删除。',
      )
    if (partial(b, next))
      return review('Replacement matches part of a word or ID.', '替换文字仅为词或编号的一部分。')
    // A callback preserves literal replacement strings such as "$&" and "$1".
    if (a.value.replace(old, () => next) !== b.value)
      return review(
        'Replacement found in a different context.',
        '新版找到替换文字，但同一行的上下文不一致。',
      )
    if (!anchored(source, target, a, b, old))
      return review('The position changed without a reliable anchor.', '位置发生变化，缺少独立的上下文。')
    return result(
      'match',
      a.page === b.page
        ? t('The line matches the request.', '整行与预期修改一致。')
        : t('Page changed. Text and context match.', '页码变化，整行与上下文吻合。'),
    )
  })
}

function context(doc: Index, row: Row) {
  // Store only nearby context. Avoid cutting UTF-16 surrogate pairs in links.
  return {
    before: neighbor(doc, row, -1)
      .slice(-64)
      .replace(/^[\uDC00-\uDFFF]/u, ''),
    after: neighbor(doc, row, 1)
      .slice(0, 64)
      .replace(/[\uD800-\uDBFF]$/u, ''),
  }
}

export function makeQuote(pages: string[][], { page, line, text }: PdfHit): Quote {
  const doc = index([pages[page - 1] ?? []])
  const row = doc.rows.find((r) => r.line === line)
  return { page, text, ...(row ? context(doc, row) : { before: '', after: '' }) }
}

// Dice overlap of adjacent character pairs works without a language-specific
// tokenizer. The work per line is linear, even for very long untrusted text.
function similarityTo(value: string) {
  const chars = (s: string) => [...s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')]
  const reference = chars(value)
  const pairs = new Map<string, number>()
  for (let i = 1; i < reference.length; i++) {
    const key = reference[i - 1] + reference[i]
    pairs.set(key, (pairs.get(key) ?? 0) + 1)
  }
  return (candidate: string) => {
    const input = chars(candidate)
    if (Math.min(input.length, reference.length) < 5) return 0
    const used = new Map<string, number>()
    let common = 0
    for (let i = 1; i < input.length; i++) {
      const key = input[i - 1] + input[i]
      const count = used.get(key) ?? 0
      if (count < (pairs.get(key) ?? 0)) {
        used.set(key, count + 1)
        common++
      }
    }
    return (2 * common) / (input.length + reference.length - 2)
  }
}

export function locateQuote(pages: string[][], quote: Quote): QuoteResult {
  const term = normalize(quote.text)
  if (!term) return { status: 'missing', hits: [] }
  const doc = index(pages)
  const candidates: { row: Row; score: number }[] = []
  const rank = (row: Row, similarity: number) => {
    const nearby = context(doc, row)
    const matches =
      Number(!!nearby.before && nearby.before === quote.before) +
      Number(!!nearby.after && nearby.after === quote.after)
    // Context outranks proximity. Never resolve duplicates using page alone.
    const score = similarity + matches * 0.15
    candidates.push({ row, score })
    candidates.sort(
      (a, b) =>
        b.score - a.score || Math.abs(a.row.page - quote.page) - Math.abs(b.row.page - quote.page),
    )
    if (candidates.length > limit) candidates.pop()
  }
  let repeated = false
  for (const { row, repeated: duplicate } of occurrences(doc, term)) {
    if (row.value !== term && (term.length < 4 || partial(row, term))) continue
    repeated ||= duplicate
    rank(row, row.value === term ? 1 : 0.9)
  }
  if (!candidates.length) {
    const similarity = similarityTo(term)
    for (const row of doc.rows) {
      const score = similarity(row.value)
      if (score >= 0.65) rank(row, score)
    }
  }
  const hits = candidates.map(({ row }) => hit(row))
  if (!hits.length) return { status: 'missing', hits }
  if (repeated || hits.length > 1) return { status: 'ambiguous', hits }
  // The quote captures a complete line. Extra words, even if the quoted
  // words are unchanged, can reverse its meaning ("Do not ...").
  return { status: candidates[0].row.value === term ? 'exact' : 'approximate', hits }
}
