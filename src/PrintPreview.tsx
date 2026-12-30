import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  TriangleAlert,
} from 'lucide-react'
import { title } from './lib'
import { t } from './i18n'
import { openPdf, usePdfTask } from './pdfSource'
import PdfEvidence from './PdfEvidence'
import { printNote } from './print'
import './print.css'

type Props = {
  text: string
  path: string
  onClose: () => void
  onExport: (bytes: Uint8Array) => Promise<boolean>
}
export default function PrintPreview({ text, path, onClose, onExport }: Props) {
  const [size, setSize] = useState(11)
  const [breakSections, setSections] = useState(false)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [saving, setSaving] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const { value: result, error: layoutError } = usePdfTask(
    async (signal) => {
      const data = await printNote(text, path, size, breakSections, signal)
      const pdf = await openPdf(data.bytes.slice(), signal)
      return { ...data, pdf }
    },
    [size, text, path, breakSections],
    100,
  )
  useLayoutEffect(() => {
    setError('')
    if (result) setPage((n) => Math.min(n, result.pages))
  }, [result])
  useEffect(() => {
    stage.current?.scrollTo(0, 0)
  }, [page, result])
  async function save() {
    if (!result || saving) return
    setSaving(true)
    setError('')
    try {
      if (await onExport(result.bytes)) onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }
  const previous = t('Previous page', '上一页'),
    next = t('Next page', '下一页')
  return (
    <div className="print-preview">
      <div className="print-head">
        <button type="button" onClick={onClose}>
          <ArrowLeft size={16} />
          {t('Back to note', '返回笔记')}
        </button>
        <strong className="ellipsis">{title(path)}</strong>
        <button
          className="print-save"
          data-workflow-save
          type="button"
          disabled={saving || !result}
          onClick={save}
        >
          <Download size={16} />
          {saving ? t('Saving…', '正在保存…') : t('Save PDF', '保存 PDF')}
        </button>
      </div>
      <div className="print-main">
        <div className="print-paper">
          <div className="print-navigation">
            <button
              type="button"
              title={previous}
              aria-label={previous}
              disabled={page <= 1 || !result}
              onClick={() => setPage((n) => n - 1)}
            >
              <ChevronLeft size={17} />
            </button>
            <span>{result ? page + ' / ' + result.pages : '—'}</span>
            <button
              type="button"
              title={next}
              aria-label={next}
              disabled={!result || page >= result.pages}
              onClick={() => setPage((n) => n + 1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="print-pages" ref={stage}>
            {result ? (
              <PdfEvidence pdf={result.pdf} page={page} />
            ) : (
              <div className="print-wait" role="status">
                {layoutError?.message || t('Laying out pages…', '正在排版…')}
              </div>
            )}
          </div>
        </div>
        <div className="print-options">
          <h2>
            <FileText size={17} />
            {t('Page setup', '页面设置')}
          </h2>
          <div className="print-setting">
            <span>{t('Paper', '纸张')}</span>
            <b>A4 · 210 × 297 mm</b>
          </div>
          <label className="print-setting">
            {t('Body text', '正文字号')}
            <select disabled={saving} value={size} onChange={(e) => setSize(Number(e.target.value))}>
              {[9, 10, 11, 12, 13, 14].map((n) => (
                <option key={n} value={n}>
                  {n} pt
                </option>
              ))}
            </select>
          </label>
          <label className="print-toggle">
            <input
              type="checkbox"
              disabled={saving}
              checked={breakSections}
              onChange={(e) => setSections(e.target.checked)}
            />
            {t('Start each H2 section on a new page', '每个二级标题另起一页')}
          </label>
          {result && (
            <div className="print-checks" aria-live="polite">
              <h2>{t('Layout checks', '排版检查')}</h2>
              {result.warnings.map((w) => (
                <p className="print-warning" key={w}>
                  <TriangleAlert size={15} />
                  {w}
                </p>
              ))}
              <p>
                <Check size={15} />
                {t(
                  `Pages  ${result.pages}　·　Headings  ${result.headings}`,
                  `共 ${result.pages} 页 · ${result.headings} 个标题`,
                )}
              </p>
              {result.tables && (
                <p>
                  <Check size={15} />
                  {result.repeats
                    ? t(
                        `Table headers repeated on ${result.repeats} pages`,
                        `跨页表格已重复表头，共 ${result.repeats} 页`,
                      )
                    : t('Table rows kept together', '表格行保持完整')}
                </p>
              )}
              {result.sized > 0 && (
                <p>
                  <Check size={15} />
                  {t(`Images scaled to fit · ${result.sized}`, `图片已等比缩放，共 ${result.sized} 张`)}
                </p>
              )}
              {result.notices.map((n, i) => (
                <button key={i} type="button" onClick={() => setPage(n.page)}>
                  {t('Page ', '第 ') + n.page + t(' · ', ' 页 · ') + n.message}
                </button>
              ))}
              {error && (
                <p role="alert" className="print-warning">
                  {error}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
