import { language, t } from './i18n'
import { useEffect, useState } from 'react'
import {
  Boxes,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Code2,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Image,
  Link2,
  ListTree,
  Maximize2,
  Network,
  PanelLeft,
  Search,
  Settings2,
  Star,
  Upload,
  X,
} from 'lucide-react'
import { call, filename, parent, title, type Entry, type Heading, type Hit, type Workspace } from './lib'

export const graphTab = ':graph'
export const displayName = (path: string) =>
  path === graphTab ? t('Graph view', '关系图谱') : title(path)
export const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
export function Glyph({ path }: { path: string }) {
  if (path === graphTab) return <Network size={16} />
  if (/\.pdf$/i.test(path)) return <span className="pdf-icon">PDF</span>
  if (/\.(png|jpe?g|gif|webp)$/i.test(path)) return <Image size={16} className="image-icon" />
  if (/\.(md|markdown)$/i.test(path)) return <FileText size={16} />
  return <Code2 size={16} />
}

type SideProps = {
  data: Workspace
  active: string
  favorites: string[]
  expanded: string[]
  selected: string
  toggle: (folder: string) => void
  select: (path: string) => void
  open: (path: string) => void
  action: (kind: string) => void
  rename: (path: string) => void
}
export function Sidebar(p: SideProps) {
  const [starred, setStarred] = useState(false)
  const folders = new Map<string, Entry[]>()
  for (const entry of p.data.entries) {
    const dir = parent(entry.path)
    if (!folders.has(dir)) folders.set(dir, [])
    folders.get(dir)!.push(entry)
  }
  const priority = [
    'Travel Journal',
    'Inspiration',
    'Journal',
    'Reading Notes',
    'Attachments',
    '旅行手记',
    '灵感笔记',
    '日常记录',
    '阅读摘录',
    '附件',
  ]
  function tree(dir: string, level = 0): React.ReactNode {
    const entries = folders.get(dir) || []
    entries.sort((a, b) => {
      if (a.kind !== b.kind && (a.kind === 'folder' || b.kind === 'folder'))
        return a.kind === 'folder' ? -1 : 1
      const x = priority.indexOf(a.path),
        y = priority.indexOf(b.path)
      if (x >= 0 || y >= 0) return (x < 0 ? Infinity : x) - (y < 0 ? Infinity : y)
      return a.path.localeCompare(b.path, language, { numeric: true })
    })
    return entries.map(({ path, kind }) => {
      const folder = kind === 'folder',
        opened = p.expanded.includes(path)
      const active = p.active === path
      return (
        <div key={path}>
          <button
            className={
              'tree-node ' +
              (active ? 'current ' : '') +
              (folder ? 'folder ' : '') +
              (path === p.selected ? 'selected' : '')
            }
            onClick={() => {
              if (folder) {
                p.toggle(path)
                p.select(path)
              } else p.open(path)
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              p.rename(path)
            }}
            title={path}
            style={{ paddingLeft: (folder ? 7 : 26) + level * 17 }}
          >
            {folder ? (
              <>
                {opened ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                {opened ? <FolderOpen size={17} /> : <Folder size={17} />}
              </>
            ) : (
              <Glyph path={path} />
            )}
            <span className="ellipsis">{displayName(path)}</span>
            {p.favorites.includes(path) && <Star className="file-star" size={12} />}
          </button>
          {folder && opened && tree(path, level + 1)}
        </div>
      )
    })
  }

  return (
    <aside className="sidebar">
      <div className="brand">
        <img src="/moyu.svg" alt="" />
        <b>{t('Moyu', '墨屿')}</b>
        {language === 'zh-CN' && <span>Moyu</span>}
        <button
          className="icon push"
          title={t('Hide sidebar', '收起文件栏')}
          onClick={() => p.action('left')}
        >
          <PanelLeft size={17} />
        </button>
      </div>
      <button className="open-search" onClick={() => p.action('search')}>
        <Search size={16} />
        {t('Search', '搜索')}
        <kbd>{mod} K</kbd>
      </button>
      <div className="shortcuts">
        <button className="nav-item" onClick={() => setStarred(!starred)}>
          <Star size={17} />
          {t('Favorites', '收藏夹')}
          {starred ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        {starred && (
          <div className="fav-list">
            {p.favorites.length ? (
              p.favorites.map((path) => (
                <button key={path} className="tree-node" onClick={() => p.open(path)}>
                  <Glyph path={path} />
                  <span className="ellipsis">{title(path)}</span>
                </button>
              ))
            ) : (
              <small>{t('Star a file to add it here.', '点星标收藏常用文件')}</small>
            )}
          </div>
        )}
        <button
          className={'nav-item ' + (p.active === graphTab ? 'current' : '')}
          onClick={() => p.open(graphTab)}
        >
          <Network size={17} />
          {t('Graph view', '关系图谱')}
        </button>
      </div>
      <div className="file-label">
        <button title={t('Select root folder', '选择根目录')} onClick={() => p.select('')}>
          {t('Files', '文件')}
        </button>
        <button className="icon push" title={t('New note', '新建笔记')} onClick={() => p.action('new')}>
          <FilePlus2 size={16} />
        </button>
        <button className="icon" title={t('New folder', '新建文件夹')} onClick={() => p.action('folder')}>
          <FolderPlus size={16} />
        </button>
        <button className="icon" title={t('Import file', '导入文件')} onClick={() => p.action('import')}>
          <Upload size={15} />
        </button>
      </div>
      <div className="tree">
        {tree('')}
        {!p.data.entries.length && (
          <button className="nav-item" onClick={() => p.action('new')}>
            {t('Create your first note', '新建第一篇笔记')}
          </button>
        )}
      </div>
      <div className="vault">
        <button className="vault-name" title={p.data.root} onClick={() => p.action('vault')}>
          <Boxes size={18} />
          <span className="ellipsis">{filename(p.data.root)}</span>
          <ChevronsUpDown size={13} />
        </button>
        <button className="icon push" title={t('Settings', '设置')} onClick={() => p.action('settings')}>
          <Settings2 size={17} />
        </button>
      </div>
    </aside>
  )
}

export type Edge = { source: string; target: string }
function MiniGraph({ path, edges, open }: { path: string; edges: Edge[]; open: (path: string) => void }) {
  const neighbors = (key: string) =>
    [
      ...new Set(
        edges.flatMap((e) => (e.source === key ? [e.target] : e.target === key ? [e.source] : [])),
      ),
    ].filter((x) => x !== key)
  const related = neighbors(path).slice(0, 10)
  const points = related.map((key, i) => {
    const angle = -2.72 + (2 * Math.PI * i) / related.length
    return {
      key,
      x: 106 + Math.cos(angle) * (i % 2 ? 65 : 74),
      y: 80 + Math.sin(angle) * (i % 2 ? 56 : 52),
    }
  })
  const satellites = points.flatMap((p) =>
    neighbors(p.key)
      .filter((k) => !related.includes(k) && k !== path)
      .slice(0, 2)
      .map((k, i) => ({
        key: k,
        x: Math.min(202, Math.max(10, p.x + (i ? 22 : -24))),
        y: Math.min(150, Math.max(12, p.y + (p.y < 86 ? -18 : 20))),
        parent: p,
      })),
  )
  return (
    <svg viewBox="0 0 212 162" className="mini-graph" aria-label={t('Local graph', '局部关系图')}>
      {points.map((p) => (
        <line key={p.key} x1={106} y1={80} x2={p.x} y2={p.y} />
      ))}
      {satellites.map((p) => (
        <g key={p.key + p.parent.key} onClick={() => open(p.key)}>
          <title>{title(p.key)}</title>
          <line x1={p.x} y1={p.y} x2={p.parent.x} y2={p.parent.y} />
          <circle cx={p.x} cy={p.y} r="3.5" fill="#b6bbc9" />
        </g>
      ))}
      {points.map((p, i) => (
        <g key={p.key} onClick={() => open(p.key)}>
          <title>{title(p.key)}</title>
          <circle
            cx={p.x}
            cy={p.y}
            r={5 + (i % 3)}
            fill={['#998aea', '#8fb5eb', '#998ae9', '#79c3ae'][i % 4]}
          />
        </g>
      ))}
      <circle cx="106" cy="80" r="16" fill="#ebe8ff" />
      <circle cx="106" cy="80" r="9.5" fill="#6856dd" />
    </svg>
  )
}

type InfoProps = {
  active: string
  outline: Heading[]
  edges: Edge[]
  currentLine: number
  open: (path: string) => void
  go: (line: number) => void
}
export function Inspector(p: InfoProps) {
  const links = p.edges.filter((e) => e.target === p.active).map((e) => e.source)
  const focused = p.outline.filter((h) => h.line <= p.currentLine).at(-1)
  const [closed, setClosed] = useState<string[]>([])
  const section = (
    label: string,
    icon: React.ReactNode,
    body: React.ReactNode,
    count?: number,
    expand = false,
  ) => (
    <section>
      <div className="info-title">
        <button
          onClick={() =>
            setClosed(closed.includes(label) ? closed.filter((i) => i !== label) : [...closed, label])
          }
        >
          {icon}
          {label}
          {count !== undefined && <small>{count}</small>}
          {!expand && (closed.includes(label) ? <ChevronRight size={14} /> : <ChevronDown size={14} />)}
        </button>
        {expand && (
          <button
            className="icon"
            title={t('Open graph view', '展开关系图谱')}
            onClick={() => p.open(graphTab)}
          >
            <Maximize2 size={14} />
          </button>
        )}
      </div>
      {!closed.includes(label) && body}
    </section>
  )
  return (
    <aside className="inspector">
      {section(
        t('Outline', '大纲'),
        <ListTree size={16} />,
        <div className="toc">
          {p.outline.map((h) => (
            <button
              key={h.line}
              className={'ellipsis ' + (h === focused ? 'selected' : '')}
              style={{ paddingLeft: 12 + Math.max(0, h.level - (p.outline[0]?.level || 1)) * 15 }}
              onClick={() => p.go(h.line)}
            >
              {h.text}
            </button>
          ))}
          {!p.outline.length && (
            <small>{t('Headings will appear here.', '添加标题后会显示在这里')}</small>
          )}
        </div>,
      )}
      {section(
        t('Local graph', '局部关系图'),
        <Network size={16} />,
        p.edges.some((e) => e.source === p.active || e.target === p.active) ? (
          <MiniGraph path={p.active} edges={p.edges} open={p.open} />
        ) : (
          <small>{t('Link a note with [[note name]].', '用 [[笔记名]] 连接其他笔记')}</small>
        ),
        undefined,
        true,
      )}
      {section(
        t('Backlinks', '反向链接'),
        <Link2 size={16} />,
        <div className="backlinks">
          {links.map((path) => (
            <button key={path} title={path} onClick={() => p.open(path)}>
              <Glyph path={path} />
              <span className="ellipsis">{title(path)}</span>
            </button>
          ))}
          {!links.length && <small>{t('No notes link here yet.', '还没有笔记链接到这里')}</small>}
        </div>,
        links.length,
      )}
    </aside>
  )
}

export function SearchBox({
  data,
  close,
  open,
}: {
  data: Workspace
  close: () => void
  open: (path: string, line?: number) => void
}) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    setHits([])
    setIndex(0)
    setError('')
    if (!query.trim()) return
    let enabled = true
    const id = setTimeout(
      () =>
        call<Hit[]>('search', { query: query.trim() })
          .then((v) => {
            if (enabled) setHits(v)
          })
          .catch((e) => setError(String(e))),
      140,
    )
    return () => {
      enabled = false
      clearTimeout(id)
    }
  }, [query])
  const files = data.entries
    .filter((e) => e.kind !== 'folder' && e.path.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 50)
  const results = [...files.map((e) => ({ path: e.path, line: 0, snippet: parent(e.path) })), ...hits]
  function select(i: number) {
    const item = results[i]
    if (item) {
      close()
      open(item.path, item.line || undefined)
    }
  }
  return (
    <div className="search-box">
      <header>
        <Search size={19} />
        <input
          placeholder={t('Search file names and contents…', '搜索文件名或正文…')}
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') select(index)
            if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
              e.preventDefault()
              const n = Math.max(
                0,
                Math.min(results.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)),
              )
              setIndex(n)
              document.getElementById('hit-' + n)?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
        <button className="icon" title={t('Close search', '关闭搜索')} onClick={close}>
          <X size={17} />
        </button>
      </header>
      <div>
        {!results.length && <p>{error || t('No results found.', '没有匹配的文件或正文')}</p>}
        {results.map((r, i) => (
          <button
            key={i}
            id={'hit-' + i}
            className={index === i ? 'selected' : ''}
            onMouseMove={() => setIndex(i)}
            onClick={() => select(i)}
          >
            <Glyph path={r.path} />
            <span className="ellipsis">
              {displayName(r.path)}
              {r.line ? t(`  ·  Line ${r.line}`, `  ·  第 ${r.line} 行`) : ''}
              {r.snippet && <small className="ellipsis">{r.snippet}</small>}
            </span>
            {i === index && <Check className="push" size={15} />}
          </button>
        ))}
      </div>
    </div>
  )
}
