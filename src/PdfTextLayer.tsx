import { t } from './i18n'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PageViewport } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readRuns } from './pdfEngine'
import { fitSize, fontBytes, groupLines, type Changes, type PdfLine, type Replacement } from './pdfText'

type Props = {
  view: PageViewport
  scale: number
  source: number
  bytes: Uint8Array
  changes: Changes
  draft?: Replacement
  enabled: boolean
  pending: boolean
  onDraft: (value: Replacement | undefined) => void
  onCommit: () => void
  onHint: (message: string) => void
}

const loaded = new Map<boolean, Promise<FontFace>>()
function prepareFace(bold: boolean) {
  let promise = loaded.get(bold)
  if (!promise) {
    promise = fontBytes(bold)
      .then((data) => new FontFace('MoyuPDF', data, { weight: bold ? '700' : '400' }).load())
      .then((face) => {
        document.fonts.add(face)
        return face
      })
    loaded.set(bold, promise)
  }
  return promise
}

function place(line: PdfLine, view: PageViewport, scale: number) {
  const [left, top] = view.convertToViewportPoint(line.x, line.y)
  return {
    left: left * scale,
    top: top * scale,
    transform: 'rotate(' + view.rotation + 'deg)',
    transformOrigin: '0 0',
  }
}
function measure(text: string, line: PdfLine) {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.font = (line.bold ? '700' : '400') + ' 1000px MoyuPDF, sans-serif'
  ctx.fontKerning = 'none'
  return (ctx.measureText(text).width * line.size) / 1000
}

function InlineText({ value, editing, props }: { value: Replacement; editing: boolean; props: Props }) {
  const { view, scale, onCommit, onDraft } = props
  const input = useRef<HTMLInputElement>(null)
  const { line, text } = value
  const [, setLoaded] = useState(false)
  const factor = scale * view.userUnit
  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus({ preventScroll: true })
      input.current?.select()
    }
  }, [editing, line])
  useEffect(() => {
    let active = true
    prepareFace(line.bold)
      .then(() => {
        if (active) setLoaded(true)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [line.bold])
  const width = measure(text, line)
  const size = fitSize(line, width)
  const style = {
    fontFamily: 'MoyuPDF, sans-serif',
    fontWeight: line.bold ? 700 : 400,
    fontSize: size * factor,
    color: 'rgb(' + line.color.join(',') + ')',
    width:
      factor *
      Math.min(
        line.limit,
        Math.max(line.width + line.size * 0.15, width + line.size * 0.6, line.size * 1.5),
      ),
    height: size * factor * 1.4,
    lineHeight: size * factor * 1.4 + 'px',
    top: -size * factor * 1.08,
  }
  return (
    <div
      className="pdf-inline"
      style={place(line, view, scale)}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {editing ? (
        <input
          value={text}
          ref={input}
          aria-label={t('Edit original text', '修改原文')}
          spellCheck={false}
          style={style}
          onChange={(e) => onDraft({ line, text: e.target.value })}
          onBlur={onCommit}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape' || e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              if (e.key === 'Enter') onCommit()
              else onDraft(undefined)
            }
          }}
        />
      ) : (
        <div className="pdf-inline-pending" style={style}>
          {text}
        </div>
      )}
    </div>
  )
}

export default function PdfTextLayer(props: Props) {
  const { bytes, source, view, scale, changes, draft, enabled, pending, onDraft, onHint } = props
  const [lines, setLines] = useState<PdfLine[]>([])
  const rightEdge = view.viewBox[2]
  useEffect(() => {
    if (!enabled) return
    let active = true
    setLines([])
    onHint(t('Finding editable text…', '正在识别可编辑文字…'))
    readRuns(bytes, source)
      .then((runs) => {
        if (!active) return
        const items = groupLines(runs, rightEdge)
        setLines(items)
        onHint(
          items.length
            ? t('Click text to edit it.', '单击文字修改原文')
            : t(
                'No editable horizontal text on this page. Scans need OCR first.',
                '本页没有可编辑的横排文字，扫描件需先做 OCR',
              ),
        )
      })
      .catch((e) => {
        if (active) onHint(String(e instanceof Error ? e.message : e))
      })
    return () => {
      active = false
    }
  }, [bytes, source, rightEdge, enabled, onHint])
  const factor = scale * view.userUnit
  return (
    <>
      {pending &&
        [...changes].map(
          ([id, value]) =>
            id !== draft?.line.ids[0] && (
              <InlineText key={id} value={value} editing={false} props={props} />
            ),
        )}
      {enabled &&
        lines.map((line) => {
          const id = line.ids[0]
          const text = changes.get(id)?.text ?? line.original
          if (id === draft?.line.ids[0]) return null
          const width = changes.has(id)
            ? Math.min(line.limit, Math.max(line.size, measure(text, line)))
            : line.width
          return (
            <div className="pdf-inline" key={id} style={place(line, view, scale)}>
              <button
                className="pdf-text-target"
                aria-label={text || t('Empty line', '空行')}
                title={text || t('Click to restore text', '单击恢复文字')}
                style={{
                  top: -line.size * 0.92 * factor,
                  height: line.size * 1.16 * factor,
                  width: (width + line.size * 0.07) * factor,
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => onDraft({ line, text })}
              />
            </div>
          )
        })}
      {draft && <InlineText key={'draft' + draft.line.ids[0]} value={draft} editing props={props} />}
    </>
  )
}
