import { language, t } from './i18n'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { EditorState, Range, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, keymap, lineNumbers, placeholder, WidgetType } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands'
import { markdown, markdownKeymap } from '@codemirror/lang-markdown'
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import {
  Bold,
  ChevronDown,
  CodeXml,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Quote,
  Redo2,
  Strikethrough,
  Table2,
  Undo2,
} from 'lucide-react'
import { loadImage, relativePath, parent, title, type Entry } from './lib'
import { autocompletion, startCompletion, type CompletionContext } from '@codemirror/autocomplete'
import './editor.css'

class Picture extends WidgetType {
  dispose?: () => void
  constructor(
    readonly path: string,
    readonly alt: string,
  ) {
    super()
  }
  eq(other: Picture) {
    return this.path === other.path && this.alt === other.alt
  }
  toDOM(view: EditorView) {
    const img = document.createElement('img')
    img.className =
      this.path.endsWith('Alpine Sunset.png') || this.path.endsWith('雪山日落.png')
        ? 'note-cover'
        : 'note-picture'
    img.alt = this.alt
    img.onload = () => view.requestMeasure()
    this.dispose = loadImage(img, this.path)
    return img
  }
  destroy() {
    this.dispose?.()
  }
  ignoreEvent() {
    return false
  }
}

class Check extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly pos: number,
  ) {
    super()
  }
  eq(other: Check) {
    return this.checked === other.checked && this.pos === other.pos
  }
  toDOM(view: EditorView) {
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.checked = this.checked
    input.ariaLabel = this.checked
      ? t('Mark task incomplete', '标记任务未完成')
      : t('Mark task complete', '标记任务完成')
    input.onchange = () =>
      view.dispatch({
        changes: { from: this.pos, to: this.pos + 1, insert: input.checked ? 'x' : ' ' },
      })
    return input
  }
}

const focus = StateEffect.define<boolean>()
function liveMarkdown(path: string) {
  function decorate(state: EditorState, focused: boolean) {
    const ranges: Range<Decoration>[] = []
    const doc = state.doc
    let fence = ''
    for (let i = 1; i <= doc.lines; i++) {
      const { text, from, to } = doc.line(i)
      const editing = focused && state.selection.ranges.some((s) => s.from <= to && s.to >= from)
      const line = (cls: string) => ranges.push(Decoration.line({ class: cls }).range(from))
      const hide = (start: number, len: number, widget?: WidgetType) => {
        if (!editing) ranges.push(Decoration.replace({ widget }).range(from + start, from + start + len))
      }
      const mark = (start: number, len: number, cls: string, target?: string, offset?: number) => {
        if (len)
          ranges.push(
            Decoration.mark({
              class: cls,
              ...(target && {
                attributes: {
                  'data-target': target,
                  ...(offset !== undefined && { 'data-offset': String(offset) }),
                },
              }),
            }).range(from + start, from + start + len),
          )
      }
      const delim = text.match(/^\s*(```|~~~)/)?.[1]
      if (delim || fence) {
        if (delim && (!fence || fence === delim)) fence = fence ? '' : delim
        line('note-code')
        continue
      }
      if (!text.length) {
        if (!editing) line('note-space')
        continue
      }
      const image = text.match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/)
      if (image && !editing && !/^\w+:/.test(image[2])) {
        let src = image[2]
        try {
          src = decodeURIComponent(src)
        } catch {
          /* keep literal path */
        }
        line('note-media')
        hide(0, text.length, new Picture(relativePath(path, src), image[1]))
        continue
      }
      const header = text.match(/^(#{1,6})\s+/)
      const task = text.match(/^[-*] \[([xX ])\] /)
      const bullet = text.match(/^[-*+] /)
      if (header) {
        line('note-h' + header[1].length)
        hide(0, header[0].length)
      } else if (task) {
        if (task[1] !== ' ') line('note-done')
        hide(0, 5, new Check(task[1] !== ' ', from + 3))
      } else if (bullet && !editing) {
        line('note-bullet')
        hide(0, 2)
      } else if (text.startsWith('> ')) {
        line('note-quote')
        hide(0, 2)
      }
      const pattern =
        /\[\[([^[\]]+)\]\]|\[([^\]]+)\]\(([^)]+)\)|(\*\*|~~|`|\*)(.+?)\4|(?:^|(?<=\s))#[\p{L}\p{N}_-]+/gu
      let tag = 0
      for (const m of text.matchAll(pattern)) {
        const k = m.index!
        if (m[1]) {
          const alias = m[1].lastIndexOf('|') + 1
          hide(k, 2 + alias)
          mark(k + 2 + alias, m[1].length - alias, 'note-link', m[1].split('|')[0], from + k + 2)
          hide(k + m[0].length - 2, 2)
        } else if (m[2]) {
          hide(k, 1)
          mark(k + 1, m[2].length, 'note-link', m[3])
          hide(k + m[2].length + 1, m[3].length + 3)
        } else if (m[4]) {
          const len = m[4].length
          hide(k, len)
          mark(
            k + len,
            m[5].length,
            (
              { '**': 'note-bold', '*': 'note-em', '~~': 'note-del', '`': 'note-inline' } as Record<
                string,
                string
              >
            )[m[4]],
          )
          hide(k + len + m[5].length, len)
        } else mark(k, m[0].length, 'note-tag tag-' + (tag++ % 3))
      }
    }
    return Decoration.set(ranges, true)
  }
  return [
    EditorView.focusChangeEffect.of((_, active) => focus.of(active)),
    StateField.define({
      create: (state) => ({ active: false, set: decorate(state, false) }),
      update(value, tr) {
        const changed = tr.effects.find((e) => e.is(focus))
        const active = changed ? changed.value : value.active
        if (tr.docChanged || changed || (tr.selection && active)) {
          return { active, set: decorate(tr.state, active) }
        }
        return value
      },
      provide: (field) => EditorView.decorations.from(field, (v) => v.set),
    }),
  ]
}

function wrap(view: EditorView, start: string, end = start, fallback = t('Text', '文字')) {
  const { from, to } = view.state.selection.main
  const value = view.state.sliceDoc(from, to) || fallback
  view.dispatch({
    changes: { from, to, insert: start + value + end },
    selection: { anchor: from + start.length, head: from + start.length + value.length },
    scrollIntoView: true,
  })
  view.focus()
  return true
}

function prefix(view: EditorView, start: string) {
  const { from, to } = view.state.selection.main
  const { doc } = view.state
  const first = doc.lineAt(from).number
  const last = doc.lineAt(to > from ? to - 1 : to).number
  const changes = []
  for (let i = first; i <= last; i++) {
    const line = doc.line(i)
    const prev = line.text.match(/^(?:#{1,6} |[-*] \[[xX ]\] |[-*] |> |\d+\. )/)?.[0] || ''
    const next = start === '1. ' ? i - first + 1 + '. ' : start
    changes.push({ from: line.from, to: line.from + prev.length, insert: prev === next ? '' : next })
  }
  view.dispatch({ changes })
  view.focus()
}

export function FormatTools({ view }: { view: EditorView | undefined }) {
  const [options, setOptions] = useState(false)
  const actions = [
    { name: t('Undo', '撤销'), icon: Undo2, run: undo },
    { name: t('Redo', '重做'), icon: Redo2, run: redo },
    { name: t('Bold', '加粗'), icon: Bold, run: (v: EditorView) => wrap(v, '**') },
    { name: t('Italic', '斜体'), icon: Italic, run: (v: EditorView) => wrap(v, '*') },
    { name: t('Strikethrough', '删除线'), icon: Strikethrough, run: (v: EditorView) => wrap(v, '~~') },
    { name: t('Inline code', '行内代码'), icon: CodeXml, run: (v: EditorView) => wrap(v, '`') },
    {
      name: t('Wiki link', '双向链接'),
      icon: Link2,
      run: (v: EditorView) => {
        if (!v.state.selection.main.empty) return wrap(v, '[[', ']]')
        wrap(v, '[[', ']]', '')
        return startCompletion(v)
      },
    },
    { name: t('Bulleted list', '无序列表'), icon: List, run: (v: EditorView) => prefix(v, '- ') },
    { name: t('Numbered list', '有序列表'), icon: ListOrdered, run: (v: EditorView) => prefix(v, '1. ') },
    { name: t('Task list', '任务列表'), icon: ListChecks, run: (v: EditorView) => prefix(v, '- [ ] ') },
    { name: t('Blockquote', '引用'), icon: Quote, run: (v: EditorView) => prefix(v, '> ') },
    {
      name: t('Table', '表格'),
      icon: Table2,
      run: (v: EditorView) =>
        wrap(
          v,
          '\n| ',
          t(
            ' | Header |\n| --- | --- |\n| Cell | Cell |\n',
            ' | 标题 |\n| --- | --- |\n| 内容 | 内容 |\n',
          ),
          t('Header', '标题'),
        ),
    },
  ]
  return (
    <div className="formats" onMouseDown={(e) => e.preventDefault()}>
      {actions.map(({ name, icon: Icon, run }, i) => (
        <div className={'format-item tool-' + i} key={name}>
          {i === 2 && (
            <>
              <i className="separator" />
              <button
                className="head-type"
                title={t('Text style', '标题与正文')}
                onClick={() => setOptions(!options)}
              >
                {t('Body', '正文')} <ChevronDown size={13} />
              </button>
              {options && (
                <>
                  <div className="dismiss" onClick={() => setOptions(false)} />
                  <div className="popup type-menu">
                    {[
                      t('Body', '正文'),
                      t('Heading 1', '一级标题'),
                      t('Heading 2', '二级标题'),
                      t('Heading 3', '三级标题'),
                      t('Heading 4', '四级标题'),
                    ].map((label, level) => (
                      <button
                        key={level}
                        onClick={() => {
                          if (view) prefix(view, level ? '#'.repeat(level) + ' ' : '')
                          setOptions(false)
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
          {(i === 2 || i === 7) && <i className="separator" />}
          <button className="icon" aria-label={name} title={name} onClick={() => view && run(view)}>
            <Icon size={16.5} />
          </button>
        </div>
      ))}
    </div>
  )
}

type Props = {
  path: string
  text: string
  files: Entry[]
  mode: 'live' | 'source' | 'plain'
  jump?: { line: number }
  onChange: (text: string) => void
  onLink: (target: string, offset?: number) => void
  onView: (view: EditorView | undefined) => void
  onPosition: (line: number, col: number) => void
}

export function Editor(props: Props) {
  const mount = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | undefined>(undefined)
  const latest = useRef(props)
  latest.current = props
  const { path, mode, jump } = props
  useLayoutEffect(() => {
    const initial = latest.current.text
    const rich = mode === 'live' && initial.length < 180000
    const links = (context: CompletionContext) => {
      const match = context.matchBefore(/\[\[[^\[\]#|\n]*$/)
      if (!match) return null
      const files = latest.current.files
      const unique = new Map<string, number>()
      for (const f of files) {
        const name = title(f.path).toLowerCase()
        unique.set(name, (unique.get(name) || 0) + 1)
      }
      const tail = context.state.sliceDoc(context.pos, context.pos + 2)
      const ending = tail === ']]' ? '' : tail.startsWith(']') ? ']' : ']]'
      return {
        from: match.from + 2,
        options: files
          .filter((f) => f.path !== path)
          .map((f) => {
            const label = title(f.path)
            const name = unique.get(label.toLowerCase()) === 1 ? label : '/' + f.path
            return { label, detail: parent(f.path), apply: name + ending }
          }),
        validFor: /^[^\[\]#|\n]*$/,
      }
    }
    const extensions = [
      language === 'zh-CN'
        ? EditorState.phrases.of({
            Find: '查找',
            Replace: '替换',
            next: '下一处',
            previous: '上一处',
            all: '全部',
            'match case': '区分大小写',
            regexp: '正则表达式',
            'by word': '全字匹配',
            replace: '替换',
            'replace all': '全部替换',
            close: '关闭',
            'current match': '当前匹配',
            'on line': '所在行',
            'replaced match on line $': '已替换第 $ 行的匹配项',
            'replaced $ matches': '已替换 $ 处',
            'Go to line': '跳转到行',
            go: '跳转',
            Completions: '补全建议',
            'Control character': '控制字符',
          })
        : [],
      history(),
      EditorView.lineWrapping,
      placeholder(t('Start writing…', '开始写作…')),
      EditorView.contentAttributes.of({
        'aria-label': t('Document editor', '文档编辑区'),
        spellcheck: 'false',
      }),
      ...(mode === 'plain'
        ? []
        : [
            markdown({ addKeymap: false }),
            autocompletion({ override: [links], icons: false, maxRenderedOptions: 20 }),
          ]),
      ...(rich ? liveMarkdown(path) : [lineNumbers(), syntaxHighlighting(defaultHighlightStyle)]),
      keymap.of([
        ...(mode === 'plain'
          ? []
          : [
              { key: 'Mod-b', run: (v: EditorView) => wrap(v, '**') },
              { key: 'Mod-i', run: (v: EditorView) => wrap(v, '*') },
              ...markdownKeymap,
            ]),
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
        indentWithTab,
      ]),
      highlightSelectionMatches(),
      EditorView.domEventHandlers({
        mousedown(e) {
          const { target, offset } =
            (e.target as HTMLElement).closest<HTMLElement>('[data-target]')?.dataset ?? {}
          if (!target) return false
          e.preventDefault()
          latest.current.onLink(target, offset === undefined ? undefined : Number(offset))
          return true
        },
      }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) latest.current.onChange(u.state.doc.toString())
        if (u.selectionSet || u.docChanged) {
          const pos = u.state.selection.main.head
          const line = u.state.doc.lineAt(pos)
          latest.current.onPosition(line.number, pos - line.from + 1)
        }
      }),
    ]
    const editor = new EditorView({ parent: mount.current!, doc: initial, extensions })
    view.current = editor
    latest.current.onView(editor)
    if (!initial) editor.focus()
    return () => {
      editor.destroy()
      view.current = undefined
      latest.current.onView(undefined)
    }
  }, [path, mode])
  useEffect(() => {
    const v = view.current
    if (!v || !jump) return
    const pos = v.state.doc.line(Math.min(jump.line, v.state.doc.lines)).from
    v.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 24 }),
    })
  }, [jump])
  return <div className={'writing ' + (mode === 'live' ? 'live' : 'source')} ref={mount} />
}
