import { useLayoutEffect, useState, type DependencyList } from 'react'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { groupLines } from './pdfText'
import type { PdfRun } from './pdfEngine'

GlobalWorkerOptions.workerSrc = workerUrl

// The caller gives ownership of bytes to the PDF.js worker.
export async function openPdf(bytes: Uint8Array, signal: AbortSignal) {
  signal.throwIfAborted()
  const assets = new URL('./pdfjs/', document.baseURI).href
  const task = getDocument({
    data: bytes,
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/',
  })
  signal.addEventListener(
    'abort',
    () => {
      void task.destroy()
    },
    { once: true },
  )
  return task.promise
}

// Every preview owns one cancellable job. Clear stale output before paint,
// including the interval while a new layout or text edit is being debounced.
export function usePdfTask<T>(
  prepare: (signal: AbortSignal) => Promise<T>,
  deps: DependencyList,
  delay = 0,
) {
  const [state, setState] = useState<{ value?: T; error?: Error }>({})
  useLayoutEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setState({})
    const run = () =>
      prepare(signal)
        .then((value) => {
          if (!signal.aborted) setState({ value })
        })
        .catch((error) => {
          if (!signal.aborted)
            setState({ error: error instanceof Error ? error : new Error(String(error)) })
        })
    const timer = delay ? window.setTimeout(run, delay) : undefined
    if (!delay) void run()
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, deps)
  return state
}

// PDF.js handles read-only spans (including nested forms). Editing still needs
// PDFium object IDs, but both use groupLines for adjacent glyphs and columns.
type Span = { text: string; x: number; y: number; width: number; size: number; angle: number }
const pages = new WeakMap<PDFPageProxy, Promise<Span[]>>()

async function extract(page: PDFPageProxy) {
  const { items } = await page.getTextContent()
  const horizontal: PdfRun[] = []
  const rotated: Span[] = []
  for (const item of items) {
    if (!('str' in item) || !item.str) continue
    const [a, b, c, d, x, y] = item.transform
    const size = Math.hypot(c, d) || item.height
    if (!size) continue
    if (Math.abs(b) > 0.001 || a < 0 || item.dir === 'ttb') {
      if (item.str.trim())
        rotated.push({
          text: item.str,
          x,
          y,
          size,
          width: item.dir === 'ttb' ? item.height : item.width,
          angle: Math.atan2(b, a) - (item.dir === 'ttb' ? Math.PI / 2 : 0),
        })
      continue
    }
    horizontal.push({
      id: horizontal.length,
      text: item.str,
      x,
      y,
      left: x,
      bottom: y,
      top: y + size,
      right: x + item.width,
      size,
      bold: false,
      color: [0, 0, 0],
    })
  }
  return groupLines(horizontal, page.view[2])
    .map(({ original, x, y, size, width }) => ({
      text: original.trim(),
      x,
      y,
      size,
      width,
      angle: 0,
    }))
    .concat(rotated)
}

export function readPdfPage(page: PDFPageProxy) {
  let pending = pages.get(page)
  if (!pending) {
    pending = extract(page).catch((e) => {
      pages.delete(page)
      throw e
    })
    pages.set(page, pending)
  }
  return pending
}

export async function readPdf(
  pdf: PDFDocumentProxy,
  signal: AbortSignal,
  visit?: (page: PDFPageProxy, spans: Span[]) => Promise<void>,
) {
  const lines: string[][] = []
  for (let n = 1; n <= pdf.numPages; n++) {
    signal.throwIfAborted()
    const page = await pdf.getPage(n)
    signal.throwIfAborted()
    const spans = await readPdfPage(page)
    if (visit) await visit(page, spans)
    lines.push(spans.map((s) => s.text))
  }
  signal.throwIfAborted()
  return lines
}

// Unrotated PDF user space -> percentages on the same viewport as the canvas.
export function spanStyle(view: PageViewport, span: Span) {
  const { x, y, angle, width, size } = span
  const [left, top] = view.convertToViewportPoint(x - Math.sin(angle) * size, y + Math.cos(angle) * size)
  return {
    left: (left * 100) / view.width + '%',
    top: (top * 100) / view.height + '%',
    width: (width * view.scale * view.userUnit * 100) / view.width + '%',
    height: (size * 1.24 * view.scale * view.userUnit * 100) / view.height + '%',
    transform: 'rotate(' + (view.rotation - (angle * 180) / Math.PI) + 'deg)',
    transformOrigin: '0 0',
  }
}
