import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FilePlus2,
  FolderOpen,
  HardDrive,
  Maximize,
  Minimize,
  PanelLeft,
  PanelRight,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react'
import {
  binary,
  call,
  filename,
  homeNote,
  isText,
  outline,
  parent,
  resolver,
  sampleTabs,
  wikiLinks,
  type TextDoc,
  type Workspace,
} from './lib'
import DocumentPane, { type Document } from './DocumentPane'
import Graph from './Graph'
import { Sidebar, Inspector, SearchBox, Glyph, displayName, graphTab, mod } from './Panels'
import { inWorkflow, forwardWorkflowCommand } from './Workflow'
import { parseQuote, repairCitation, type Citation, type PdfLinks } from './pdfLinks'
import { TextBuffer } from './buffer'
import { changeLanguage, language, t } from './i18n'
import { version as appVersion } from '../package.json'
import './style.css'

document.documentElement.lang = language
document.title = t('Moyu', '墨屿 Moyu')

const native = isTauri()
const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
type LinkIndex = Record<string, string[]>
type Dialog = { type: string; path?: string; citation?: Citation }
type Warning = { message: string; finish: (answer: boolean) => void }
function prefs<T>(key: string, initial: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? initial
  } catch {
    return initial
  }
}

function App() {
  const [data, setData] = useState<Workspace>({ root: '', entries: [] })
  const [active, setActive] = useState('')
  const [tabs, setTabs] = useState<string[]>([])
  const [history, setHistory] = useState<string[]>([])
  const [cursor, setCursor] = useState(-1)
  const [expanded, setExpanded] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [favorites, setFavorites] = useState<string[]>([])
  const [left, setLeft] = useState(window.innerWidth > 760)
  const [right, setRight] = useState(window.innerWidth >= 1120)
  const [focus, setFocus] = useState(false)
  const [size, setSize] = useState(() => prefs('note-size', 16))
  const [index, setIndex] = useState<LinkIndex>({})
  const [dialog, setDialog] = useState<Dialog>()
  const [warning, setWarning] = useState<Warning>()
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [busy, setBusy] = useState(false)
  const timer = useRef<number>(0)
  const library = useRef(new Map<string, Document>()).current
  const nextId = useRef(0)
  const [version, refresh] = useReducer((n) => n + 1, 0)
  const newestIndex = useRef(0)
  const current = library.get(active)
  const text = current?.buffer?.text || ''
  const [row, col] = current?.position || [1, 1]
  const nodes = useMemo(() => data.entries.filter((e) => e.kind !== 'folder'), [data])
  const resolve = useMemo(() => resolver(nodes), [nodes])
  const headings = useMemo(() => outline(text), [text])
  const edges = useMemo(() => {
    const all = { ...index }
    for (const doc of library.values()) {
      if (doc.buffer && doc.kind === 'markdown') all[doc.path] = wikiLinks(doc.buffer.text)
    }
    return Object.entries(all).flatMap(([source, links]) =>
      [...new Set(links.map((key) => resolve(source, key)))]
        .filter((t) => t && t !== source)
        .map((target) => ({ source, target })),
    )
  }, [index, resolve, library, version])
  const lastNote =
    history
      .slice(0, cursor + 1)
      .reverse()
      .find((path) => path !== graphTab) || ''
  const count = useMemo(() => text.replace(/\s/g, '').length, [text])
  const showInfo = right && !focus && current?.kind === 'markdown'

  function message(s: unknown) {
    setToast(String(s))
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 3500)
  }
  function confirmChange(message: string) {
    return new Promise<boolean>((resolve) =>
      setWarning({
        message,
        finish: (answer) => {
          setWarning(undefined)
          resolve(answer)
        },
      }),
    )
  }

  function updateIndex() {
    const n = ++newestIndex.current
    call<LinkIndex>('index_links')
      .then((v) => {
        if (n === newestIndex.current) setIndex(v)
      })
      .catch(message)
  }
  async function refreshFiles() {
    const info = await call<Workspace>('workspace', { action: 'refresh' })
    setData(info)
    updateIndex()
    return info
  }
  async function load(doc: Document) {
    doc.id = ++nextId.current
    try {
      if (isText(doc.kind)) {
        const value = await call<TextDoc>('read_text', { path: doc.path })
        doc.buffer = new TextBuffer(doc.path, value, refresh)
      } else doc.bytes = await binary(doc.path)
    } catch (e) {
      doc.error = String(e)
    }
    refresh()
  }
  function visit(path: string, line?: number, custom?: Workspace, record = true) {
    const info = custom || data
    if (path !== graphTab) {
      const entry = info.entries.find((e) => e.path === path && e.kind !== 'folder')
      if (!entry && !library.has(path)) {
        message(
          t('File not found. Refresh the vault to update the file list.', '找不到文件，请刷新知识库'),
        )
        return
      }
      if (!library.has(path)) {
        const doc: Document = { path, kind: entry!.kind }
        library.set(path, doc)
        void load(doc)
      }
      const doc = library.get(path)!
      if (line) {
        doc.jump = { line }
        doc.position = [line, 1]
        refresh()
      }
      const dirs = path.split('/').slice(0, -1)
      setExpanded((prev) => [
        ...new Set([...prev, ...dirs.map((_, i) => dirs.slice(0, i + 1).join('/'))]),
      ])
    }
    setSelected(null)
    setActive(path)
    setTabs((prev) => (prev.includes(path) ? prev : [...prev, path]))
    if (record && path !== active) {
      setHistory([...history.slice(0, cursor + 1), path])
      setCursor(cursor + 1)
    }
    if (window.innerWidth <= 760) setLeft(false)
  }

  async function flushAll(checkPdf = true) {
    for (const doc of library.values()) {
      if (doc.buffer?.dirty && !(await doc.buffer.flush())) {
        visit(doc.path)
        message(doc.buffer.error)
        return false
      }
    }
    if (checkPdf && [...library.values()].some((d) => d.marked)) {
      return confirmChange(
        t(
          'A PDF has changes you have not exported. Discard these changes?',
          'PDF 有尚未导出的修改，确定放弃这些修改吗？',
        ),
      )
    }
    return true
  }

  async function switchLibrary(action: string) {
    setDialog(undefined)
    setBusy(true)
    try {
      if (!(await flushAll())) return
      const info = await call<Workspace | null>('workspace', { action, language })
      if (!info) return
      for (const doc of library.values()) doc.buffer?.cancel()
      library.clear()
      setData(info)
      setIndex({})
      updateIndex()
      const start = info.entries.some((e) => e.path === homeNote)
      const saved = prefs<{ tabs: string[]; active: string }>('tabs:' + info.root, {
        tabs: start ? sampleTabs : [],
        active: '',
      })
      const valid = new Set(info.entries.filter((e) => e.kind !== 'folder').map((e) => e.path))
      const list = saved.tabs.filter((p) => valid.has(p) || p === graphTab)
      const first = list.includes(saved.active)
        ? saved.active
        : list[0] || info.entries.find((e) => e.kind === 'markdown')?.path || [...valid][0]
      setExpanded(start ? [parent(homeNote), t('Inspiration', '灵感笔记'), parent(sampleTabs[2])] : [])
      setFavorites(prefs<string[]>('favorites:' + info.root, []).filter((path) => valid.has(path)))
      setSelected(null)
      setTabs(list)
      setHistory(first ? [first] : [])
      setCursor(first ? 0 : -1)
      if (first) visit(first, undefined, info, false)
      else setActive('')
    } catch (e) {
      message(e)
    } finally {
      setBusy(false)
    }
  }

  async function switchLanguage(next: string) {
    if (busy || next === language || (next !== 'en' && next !== 'zh-CN')) return
    // A locale switch recreates the page. Never discard a pending PDF edit.
    if ([...library.values()].some((doc) => doc.marked)) {
      message(
        t(
          'Export or close edited PDFs before changing languages.',
          '切换语言前，请先导出或关闭有修改的 PDF。',
        ),
      )
      return
    }
    setBusy(true)
    try {
      if (
        data.temporary &&
        !(await confirmChange(
          t(
            'Switching languages reloads the browser demo. Discard this temporary copy?',
            '切换语言将重新加载演示版，确定放弃当前临时副本吗？',
          ),
        ))
      )
        return
      if (!(await flushAll(false))) {
        setDialog(undefined)
        return
      }
      changeLanguage(next)
    } catch {
      message(t('Could not save the language preference.', '无法保存语言设置。'))
    } finally {
      setBusy(false)
    }
  }

  async function closeTab(path: string) {
    if (busy || warning || !path) return
    setBusy(true)
    try {
      await removeTab(path)
    } finally {
      setBusy(false)
    }
  }
  async function removeTab(path: string) {
    const doc = library.get(path)
    if (doc?.buffer && !(await doc.buffer.flush())) {
      if (
        !(await confirmChange(
          t(
            'Could not save this file. Close it and discard your changes?',
            '保存失败。确定要关闭文件并丢弃本地修改吗？',
          ),
        ))
      ) {
        visit(path)
        return
      }
    }
    if (
      doc?.marked &&
      !(await confirmChange(
        t(
          'Close this PDF and discard unexported changes?',
          '还有未导出的修改，确定要放弃并关闭这个 PDF 吗？',
        ),
      ))
    )
      return
    doc?.buffer?.cancel()
    if (doc?.kind === 'markdown') updateIndex()
    library.delete(path)
    const list = tabs.filter((t) => t !== path)
    setTabs(list)
    if (active === path) {
      const next = list[Math.max(0, tabs.indexOf(path) - 1)]
      if (next) visit(next)
      else setActive('')
    }
  }
  function move(delta: number) {
    const i = cursor + delta
    if (history[i]) {
      setCursor(i)
      visit(history[i], undefined, undefined, false)
    }
  }
  const pdfPaths = useMemo(() => nodes.filter((n) => n.kind === 'pdf').map((n) => n.path), [nodes])
  const openNotes = tabs.filter((key) => library.get(key)?.kind === 'markdown')
  // A PDF may have been replaced on disk since its tab was opened. A citation
  // should see the revised bytes without silently discarding an editing session.
  async function followCitation(citation: Citation, path: string) {
    if (!path) {
      setDialog({ type: 'relocate', citation })
      return
    }
    if (busy) return
    setDialog(undefined)
    setBusy(true)
    try {
      let doc = library.get(path)
      const bytes = await binary(path)
      const cached = doc?.bytes
      if (!doc || !cached || bytes.length !== cached.length || !bytes.every((b, i) => b === cached[i])) {
        if (doc?.marked || doc?.pdf?.hasEdits()) {
          message(
            t(
              'The PDF changed on disk. Export or close this edited tab first.',
              '磁盘上的 PDF 已改变，请先导出修改或关闭有修改的标签。',
            ),
          )
          return
        }
        doc = { path, kind: 'pdf', id: ++nextId.current, bytes }
        library.set(path, doc)
      }
      doc.citation = { ...citation }
      visit(path)
      refresh()
    } catch (e) {
      message(e)
      setDialog({ type: 'relocate', citation })
    } finally {
      setBusy(false)
    }
  }
  function editNote(note: string, value: string, citation?: Citation) {
    const doc = library.get(note)
    const view = doc?.view
    if (!view || !doc?.buffer) throw new Error(t('Open the source note first.', '请先打开来源笔记。'))
    const body = doc.buffer.text
    const range = citation
      ? repairCitation(body, citation, value)
      : {
          from: body.length,
          to: body.length,
          insert: (body && !body.endsWith('\n') ? '\n' : '') + value + '\n',
        }
    if (!range)
      throw new Error(
        t(
          'Link changed or repeated. Click it in editing view and try again.',
          '原链接已改变或有多个相同链接。请在编辑模式下点击它再试。',
        ),
      )
    const { insert } = range
    view.dispatch({
      changes: range,
      selection: { anchor: range.from + insert.length },
      userEvent: 'input',
    })
    visit(note, view.state.doc.lineAt(range.from + insert.length - (citation ? 0 : 1)).number)
    message(t('Note link updated. Undo in the editor to revert.', '已更新笔记中的链接，可在编辑区撤销。'))
  }
  function pdfLinks(doc: Document): PdfLinks {
    return {
      citation: doc.citation,
      notes: openNotes,
      pdfs: pdfPaths,
      insert: (note, link) => editNote(note, link),
      follow: followCitation,
      update: (citation, target) => editNote(citation.note, target, citation),
    }
  }
  function link(target: string, offset?: number) {
    if (/^https?:\/\//i.test(target)) {
      call('open_url', { url: target }).catch(message)
      return
    }
    const dest = target.startsWith('#') ? active : resolve(active, target)
    const quote = parseQuote(target)
    if (quote) {
      void followCitation({ note: active, target, offset, quote }, pdfPaths.includes(dest) ? dest : '')
      return
    }
    if (dest) {
      const jump = target.split('#')[1]
      visit(dest, dest === active && jump ? headings.find((h) => h.text === jump)?.line : undefined)
    } else if (/^[^/:\\#|]+$/.test(target) && !target.includes('..')) {
      promptName('new', undefined, target)
    } else message(t('Link target not found — ', '未找到链接目标　') + target)
  }

  function promptName(type: string, path?: string, initial?: string) {
    setError('')
    const name = path ? filename(path) : ''
    setValue(
      initial ??
        (type === 'rename'
          ? name
          : type === 'copy'
            ? name.replace(/(\.[^.]+)$/, t(' copy$1', ' 副本$1'))
            : ''),
    )
    setDialog({ type, path })
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!dialog || busy) return
    const { type, path } = dialog
    let name = value.trim()
    if (!name || /[/\\]/.test(name)) {
      setError(t('Enter a name without slashes.', '请输入不含斜杠的名称'))
      return
    }
    const dir = path ? parent(path) : (selected ?? parent(active))
    if (type === 'new' && !name.includes('.')) name += '.md'
    if ((type === 'new' || type === 'copy') && /\.(pdf|jpe?g|png|webp|gif)$/i.test(name)) {
      setError(
        t(
          'Use a text format for new notes. To open a PDF or an image, import the file.',
          '新建笔记请使用文本格式，PDF 和图片可通过导入打开',
        ),
      )
      return
    }
    const dest = dir ? dir + '/' + name : name
    setBusy(true)
    try {
      if (type === 'rename' && path) {
        if (path === dest) {
          setDialog(undefined)
          return
        }
        const affected = (p: string) => p === path || p.startsWith(path + '/')
        const change = (p: string) => (affected(p) ? dest + p.slice(path.length) : p)
        for (const d of library.values()) {
          if (!affected(d.path)) continue
          if (d.marked) throw new Error(t('Export your PDF changes first.', '请先导出当前 PDF 的修改'))
          if (d.buffer && !(await d.buffer.flush())) throw new Error(d.buffer.error)
        }
        await call('rename', { path, dest })
        for (const [key, d] of library)
          if (affected(key)) {
            d.buffer?.cancel()
            library.delete(key)
          }
        const info = await refreshFiles()
        setTabs(tabs.map(change))
        setHistory(history.map(change))
        setFavorites(favorites.map(change))
        setExpanded(expanded.map(change))
        setSelected(selected === null ? null : change(selected))
        if (affected(active)) visit(change(active), undefined, info, false)
      } else {
        const folder = type === 'folder'
        const body = type === 'copy' ? current?.buffer?.content || '' : ''
        await call('create', { path: dest, folder, text: body })
        const info = await refreshFiles()
        if (folder) {
          setExpanded([...expanded, dest])
          setSelected(dest)
        } else visit(dest, undefined, info)
      }
      setDialog(undefined)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  async function action(key: string) {
    if (busy) return
    try {
      switch (key) {
        case 'left':
          setFocus(false)
          setLeft(!left)
          break
        case 'right':
          setFocus(false)
          setRight(!right)
          break
        case 'new':
        case 'folder':
          promptName(key)
          break
        case 'rename':
        case 'copy':
          promptName(key, active)
          break
        case 'star':
          setFavorites(toggle(favorites, active))
          break
        case 'import': {
          const path = await call<string | null>('import_file', { folder: selected ?? parent(active) })
          if (path) visit(path, undefined, await refreshFiles())
          break
        }
        case 'save':
          if (current?.pdf) await current.pdf.save()
          else if (current?.buffer && (await current.buffer.flush())) message(t('Saved', '已保存'))
          break
        case 'reload':
          if (
            current?.buffer?.dirty &&
            !(await confirmChange(
              t(
                'Reload this file and discard unsaved changes?',
                '重新载入会放弃未保存的修改，是否继续？',
              ),
            ))
          )
            return
          if (!current) return
          setBusy(true)
          try {
            const reloaded: Document = { path: current.path, kind: current.kind }
            if (!native) await refreshFiles()
            await load(reloaded)
            if (reloaded.error) throw new Error(reloaded.error)
            current.buffer?.cancel()
            library.set(active, reloaded)
            refresh()
          } finally {
            setBusy(false)
          }
          break
        case 'refresh':
          setDialog(undefined)
          await refreshFiles()
          message(t('File list refreshed', '已刷新文件列表'))
          break
        case 'reveal':
          setDialog(undefined)
          await call('reveal')
          break
        default:
          setError('')
          setDialog({ type: key })
      }
    } catch (e) {
      message(e)
    }
  }
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {})
  keyHandler.current = (e) => {
    if (e.isComposing) return
    if (inWorkflow()) {
      const key = e.key.toLowerCase()
      if ((e.metaKey || e.ctrlKey) && ['w', 's', 'k', 'n', 'o', ','].includes(key)) {
        e.preventDefault()
        if (key === 's' || key === 'w') forwardWorkflowCommand(key === 's' ? 'save' : 'close')
      }
      return
    }
    if (e.key === 'Escape') {
      if (busy && !warning) return
      if (warning) warning.finish(false)
      else if (dialog) setDialog(undefined)
      else setFocus(false)
      return
    }
    if (dialog || warning || busy || !(e.metaKey || e.ctrlKey)) return
    const cmd = e.key.toLowerCase()
    const map: Record<string, string> = { s: 'save', k: 'search', n: 'new', o: 'vault', ',': 'settings' }
    if (map[cmd]) {
      e.preventDefault()
      void action(map[cmd])
    } else if (cmd === 'w' && active) {
      e.preventDefault()
      void closeTab(active)
    }
  }
  const guard = useRef<() => Promise<boolean>>(flushAll)
  guard.current = async () => {
    // Native close/quit must not put an invisible confirmation behind a modal.
    if (inWorkflow()) {
      forwardWorkflowCommand('close')
      return false
    }
    if (busy || warning) return false
    setBusy(true)
    try {
      return await flushAll()
    } finally {
      setBusy(false)
    }
  }
  const menuHandler = useRef<(cmd: string) => void>(() => {})
  menuHandler.current = (cmd) => {
    if (inWorkflow()) {
      forwardWorkflowCommand(cmd)
      return
    }
    if (!busy && !warning && !dialog) {
      if (cmd === 'close') void closeTab(active)
      else void action(cmd)
    }
  }
  useEffect(() => {
    void switchLibrary('start')
    const handler = (e: KeyboardEvent) => keyHandler.current(e)
    const protect = (e: BeforeUnloadEvent) => {
      if ([...library.values()].some((d) => d.marked || d.reviewing || d.buffer?.dirty)) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    const blur = () => {
      for (const d of library.values()) if (d.buffer?.dirty) void d.buffer.flush()
    }
    window.addEventListener('keydown', handler, true)
    window.addEventListener('blur', blur)
    if (!native) window.addEventListener('beforeunload', protect)
    const menu =
      native && getCurrentWindow().listen<string>('moyu-menu', (e) => menuHandler.current(e.payload))
    const close =
      native &&
      getCurrentWindow().onCloseRequested(async (e) => {
        e.preventDefault()
        if (await guard.current()) await getCurrentWindow().destroy()
      })
    return () => {
      window.removeEventListener('keydown', handler, true)
      window.removeEventListener('beforeunload', protect)
      window.removeEventListener('blur', blur)
      if (close) void close.then((remove) => remove())
      if (menu) void menu.then((remove) => remove())
    }
  }, [])
  useEffect(() => {
    if (!data.root) return
    localStorage.setItem('tabs:' + data.root, JSON.stringify({ active, tabs }))
    localStorage.setItem('favorites:' + data.root, JSON.stringify(favorites))
    document.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tabs, active, data.root, favorites])
  useEffect(() => {
    localStorage.setItem('note-size', String(size))
  }, [size])

  const close = () => setDialog(undefined)
  const textDialog = dialog && ['new', 'folder', 'rename', 'copy'].includes(dialog.type)
  const modalTitle: Record<string, string> = {
    relocate: t('Choose the updated PDF', '选择新版 PDF'),
    new: t('New note', '新建笔记'),
    folder: t('New folder', '新建文件夹'),
    rename: t('Rename', '重命名'),
    copy: t('Save a copy', '另存为副本'),
    vault: t('Switch vault', '切换知识库'),
    settings: t('Settings', '设置'),
  }
  return (
    <div className="app" style={{ '--note-size': size + 'px' } as React.CSSProperties}>
      <div className="app-frame" inert={busy || !!dialog || !!warning}>
        {left && !focus && (
          <>
            <div className="mobile-shade" onClick={() => setLeft(false)} />
            <Sidebar
              data={data}
              active={active}
              favorites={favorites}
              expanded={expanded}
              selected={selected ?? ''}
              select={setSelected}
              toggle={(p) => setExpanded(toggle(expanded, p))}
              open={visit}
              action={action}
              rename={(p) => promptName('rename', p)}
            />
          </>
        )}
        <main className="main">
          <div className="tabs-bar">
            {!left && !focus && (
              <button
                className="icon"
                title={t('Show sidebar', '打开文件栏')}
                onClick={() => setLeft(true)}
              >
                <PanelLeft size={17} />
              </button>
            )}
            <div className="arrows">
              <button
                className="icon"
                disabled={cursor <= 0}
                title={t('Back', '后退')}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                className="icon"
                title={t('Forward', '前进')}
                disabled={cursor >= history.length - 1}
                onClick={() => move(1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
            <div className="tabs">
              {tabs.map((path) => (
                <div key={path} className={'tab ' + (active === path ? 'active' : '')}>
                  <button title={path} onClick={() => visit(path)}>
                    <Glyph path={path} />
                    <span className="ellipsis">{displayName(path)}</span>
                  </button>
                  <button
                    title={t('Close tab', '关闭标签')}
                    className="close-tab"
                    onClick={() => closeTab(path)}
                  >
                    {library.get(path)?.buffer?.dirty || library.get(path)?.marked ? (
                      <i />
                    ) : (
                      <X size={13} />
                    )}
                  </button>
                </div>
              ))}
            </div>
            <button
              className="icon new-tab"
              title={t('New note ', '新建笔记 ') + mod + ' N'}
              onClick={() => action('new')}
            >
              <Plus size={17} />
            </button>
            <div className="tab-ops push">
              <button
                className="icon"
                title={focus ? t('Exit focus mode', '退出专注') : t('Focus mode', '专注模式')}
                onClick={() => setFocus(!focus)}
              >
                {focus ? <Minimize size={17} /> : <Maximize size={16} />}
              </button>
              {current?.kind === 'markdown' && !focus && (
                <button
                  className="icon"
                  title={right ? t('Hide outline', '收起大纲') : t('Show outline', '显示大纲')}
                  onClick={() => action('right')}
                >
                  <PanelRight size={17} />
                </button>
              )}
            </div>
          </div>
          <div className="work">
            <div className="main-pane">
              {tabs.map((path) => {
                const doc = library.get(path)
                return (
                  doc && (
                    <div
                      key={doc.id}
                      className="pane"
                      style={{ display: path === active ? 'flex' : 'none' }}
                    >
                      <DocumentPane
                        doc={doc}
                        files={nodes}
                        active={active === path}
                        action={action}
                        favorite={favorites.includes(path)}
                        onLink={link}
                        pdfLinks={doc.kind === 'pdf' ? pdfLinks(doc) : undefined}
                        refresh={refresh}
                        message={message}
                      />
                    </div>
                  )
                )
              })}
              {active === graphTab && (
                <Graph nodes={nodes} edges={edges} activePath={lastNote} onOpen={visit} />
              )}
              {!active && (
                <div className="empty">
                  <img src="/moyu.svg" width="52" alt={t('Moyu', '墨屿')} />
                  <h2>{t('Moyu', '墨屿 Moyu')}</h2>
                  <button onClick={() => action('new')}>
                    <FilePlus2 size={17} />
                    {t('New note', '新建笔记')}
                    <kbd>{mod} N</kbd>
                  </button>
                  <button onClick={() => action('vault')}>
                    <FolderOpen size={17} />
                    {t('Open vault', '打开知识库')}
                    <kbd>{mod} O</kbd>
                  </button>
                </div>
              )}
            </div>
            {showInfo && (
              <Inspector
                active={active}
                outline={headings}
                edges={edges}
                currentLine={row}
                open={visit}
                go={(line) => visit(active, line)}
              />
            )}
          </div>
          {active !== graphTab && !focus && (
            <div className="status">
              <span className="status-path ellipsis">
                {active.split('/').map((v, i) => (
                  <span key={i}>
                    {i > 0 && <ChevronRight size={12} />}
                    {v}
                  </span>
                ))}
              </span>
              {current?.buffer && (
                <>
                  <span className="saved push">
                    {current.buffer.error ? (
                      <>
                        <CircleAlert size={14} />
                        {t('Save failed', '保存失败')}
                      </>
                    ) : current.buffer.dirty ? (
                      t('Saving…', '保存中…')
                    ) : (
                      <>
                        <Check size={14} />
                        {t('Saved', '已保存')}
                      </>
                    )}
                  </span>
                  <span>
                    {count} {t(count === 1 ? 'character' : 'characters', '字符')}
                  </span>
                  <span className="position">
                    {t(`Ln ${row}, Col ${col}`, `第 ${row} 行，第 ${col} 列`)}
                  </span>
                  <span>UTF-8</span>
                  <span className="language">
                    {current.kind === 'markdown' ? 'Markdown' : t('Plain text', '纯文本')}
                  </span>
                </>
              )}
            </div>
          )}
        </main>
      </div>
      {dialog && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) close()
          }}
        >
          <div
            className={'modal ' + (dialog.type === 'search' ? 'wide' : '')}
            role="dialog"
            aria-modal="true"
          >
            {dialog.type === 'search' ? (
              <SearchBox data={data} open={visit} close={close} />
            ) : (
              <>
                <div className="modal-title">
                  {modalTitle[dialog.type]}
                  <button className="icon push" aria-label={t('Close', '关闭')} onClick={close}>
                    <X size={17} />
                  </button>
                </div>
                {textDialog && (
                  <form onSubmit={submit}>
                    <label>
                      {t('Location  ', '位置　')}
                      {(dialog.path ? parent(dialog.path) : (selected ?? parent(active))) ||
                        filename(data.root)}
                    </label>
                    <input
                      required
                      autoFocus
                      value={value}
                      placeholder={
                        dialog.type === 'folder'
                          ? t('Folder name', '文件夹名称')
                          : t('File name (defaults to .md)', '输入文件名，默认使用 .md')
                      }
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setValue(e.target.value)}
                    />
                    {error && <p className="form-error">{error}</p>}
                    <div className="form-actions">
                      <button type="button" onClick={close}>
                        {t('Cancel', '取消')}
                      </button>
                      <button className="primary" disabled={busy}>
                        {t('OK', '确定')}
                      </button>
                    </div>
                  </form>
                )}
                {dialog.citation && (
                  <div className="choices">
                    <p>
                      {t(
                        'The original file is unavailable. Choose a PDF from this vault to locate the quote.',
                        '原文件不可用。请选择知识库中的新版 PDF 来查找引文。',
                      )}
                    </p>
                    {pdfPaths.map((path) => (
                      <button key={path} onClick={() => void followCitation(dialog.citation!, path)}>
                        {path}
                      </button>
                    ))}
                  </div>
                )}
                {dialog.type === 'vault' && (
                  <div className="choices">
                    <small>{data.root}</small>
                    <button onClick={() => switchLibrary('choose')}>
                      <FolderOpen size={17} />
                      {t('Open local folder', '打开本地文件夹')}
                    </button>
                    <button onClick={() => switchLibrary('sample')}>
                      <img width={18} src="/moyu.svg" alt="" />
                      {t('Open sample vault', '打开示例知识库')}
                    </button>
                    <button onClick={() => action('refresh')}>
                      <RefreshCw size={16} />
                      {t('Refresh file list', '刷新文件列表')}
                    </button>
                    {native && (
                      <button onClick={() => action('reveal')}>
                        <HardDrive size={16} />
                        {t('Show in file manager', '在文件管理器中显示')}
                      </button>
                    )}
                  </div>
                )}
                {dialog.type === 'settings' && (
                  <div className="choices">
                    <label>
                      {t('Language', '语言')}
                      <select
                        value={language}
                        onChange={(e) => void switchLanguage(e.currentTarget.value)}
                        disabled={busy}
                      >
                        <option value="en" lang="en">
                          English
                        </option>
                        <option value="zh-CN" lang="zh-CN">
                          简体中文
                        </option>
                      </select>
                    </label>
                    <label>
                      {t('Text size', '正文字号')}{' '}
                      <input
                        type="range"
                        min="13"
                        max="22"
                        value={size}
                        onChange={(e) => setSize(+e.target.value)}
                      />
                      {size} px
                    </label>
                    <label>
                      {t('Show outline and backlinks', '显示大纲与反向链接')}{' '}
                      <input type="checkbox" checked={right} onChange={() => setRight(!right)} />
                    </label>
                    <button onClick={() => action('vault')}>
                      <FolderOpen size={16} />
                      {t('Manage vaults', '管理知识库')}
                    </button>
                    <small>
                      {t('Moyu', '墨屿 Moyu')} {appVersion} · MIT
                      <br />
                      {native
                        ? t(
                            'Files stay on this device. Text saves automatically.',
                            '文档保存在本机，文本自动保存。',
                          )
                        : t(
                            'Browser demo. Your sample vault stays in this browser.',
                            '浏览器演示版。示例库保存在此浏览器中。',
                          )}
                    </small>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {warning && (
        <div className="overlay">
          <div className="modal">
            <p>{warning.message}</p>
            <div className="form-actions">
              <button autoFocus onClick={() => warning.finish(false)}>
                {t('Cancel', '取消')}
              </button>
              <button className="primary" onClick={() => warning.finish(true)}>
                {t('Discard changes', '放弃修改')}
              </button>
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
