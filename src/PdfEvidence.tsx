import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readPdfPage, spanStyle } from './pdfSource'
import type { PdfHit } from './pdfSearch'
import { t } from './i18n'

// Render off-screen so a cancelled render can never overwrite a later page.
export function renderPage(page: PDFPageProxy, viewport: PageViewport) {
  const dpr = Math.min(
    window.devicePixelRatio || 1,
    8192 / Math.max(viewport.width, viewport.height),
    Math.sqrt(12_000_000 / (viewport.width * viewport.height)),
  )
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(viewport.width * dpr))
  canvas.height = Math.max(1, Math.floor(viewport.height * dpr))
  const task = page.render({ canvas, viewport, transform: [dpr, 0, 0, dpr, 0, 0] })
  return { canvas, task }
}

type Spans = Awaited<ReturnType<typeof readPdfPage>>

export function HitLayer({
  page,
  view,
  hit,
  onPick,
  onHint,
}: {
  page: PDFPageProxy
  view: PageViewport
  hit?: PdfHit
  onPick?: (hit: PdfHit) => void
  onHint?: (s: string) => void
}) {
  const [data, setData] = useState<{ page: PDFPageProxy; spans: Spans }>()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let active = true
    readPdfPage(page)
      .then((spans) => {
        if (!active) return
        setData({ page, spans })
        if (!spans.length) onHint?.(t('No selectable text on this page.', '此页没有可引用的文字。'))
      })
      .catch(() => {
        if (active) onHint?.(t('Could not read this page.', '无法提取此页文字。'))
      })
    return () => {
      active = false
    }
  }, [page, onHint])
  useEffect(() => {
    if (onHint && hit && ref.current) ref.current.scrollIntoView({ block: 'center', inline: 'center' })
  }, [hit, data, !!onHint])
  if (data?.page !== page) return null
  if (onPick)
    return (
      <>
        {data.spans.map((s, i) => (
          <button
            key={i}
            type="button"
            className="pdf-quote-target"
            title={s.text}
            aria-label={s.text}
            style={spanStyle(view, s)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onPick({ text: s.text, page: page.pageNumber, line: i + 1 })}
          />
        ))}
      </>
    )
  const match = hit?.page === page.pageNumber && data.spans[hit.line - 1]
  return match ? <div ref={ref} className="pdf-highlight pdf-hit" style={spanStyle(view, match)} /> : null
}

export default function PdfEvidence({
  pdf,
  page,
  hit,
}: {
  pdf: PDFDocumentProxy
  page: number
  hit?: PdfHit
}) {
  const host = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState<PDFPageProxy>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    let rendering: ReturnType<typeof renderPage> | undefined
    setShown(undefined)
    setError(false)
    host.current!.replaceChildren()
    pdf
      .getPage(page)
      .then(async (sheet) => {
        if (!active) return
        const scale = Math.min(2, 1100 / Math.max(1, sheet.getViewport({ scale: 1 }).width))
        rendering = renderPage(sheet, sheet.getViewport({ scale }))
        await rendering.task.promise
        if (active) {
          host.current?.replaceChildren(rendering.canvas)
          setShown(sheet)
        }
      })
      .catch(() => {
        if (active) setError(true)
      })
    return () => {
      active = false
      rendering?.task.cancel()
    }
  }, [page, pdf])
  return (
    <div className="pdf-evidence">
      <div ref={host} />
      {!shown && (
        <span>{error ? t('Preview unavailable', '无法预览此页') : t('Loading…', '正在加载…')}</span>
      )}
      {shown && hit && <HitLayer page={shown} view={shown.getViewport({ scale: 1 })} hit={hit} />}
    </div>
  )
}
