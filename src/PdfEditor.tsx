import { t } from './i18n'
import {
  forwardRef,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { PointerEvent } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileMinus2,
  Hand,
  Highlighter,
  Minus,
  MoveLeft,
  MoveHorizontal,
  MoveRight,
  Plus,
  PencilLine,
  Redo2,
  RotateCw,
  Type,
  Undo2,
  X,
} from 'lucide-react'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { replaceText, type Replacement, type Changes } from './pdfText'
import PdfTextLayer from './PdfTextLayer'
import './pdf.css'

GlobalWorkerOptions.workerSrc = workerUrl

export type PdfHandle = { save: () => Promise<boolean> }

type Props = {
  path: string
  bytes: Uint8Array
  onExport: (bytes: Uint8Array) => Promise<boolean>
  onDirtyChange: (dirty: boolean) => void
}

type Point = { x: number; y: number }
type Mark = Point & {
  rotation: number
  width: number
  height: number
  image?: string
}
type Tool = 'pan' | 'highlight' | 'text' | 'edit'
type PageAction = 'rotate' | 'remove' | 'earlier' | 'later'
type Edit = { index: number } & (
  { type: PageAction } | { type: 'mark'; mark: Mark } | { type: 'replace'; value: Replacement }
)
type Sheet = { source: number; turn: number; marks: Mark[]; changes: Changes }

// Page indexes in edits refer to the order at that step of the undo history.
// The immutable source number always points back to the original PDF.
function layout(count: number, edits: Edit[]) {
  const pages: Sheet[] = Array.from({ length: count }, (_, i) => ({
    source: i + 1,
    turn: 0,
    marks: [],
    changes: new Map(),
  }))
  for (const edit of edits) {
    const page = pages[edit.index]
    if (edit.type === 'mark') page.marks.push(edit.mark)
    else if (edit.type === 'replace') {
      const { line, text } = edit.value
      if (text === line.original) page.changes.delete(line.ids[0])
      else page.changes.set(line.ids[0], edit.value)
    } else if (edit.type === 'rotate') page.turn = (page.turn + 90) % 360
    else {
      pages.splice(edit.index, 1)
      if (edit.type !== 'remove') pages.splice(edit.index + shift(edit.type), 0, page)
    }
  }
  return pages
}

function shift(action: Edit['type']) {
  return action === 'earlier' ? -1 : action === 'later' ? 1 : 0
}

const tools = [
  { id: 'pan', icon: Hand, label: t('Pan', '拖动页面') },
  { id: 'highlight', icon: Highlighter, label: t('Highlight', '高亮') },
  { id: 'text', icon: Type, label: t('Text annotation', '文字批注') },
] as const

// Coordinates always use the displayed PDF viewport at scale 1, independent
// of zoom, device pixel ratio, page rotation and the PDF's crop box.
function rectangle(rotation: number, a: Point, b: Point): Mark {
  return {
    rotation,
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  }
}

function markStyle(mark: Mark, view: PageViewport, scale: number) {
  const turn = (view.rotation - mark.rotation + 360) % 360
  // Rotate the original top-left corner together with the mark's contents.
  let { x, y } = mark
  if (turn === 90) [x, y] = [view.width - y, x]
  else if (turn === 180) [x, y] = [view.width - x, view.height - y]
  else if (turn === 270) [x, y] = [y, view.height - x]
  return {
    left: x * scale,
    top: y * scale,
    width: mark.width * scale,
    height: mark.height * scale,
    transform: `rotate(${turn}deg)`,
  }
}

// Store the same high-resolution transparent stamp for display and export.
// This keeps CJK text legible even on machines without the author's fonts.
function textStamp(view: PageViewport, at: Point, text: string): Mark {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const font = '500 13px system-ui, sans-serif'
  ctx.font = font
  const lines = ['']
  for (const char of text) {
    const i = lines.length - 1
    if (lines[i] && ctx.measureText(lines[i] + char).width > Math.min(320, view.width - 8)) {
      lines.push(char)
    } else {
      lines[i] += char
    }
  }
  const width = Math.ceil(Math.max(...lines.map((line) => ctx.measureText(line).width))) + 8
  const height = lines.length * 19 + 4
  canvas.width = width * 3
  canvas.height = height * 3
  ctx.scale(3, 3)
  ctx.font = font
  ctx.fillStyle = 'rgba(255,255,255,.86)'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#4534bb'
  lines.forEach((line, i) => ctx.fillText(line, 4, 16 + 19 * i))
  const ratio = Math.min(1, view.width / width, view.height / height)
  return {
    rotation: view.rotation,
    image: canvas.toDataURL('image/png'),
    x: Math.min(at.x, view.width - width * ratio),
    y: Math.min(at.y, view.height - height * ratio),
    width: width * ratio,
    height: height * ratio,
  }
}

async function exportPdf(bytes: Uint8Array, pdf: PDFDocumentProxy, edits: Edit[]) {
  if (!edits.length) return bytes.slice()
  const { PDFDocument, rgb, degrees, BlendMode } = await import('pdf-lib')
  const sheets = layout(pdf.numPages, edits)
  const original = await PDFDocument.load(await replaceText(bytes, sheets), { updateMetadata: false })
  let output = original
  if (sheets.length !== pdf.numPages || sheets.some((s, i) => s.source !== i + 1)) {
    // Rebuild the selected pages so removed pages are not left in the PDF object tree.
    output = await PDFDocument.create()
    const pages = await output.copyPages(
      original,
      sheets.map((s) => s.source - 1),
    )
    for (const page of pages) output.addPage(page)
  }
  for (const [i, sheet] of sheets.entries()) {
    if (!sheet.turn && !sheet.marks.length) continue
    const page = output.getPage(i)
    const source = await pdf.getPage(sheet.source)
    if (sheet.turn) page.setRotation(degrees((source.rotate + sheet.turn) % 360))
    for (const mark of sheet.marks) {
      const view = source.getViewport({ scale: 1, rotation: mark.rotation })
      const [x, y] = view.convertToPdfPoint(mark.x, mark.y + mark.height)
      const box = {
        x,
        y,
        rotate: degrees(view.rotation),
        width: mark.width / view.userUnit,
        height: mark.height / view.userUnit,
      }
      if (mark.image) {
        page.drawImage(await output.embedPng(mark.image), box)
      } else {
        page.drawRectangle({
          ...box,
          color: rgb(1, 0.84, 0.22),
          opacity: 0.55,
          blendMode: BlendMode.Multiply,
        })
      }
    }
  }
  return output.save({ updateFieldAppearances: false })
}

function openPdf(bytes: Uint8Array) {
  const assets = new URL('./pdfjs/', document.baseURI).href
  return getDocument({
    data: bytes,
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/',
  })
}
const PdfEditor = forwardRef<PdfHandle, Props>(function PdfEditor(props, ref) {
  const { bytes, path } = props
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [error, setError] = useState('')

  useEffect(() => {
    setPdf(undefined)
    setError('')
    let alive = true
    // PDF.js transfers its input to the worker. Keep the original bytes for editing.
    const task = openPdf(bytes.slice())
    task.promise
      .then((doc) => {
        if (alive) setPdf(doc)
      })
      .catch((err) => {
        if (alive)
          setError(
            err.name === 'PasswordException'
              ? t(
                  'This PDF requires a password. Unlock it before opening it in Moyu.',
                  '此 PDF 需要密码，请先解密再打开。',
                )
              : t(
                  'Could not open this PDF. Check that the file is complete and valid.',
                  '无法打开此 PDF，请确认文件完整且格式正确。',
                ),
          )
      })
    return () => {
      alive = false
      void task.destroy()
    }
  }, [bytes])

  if (pdf) return <PdfPages {...props} pdf={pdf} ref={ref} />
  return (
    <div className="pdf-message" role="status" title={path}>
      {error || t('Opening PDF…', '正在打开 PDF…')}
    </div>
  )
})

const PdfPages = forwardRef<PdfHandle, Props & { pdf: PDFDocumentProxy }>(function PdfPages(
  { bytes, path, pdf, onExport, onDirtyChange },
  ref,
) {
  const stage = useRef<HTMLDivElement>(null)
  const canvasHost = useRef<HTMLDivElement>(null)
  const [stageWidth, setStageWidth] = useState(0)
  const [pageNo, setPageNo] = useState(1)
  const [page, setPage] = useState<PDFPageProxy>()
  const [zoom, setZoom] = useState<number | null>(null)
  const [tool, setTool] = useState<Tool>('pan')
  const [edits, setEdits] = useState<Edit[]>([])
  const [saved, setSaved] = useState<Edit[]>([])
  const [redoStack, setRedoStack] = useState<Edit[]>([])
  const [draft, setDraft] = useState<{ at: Point; text: string }>()
  const [replacement, setReplacement] = useState<Replacement>()
  const [hint, setHint] = useState('')
  const [rendered, setRendered] = useState('')
  const [preview, setPreview] = useState<Mark>()
  const start = useRef<Point | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [renderError, setRenderError] = useState('')
  const sheets = useMemo(() => layout(pdf.numPages, edits), [pdf.numPages, edits])
  const { source, turn, marks, changes } = sheets[pageNo - 1]
  const pendingChange =
    replacement &&
    replacement.text !== (changes.get(replacement.line.ids[0])?.text ?? replacement.line.original)
  // A mark or a zoom change shouldn't trigger font embedding and a new PDF parse.
  const textKey = JSON.stringify([source, ...[...changes].map(([id, v]) => [id, v.text])])
  const [modified, setModified] = useState<{ key: string; page: PDFPageProxy }>()
  const visiblePage = changes.size ? (modified?.key === textKey ? modified.page : undefined) : page
  const rotation = ((page?.rotate ?? 0) + turn) % 360
  const view = page?.pageNumber === source ? page.getViewport({ scale: 1, rotation }) : undefined
  const fit = view && stageWidth ? stageWidth / view.width : 1
  const scale = zoom ?? fit
  const dirty =
    !!pendingChange ||
    !!draft?.text.trim() ||
    edits.length !== saved.length ||
    edits.some((edit, i) => edit !== saved[i])

  const reportChange = useEffectEvent(onDirtyChange)
  useEffect(() => {
    reportChange(dirty)
  }, [dirty])

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setStageWidth(entry.contentRect.width)
    })
    observer.observe(stage.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let disposed = false
    let loaded: PDFPageProxy | undefined
    setRenderError('')
    stage.current!.scrollTo(0, 0)
    pdf
      .getPage(source)
      .then((result) => {
        if (disposed) return
        loaded = result
        setPage(result)
      })
      .catch(() => {
        if (!disposed) setRenderError(t('Could not load this page.', '无法加载此页。'))
      })
    return () => {
      disposed = true
      loaded?.cleanup()
    }
  }, [pdf, source])

  // Once the edit is committed, preview the actual rewritten content stream.
  // While typing, the in-page input updates without rebuilding the PDF.
  useEffect(() => {
    setModified(undefined)
    setRenderError('')
    if (!changes.size) return
    let alive = true
    let task: ReturnType<typeof openPdf> | undefined
    const id = setTimeout(async () => {
      try {
        const updated = await replaceText(bytes, [{ source, changes }])
        if (!alive) return
        task = openPdf(updated)
        const result = await (await task.promise).getPage(source)
        if (alive) setModified({ key: textKey, page: result })
      } catch (e) {
        if (alive)
          setRenderError(
            e instanceof Error
              ? e.message
              : t('Could not preview the changes. Undo and try again.', '无法预览修改，请撤销后重试。'),
          )
      }
    }, 60)
    return () => {
      alive = false
      clearTimeout(id)
      void task?.destroy()
    }
  }, [bytes, textKey])

  useEffect(() => {
    if (!visiblePage || visiblePage.pageNumber !== source || !canvasHost.current || !view) return
    setRenderError('')
    const viewport = visiblePage.getViewport({ scale, rotation })
    // Limit backing-store memory even for large engineering drawings.
    const dpr = Math.min(
      window.devicePixelRatio || 1,
      8192 / Math.max(viewport.width, viewport.height),
      Math.sqrt(12_000_000 / (viewport.width * viewport.height)),
    )
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.floor(viewport.width * dpr))
    canvas.height = Math.max(1, Math.floor(viewport.height * dpr))
    const render = visiblePage.render({ canvas, viewport, transform: [dpr, 0, 0, dpr, 0, 0] })
    let disposed = false
    render.promise
      .then(() => {
        if (!disposed) {
          canvasHost.current?.replaceChildren(canvas)
          setRendered(textKey)
        }
      })
      .catch(() => {
        if (!disposed)
          setRenderError(
            t('Could not render this page. Try zooming out.', '此页渲染失败，请尝试缩小页面。'),
          )
      })
    return () => {
      disposed = true
      render.cancel()
    }
  }, [page, visiblePage, source, scale, rotation, textKey])

  function record(edit: Edit, previous = edits) {
    const next = [...previous, edit]
    setEdits(next)
    setRedoStack([])
    return next
  }

  function commitDraft() {
    if (replacement) {
      setReplacement(undefined)
      return pendingChange ? record({ index: pageNo - 1, type: 'replace', value: replacement }) : edits
    }
    const text = draft?.text.trim()
    setDraft(undefined)
    return draft && text && view
      ? record({ index: pageNo - 1, type: 'mark', mark: textStamp(view, draft.at, text) })
      : edits
  }

  function cancelDrag() {
    setPreview(undefined)
    start.current = null
  }

  function goTo(n: number) {
    if (!Number.isInteger(n) || n < 1 || n > sheets.length || n === pageNo) return
    cancelDrag()
    commitDraft()
    setPageNo(n)
  }

  function changePage(type: PageAction) {
    cancelDrag()
    const snapshot = commitDraft()
    record({ index: pageNo - 1, type }, snapshot)
    const count = sheets.length - (type === 'remove' ? 1 : 0)
    setPageNo(Math.min(count, pageNo + shift(type)))
    stage.current?.scrollTo(0, 0)
  }

  function history(redo: boolean) {
    const last = (redo ? redoStack : edits).at(-1)
    if (!last || draft || replacement) return
    cancelDrag()
    setPageNo(
      redo
        ? Math.min(last.index + 1 + shift(last.type), sheets.length - (last.type === 'remove' ? 1 : 0))
        : last.index + 1,
    )
    if (redo) {
      setEdits([...edits, last])
      setRedoStack(redoStack.slice(0, -1))
    } else {
      setEdits(edits.slice(0, -1))
      setRedoStack([...redoStack, last])
    }
  }

  async function save() {
    if (saving) return false
    setSaving(true)
    setError('')
    try {
      const snapshot = commitDraft()
      const done = await onExport(await exportPdf(bytes, pdf, snapshot))
      if (done) setSaved(snapshot)
      return done
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : typeof err === 'string'
            ? err
            : t(
                'Export failed. Check that the PDF is unlocked and the folder is writable.',
                '导出失败，请检查 PDF 是否加密，以及保存位置是否可写。',
              ),
      )
      return false
    } finally {
      setSaving(false)
    }
  }
  useImperativeHandle(ref, () => ({ save }))

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (
      !stage.current?.offsetWidth ||
      event.defaultPrevented ||
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement
    )
      return
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
      history(event.shiftKey)
    } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
      goTo(pageNo - 1)
    } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
      goTo(pageNo + 1)
    } else if (event.key === 'Escape') {
      cancelDrag()
      setTool('pan')
      setDraft(undefined)
    } else return
    event.preventDefault()
  })

  useEffect(() => {
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  function point(e: PointerEvent<HTMLDivElement>): Point {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * view!.width,
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) * view!.height,
    }
  }

  function begin(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary) return
    if (tool === 'edit') return
    const at = point(e)
    if (tool === 'text') {
      commitDraft()
      setDraft({ at, text: '' })
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    const el = stage.current!
    start.current = tool === 'pan' ? { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop } : at
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    if (!start.current || !e.isPrimary) return
    if (tool === 'pan') {
      stage.current!.scrollTo(start.current.x - e.clientX, start.current.y - e.clientY)
    } else {
      setPreview(rectangle(rotation, start.current, point(e)))
    }
  }

  function end(e: PointerEvent<HTMLDivElement>) {
    if (!start.current || !e.isPrimary) return
    if (tool === 'highlight') {
      const box = rectangle(rotation, start.current, point(e))
      if (box.width >= 2 && box.height >= 2) record({ index: pageNo - 1, type: 'mark', mark: box })
    }
    cancelDrag()
  }

  function changeZoom(factor: number) {
    setZoom(Math.min(6, Math.max(0.1, Math.round(scale * factor * 100) / 100)))
  }

  return (
    <div className="pdf-editor" aria-label={path}>
      <div className="pdf-toolbar" role="toolbar" aria-label={t('PDF tools', 'PDF 工具')}>
        <button
          title={t('Previous page', '上一页')}
          disabled={pageNo === 1}
          onClick={() => goTo(pageNo - 1)}
        >
          <ChevronLeft />
        </button>
        <input
          key={pageNo}
          aria-label={t('Page number', '页码')}
          defaultValue={pageNo}
          inputMode="numeric"
          style={{ width: Math.max(32, String(sheets.length).length * 9 + 12) }}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => {
            goTo(Number(e.target.value))
            e.target.value = String(pageNo)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.value = String(pageNo)
            if (['Enter', 'Escape'].includes(e.key)) e.currentTarget.blur()
          }}
        />
        <span className="pdf-total">/ {sheets.length}</span>
        <button
          title={t('Next page', '下一页')}
          disabled={pageNo === sheets.length}
          onClick={() => goTo(pageNo + 1)}
        >
          <ChevronRight />
        </button>
        <span className="pdf-divider" />
        <button title={t('Zoom out', '缩小')} disabled={scale <= 0.1} onClick={() => changeZoom(1 / 1.2)}>
          <Minus />
        </button>
        <button className="pdf-scale" title={t('Actual size', '原始大小')} onClick={() => setZoom(1)}>
          {Math.round(scale * 100)}%
        </button>
        <button title={t('Zoom in', '放大')} disabled={scale >= 6} onClick={() => changeZoom(1.2)}>
          <Plus />
        </button>
        <button
          title={t('Fit to width', '适合宽度')}
          aria-pressed={zoom === null}
          onClick={() => setZoom(null)}
        >
          <MoveHorizontal />
        </button>
        <span className="pdf-divider" />
        <button
          className="pdf-edit-tool"
          title={t('Edit text', '编辑原文')}
          aria-pressed={tool === 'edit'}
          onClick={() => {
            commitDraft()
            cancelDrag()
            setTool(tool === 'edit' ? 'pan' : 'edit')
          }}
        >
          <PencilLine />
          <span>{t('Edit text', '编辑原文')}</span>
        </button>
        {tools.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            title={label}
            aria-pressed={tool === id}
            onClick={() => {
              commitDraft()
              cancelDrag()
              setTool(id)
            }}
          >
            <Icon />
          </button>
        ))}
        <span className="pdf-divider" />
        <button title={t('Rotate clockwise', '顺时针旋转')} onClick={() => changePage('rotate')}>
          <RotateCw />
        </button>
        <button
          title={t('Move page earlier', '前移一页')}
          disabled={pageNo === 1}
          onClick={() => changePage('earlier')}
        >
          <MoveLeft />
        </button>
        <button
          title={t('Move page later', '后移一页')}
          disabled={pageNo === sheets.length}
          onClick={() => changePage('later')}
        >
          <MoveRight />
        </button>
        <button
          title={t('Delete page', '删除当前页')}
          className="pdf-remove"
          disabled={sheets.length === 1}
          onClick={() => changePage('remove')}
        >
          <FileMinus2 />
        </button>
        <span className="pdf-divider" />
        <button
          title={t('Undo', '撤销')}
          disabled={(!edits.length && !pendingChange) || !!draft}
          onClick={() => history(false)}
        >
          <Undo2 />
        </button>
        <button
          title={t('Redo', '重做')}
          disabled={!redoStack.length || !!draft}
          onClick={() => history(true)}
        >
          <Redo2 />
        </button>
        <button
          className="pdf-export"
          title={t('Export copy', '导出 PDF 副本')}
          disabled={saving}
          onClick={save}
        >
          <Download />
          <span>{saving ? t('Exporting…', '导出中…') : t('Export copy', '导出副本')}</span>
        </button>
      </div>
      {error && (
        <div className="pdf-error" role="alert">
          {error}
          <button title={t('Dismiss', '关闭提示')} onClick={() => setError('')}>
            <X />
          </button>
        </div>
      )}
      <div className="pdf-stage" ref={stage}>
        {renderError && (
          <div className="pdf-message" role="alert">
            {renderError}
          </div>
        )}
        {view ? (
          <div
            className="pdf-paper"
            data-tool={tool}
            style={{ width: view.width * scale, height: view.height * scale }}
            onPointerDown={begin}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={cancelDrag}
            onLostPointerCapture={cancelDrag}
          >
            <div
              className="pdf-canvas"
              key={rotation}
              ref={canvasHost}
              aria-label={t(`Page ${pageNo}`, `第 ${pageNo} 页`)}
            />
            <PdfTextLayer
              key={source}
              view={view}
              scale={scale}
              source={source}
              bytes={bytes}
              changes={changes}
              enabled={tool === 'edit'}
              pending={rendered !== textKey}
              draft={replacement}
              onDraft={setReplacement}
              onCommit={commitDraft}
              onHint={setHint}
            />
            {(preview ? [...marks, preview] : marks).map((m, i) => (
              <div
                key={i}
                className={m.image ? 'pdf-stamp' : 'pdf-highlight'}
                style={markStyle(m, view, scale)}
              >
                {m.image && <img alt={t('Text annotation', '文字批注')} src={m.image} />}
              </div>
            ))}
            {draft && (
              <span
                className="pdf-anchor"
                style={{ left: draft.at.x * scale, top: draft.at.y * scale }}
              />
            )}
          </div>
        ) : (
          !renderError && <div className="pdf-message">{t('Loading…', '正在加载…')}</div>
        )}
      </div>
      {draft ? (
        <form
          className="pdf-draft"
          onSubmit={(e) => {
            e.preventDefault()
            commitDraft()
          }}
        >
          <input
            autoFocus
            aria-label={t('Text annotation', '文字批注')}
            placeholder={t('Type a note and press Enter', '输入批注，按回车添加')}
            maxLength={150}
            value={draft.text}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.nativeEvent.isComposing) setDraft(undefined)
            }}
          />
          <button title={t('Add annotation', '添加批注')} type="submit" disabled={!draft.text.trim()}>
            <Check />
          </button>
          <button title={t('Cancel', '取消')} type="button" onClick={() => setDraft(undefined)}>
            <X />
          </button>
        </form>
      ) : (
        tool !== 'pan' && (
          <div className="pdf-hint">
            {tool === 'edit'
              ? replacement
                ? t(
                    'Enter to apply · Esc to cancel · Long text shrinks to fit',
                    '回车确认 · Esc 取消 · 长文字自动缩小',
                  )
                : hint
              : tool === 'text'
                ? t('Click the page to add a note.', '单击页面添加文字批注')
                : t('Drag to highlight an area.', '拖动鼠标高亮选区')}
          </div>
        )
      )}
    </div>
  )
})

export default PdfEditor
