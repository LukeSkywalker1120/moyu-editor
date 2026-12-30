// Browser preview only. Desktop builds dispatch these operations to the Rust vault.
import { t } from './i18n'
import { isText, parent, wikiLinks, type Entry, type Hit } from './lib'

type Item = Entry & { data: string | Blob | null; revision: string }
type Library = { root: string; files: Map<string, Item>; db?: IDBDatabase }
let sample: Promise<Library> | undefined
let current: Library
const encoder = new TextEncoder()
const conflict = t(
  'This file changed elsewhere. Reopen it or save a copy.',
  '文件已在外部修改，请重新打开或另存为。',
)

function kindFor(path: string): Entry['kind'] | undefined {
  if (/\.(md|markdown)$/i.test(path)) return 'markdown'
  if (/\.pdf$/i.test(path)) return 'pdf'
  if (/\.(png|jpe?g|webp|gif)$/i.test(path)) return 'image'
  if (/\.(txt|json|rs|toml|ya?ml|csv|log|css|html|js|ts|py|xml|ini|tex)$/i.test(path)) return 'text'
}

function allowed(path: string) {
  return path
    .split('/')
    .every((name) => name && !/^(\.|target$|node_modules$)|[ .]$|[\\:\x00-\x1f]/i.test(name))
}

function item(path: string, data: Item['data']): Item {
  const kind = data == null ? 'folder' : kindFor(path)
  if (!kind) throw new Error(t('Unsupported file type.', '不支持此文件格式'))
  if (!isText(kind) && typeof data === 'string') data = new Blob([data])
  const size = typeof data === 'string' ? encoder.encode(data).length : data?.size || 0
  const limit = isText(kind) ? 8 : 128
  if (size > limit * 1024 * 1024)
    throw new Error(t(`File exceeds the ${limit} MiB limit.`, `文件超过 ${limit} MiB 上限`))
  if (typeof data === 'string' && data.includes('\0'))
    throw new Error(t('Text cannot contain null bytes.', '文本不能包含空字节'))
  return { path, data, kind, size, revision: crypto.getRandomValues(new Uint32Array(4)).join('-') }
}

function withFolders(items: Item[]) {
  const files = new Map<string, Item>()
  for (const file of items) {
    files.set(file.path, file)
    for (let dir = parent(file.path); dir && !files.has(dir); dir = parent(dir)) {
      files.set(dir, item(dir, null))
    }
  }
  return files
}

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(t('moyu-demo-en', 'moyu-demo'), 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files', { keyPath: 'path' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function loadFiles(db: IDBDatabase, path?: string): Promise<Item[]> {
  return new Promise((resolve, reject) => {
    const request = db.transaction('files').objectStore('files').getAll(path)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// Keep the in-memory copy unchanged until the write transaction commits.
async function commit(lib: Library, put: Item[], remove: Item[] = []) {
  const db = lib.db
  if (db)
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('files', 'readwrite')
      const store = tx.objectStore('files')
      for (const before of remove) {
        const check = store.get(before.path)
        check.onsuccess = () => {
          if (check.result?.revision !== before.revision) tx.abort()
        }
      }
      for (const file of remove) store.delete(file.path)
      for (const file of put) store.add(file)
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error || new Error(conflict))
    })
  for (const file of remove) lib.files.delete(file.path)
  for (const file of put) lib.files.set(file.path, file)
}

async function loadSample(): Promise<Library> {
  const db = await openStore().catch(() => undefined)
  const entries = db ? await loadFiles(db) : []
  const lib: Library = {
    root: db ? t('My Vault', '我的知识库') : t('My Vault (temporary copy)', '我的知识库（临时副本）'),
    db,
    files: new Map(entries.map((file) => [file.path, file])),
  }
  if (!entries.length) {
    const [notes, lake, guide] = await Promise.all(
      [t('notes.json', 'notes.zh-CN.json'), 'lake.png', t('guide.pdf', 'guide.zh-CN.pdf')].map(
        async (name) => {
          const response = await fetch('/sample/' + name)
          if (!response.ok) throw new Error(t('Could not load sample file ', '无法载入示例文件 ') + name)
          return response
        },
      ),
    )
    const text: Record<string, string> = await notes.json()
    const files = withFolders([
      ...Object.entries(text).map(([path, value]) => item(path, value)),
      item(t('Attachments/Alpine Sunset.png', '附件/雪山日落.png'), await lake.blob()),
      item(t('Attachments/Trail Guide.pdf', '附件/路线手册.pdf'), await guide.blob()),
    ])
    try {
      await commit(lib, [...files.values()])
    } catch (error) {
      // Another tab may have populated the sample during the fetch.
      if (!db || !(error instanceof DOMException) || error.name !== 'ConstraintError') throw error
      lib.files = new Map((await loadFiles(db)).map((file) => [file.path, file]))
    }
  }
  return lib
}

function pick(directory = false): Promise<File[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    if (directory && !('webkitdirectory' in input))
      return reject(
        new Error(t('Use the desktop app to open local folders.', '请在桌面版打开本地文件夹')),
      )
    input.type = 'file'
    input.webkitdirectory = directory
    input.hidden = true
    input.onchange = input.oncancel = () => {
      input.remove()
      resolve(Array.from(input.files || []))
    }
    document.body.append(input)
    input.click()
  })
}

async function imported(path: string, file: File) {
  const entry = item(path, file)
  if (isText(entry.kind)) {
    const bytes = await file.arrayBuffer()
    try {
      return item(path, new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes))
    } catch {
      throw new Error(t(`${path} is not valid UTF-8 text.`, `${path} 不是有效的 UTF-8 文本`))
    }
  }
  return item(path, new Blob([file], { type: file.type }))
}

async function workspace(action: string) {
  if (action === 'choose') {
    const files = await pick(true)
    if (
      !files.length ||
      !confirm(
        t(
          'The browser opens a temporary copy. Changes will be lost if you reload or switch vaults. Continue?',
          '浏览器仅打开临时副本，修改不会写回原文件，刷新页面或切换知识库后将丢失。继续打开？',
        ),
      )
    )
      return null
    const [root] = files[0].webkitRelativePath.split('/')
    const items: Item[] = []
    for (const file of files) {
      const path = file.webkitRelativePath.slice(root.length + 1)
      if (allowed(path) && kindFor(path)) items.push(await imported(path, file))
    }
    current = { root: root + t(' (temporary copy)', '（临时副本）'), files: withFolders(items) }
  } else if (action === 'start' || action === 'sample') {
    current = await (sample ??= loadSample())
  } else if (action === 'refresh') {
    const lib = current
    if (lib.db) lib.files = new Map((await loadFiles(lib.db)).map((file) => [file.path, file]))
  } else throw new Error(t('Unknown action.', '未知操作'))
  const entries = [...current.files.values()].map(({ path, kind, size }) => ({ path, kind, size }))
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { root: current.root, entries, temporary: !current.db }
}

function checkNew(lib: Library, path: string) {
  if (!allowed(path)) throw new Error(t('Invalid path or hidden folder.', '路径无效或指向隐藏目录'))
  if (lib.files.has(path))
    throw new Error(t('A file or folder with that name already exists.', '已存在同名文件或文件夹'))
  if (parent(path) && lib.files.get(parent(path))?.kind !== 'folder')
    throw new Error(t('Parent folder not found.', '找不到父文件夹'))
}

function download(name: string, data: BlobPart, type: string) {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(new Blob([data], { type }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  return true
}

async function dispatch(cmd: string, args: any) {
  if (cmd === 'workspace') return workspace(args.action)
  const lib = current
  const { path, dest, text } = args
  // A reload after a conflict must see the other tab's committed version.
  if (lib?.db && (cmd === 'read_text' || cmd === 'read_bytes')) {
    const [latest] = await loadFiles(lib.db, path)
    if (!latest) throw new Error(t('File not found.', '找不到文件'))
    lib.files.set(path, latest)
  }
  const file = lib?.files.get(path)
  switch (cmd) {
    case 'read_bytes':
      if (file?.data == null) throw new Error(t('File not found.', '找不到文件'))
      return typeof file.data === 'string' ? encoder.encode(file.data).buffer : file.data.arrayBuffer()
    case 'read_text':
    case 'save_text': {
      if (typeof file?.data !== 'string') throw new Error(t('Text file not found.', '找不到文本文件'))
      if (cmd === 'read_text') return { text: file.data, revision: file.revision }
      if (args.revision !== file.revision) throw new Error(conflict)
      const next = item(path, text)
      await commit(lib, [next], [file])
      return next.revision
    }
    case 'create':
      checkNew(lib, path)
      return commit(lib, [item(path, args.folder ? null : (text ?? ''))])
    case 'rename': {
      if (!file) throw new Error(t('File or folder not found.', '找不到文件或文件夹'))
      checkNew(lib, dest)
      if (dest.startsWith(path + '/'))
        throw new Error(t('You cannot move a folder into itself.', '不能移动到自身目录中'))
      const kind = kindFor(dest)
      if (file.kind !== 'folder' && kind !== file.kind && !(isText(file.kind) && kind && isText(kind))) {
        throw new Error(t('Renaming a file cannot change its format.', '不能通过重命名转换文件格式'))
      }
      const before = [...lib.files.values()].filter((f) => f === file || f.path.startsWith(path + '/'))
      return commit(
        lib,
        before.map((f) => ({
          ...f,
          kind: f === file && f.kind !== 'folder' ? kind! : f.kind,
          path: dest + f.path.slice(path.length),
        })),
        before,
      )
    }
    case 'import_file': {
      const [selected] = await pick()
      if (!selected) return null
      const target = args.folder ? args.folder + '/' + selected.name : selected.name
      checkNew(lib, target)
      await commit(lib, [await imported(target, selected)])
      return target
    }
    case 'search': {
      const hits: Hit[] = []
      const needle = args.query.trim().toLowerCase()
      if (!needle) return hits
      for (const [path, { data }] of lib.files) {
        if (typeof data !== 'string') continue
        for (const [i, value] of data.split('\n').entries()) {
          const line = value.trim()
          const pos = line.toLowerCase().indexOf(needle)
          if (pos < 0) continue
          const start = Math.max(0, pos - 48)
          hits.push({ path, line: i + 1, snippet: line.slice(start, start + 180) })
          if (hits.length === 200) return hits
        }
      }
      return hits
    }
    case 'index_links':
      return Object.fromEntries(
        [...lib.files.values()]
          .filter((f) => f.kind === 'markdown')
          .map((f) => [f.path, wikiLinks(f.data as string).sort()]),
      )
    case 'export_pdf': {
      if (new TextDecoder().decode(args.slice(0, 5)) !== '%PDF-')
        throw new Error(t('Invalid PDF.', '不是有效的 PDF'))
      return download(t('Edited copy.pdf', '编辑副本.pdf'), args, 'application/pdf')
    }
    case 'export_report':
      return download(args.name, args.text, 'text/markdown;charset=utf-8')
    case 'open_url':
      if (!/^https?:\/\//.test(args.url))
        throw new Error(t('Only HTTP and HTTPS links are supported.', '仅支持 http 和 https 链接'))
      window.open(args.url, '_blank', 'noopener,noreferrer')
      return
    case 'reveal':
      throw new Error(
        t(
          'The browser works on a copy. Use the desktop app to reveal the folder.',
          '浏览器预览使用本地副本，请在桌面版中定位文件夹。',
        ),
      )
    default:
      throw new Error(t('Unknown action.', '未知操作'))
  }
}

export default async function demo<T>(cmd: string, args: any = {}): Promise<T> {
  return (await dispatch(cmd, args)) as T
}
