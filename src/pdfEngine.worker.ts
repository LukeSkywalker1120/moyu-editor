import { t } from './i18n'
import { init, type WrappedPdfiumModule as Engine } from '@embedpdf/pdfium'
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url'
import type { PdfRun, PdfRequest, PdfResponse } from './pdfEngine'

async function initialize() {
  const response = await fetch(wasmUrl)
  if (!response.ok) throw new Error(t('Could not load the local PDF engine.', '无法读取本地 PDF 引擎。'))
  const engine = await init({ wasmBinary: await response.arrayBuffer() })
  engine.PDFiumExt_Init()
  return engine
}

function withMemory<T>(m: Engine, size: number, fn: (ptr: number) => T): T {
  const ptr = m.pdfium.wasmExports.malloc(size)
  if (!ptr) throw new Error(t('Not enough memory to process this PDF.', '内存不足，无法处理这份 PDF。'))
  try {
    return fn(ptr)
  } finally {
    m.pdfium.wasmExports.free(ptr)
  }
}

function withPage<T>(m: Engine, doc: number, pageNumber: number, fn: (page: number) => T): T {
  const page = m.FPDF_LoadPage(doc, pageNumber - 1)
  if (!page) throw new Error(t('Could not read this PDF page.', '无法读取 PDF 页面。'))
  try {
    return fn(page)
  } finally {
    m.FPDF_ClosePage(page)
  }
}

// FPDFTextObj_GetText can append synthetic spaces to every glyph of
// letter-spaced text. Keep only actual characters owned by each object.
function characters(m: Engine, page: number) {
  const textPage = m.FPDFText_LoadPage(page)
  if (!textPage) throw new Error(t('Could not read the text on this page.', '无法读取页面文字。'))
  const byObject = new Map<number, string>()
  try {
    const count = m.FPDFText_CountChars(textPage)
    for (let i = 0; i < count; i++) {
      if (m.FPDFText_IsGenerated(textPage, i) !== 0) continue
      const obj = m.FPDFText_GetTextObject(textPage, i)
      if (!obj) continue
      const code = m.FPDFText_GetUnicode(textPage, i)
      const char = code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD'
      byObject.set(obj, (byObject.get(obj) ?? '') + char)
    }
    return byObject
  } finally {
    m.FPDFText_ClosePage(textPage)
  }
}

const TEXT = 1
function read(m: Engine, page: number): PdfRun[] {
  const chars = characters(m, page)
  const { pdfium } = m
  const count = m.FPDFPage_CountObjects(page)
  const runs: PdfRun[] = []
  const fontWeights = new Map<number, boolean>()
  const bufferSize = 256
  return withMemory(m, bufferSize, (p) => {
    const f = (i: number) => pdfium.HEAPF32[(p >> 2) + i]
    const u = (i: number) => pdfium.HEAPU32[(p >> 2) + i]
    for (let id = 0; id < count; id++) {
      const obj = m.FPDFPage_GetObject(page, id)
      const text = chars.get(obj)
      if (!text || text.includes('\uFFFD') || m.FPDFPageObj_GetType(obj) !== TEXT) continue
      const render = m.FPDFTextObj_GetTextRenderMode(obj)
      if (render !== 0 && render !== 2) continue // Filled text only; exclude clipping or hidden OCR.
      if (!m.FPDFPageObj_GetMatrix(obj, p)) continue
      const [a, b, c, d, x, y] = [f(0), f(1), f(2), f(3), f(4), f(5)]
      if (a <= 0 || d <= 0 || Math.abs(b) > a * 0.001 || Math.abs(c) > d * 0.001) continue
      if (!m.FPDFTextObj_GetFontSize(obj, p)) continue
      const size = f(0) * d
      if (!m.FPDFPageObj_GetBounds(obj, p, p + 4, p + 8, p + 12)) continue
      const [left, bottom, right, top] = [f(0), f(1), f(2), f(3)]
      if (![size, x, y, left, bottom, right, top].every(Number.isFinite) || size <= 0) continue
      if (!m.FPDFPageObj_GetFillColor(obj, p, p + 4, p + 8, p + 12) || !u(3)) continue
      const color: PdfRun['color'] = [u(0), u(1), u(2)]
      const font = m.FPDFTextObj_GetFont(obj)
      let bold = fontWeights.get(font)
      if (bold === undefined) {
        // Standard fonts such as Helvetica-Bold often report zero weight.
        const length = font && m.FPDFFont_GetBaseFontName(font, p, bufferSize)
        const name = length && length <= bufferSize ? pdfium.UTF8ToString(p, length) : ''
        bold = (!!font && m.FPDFFont_GetWeight(font) >= 600) || /bold|heavy|black|demi/i.test(name)
        fontWeights.set(font, bold)
      }
      runs.push({ id, text, left, bottom, right, top, x, y, size, color, bold })
    }
    return runs
  })
}

function remove(m: Engine, page: number, ids: Set<number>) {
  // Later indexes shift when an object is removed. Process in reverse order.
  for (const id of [...ids].sort((a, b) => b - a)) {
    if (!Number.isInteger(id) || id < 0) throw new Error(t('Invalid text position.', '文字位置无效。'))
    const obj = m.FPDFPage_GetObject(page, id)
    if (!obj || m.FPDFPageObj_GetType(obj) !== TEXT || !m.FPDFPage_RemoveObject(page, obj)) {
      throw new Error(
        t(
          'Could not locate the original text. Reopen the PDF and try again.',
          '无法定位要替换的原文，请重新打开 PDF。',
        ),
      )
    }
    m.FPDFPageObj_Destroy(obj)
  }
  if (!m.FPDFPage_GenerateContent(page))
    throw new Error(t('Could not rebuild the edited page.', '无法重建修改后的页面。'))
}

function save(m: Engine, doc: number) {
  const writer = m.PDFiumExt_OpenFileWriter()
  if (!writer) throw new Error(t('Could not create a copy of the PDF.', '无法创建 PDF 副本。'))
  try {
    if (!m.PDFiumExt_SaveAsCopy(doc, writer))
      throw new Error(t('Could not save the edited PDF.', '无法保存修改后的 PDF。'))
    const size = m.PDFiumExt_GetFileWriterSize(writer)
    if (size <= 0) throw new Error(t('The PDF copy is empty.', 'PDF 副本为空。'))
    return withMemory(m, size, (p) => {
      if (m.PDFiumExt_GetFileWriterData(writer, p, size) !== size)
        throw new Error(t('Could not write the entire PDF.', 'PDF 写入不完整。'))
      return m.pdfium.HEAPU8.slice(p, p + size)
    })
  } finally {
    m.PDFiumExt_CloseFileWriter(writer)
  }
}

function execute(m: Engine, request: PdfRequest) {
  const { bytes } = request
  return withMemory(m, bytes.length, (ptr) => {
    m.pdfium.HEAPU8.set(bytes, ptr)
    const doc = m.FPDF_LoadMemDocument(ptr, bytes.length, '')
    if (!doc) throw new Error(t('Could not load this PDF.', '无法载入这份 PDF。'))
    try {
      if ('pageNumber' in request) return withPage(m, doc, request.pageNumber, (page) => read(m, page))
      const pages = new Map<number, Set<number>>()
      for (const { pageNumber, ids } of request.removals) {
        if (!ids.length) continue
        const all = pages.get(pageNumber) ?? new Set<number>()
        for (const id of ids) all.add(id)
        pages.set(pageNumber, all)
      }
      for (const [number, ids] of pages) withPage(m, doc, number, (page) => remove(m, page, ids))
      return save(m, doc)
    } finally {
      m.FPDF_CloseDocument(doc)
    }
  })
}

let library: Promise<Engine> | undefined
self.onmessage = async ({ data }: MessageEvent<PdfRequest>) => {
  try {
    const result = execute(await (library ??= initialize()), data)
    self.postMessage({ result } satisfies PdfResponse, {
      transfer: result instanceof Uint8Array ? [result.buffer] : [],
    })
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : t('Could not process the PDF text.', '无法处理 PDF 文字。'),
    } satisfies PdfResponse)
  }
}
