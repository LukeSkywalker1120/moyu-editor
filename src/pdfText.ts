import { t } from './i18n'
import type { PdfRun } from './pdfEngine'
import { removeRuns } from './pdfEngine'
const regular = '/fonts/NotoSansSC_400Regular.ttf'
const boldFace = '/fonts/NotoSansSC_700Bold.ttf'

export type PdfLine = {
  ids: number[]
  original: string
  x: number
  y: number
  size: number
  width: number
  limit: number
  color: PdfRun['color']
  bold: boolean
}
export type Replacement = { line: PdfLine; text: string }
export type Changes = Map<number, Replacement>

// PDFs may store each glyph in a separate text object. Join neighboring glyphs
// on a common baseline, without merging columns or differently styled spans.
export function groupLines(runs: PdfRun[], rightEdge: number): PdfLine[] {
  const rows: PdfRun[][] = []
  for (const run of [...runs].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.at(-1)
    if (row && Math.abs(run.y - row[0].y) <= Math.min(run.size, row[0].size) * 0.14) row.push(run)
    else rows.push([run])
  }
  const result: PdfLine[] = []
  for (const row of rows) {
    let active: PdfLine | undefined
    let right = 0
    for (const r of row.sort((a, b) => a.x - b.x)) {
      const str = r.text
        .replace(/[\r\n\0]/g, '')
        .replace(/[\u2e80-\u2fdf\ufb00-\ufb06]/gu, (c) => c.normalize('NFKC'))
      const space = !str.trim()
      const gap = r.x - right
      if (
        active &&
        (gap > r.size * 0.88 ||
          gap < -r.size * 0.48 ||
          Math.abs(active.size - r.size) > r.size * 0.08 ||
          (!space && (active.bold !== r.bold || active.color.some((c, i) => c !== r.color[i]))))
      ) {
        active.limit = Math.max(active.width, r.x - active.x - r.size * 0.13)
        active = undefined
      }
      if (!active) {
        if (space) continue
        active = {
          ids: [],
          original: '',
          x: r.x,
          y: r.y,
          size: r.size,
          width: 0,
          limit: rightEdge - r.x,
          color: r.color,
          bold: r.bold,
        }
        result.push(active)
      } else if (
        !space &&
        gap > r.size * 0.42 &&
        !/\s$/.test(active.original) &&
        /^[A-Za-z0-9]/.test(str) &&
        /[a-zA-Z0-9]$/.test(active.original)
      )
        active.original += ' '
      active.ids.push(r.id)
      active.original += str
      right = Math.max(r.x, r.right)
      active.width = Math.max(active.width, right - active.x)
    }
  }
  return result
    .filter((line) => line.limit > 0 && line.width > 0 && line.original.trim())
    .map((line) => ({
      ...line,
      original: line.original.trimEnd(),
      bold: line.bold || line.size >= 19,
    }))
}

const fonts = new Map<boolean, Promise<ArrayBuffer>>()
export function fontBytes(bold: boolean) {
  let data = fonts.get(bold)
  if (!data) {
    data = fetch(bold ? boldFace : regular)
      .then((r) => {
        if (!r.ok) throw new Error(t('Could not load the bundled font.', '无法加载内置字体。'))
        return r.arrayBuffer()
      })
      .catch((e) => {
        fonts.delete(bold)
        throw e
      })
    fonts.set(bold, data)
  }
  return data
}

const loaded = new Map<boolean, Promise<FontFace>>()
export function prepareFace(bold: boolean) {
  let promise = loaded.get(bold)
  if (!promise) {
    promise = fontBytes(bold)
      .then((data) => new FontFace('MoyuPDF', data, { weight: bold ? '700' : '400' }).load())
      .then((face) => {
        document.fonts.add(face)
        return face
      })
    promise.catch(() => loaded.delete(bold))
    loaded.set(bold, promise)
  }
  return promise
}

export function fitSize(line: Pick<PdfLine, 'size' | 'limit'>, widthAtSize: number) {
  return widthAtSize > line.limit ? (line.size * line.limit) / widthAtSize : line.size
}

// PDF font subsets belong to one document. Editing and printing both reuse
// the loaded bytes, and each document embeds a face at most once.
export async function pdfFonts(doc: import('pdf-lib').PDFDocument) {
  doc.registerFontkit((await import('@pdf-lib/fontkit')).default)
  async function embed(bold: boolean) {
    const font = await doc.embedFont(await fontBytes(bold), {
      subset: true,
      features: { liga: false, clig: false },
    })
    return { font, coverage: new Set(font.getCharacterSet()) }
  }
  const faces = new Map<boolean, ReturnType<typeof embed>>()
  return (bold: boolean) => {
    let face = faces.get(bold)
    if (!face) faces.set(bold, (face = embed(bold)))
    return face
  }
}

type TextPage = { source: number; changes: Changes }

// First delete the exact original text objects, then place real, searchable
// Unicode text at the same baseline. No images or opaque patches are exported.
export async function replaceText(bytes: Uint8Array, pages: TextPage[]) {
  const edited = pages.filter((p) => p.changes.size)
  if (!edited.length) return bytes
  const removed = await removeRuns(
    bytes,
    edited.map(({ source, changes }) => ({
      pageNumber: source,
      ids: [...changes.values()].flatMap((c) => c.line.ids),
    })),
  )
  const { PDFDocument, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.load(removed, { updateMetadata: false })
  const getFace = await pdfFonts(doc)
  for (const { source, changes } of edited) {
    const page = doc.getPage(source - 1)
    for (const { line, text } of changes.values()) {
      if (!text.trim()) continue
      const { font, coverage } = await getFace(line.bold)
      const missing = [...text].find((char) => !coverage.has(char.codePointAt(0)!))
      if (missing)
        throw new Error(
          t(
            `The bundled font cannot display “${missing}”. Use a different character.`,
            `内置字体无法显示「${missing}」，请更换这个字符。`,
          ),
        )
      const size = fitSize(line, font.widthOfTextAtSize(text, line.size))
      const [r, g, b] = line.color
      page.drawText(text, { font, size, x: line.x, y: line.y, color: rgb(r / 255, g / 255, b / 255) })
    }
  }
  return doc.save({ updateFieldAppearances: false })
}
