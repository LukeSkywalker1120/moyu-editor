import { PageSizes, PDFDocument, rgb, type PDFPage } from 'pdf-lib'
import { readingContent } from './Reader'
import { t } from './i18n'
import { title } from './lib'
import { fitSize, pdfFonts, prepareFace } from './pdfText'
import { paginate, type Band } from './printLayout'

const [width, height] = PageSizes.A4
const margin = 48
const contentWidth = width - margin * 2,
  contentHeight = height - margin * 2
const border = rgb(0.87, 0.88, 0.92)

type Draw = (page: PDFPage, offset: number) => Promise<void> | void
type Piece = Band & { draw?: Draw }
type Row = Band & { parts: Draw[] }
type Notice = { page: number; message: string }

function rowsOf(pieces: Piece[]) {
  const rows: Row[] = []
  for (const piece of pieces.sort((a, b) => a.top - b.top)) {
    const { draw, ...band } = piece
    let row = rows.at(-1)
    if (!row || row.bottom <= piece.top + 0.1) {
      row = { ...band, parts: [] }
      rows.push(row)
    } else {
      row.bottom = Math.max(row.bottom, piece.bottom)
    }
    if (draw) row.parts.push(draw)
  }
  return rows
}

// A DOM range can cover several visual lines. Split only where the browser
// already wrapped; keep the same word boundaries and CJK wrapping as Reader.
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
function textPieces(node: Text, coverage: Set<number>, accept: (rect: DOMRect, text: string) => void) {
  const range = document.createRange()
  let first = 0
  while (first < node.length) {
    range.setStart(node, first)
    let lo = first + 1,
      hi = Math.min(first + 512, node.length)
    while (lo < hi) {
      const middle = Math.ceil((lo + hi) / 2)
      range.setEnd(node, middle)
      if (range.getClientRects().length > 1) hi = middle - 1
      else lo = middle
    }
    if (lo < node.length && /[\udc00-\udfff]/.test(node.data[lo])) lo++
    range.setEnd(node, lo)
    const raw = node.data.slice(first, lo)
    if ([...raw].some((c) => !coverage.has(c.codePointAt(0)!))) {
      // Leave ordinary letters beside emoji selectable. Split at grapheme
      // boundaries to preserve joined emoji and variation selectors.
      let fallback: boolean | undefined
      for (const { segment, index } of graphemes.segment(raw)) {
        const next = [...segment].some((c) => !coverage.has(c.codePointAt(0)!))
        if (fallback !== undefined && next !== fallback) {
          range.setEnd(node, first + index)
          const rect = range.getBoundingClientRect()
          if (rect.width > 0) accept(rect, node.data.slice(range.startOffset, range.endOffset))
          range.setStart(node, first + index)
        }
        fallback = next
      }
      range.setEnd(node, lo)
    }
    const rect = range.getBoundingClientRect()
    if (rect.width > 0) accept(rect, node.data.slice(range.startOffset, lo))
    first = lo
  }
}

function markers(root: HTMLElement) {
  // CSS list markers and native checkboxes have no text nodes of their own.
  for (const list of root.querySelectorAll('ol, ul')) {
    let n = Number(list.getAttribute('start') ?? 1)
    for (const li of list.children) {
      const marker = document.createElement('span')
      marker.className = 'print-marker'
      const task = li.classList.contains('reader-task')
      marker.textContent = task
        ? li.classList.contains('reader-done')
          ? '[x]'
          : '[ ]'
        : list.tagName === 'OL'
          ? String(n) + '.'
          : '•'
      n++
      if (task) li.querySelector('input')?.remove()
      li.prepend(marker)
    }
  }
}

async function picture(pdf: PDFDocument, rect: DOMRect, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(rect.width * 3)
  canvas.height = Math.ceil(rect.height * 3)
  const ctx = canvas.getContext('2d')!
  ctx.scale(3, 3)
  paint(ctx)
  return pdf.embedPng(canvas.toDataURL('image/png'))
}

const ink = (style: CSSStyleDeclaration) => {
  const [r, g, b] = style.color.match(/[\d.]+/g)!.map(Number)
  return rgb(r / 255, g / 255, b / 255)
}

async function measure(root: HTMLElement, pdf: PDFDocument, warnings: Set<string>, signal: AbortSignal) {
  const getFace = await pdfFonts(pdf)
  const [body, bold] = await Promise.all([getFace(false), getFace(true)])
  signal.throwIfAborted()
  const pieces: Piece[] = []
  const missed = new Set<string>()
  let sized = 0
  for (const h of root.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    const { top, bottom } = h.getBoundingClientRect()
    if (bottom > top)
      pieces.push({
        top,
        bottom,
        heading: h.textContent?.slice(0, 60) || '…',
        section: Number(h.tagName[1]),
      })
  }
  for (const [table, el] of root.querySelectorAll('table').entries()) {
    for (const tr of el.rows) {
      const header = tr.parentElement?.tagName === 'THEAD'
      const { top, bottom } = tr.getBoundingClientRect()
      const cells = Array.from(tr.cells, (cell) => cell.getBoundingClientRect())
      pieces.push({
        top,
        bottom,
        table,
        header,
        draw: (page, dy) => {
          for (const box of cells)
            page.drawRectangle({
              x: margin + box.left,
              y: height - dy - box.bottom,
              width: box.width,
              height: box.height,
              borderWidth: 0.5,
              borderColor: border,
              ...(header ? { color: rgb(0.95, 0.95, 0.98) } : {}),
            })
        },
      })
    }
  }
  for (const hr of root.querySelectorAll('hr')) {
    const { top, bottom, left, right } = hr.getBoundingClientRect()
    pieces.push({
      top,
      bottom,
      draw: (page, dy) => {
        const y = height - dy - top
        page.drawLine({
          start: { x: margin + left, y },
          end: { x: margin + right, y },
          color: border,
          thickness: 0.8,
        })
      },
    })
  }
  for (const img of root.querySelectorAll('img')) {
    const box = img.getBoundingClientRect()
    if (box.width < img.naturalWidth * 0.75 || box.height < img.naturalHeight * 0.75) sized++
    let cached: ReturnType<typeof picture> | undefined
    pieces.push({
      top: box.top,
      bottom: box.bottom,
      draw: async (page, dy) => {
        cached ??= picture(pdf, box, (ctx) => ctx.drawImage(img, 0, 0, box.width, box.height))
        page.drawImage(await cached, {
          x: margin + box.left,
          y: height - dy - box.bottom,
          width: box.width,
          height: box.height,
        })
      },
    })
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue
    const el = node.parentElement!
    const style = getComputedStyle(el)
    const { font, coverage } = Number(style.fontWeight) >= 600 ? bold : body
    const size = parseFloat(style.fontSize),
      color = ink(style)
    const code = el.closest('pre'),
      struck = el.closest('s,del,.reader-done')
    const tagged = el.matches('code,.reader-tag') || el.closest('blockquote')
    textPieces(node as Text, coverage, (box, raw) => {
      const text = code
        ? raw.replace(/\t/g, '    ').replace(/[\r\n]/g, '')
        : raw.replace(/[ \t\r\n]+/g, ' ')
      if (!text.trim()) return
      const missing = [...text].filter((c) => !coverage.has(c.codePointAt(0)!))
      missing.forEach((c) => missed.add(c))
      const x = margin + box.left
      pieces.push({
        top: box.top,
        bottom: box.bottom,
        draw: async (page, dy) => {
          const y = height - dy - box.top - box.height * 0.5 - size * 0.36
          if (tagged)
            page.drawRectangle({
              x: x - 1,
              y: y - size * 0.33,
              width: box.width + 2,
              height: size * 1.3,
              color: rgb(0.96, 0.96, 0.99),
            })
          if (missing.length) {
            // Rasterize only the unsupported run. Keep the rest selectable.
            const fallback = await picture(pdf, box, (ctx) => {
              ctx.font = style.fontWeight + ' ' + size + 'px MoyuPDF, system-ui, sans-serif'
              ctx.fillStyle = style.color
              ctx.fillText(text, 0, box.height * 0.5 + size * 0.36, box.width)
            })
            page.drawImage(fallback, {
              x,
              y: height - dy - box.bottom,
              width: box.width,
              height: box.height,
            })
          } else {
            page.drawText(text, {
              x,
              y,
              font,
              size: fitSize({ size, limit: box.width }, font.widthOfTextAtSize(text, size)),
              color,
            })
          }
          if (struck)
            page.drawLine({
              start: { x, y: y + 0.3 * size },
              end: { x: x + box.width, y: y + 0.3 * size },
              color,
              thickness: 0.65,
            })
        },
      })
    })
  }
  if (missed.size) {
    const sample = [...missed].slice(0, 10).join(' ')
    warnings.add(
      t(
        `Check “${sample}” in the preview. Characters outside the bundled font are drawn as images using system fonts.`,
        `请检查这些字符的显示效果　${sample}。内置字体缺少这些字形，相关片段按系统显示转为图片。`,
      ),
    )
  }
  if (
    root.scrollWidth > Math.ceil(contentWidth) + 1 ||
    [...root.querySelectorAll('td,th')].some((cell) => cell.scrollWidth > cell.clientWidth + 1)
  )
    throw new Error(
      t(
        'A block is too wide for A4. Reduce the font size or split wide tables.',
        '有内容超出 A4 纸宽，请调小字号或拆分过宽的表格。',
      ),
    )
  return { rows: rowsOf(pieces), sized, body: body.font }
}

export async function printNote(
  text: string,
  path: string,
  size: number,
  breakSections: boolean,
  signal: AbortSignal,
) {
  const { content, ready, dispose } = readingContent(text, path)
  const root = document.createElement('div')
  const article = document.createElement('article')
  root.className = 'reader print-layout'
  root.style.width = contentWidth + 'px'
  root.style.fontSize = size + 'px'
  root.style.setProperty('--print-height', contentHeight + 'px')
  root.setAttribute('aria-hidden', 'true')
  root.append(article)
  article.append(content)
  markers(article)
  const warnings = new Set<string>()
  const notices: Notice[] = []
  try {
    document.body.append(root)
    const [pdf] = await Promise.all([PDFDocument.create(), prepareFace(false), prepareFace(true), ready])
    signal.throwIfAborted()
    await Promise.all(
      Array.from(article.querySelectorAll('img'), async (img) => {
        try {
          await img.decode()
        } catch {
          const source = img.dataset.image || ''
          warnings.add(t('Could not load image ', '无法载入图片　') + source)
          img.replaceWith(img.alt || source)
        }
      }),
    )
    signal.throwIfAborted()
    pdf.setTitle(title(path))
    pdf.setCreator('Moyu')
    const { rows, sized, body } = await measure(article, pdf, warnings, signal)
    if (!rows.length) throw new Error(t('There is no content to print.', '当前笔记没有可导出的内容。'))
    const pages = paginate(rows, contentHeight, breakSections)
    let repeats = 0
    for (const [i, placements] of pages.entries()) {
      signal.throwIfAborted()
      const page = pdf.addPage(PageSizes.A4)
      for (const p of placements) {
        const row = rows[p.index]
        if (p.repeated) repeats++
        if (p.moved)
          notices.push({
            page: i + 1,
            message: t('Kept heading with content · ', '标题移至下页，与正文放在一起　') + row.heading,
          })
        for (const draw of row.parts) await draw(page, margin + p.y - row.top)
      }
      const number = i + 1 + ' / ' + pages.length
      page.drawText(number, {
        x: width - margin - body.widthOfTextAtSize(number, 9),
        y: 23,
        font: body,
        size: 9,
        color: rgb(0.46, 0.47, 0.55),
      })
      if (i % 5 === 4) await new Promise((resolve) => setTimeout(resolve, 0))
    }
    signal.throwIfAborted()
    return {
      bytes: await pdf.save(),
      pages: pages.length,
      tables: rows.some((row) => row.table !== undefined),
      headings: rows.filter((row) => row.heading).length,
      notices,
      warnings: [...warnings],
      sized,
      repeats,
    }
  } finally {
    root.remove()
    dispose()
  }
}
