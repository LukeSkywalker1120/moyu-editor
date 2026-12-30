import { t } from './i18n'
import type { Rule, PdfHit, RuleResult } from './pdfSearch'
import type { readPdfPage } from './pdfSource'

export type ReviewRule = Rule & { inferred?: boolean }
export type ReviewItem = ReviewRule & RuleResult
export const labels = {
  match: t('Text matches', '文字匹配'),
  missed: t('Possible miss', '疑似漏改'),
  review: t('Check manually', '需人工核对'),
}
export const decisions = [
  t('Undecided', '未决定'),
  t('Accept', '确认已改'),
  t('Request fix', '要求返工'),
  t('Unsure', '暂不确定'),
]

function pair(input: string, page?: number): ReviewRule | undefined {
  const text = input.trim()
  if (/[\n\r]/.test(text)) return
  const terms = text.split(/\t|->|→/u).map((part) => part.trim())
  if (terms.length === 2 && terms[0] && terms[1]) return { old: terms[0], next: terms[1], page }
}

export function parseChecklist(text: string) {
  const rules: ReviewRule[] = []
  text.split(/\r\n?|\n/).forEach((line, index) => {
    if (!line.trim()) return
    const rule = pair(line)
    if (!rule)
      throw new Error(
        t(
          `Line ${index + 1} needs one pair, e.g. 8 am → 9 am.`,
          `第 ${index + 1} 行格式有误，请写一组修改要求，如 8 点 → 9 点。`,
        ),
      )
    rules.push(rule)
  })
  return rules
}

type Annotation = {
  subtype: string
  inReplyTo?: string | null
  contentsObj?: { str: string }
  quadPoints?: Float32Array
}

export function collectComments(
  annotations: Annotation[],
  page: number,
  spans: Awaited<ReturnType<typeof readPdfPage>>,
  rules: ReviewRule[],
  skipped: number[],
) {
  for (const mark of annotations) {
    if (['Widget', 'Link', 'Popup'].includes(mark.subtype)) continue
    const text = mark.contentsObj?.str.trim() || ''
    if (
      !('inReplyTo' in mark) &&
      ['Text', 'FreeText', 'StrikeOut', 'Highlight', 'Underline', 'Replace'].includes(mark.subtype)
    ) {
      const explicit = pair(text, page)
      if (explicit) {
        rules.push(explicit)
        continue
      }
      // PDF.js orders each annotation quad as TL, TR, BL, BR in PDF user space.
      // Do not guess substrings from proportional widths. A whole-line strikeout
      // and its comment are only a suggestion, never an automatic match.
      const quad = mark.quadPoints
      if (mark.subtype === 'StrikeOut' && quad?.length === 8 && text && !/[\r\n\t→]|->/.test(text)) {
        const [left, top, right, , , bottom] = quad
        const lines = spans.filter(
          ({ x, y, width, size, angle }) =>
            !angle &&
            y + size * 0.4 >= bottom &&
            y + size * 0.4 <= top &&
            Math.abs(x - left) <= 1 &&
            Math.abs(x + width - right) <= 1,
        )
        if (lines.length === 1) {
          rules.push({ old: lines[0].text, next: text, page, inferred: true })
          continue
        }
      }
    }
    skipped.push(page)
  }
}

export function sourceNote(manual: boolean, skipped: number[]) {
  if (manual)
    return t('Using your list only. PDF comments were not checked.', '仅使用清单，未核对 PDF 内批注。')
  if (!skipped.length) return t('Based on readable PDF comments.', '依据可读取的 PDF 批注。')
  const pages = [...new Set(skipped)].join(', ')
  return t(
    `${skipped.length} unsupported comments or replies. Review original pages ${pages}.`,
    `另有 ${skipped.length} 条批注或回复未解析，请查看原稿第 ${pages} 页。`,
  )
}

// File names and PDF text are untrusted input, including when the exported
// Markdown is opened as a note in Moyu.
function safe(text: string) {
  return text
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\`*_{}[\]<>#|!&~]/g, (c) => '&#' + c.charCodeAt(0) + ';')
}

export function report(
  original: string,
  revised: string,
  source: string,
  items: ReviewItem[],
  verdicts: number[],
) {
  const evidence = (hits: PdfHit[]) =>
    hits.map((hit) => t(`p. ${hit.page}`, `第 ${hit.page} 页`) + ' · ' + safe(hit.text)).join(' / ') ||
    t('No location found', '未定位')
  const lines = [
    '# ' + t('Moyu revision check', 'Moyu 改稿核对单'),
    '',
    safe(original) + ' → ' + safe(revised),
    '',
    source,
    '',
    t(
      'Only the specified text was checked. Each side lists up to five candidates. Confirm changes manually.',
      '仅核对指定文字。每侧最多列五个候选位置，结果需人工确认。',
    ),
    '',
  ]
  items.forEach((item, i) => {
    lines.push(
      `## ${i + 1}. ${safe(item.old)} → ${safe(item.next)}`,
      '',
      '- ' + labels[item.status] + ' · ' + item.reason,
      '- ' + t('Decision', '人工决定') + ' · ' + decisions[verdicts[i]],
      '- ' + t('Original', '原稿') + ' · ' + evidence(item.before),
      '- ' + t('Revision', '新版') + ' · ' + evidence(item.after),
      '',
    )
  })
  return lines.join('\n')
}
