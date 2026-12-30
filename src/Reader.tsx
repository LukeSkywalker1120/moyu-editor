import { t } from './i18n'
import { useLayoutEffect, useRef } from 'react'
import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'
import { imageResource, relativePath } from './lib'
import './reader.css'

const md = new MarkdownIt({ html: false })
const escape = md.utils.escapeHtml

function decode(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

// Parse wiki links as inline tokens. Escapes, code spans and fenced blocks
// remain the responsibility of the Markdown parser.
md.inline.ruler.before('link', 'wiki', (state, silent) => {
  if (state.linkLevel || !state.src.startsWith('[[', state.pos)) return false
  const match = /^\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]*))?\]\]/.exec(state.src.slice(state.pos, state.posMax))
  if (!match) return false
  const target = match[1].trim()
  if (!target || !md.validateLink(target)) return false
  if (!silent) {
    state.push('link_open', 'a', 1).attrSet('data-target', target)
    state.push('text', '', 0).content = match[2]?.trim() || target
    state.push('link_close', 'a', -1)
  }
  state.pos += match[0].length
  return true
})

md.renderer.rules.link_open = (tokens, i) => {
  const href = String(tokens[i].attrGet('href') || '')
  const target = tokens[i].attrGet('data-target') || (/^\w+:/.test(href) ? href : decode(href))
  return `<a href="#" data-target="${escape(String(target))}">`
}

// Never put user-provided image URLs into a src, even in the HTML passed
// to the sanitizer. Local bytes are resolved only after rendering.
md.renderer.rules.image = (tokens, i, options, env, renderer) => {
  const source = decode(String(tokens[i].attrGet('src') || '')).trim()
  const alt = escape(renderer.renderInlineAsText(tokens[i].children || [], options, env))
  if (/^(?:[a-z][\w+.-]*:|[\\/]{2})/i.test(source) || !/\.(png|jpe?g|gif|webp)$/i.test(source)) {
    return alt
  }
  return `<img data-image="${escape(source)}" alt="${alt}">`
}

md.renderer.rules.text = (tokens, i) =>
  escape(tokens[i].content).replace(/(^|\s)(#[\p{L}\p{N}_-]+)/gu, '$1<span class="reader-tag">$2</span>')

md.core.ruler.push('reading', (state) => {
  const { tokens } = state
  tokens.forEach((token, i) => {
    if (token.map && token.type !== 'inline' && token.nesting !== -1) {
      token.attrSet('data-line', String(token.map[0] + 1))
      if (token.type === 'fence' || token.type === 'code_block') {
        token.attrSet('data-code-start', String(token.map[0] + (token.type === 'fence' ? 2 : 1)))
      }
    }
    if (
      token.type !== 'inline' ||
      tokens[i - 1]?.type !== 'paragraph_open' ||
      tokens[i - 2]?.type !== 'list_item_open'
    )
      return
    const first = token.children?.[0]
    if (first?.type !== 'text') return
    const task = /^\[([xX ])\]\s+/.exec(first.content)
    if (!task) return
    const checked = task[1] !== ' '
    const box = new state.Token('task_checkbox', 'input', 0)
    box.attrSet('type', 'checkbox')
    box.attrSet('disabled', '')
    box.attrSet('aria-label', checked ? t('Completed', '已完成') : t('Incomplete', '未完成'))
    if (checked) box.attrSet('checked', '')
    tokens[i - 2].attrSet('class', checked ? 'reader-task reader-done' : 'reader-task')
    first.content = first.content.slice(task[0].length)
    token.children!.unshift(box)
  })
})

export function readingContent(text: string, path: string) {
  const content =
    DOMPurify.sanitize(md.render(text), {
      USE_PROFILES: { html: true },
      FORBID_ATTR: ['src', 'srcset'],
      RETURN_DOM_FRAGMENT: true,
    }) ?? document.createDocumentFragment()
  const images = Array.from(content.querySelectorAll<HTMLImageElement>('img[data-image]'), (img) => {
    const source = img.dataset.image!
    if (source.endsWith('Alpine Sunset.png') || source.endsWith('雪山日落.png'))
      img.className = 'reader-cover'
    return imageResource(img, relativePath(path, source))
  })
  return {
    content,
    ready: Promise.all(images.map((image) => image.ready)),
    dispose: () => images.forEach((image) => image.dispose()),
  }
}

type Props = {
  text: string
  path: string
  onLink: (target: string) => void
  jump?: { line: number }
}

export default function Reader({ text, path, onLink, jump }: Props) {
  const article = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const { content, dispose } = readingContent(text, path)
    article.current!.replaceChildren(content)
    return dispose
  }, [text, path])

  useLayoutEffect(() => {
    const root = article.current!
    const scroller = root.parentElement!
    if (!jump) {
      scroller.scrollTop = 0
      return
    }
    let target: HTMLElement = root
    for (const block of root.querySelectorAll<HTMLElement>('[data-line]')) {
      if (Number(block.dataset.line) > jump.line) break
      target = block
    }
    const offset = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    const codeStart = Number(target.dataset.codeStart)
    // A fenced code block is one token, but search can target any line in it.
    const row = codeStart ? Math.max(0, jump.line - codeStart) : 0
    const shift = row
      ? Math.min(row * parseFloat(getComputedStyle(target).lineHeight), target.offsetHeight)
      : 0
    scroller.scrollTop += offset - 24 + shift
  }, [jump, path, text])

  return (
    <div className="reader">
      <article
        ref={article}
        onClick={(event) => {
          const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[data-target]')
          if (!anchor) return
          event.preventDefault()
          if (anchor.dataset.target) onLink(anchor.dataset.target)
        }}
      />
    </div>
  )
}
