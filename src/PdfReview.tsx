import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Download, FileCheck2, X } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { t } from './i18n'
import { filename } from './lib'
import { openPdf, readPdf } from './pdfSource'
import { evaluateRules, type PdfHit } from './pdfSearch'
import {
  collectComments,
  decisions,
  labels,
  parseChecklist,
  report,
  sourceNote,
  type ReviewItem,
} from './pdfReviewRules'
import PdfEvidence from './PdfEvidence'
import './pdfReview.css'

type Props = {
  pdf: PDFDocumentProxy
  path: string
  onClose: () => void
  onReport: (name: string, text: string) => Promise<boolean>
  onDirtyChange?: (dirty: boolean) => void
}
type Session = { revised: PDFDocumentProxy; name: string; source: string; items: ReviewItem[] }

async function requirements(pdf: PDFDocumentProxy, manual: string, signal: AbortSignal) {
  const rules = parseChecklist(manual)
  const skipped: number[] = []
  const before = await readPdf(
    pdf,
    signal,
    manual.trim()
      ? undefined
      : async (page, spans) => {
          collectComments(await page.getAnnotations(), page.pageNumber, spans, rules, skipped)
        },
  )
  const source = sourceNote(!!manual.trim(), skipped)
  if (!rules.length)
    throw new Error(
      (skipped.length ? source + ' ' : '') +
        t(
          'No readable change requests. Paste the original and replacement text below.',
          '没有可识别的修改要求。请在下方粘贴原文和新文字。',
        ),
    )
  if (rules.length > 500)
    throw new Error(t('Please paste up to 500 changes at a time.', '请分批粘贴清单，每次最多 500 条。'))
  return { rules, source, before }
}

function Evidence({
  pdf,
  title,
  name,
  hits,
  start,
}: {
  pdf: PDFDocumentProxy
  title: string
  name: string
  hits: PdfHit[]
  start: number
}) {
  const [page, setPage] = useState(hits[0]?.page ?? Math.min(start, pdf.numPages))
  const [index, setIndex] = useState(0)
  const hit = hits[index]?.page === page ? hits[index] : undefined
  function move(n: number) {
    setPage(n)
    setIndex(
      Math.max(
        0,
        hits.findIndex((h) => h.page === n),
      ),
    )
  }
  return (
    <div className="review-sheet">
      <div className="review-row">
        <strong>{title}</strong>
        <span title={name} className="ellipsis">
          {name}
        </span>
        <button
          className="icon push"
          disabled={page <= 1}
          title={t('Previous page', '上一页')}
          onClick={() => move(page - 1)}
        >
          <ChevronLeft size={16} />
        </button>
        {page} / {pdf.numPages}
        <button
          className="icon"
          disabled={page >= pdf.numPages}
          title={t('Next page', '下一页')}
          onClick={() => move(page + 1)}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="review-row review-quote">
        <span>{hit?.text || t('No text located on this page', '本页未定位到文字')}</span>
        {hits.length > 0 && (!hit || hits.length > 1) && (
          <button
            className="push"
            onClick={() => {
              const n = hit ? (index + 1) % hits.length : 0
              setIndex(n)
              setPage(hits[n].page)
            }}
          >
            {hit
              ? t('Candidate ', '候选 ') + (index + 1) + ' / ' + hits.length + ' ↻'
              : t('Show match', '查看候选')}
          </button>
        )}
      </div>
      <PdfEvidence pdf={pdf} page={page} hit={hit} />
    </div>
  )
}

function Pair({ item }: { item: ReviewItem }) {
  return (
    <span className="review-pair">
      {item.old} <ArrowRight size="1em" /> {item.next}
    </span>
  )
}

function Results({
  pdf,
  path,
  session,
  verdicts,
  decide,
  disabled,
}: Pick<Props, 'pdf' | 'path'> & {
  session: Session
  verdicts: number[]
  decide: (n: number, verdict: number) => void
  disabled: boolean
}) {
  const { items, revised, source, name } = session
  const [active, setActive] = useState(0)
  const [filter, setFilter] = useState<ReviewItem['status'] | 'all'>('all')
  const item = items[active]
  const visible = items.map((_, i) => i).filter((i) => filter === 'all' || items[i].status === filter)
  const pos = visible.indexOf(active)
  const done = verdicts.filter((v) => v === 1 || v === 2).length
  const start = item.before[0]?.page ?? item.page ?? 1
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active, filter])
  return (
    <div className="review-results">
      <div className="review-left">
        <div className="review-filter">
          <div className="review-row">
            <b>{t('Requested edits', '修改要求')}</b>
            <span className="push">
              {t('Decided', '已决定')} {done} / {items.length}
            </span>
          </div>
          <div className="review-row">
            {(['all', 'missed', 'review', 'match'] as const).map((status) => {
              const count =
                status === 'all' ? items.length : items.filter((i) => i.status === status).length
              return (
                <button
                  key={status}
                  disabled={!count}
                  aria-pressed={filter === status}
                  onClick={() => {
                    setFilter(status)
                    if (status !== 'all' && item.status !== status)
                      setActive(items.findIndex((i) => i.status === status))
                  }}
                >
                  {status === 'all' ? t('All', '全部') : labels[status]} {count}
                </button>
              )
            })}
          </div>
        </div>
        <div className="review-list">
          {visible.map((i) => (
            <button
              key={i}
              ref={i === active ? current : undefined}
              data-result={items[i].status}
              onClick={() => setActive(i)}
              aria-current={active === i}
            >
              <span className="review-row">
                <span className={'review-tag ' + items[i].status}>{labels[items[i].status]}</span>
                <span className="push">{verdicts[i] ? decisions[verdicts[i]] : '#' + (i + 1)}</span>
              </span>
              <Pair item={items[i]} />
            </button>
          ))}
        </div>
        <div className="review-source">{source}</div>
      </div>
      <div key={active} className="review-detail">
        <div className="review-summary">
          <div className="review-row">
            <span className={'review-tag ' + item.status}>{labels[item.status]}</span>
            <span>
              {item.page
                ? t(`Original p. ${item.page}`, `原稿第 ${item.page} 页`)
                : t('Pasted list', '手动清单')}
            </span>
            <button
              className="icon push"
              disabled={!pos}
              title={t('Previous edit', '上一条')}
              onClick={() => setActive(visible[pos - 1])}
            >
              <ChevronLeft size={16} />
            </button>
            {pos + 1} / {visible.length}
            <button
              className="icon"
              disabled={pos === visible.length - 1}
              title={t('Next edit', '下一条')}
              onClick={() => setActive(visible[pos + 1])}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <h2>
            <Pair item={item} />
          </h2>
          <p>{item.reason}</p>
          <div className="review-row review-decisions">
            <strong>{t('My decision', '我的决定')}</strong>
            {decisions.slice(1).map((label, v) => (
              <button
                key={v}
                disabled={disabled}
                aria-pressed={verdicts[active] === v + 1}
                onClick={() => decide(active, v + 1)}
              >
                {label}
              </button>
            ))}
            {!!verdicts[active] && (
              <button disabled={disabled} className="push" onClick={() => decide(active, 0)}>
                {t('Clear decision', '撤销决定')}
              </button>
            )}
          </div>
        </div>
        <div className="review-pages">
          <Evidence
            pdf={pdf}
            title={t('Original', '原稿')}
            name={filename(path)}
            hits={item.before}
            start={start}
          />
          <Evidence
            pdf={revised}
            title={t('Revision', '新版')}
            name={name}
            hits={item.after}
            start={start}
          />
        </div>
        <p>
          {t(
            'Text only. Up to five candidates per side. Check the layout and images separately.',
            '只核对文字，每侧最多显示五处候选。图片和版式请另行检查。',
          )}
        </p>
      </div>
    </div>
  )
}

export default function PdfReview({ pdf, path, onClose, onReport, onDirtyChange }: Props) {
  const [file, setFile] = useState<File>()
  const [manual, setManual] = useState('')
  const [session, setSession] = useState<Session>()
  const [verdicts, setVerdicts] = useState<number[]>([])
  const [saved, setSaved] = useState<number[]>()
  const dirty = verdicts.some((v, i) => v !== (saved?.[i] ?? 0))
  const [pending, setPending] = useState<'close' | 'reset'>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const workflow = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!pending) workflow.current?.focus({ preventScroll: true })
  }, [session, pending])
  const controller = useRef<AbortController | undefined>(undefined)
  function dispose() {
    controller.current?.abort()
  }
  useEffect(() => dispose, [])
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  function leave(action: 'close' | 'reset', discard = false) {
    if (busy && session) return
    if (dirty && !discard) return setPending(action)
    dispose()
    if (action === 'close') return onClose()
    setPending(undefined)
    setSession(undefined)
    setFile(undefined)
    setSaved(undefined)
    setVerdicts([])
    setError('')
  }
  async function compare() {
    if (!file || busy) return
    setError('')
    setBusy(true)
    controller.current = new AbortController()
    const { signal } = controller.current
    try {
      if (file.size > 128 * 1024 * 1024)
        throw new Error(t('Choose a PDF up to 128 MiB.', '请选择不超过 128 MiB 的 PDF。'))
      const { source, rules, before } = await requirements(pdf, manual, signal)
      const data = new Uint8Array(await file.arrayBuffer())
      signal.throwIfAborted()
      const revised = await openPdf(data, signal)
      const after = await readPdf(revised, signal)
      const items = evaluateRules(before, after, rules).map((result, i): ReviewItem => {
        const rule = rules[i]
        if (rule.inferred)
          return {
            ...rule,
            ...result,
            status: 'review',
            reason: t(
              'This candidate comes from a whole-line strikeout. Confirm the replacement in the original comment.',
              '根据整行删除线和批注推测，请核实原始修改要求。',
            ),
          }
        return { ...rule, ...result }
      })
      setSession({ revised, items, name: file.name, source })
      setVerdicts(items.map(() => 0))
    } catch (e) {
      if (!signal.aborted) {
        setError(
          e instanceof Error && e.name === 'Error'
            ? e.message
            : t(
                'Could not read both PDFs. Check for a password or a damaged file.',
                '无法读取这两份 PDF，请检查文件是否加密或损坏。',
              ),
        )
        dispose()
      }
    } finally {
      setBusy(false)
    }
  }
  async function save() {
    if (!session || busy) return
    setBusy(true)
    setError('')
    try {
      const { name, items, source } = session
      if (
        await onReport(
          name.replace(/\.pdf$/i, '') + '-review.md',
          report(filename(path), name, source, items, verdicts),
        )
      )
        setSaved(verdicts)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div
      className="pdf-workflow pdf-review"
      ref={workflow}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          if (pending) setPending(undefined)
          else leave('close')
        }
      }}
    >
      <div className="review-row review-bar" inert={!!pending}>
        <FileCheck2 size={20} />
        <b>{t('Check revisions', '核对改稿')}</b>
        {session && (
          <>
            <span className="push" role="status">
              {dirty ? t('Not exported', '未导出') : saved ? t('Exported', '已导出') : ''}
            </span>
            <button disabled={busy} onClick={() => leave('reset')}>
              {t('New check', '重新核对')}
            </button>
            <button
              className="review-primary"
              data-action="export-report"
              data-workflow-save
              disabled={busy}
              onClick={() => void save()}
            >
              <Download size={15} />
              {t('Export report', '导出核对单')}
            </button>
          </>
        )}
        <button
          className={'icon ' + (session ? '' : 'push')}
          disabled={busy && !!session}
          data-workflow-close
          title={t('Close', '关闭')}
          onClick={() => leave('close')}
        >
          <X size={18} />
        </button>
      </div>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      {session ? (
        <div inert={!!pending} className="review-body">
          <Results
            pdf={pdf}
            path={path}
            session={session}
            verdicts={verdicts}
            disabled={busy}
            decide={(i, v) => setVerdicts((prev) => prev.map((old, j) => (i === j ? v : old)))}
          />
        </div>
      ) : (
        <div className="review-setup">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void compare()
            }}
          >
            <h2>{t('Did anything get missed?', '新版有没有漏改？')}</h2>
            <p>
              {t(
                'Compare requested edits with the revised PDF on this device. Both files stay unchanged.',
                '根据修改要求，在本机逐项检查新版 PDF。两份文件都会保留原样。',
              )}
            </p>
            <div className="review-field">
              <b>{t('Original PDF', '原稿 PDF')}</b>
              <span>{path}</span>
            </div>
            <label className="review-field">
              <b>{t('Revised PDF', '新版 PDF')}</b>
              <input
                type="file"
                accept=".pdf,application/pdf"
                disabled={busy}
                onChange={(e) => {
                  setFile(e.target.files?.[0])
                  setError('')
                }}
              />
            </label>
            <label className="review-field">
              <b>{t('Requested edits (optional)', '修改清单（选填）')}</b>
              <span>
                {t(
                  'Leave blank to read “old → new” comments in the original. To use a list instead, paste two columns or one change per line.',
                  '留空时读取原稿中“原文 → 新文”格式的批注。也可以粘贴两列表格或每行写一条，替代原稿批注。',
                )}
              </span>
              <textarea
                rows={4}
                value={manual}
                disabled={busy}
                spellCheck={false}
                onChange={(e) => {
                  setManual(e.target.value)
                  setError('')
                }}
                placeholder={t('8 am → 9 am\n48 hours -> 72 hours', '8 点 → 9 点\n48 小时 -> 72 小时')}
              />
            </label>
            <div className="review-row">
              <span>
                {t(
                  'Checks selectable text only. Scans and layout need manual review.',
                  '仅核对可提取的文字，不检查扫描图片和版式。',
                )}
              </span>
              <button type="submit" className="review-start review-primary push" disabled={!file || busy}>
                {busy ? t('Checking…', '核对中…') : t('Check revisions', '开始核对')}
              </button>
            </div>
          </form>
        </div>
      )}
      {pending && (
        <div className="overlay">
          <div className="modal" role="alertdialog" aria-modal="true">
            <p>
              {t(
                'Discard decisions that have not been exported?',
                '还有未导出的核对决定。要放弃这些决定吗？',
              )}
            </p>
            <div className="form-actions">
              <button autoFocus onClick={() => setPending(undefined)}>
                {t('Keep reviewing', '继续核对')}
              </button>
              <button className="primary" onClick={() => leave(pending, true)}>
                {t('Discard decisions', '放弃决定')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
