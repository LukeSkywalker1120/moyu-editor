import { t } from './i18n'
import { invoke, isTauri } from '@tauri-apps/api/core'

export type Entry = {
  path: string
  kind: 'folder' | 'markdown' | 'pdf' | 'text' | 'image'
  size: number
}
export type Workspace = { root: string; entries: Entry[]; temporary?: boolean }
export type Hit = { path: string; line: number; snippet: string }
export type TextDoc = { text: string; revision: string }
export type Heading = { level: number; text: string; line: number }

export async function call<T>(cmd: string, args: Record<string, unknown> | Uint8Array = {}): Promise<T> {
  if (isTauri()) return invoke<T>(cmd, args)
  return (await import('./demo')).default<T>(cmd, args)
}

export const filename = (path: string) => path.split(/[/\\]/).pop() || path
export const title = (path: string) => filename(path).replace(/\.(md|markdown)$/i, '')
export const parent = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
export const isText = (kind: string) => kind === 'markdown' || kind === 'text'
export const homeNote = t('Travel Journal/Western Sichuan Trek.md', '旅行手记/川西徒步计划.md')
export const sampleTabs = [
  homeNote,
  t('Travel Journal/Packing List.md', '旅行手记/徒步装备清单.md'),
  t('Attachments/Trail Guide.pdf', '附件/路线手册.pdf'),
]

export function relativePath(source: string, target: string) {
  const parts = target.startsWith('/') ? [] : source.split('/').slice(0, -1)
  for (const item of target.split('/')) {
    if (item === '..') {
      if (!parts.length) return ''
      parts.pop()
    } else if (item && item !== '.') parts.push(item)
  }
  return parts.join('/')
}

export function resolver(entries: Entry[]) {
  const files = entries.filter((e) => e.kind !== 'folder')
  const full = new Map(files.map((e) => [e.path.toLowerCase(), e.path]))
  const short = new Map(files.map((e) => [title(e.path).toLowerCase(), e.path]))
  return (source: string, target: string) => {
    const key = target.split(/[|#]/)[0].trim().toLowerCase()
    if (!key) return ''
    const local = relativePath(source, key)
    for (const path of [local, key]) {
      const match = full.get(path) || full.get(path + '.md') || full.get(path + '.markdown')
      if (match) return match
    }
    return short.get(key.replace(/\.(md|markdown)$/, '')) || ''
  }
}

function outsideCode(text: string, handle: (line: string, index: number) => void) {
  let fence = ''
  text.split(/\r?\n/).forEach((line, i) => {
    const marker = line.match(/^\s*(```|~~~)/)?.[1]
    if (marker) {
      if (!fence || fence === marker) fence = fence ? '' : marker
    } else if (!fence) handle(line, i + 1)
  })
}
export function outline(text: string): Heading[] {
  const result: Heading[] = []
  outsideCode(text, (value, line) => {
    const m = value.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (m) result.push({ level: m[1].length, text: m[2], line })
  })
  return result
}

export function wikiLinks(text: string): string[] {
  const links = new Set<string>()
  outsideCode(text, (line) => {
    for (const match of line.matchAll(/\[\[([^[\]\n]+)\]\]/g)) {
      const target = match[1].split(/[|#]/)[0].trim()
      if (target) links.add(target)
    }
  })
  return [...links]
}

export async function binary(path: string) {
  return new Uint8Array(await call<ArrayBuffer>('read_bytes', { path }))
}

export function objectUrl(bytes: Uint8Array, path: string) {
  const format = filename(path).split('.').pop()?.toLowerCase()
  return URL.createObjectURL(
    new Blob([bytes as Uint8Array<ArrayBuffer>], {
      type: 'image/' + (format === 'jpg' ? 'jpeg' : format),
    }),
  )
}

// Reader and PDF export wait on the same local image resource. Editor widgets
// need only the disposer. No network or data URLs from the document are used.
export function imageResource(img: HTMLImageElement, path: string) {
  let disposed = false
  let url = ''
  const ready = /\.(jpe?g|png|webp|gif)$/i.test(path)
    ? binary(path)
        .then((data) => {
          if (!disposed) img.src = url = objectUrl(data, path)
        })
        .catch(() => {
          img.alt = t('Could not load image ', '无法打开图片　') + filename(path)
        })
    : Promise.resolve()
  return {
    ready,
    dispose() {
      disposed = true
      if (url) URL.revokeObjectURL(url)
    },
  }
}

export function loadImage(img: HTMLImageElement, path: string) {
  return imageResource(img, path).dispose
}
