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
import { TextBuffer } from './buffer'
import './style.css'

const native = isTauri()
const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
type LinkIndex = Record<string, string[]>
type Dialog = { type: string; path?: string }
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
        message('找不到文件，请刷新知识库')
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
      return confirmChange('PDF 有尚未导出的修改，确定放弃这些修改吗？')
    }
    return true
  }

  async function switchLibrary(action: string) {
    setDialog(undefined)
    setBusy(true)
    try {
      if (!(await flushAll())) return
      const info = await call<Workspace | null>('workspace', { action })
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
      setExpanded(start ? ['旅行手记', '灵感笔记', '附件'] : [])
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
      if (!(await confirmChange('保存失败。确定要关闭文件并丢弃本地修改吗？'))) {
        visit(path)
        return
      }
    }
    if (doc?.marked && !(await confirmChange('还有未导出的修改，确定要放弃并关闭这个 PDF 吗？'))) return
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
  function link(target: string) {
    if (/^https?:\/\//i.test(target)) {
      call('open_url', { url: target }).catch(message)
      return
    }
    const dest = target.startsWith('#') ? active : resolve(active, target)
    if (dest) {
      const jump = target.split('#')[1]
      visit(dest, dest === active && jump ? headings.find((h) => h.text === jump)?.line : undefined)
    } else if (/^[^/:\\#|]+$/.test(target) && !target.includes('..')) {
      promptName('new', undefined, target)
    } else message('未找到链接目标　' + target)
  }

  function promptName(type: string, path?: string, initial?: string) {
    setError('')
    const name = path ? filename(path) : ''
    setValue(
      initial ??
        (type === 'rename' ? name : type === 'copy' ? name.replace(/(\.[^.]+)$/, ' 副本$1') : ''),
    )
    setDialog({ type, path })
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!dialog || busy) return
    const { type, path } = dialog
    let name = value.trim()
    if (!name || /[/\\]/.test(name)) {
      setError('请输入不含斜杠的名称')
      return
    }
    const dir = path ? parent(path) : (selected ?? parent(active))
    if (type === 'new' && !name.includes('.')) name += '.md'
    if ((type === 'new' || type === 'copy') && /\.(pdf|jpe?g|png|webp|gif)$/i.test(name)) {
      setError('新建笔记请使用文本格式，PDF 和图片可通过导入打开')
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
          if (d.marked) throw new Error('请先导出当前 PDF 的修改')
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
          else if (current?.buffer && (await current.buffer.flush())) message('已保存')
          break
        case 'reload':
          if (current?.buffer?.dirty && !(await confirmChange('重新载入会放弃未保存的修改，是否继续？')))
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
          message('已刷新文件列表')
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
    if (!busy && !warning && !dialog) {
      if (cmd === 'close') void closeTab(active)
      else void action(cmd)
    }
  }
  useEffect(() => {
    void switchLibrary('start')
    const handler = (e: KeyboardEvent) => keyHandler.current(e)
    const protect = (e: BeforeUnloadEvent) => {
      if ([...library.values()].some((d) => d.marked || d.buffer?.dirty)) {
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
    new: '新建笔记',
    folder: '新建文件夹',
    rename: '重命名',
    copy: '另存为副本',
    vault: '切换知识库',
    settings: '设置',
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
              <button className="icon" title="打开文件栏" onClick={() => setLeft(true)}>
                <PanelLeft size={17} />
              </button>
            )}
            <div className="arrows">
              <button className="icon" disabled={cursor <= 0} title="后退" onClick={() => move(-1)}>
                <ChevronLeft size={18} />
              </button>
              <button
                className="icon"
                title="前进"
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
                  <button title="关闭标签" className="close-tab" onClick={() => closeTab(path)}>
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
              title={'新建笔记 ' + mod + ' N'}
              onClick={() => action('new')}
            >
              <Plus size={17} />
            </button>
            <div className="tab-ops push">
              <button
                className="icon"
                title={focus ? '退出专注' : '专注模式'}
                onClick={() => setFocus(!focus)}
              >
                {focus ? <Minimize size={17} /> : <Maximize size={16} />}
              </button>
              {current?.kind === 'markdown' && !focus && (
                <button
                  className="icon"
                  title={right ? '收起大纲' : '显示大纲'}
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
                  <img src="/moyu.svg" width="52" alt="墨屿" />
                  <h2>墨屿 Moyu</h2>
                  <button onClick={() => action('new')}>
                    <FilePlus2 size={17} />
                    新建笔记<kbd>{mod} N</kbd>
                  </button>
                  <button onClick={() => action('vault')}>
                    <FolderOpen size={17} />
                    打开知识库<kbd>{mod} O</kbd>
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
                        保存失败
                      </>
                    ) : current.buffer.dirty ? (
                      '保存中…'
                    ) : (
                      <>
                        <Check size={14} />
                        已保存
                      </>
                    )}
                  </span>
                  <span>{count} 字符</span>
                  <span className="position">
                    第 {row} 行，第 {col} 列
                  </span>
                  <span>UTF-8</span>
                  <span className="language">{current.kind === 'markdown' ? 'Markdown' : '纯文本'}</span>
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
                  <button className="icon push" onClick={close}>
                    <X size={17} />
                  </button>
                </div>
                {textDialog && (
                  <form onSubmit={submit}>
                    <label>
                      位置　
                      {(dialog.path ? parent(dialog.path) : (selected ?? parent(active))) ||
                        filename(data.root)}
                    </label>
                    <input
                      required
                      autoFocus
                      value={value}
                      placeholder={dialog.type === 'folder' ? '文件夹名称' : '输入文件名，默认使用 .md'}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setValue(e.target.value)}
                    />
                    {error && <p className="form-error">{error}</p>}
                    <div className="form-actions">
                      <button type="button" onClick={close}>
                        取消
                      </button>
                      <button className="primary" disabled={busy}>
                        确定
                      </button>
                    </div>
                  </form>
                )}
                {dialog.type === 'vault' && (
                  <div className="choices">
                    <small>{data.root}</small>
                    <button onClick={() => switchLibrary('choose')}>
                      <FolderOpen size={17} />
                      打开本地文件夹
                    </button>
                    <button onClick={() => switchLibrary('sample')}>
                      <img width={18} src="/moyu.svg" alt="" />
                      打开示例知识库
                    </button>
                    <button onClick={() => action('refresh')}>
                      <RefreshCw size={16} />
                      刷新文件列表
                    </button>
                    {native && (
                      <button onClick={() => action('reveal')}>
                        <HardDrive size={16} />
                        在文件管理器中显示
                      </button>
                    )}
                  </div>
                )}
                {dialog.type === 'settings' && (
                  <div className="choices">
                    <label>
                      正文字号{' '}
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
                      显示大纲与反向链接{' '}
                      <input type="checkbox" checked={right} onChange={() => setRight(!right)} />
                    </label>
                    <button onClick={() => action('vault')}>
                      <FolderOpen size={16} />
                      管理知识库
                    </button>
                    <small>
                      墨屿 Moyu　0.1.0　·　MIT
                      <br />
                      {native
                        ? '文档保存在本机，文本自动保存。'
                        : '浏览器演示版。示例库保存在此浏览器中。'}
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
                取消
              </button>
              <button className="primary" onClick={() => warning.finish(true)}>
                放弃修改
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
