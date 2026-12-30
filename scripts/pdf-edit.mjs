// Test real text replacement, not just the visual appearance of the exported page.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { chromium } from 'playwright'

// Some PDF producers split words into runs and encode Chinese as compatibility radicals.
const compact = (text) => text.normalize('NFKC').replace(/\s/g, '')

async function extract(bytes) {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 })
  try {
    const doc = await task.promise
    const pages = []
    for (let i = 1; i <= doc.numPages; i++) {
      const content = await (await doc.getPage(i)).getTextContent()
      pages.push(compact(content.items.map((item) => item.str).join('')))
    }
    return pages
  } finally {
    await task.destroy()
  }
}

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1380, height: 900 } })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  const editor = page.locator('.pdf-editor:visible')
  const tool = (name) => editor.getByTitle(name, { exact: true }).click()
  const target = (text) => editor.locator(`.pdf-text-target[aria-label*="${text}"]`)

  async function openCopy(name, buffer) {
    const chooser = page.waitForEvent('filechooser')
    await page.getByTitle('导入文件', { exact: true }).click()
    await (await chooser).setFiles({ name, mimeType: 'application/pdf', buffer })
    await page.locator('.tab.active').getByText(name).waitFor()
    await editor.locator('.pdf-paper canvas').waitFor()
  }

  async function replace(match, original, replacement) {
    await editor.locator('.pdf-paper canvas').waitFor()
    await tool('编辑原文')
    await target(match).click()
    const input = editor.getByLabel('修改原文', { exact: true })
    assert.ok(compact(await input.inputValue()).includes(compact(original)))
    await input.fill(replacement)
    await input.press('Enter')
    await input.waitFor({ state: 'hidden' })
    await tool('撤销')
    await target(match).waitFor()
    await tool('重做')
    const download = page.waitForEvent('download')
    await tool('导出 PDF 副本')
    const bytes = await readFile(await (await download).path())
    const pages = await extract(bytes)
    assert.equal(pages.length, 2)
    assert.ok(!pages[0].includes(compact(original)), 'Original PDF text is still present')
    assert.ok(pages[0].includes(compact(replacement)), 'Replacement is missing or not selectable')
    return { pages, bytes }
  }

  await page.goto(process.env.MOYU_URL || 'http://localhost:1420')
  await page.getByTitle('Settings', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('zh-CN')
  await page.locator('.tab').getByText('路线手册.pdf').click()
  const guide = await extract(await readFile('public/sample/guide.zh-CN.pdf'))
  assert.ok(guide[0].includes('路线手册'))
  const { pages: changed, bytes } = await replace('路线', '路线手册', '高原漫游计划')
  assert.ok(changed[0].includes('沿着溪流和森林漫步'))
  assert.equal(changed[1], guide[1])
  await openCopy('导出结果.pdf', bytes)
  await tool('编辑原文')
  const line = target('高原漫游计划')
  await line.waitFor()
  // Verify the rendered glyphs too: a valid ToUnicode map alone cannot prove
  // that the embedded font subset renders every character.
  const ink = await line.evaluate((el) => {
    const canvas = el.closest('.pdf-paper').querySelector('canvas')
    const frame = canvas.getBoundingClientRect(),
      rect = el.getBoundingClientRect()
    const scale = canvas.width / frame.width
    const { data, width, height } = canvas
      .getContext('2d')
      .getImageData(
        (rect.left - frame.left) * scale,
        (rect.top - frame.top) * scale,
        rect.width * scale,
        rect.height * scale,
      )
    const bins = [0, 0, 0, 0, 0, 0]
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4] < 125) bins[Math.floor((x * 6) / width)]++
      }
    return bins
  })
  assert.ok(
    ink.every((n) => n > 80),
    'Missing CJK glyphs. Ink by character: ' + ink,
  )
  await line.click()
  const input = editor.getByLabel('修改原文', { exact: true })
  assert.equal(await input.inputValue(), '高原漫游计划')
  await input.fill('临时标题')
  await input.press('Escape')
  await line.waitFor()
  console.log(
    'Chinese glyphs rendered, re-edit and cancel OK, neighboring text and second page preserved',
  )

  const fixture = await PDFDocument.create()
  const first = fixture.addPage([420, 320])
  first.drawText('Annual report', { x: 25, y: 250, size: 24 })
  first.drawText('Unchanged line', { x: 25, y: 200, size: 14 })
  fixture.addPage([420, 320]).drawRectangle({ x: 30, y: 20, width: 100, height: 60 })
  await openCopy('latin.pdf', Buffer.from(await fixture.save()))
  const { pages: latin } = await replace('Annual', 'Annual report', 'Monthly report')
  assert.ok(latin[0].includes('Unchangedline'))
  assert.equal(latin[1], '')
  await tool('下一页')
  await editor
    .getByText(/没有|未找到|不可编辑|扫描|未检测|无法|无可编辑/)
    .first()
    .waitFor()
  assert.equal(await editor.locator('.pdf-text-target').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Latin text replacement, undo/redo and non-text page handling OK')
} finally {
  await browser.close()
}
