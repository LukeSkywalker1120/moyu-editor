import { expect, it, vi } from 'vitest'
import { outline, relativePath, resolver, wikiLinks } from './lib'
import { TextBuffer } from './buffer'

it('resolves links in the current folder before another file of the same name', () => {
  const find = resolver(
    ['旅行/计划.md', '首页/计划.md', '日程.markdown', '附件/资料.pdf'].map((path) => ({
      path,
      kind: 'markdown',
      size: 12,
    })),
  )
  expect(find('旅行/笔记.md', '计划#概览|详情')).toBe('旅行/计划.md')
  expect(find('旅行/笔记.md', '首页/计划')).toBe('首页/计划.md')
  expect(find('旅行/笔记.md', '../附件/资料.pdf')).toBe('附件/资料.pdf')
  expect(find('旅行/笔记.md', '日程')).toBe('日程.markdown')
  expect(relativePath('笔记.md', '../file.png')).toBe('')
})

it('skips fenced code for outlines and deduplicates wiki links', () => {
  const note = '# 记录\n[[山]] [[山|登山]]\n~~~\n## 示例\n[[例子]]\n~~~\n## 路线'
  expect(outline(note)).toEqual([
    { text: '记录', line: 1, level: 1 },
    { text: '路线', line: 7, level: 2 },
  ])
  expect(wikiLinks(note)).toEqual(['山'])
})

it('serializes concurrent save requests and preserves CRLF', async () => {
  const write = vi.fn().mockResolvedValueOnce('v2').mockResolvedValueOnce('v3')
  const doc = new TextBuffer('a.md', { text: 'a\r\nb', revision: 'v1' }, () => {}, write)
  doc.edit('c\nd')
  const first = doc.flush()
  doc.edit('e\nf')
  expect(await Promise.all([first, doc.flush()])).toEqual([true, true])
  expect(write.mock.calls).toEqual([
    ['a.md', 'c\r\nd', 'v1'],
    ['a.md', 'e\r\nf', 'v2'],
  ])
  expect(doc.dirty).toBe(false)
})

it('does not discard a failed save', async () => {
  const doc = new TextBuffer(
    'x',
    { text: '原文', revision: 'v1' },
    () => {},
    async () => {
      throw new Error('conflict')
    },
  )
  doc.edit('草稿')
  expect(await doc.flush()).toBe(false)
  expect(doc.dirty).toBe(true)
  expect(doc.text).toBe('草稿')
  expect(doc.error).toContain('conflict')
})
