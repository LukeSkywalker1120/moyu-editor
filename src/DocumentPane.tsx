import { t } from './i18n'
import { lazy, Suspense, useEffect, useState } from 'react'
import {
  Printer,
  BookOpen,
  Code2,
  Ellipsis,
  FilePenLine,
  PencilLine,
  RefreshCw,
  Save,
  Star,
} from 'lucide-react'
import type { EditorView } from '@codemirror/view'
import type { PdfHandle } from './PdfEditor'
import { Editor, FormatTools } from './Editor'
import { Workflow } from './Workflow'
import type { Citation, PdfLinks } from './pdfLinks'
import { TextBuffer } from './buffer'
import { call, filename, objectUrl, type Entry } from './lib'
const PrintPreview = lazy(() => import('./PrintPreview'))
const Reader = lazy(() => import('./Reader'))
const PdfEditor = lazy(() => import('./PdfEditor'))

export type Document = {
  id?: number
  path: string
  kind: Entry['kind']
  buffer?: TextBuffer
  bytes?: Uint8Array
  pdf?: PdfHandle | null
  view?: EditorView
  citation?: Citation
  reviewing?: boolean
  marked?: boolean
  position?: [number, number]
  jump?: { line: number }
  error?: string
}
type Props = {
  doc: Document
  files: Entry[]
  active: boolean
  favorite: boolean
  action: (key: string) => void
  onLink: (target: string, offset?: number) => void
  pdfLinks?: PdfLinks
  refresh: () => void
  message: (s: string) => void
}

function Photo({ data, path }: { data: Uint8Array; path: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    const url = objectUrl(data, path)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [data, path])
  return (
    <div className="photo">
      <img src={src || undefined} alt={filename(path)} />
    </div>
  )
}

export default function DocumentPane({
  doc,
  files,
  active,
  favorite,
  action,
  onLink,
  pdfLinks,
  refresh,
  message,
}: Props) {
  const [view, setView] = useState<EditorView>()
  const [read, setRead] = useState(false)
  const [source, setSource] = useState(false)
  const [menu, setMenu] = useState(false)
  const [printing, setPrinting] = useState(false)
  const printTitle = t('Export Markdown to PDF', '将 Markdown 导出为 PDF')
  const closePrint = () => setPrinting(false)
  async function exportPdf(data: Uint8Array) {
    const ok = await call<boolean>('export_pdf', data)
    if (ok) message(t('PDF copy exported', '已导出 PDF 副本'))
    return ok
  }
  const { path, kind, buffer, bytes, jump } = doc
  const md = kind === 'markdown'
  useEffect(() => {
    if (active) {
      view?.requestMeasure()
      return
    }
    setMenu(false)
  }, [active, view])
  const busy = <div className="empty">{t('Opening…', '正在打开…')}</div>
  if (doc.error)
    return (
      <div className="empty">
        {doc.error}
        <button onClick={() => action('reload')}>{t('Retry', '重试')}</button>
      </div>
    )
  if (bytes && kind === 'pdf')
    return (
      <Suspense fallback={busy}>
        <PdfEditor
          ref={(ref) => {
            doc.pdf = ref
          }}
          path={path}
          bytes={bytes}
          links={pdfLinks!}
          onExport={exportPdf}
          onReviewDirty={(dirty) => {
            doc.reviewing = dirty
          }}
          onDirtyChange={(dirty) => {
            doc.marked = dirty
            refresh()
          }}
        />
      </Suspense>
    )
  if (bytes && kind === 'image') return <Photo data={bytes} path={path} />
  if (!buffer) return busy
  return (
    <>
      <div className="editbar">
        {md && !read ? (
          <FormatTools view={view} />
        ) : (
          <span className="mode-label">{md ? t('Reading view', '阅读模式') : filename(path)}</span>
        )}
        <div className="edit-actions push">
          {md && (
            <button
              className="icon"
              title={printTitle}
              aria-label={printTitle}
              onClick={() => setPrinting(true)}
            >
              <Printer size={17} />
            </button>
          )}
          <button
            className={'icon ' + (favorite ? 'favorite' : '')}
            title={favorite ? t('Remove from favorites', '取消收藏') : t('Add to favorites', '收藏')}
            onClick={() => action('star')}
          >
            <Star size={17} />
          </button>
          {md && (
            <button
              className={'icon ' + (read ? 'reading' : '')}
              title={read ? t('Back to editing', '返回编辑') : t('Reading view', '阅读模式')}
              onClick={() => setRead(!read)}
            >
              {read ? <PencilLine size={17} /> : <BookOpen size={17} />}
            </button>
          )}
          <button className="icon" title={t('More actions', '更多操作')} onClick={() => setMenu(!menu)}>
            <Ellipsis size={19} />
          </button>
          {menu && (
            <>
              <div className="dismiss" onClick={() => setMenu(false)} />
              <div className="popup more-menu" onClick={() => setMenu(false)}>
                {md && (
                  <button
                    onClick={() => {
                      setRead(false)
                      setSource(!source)
                    }}
                  >
                    <Code2 size={16} />
                    {source ? t('Live preview', '实时预览') : t('Source mode', '源码模式')}
                  </button>
                )}
                {md && (
                  <button onClick={() => setPrinting(true)}>
                    <Printer size={16} />
                    {t('Export PDF…', '导出 PDF…')}
                  </button>
                )}
                <button onClick={() => action('save')}>
                  <Save size={16} />
                  {t('Save', '保存')}
                </button>
                <button onClick={() => action('copy')}>
                  <FilePenLine size={16} />
                  {t('Save a copy', '另存为副本')}
                </button>
                <button onClick={() => action('rename')}>
                  <PencilLine size={16} />
                  {t('Rename', '重命名')}
                </button>
                <button onClick={() => action('reload')}>
                  <RefreshCw size={16} />
                  {t('Reload', '重新载入')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      {printing && (
        <Workflow title={printTitle} onCancel={closePrint}>
          <Suspense fallback={busy}>
            <PrintPreview text={buffer.text} path={path} onExport={exportPdf} onClose={closePrint} />
          </Suspense>
        </Workflow>
      )}
      {buffer.error && (
        <div className="warning">
          {buffer.error}
          <button onClick={() => action('copy')}>{t('Save a copy', '另存副本')}</button>
          <button onClick={() => action('reload')}>{t('Reload', '重新载入')}</button>
        </div>
      )}
      <div className="editor-wrapper" style={{ display: read ? 'none' : 'flex' }}>
        <Editor
          files={files}
          mode={!md ? 'plain' : source ? 'source' : 'live'}
          path={path}
          text={buffer.text}
          jump={jump}
          onView={(v) => {
            doc.view = v
            setView(v)
          }}
          onChange={(value) => buffer.edit(value)}
          onLink={onLink}
          onPosition={(row, col) => {
            doc.position = [row, col]
            refresh()
          }}
        />
      </div>
      {read && (
        <Suspense fallback={busy}>
          <Reader path={path} text={buffer.text} onLink={onLink} jump={jump} />
        </Suspense>
      )}
    </>
  )
}
