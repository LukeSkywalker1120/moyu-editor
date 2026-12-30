import { useEffect, useEffectEvent, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, FilePlus2, X } from 'lucide-react'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { filename } from './lib'
import { quoteLink, quoteTarget, type Citation, type PdfLinks } from './pdfLinks'
import { makeQuote, locateQuote, type PdfHit } from './pdfSearch'
import { readPdf, readPdfPage, usePdfTask } from './pdfSource'
import { t } from './i18n'

type Props = { path: string; links: PdfLinks; close: () => void }

const badName = t(
  'Rename the PDF or folder to remove #, | and square brackets before linking.',
  '请先去掉 PDF 名称或文件夹中的 #、| 和方括号。',
)
function Dismiss({ close }: Pick<Props, 'close'>) {
  return (
    <button className="icon" title={t('Close', '关闭')} onClick={close}>
      <X size={16} />
    </button>
  )
}

export function CreateCitation({
  page,
  hit,
  path,
  links,
  close,
}: Props & { page: PDFPageProxy; hit: PdfHit }) {
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [selected, select] = useState('')
  const note = links.notes.includes(selected) ? selected : links.notes[0]
  useEffect(() => {
    let alive = true
    setSaved(false)
    setLink('')
    setError('')
    readPdfPage(page)
      .then((spans) => {
        if (!alive) return
        const lines = spans.map((s) => s.text)
        const quote = makeQuote([lines], { ...hit, page: 1 })
        const value = quoteLink(path, { ...quote, page: hit.page })
        if (!value) setError(badName)
        setLink(value)
      })
      .catch(() => {
        if (alive) setError(t('Could not read that line.', '无法读取这行文字。'))
      })
    return () => {
      alive = false
    }
  }, [page, path, hit])
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setSaved(true)
      setError('')
    } catch {
      setError(t('Copy the selected link with ⌘C or Ctrl+C.', '请按 ⌘C 或 Ctrl+C 复制选中的链接。'))
      const input = document.querySelector<HTMLInputElement>('.pdf-cite-bar input')
      input?.focus()
      input?.select()
    }
  }
  function insert() {
    try {
      links.insert(note, link)
      close()
    } catch (e) {
      setError(String(e))
    }
  }
  return (
    <div className="pdf-cite-bar">
      <div className="pdf-cite-context">
        <strong className="ellipsis" title={hit.text}>
          {hit.text}
        </strong>
        <span>
          {t('The link includes this line and nearby text.', '链接会保留这行文字和部分上下文。')}
        </span>
        {error && <span role="alert">{error}</span>}
        <input
          aria-label={t('Citation link', '引文链接')}
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
        />
      </div>
      <button onClick={copy} disabled={!link}>
        {saved ? <Check size={15} /> : <Copy size={15} />}
        {saved ? t('Copied', '已复制') : t('Copy link', '复制链接')}
      </button>
      {note && (
        <>
          <select
            aria-label={t('Open note', '已打开的笔记')}
            value={note}
            onChange={(e) => select(e.target.value)}
          >
            {links.notes.map((p) => (
              <option value={p} key={p}>
                {p}
              </option>
            ))}
          </select>
          <button className="pdf-action" disabled={!link} onClick={insert}>
            <FilePlus2 size={15} />
            {t('Append to note', '追加到笔记')}
          </button>
        </>
      )}
      <Dismiss close={close} />
    </div>
  )
}

export function FollowCitation({
  path,
  links,
  request,
  pdf,
  show,
  highlighted,
  close,
}: Props & {
  request: Citation
  pdf: PDFDocumentProxy
  show: (hit: PdfHit) => void
  highlighted?: PdfHit
}) {
  const [selected, select] = useState(0)
  const [error, setError] = useState('')
  const { quote } = request
  const { value: result, error: readError } = usePdfTask(
    async (signal) => {
      const pages = await readPdf(pdf, signal)
      return { ...locateQuote(pages, quote), pages }
    },
    [request, pdf],
  )
  const hit = result?.hits[selected]
  const reveal = useEffectEvent(show)
  useEffect(() => {
    select(0)
    setError('')
  }, [request, pdf])
  useEffect(() => {
    if (hit) reveal(hit)
  }, [hit])
  const target = result && hit ? quoteTarget(path, makeQuote(result.pages, hit)) : ''
  function confirm() {
    try {
      links.update(request, target)
      close()
    } catch (e) {
      setError(String(e))
    }
  }
  let status = t('Looking for the quoted text…', '正在寻找引文…')
  if (readError) status = t('Could not read PDF text.', '无法读取 PDF 文字。')
  if (result) {
    if (!hit)
      status = t(
        'Quote not found. The text may have changed or been removed.',
        '没找到引文，内容可能已改写或删除。',
      )
    else if (result.status === 'approximate')
      status = t('Possible rewrite. Check before updating.', '可能改写过，请先核实。')
    else if (result.status === 'ambiguous')
      status = t(
        'Several possible locations. Check the highlighted line.',
        '找到多个可能位置，请核对高亮文字。',
      )
    else if (hit.page !== quote.page)
      status = t(
        `Moved from p. ${quote.page} to p. ${hit.page}`,
        `已从第 ${quote.page} 页移到第 ${hit.page} 页`,
      )
    else status = t(`Quote found on p. ${hit.page}`, `已在第 ${hit.page} 页找到引文`)
  }
  return (
    <div className="pdf-cite-bar">
      <div className="pdf-cite-context" aria-live="polite">
        <strong>
          {filename(request.note)} · {status}
        </strong>
        <span className="ellipsis" title={quote.text}>
          {t('Original', '原文')}　{quote.text}
        </span>
        {hit && (
          <span className="ellipsis" title={hit.text}>
            {t(`Page ${hit.page}`, `第 ${hit.page} 页`)}　{hit.text}
          </span>
        )}
        {(error || (hit && !target)) && <span role="alert">{error || badName}</span>}
      </div>
      {result && result.hits.length > 1 && (
        <div className="pdf-candidates">
          <button
            disabled={!selected}
            title={t('Previous match', '上一个候选')}
            onClick={() => select(selected - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          {selected + 1} / {result.hits.length}
          <button
            disabled={selected === result.hits.length - 1}
            title={t('Next match', '下一个候选')}
            onClick={() => select(selected + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
      {links.pdfs.length > 1 && (
        <select
          aria-label={t('Find in another PDF', '在另一份 PDF 中查找')}
          value=""
          onChange={(e) => {
            if (e.target.value) links.follow(request, e.target.value)
          }}
        >
          <option value="">{t('Find in another PDF…', '在另一份 PDF 中查找…')}</option>
          {links.pdfs
            .filter((p) => p !== path)
            .map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
        </select>
      )}
      {hit && highlighted !== hit && (
        <button onClick={() => show(hit)}>{t('Show location', '查看位置')}</button>
      )}
      {target && highlighted === hit && target !== request.target && (
        <button className="pdf-action" onClick={confirm}>
          <Check size={15} />
          {t('Update note link', '确认更新笔记链接')}
        </button>
      )}
      <Dismiss close={close} />
    </div>
  )
}
