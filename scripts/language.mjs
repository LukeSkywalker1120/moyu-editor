// Run with CAPTURE=1 to refresh the README screenshots in both languages.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1380, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  page.setDefaultTimeout(12000)
  const click = (title) =>
    page.getByTitle(title, { exact: true }).filter({ visible: true }).first().click()
  const tab = (name) => page.locator('.tab').getByText(name, { exact: true }).click()
  const locale = (lang) => page.locator('html[lang="' + lang + '"] .sidebar').waitFor()
  const cover = () => page.waitForFunction(() => document.querySelector('.note-cover')?.naturalWidth > 0)
  const change = async (lang) => {
    await click(lang === 'zh-CN' ? 'Settings' : '设置')
    await page
      .getByRole('combobox', { name: lang === 'zh-CN' ? 'Language' : '语言', exact: true })
      .selectOption(lang)
  }
  async function checkSample(lang) {
    const zh = lang === 'zh-CN'
    const text = (en, cn) => (zh ? cn : en)
    const home = text('Western Sichuan Trek', '川西徒步计划')
    const capture = async (name) => {
      if (!process.env.CAPTURE) return
      await page.mouse.move(0, 0)
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({
        path: text('docs/', 'docs/zh-CN/') + name + '.png',
        animations: 'disabled',
        caret: 'hide',
      })
    }
    await page.setViewportSize({ width: 1380, height: 900 })
    await locale(lang)
    await page.locator('.tab.active').getByText(home).waitFor()
    await cover()
    assert.equal(await page.title(), text('Moyu', '墨屿 Moyu'))
    if (!zh) assert.doesNotMatch(await page.locator('body').innerText(), /\p{Script=Han}/u)
    await capture('workspace')
    await page.setViewportSize({ width: 1380, height: 860 })
    await tab(text('Trail Guide.pdf', '路线手册.pdf'))
    await page.locator('.pdf-paper canvas').waitFor()
    await click(text('Edit text', '编辑原文'))
    await page
      .locator(
        text('.pdf-text-target[aria-label*="Trail Guide"]', '.pdf-text-target[aria-label*="路线手册"]'),
      )
      .click()
    const input = page.getByLabel(text('Edit original text', '修改原文'), { exact: true })
    await input.fill(text('Western Sichuan Field Notes', '川西 · 漫游指南'))
    await page.evaluate(() => document.fonts.load('700 24px MoyuPDF'))
    await capture('pdf-text')
    await input.press('Escape')
    await click(text('Highlight', '高亮'))
    const box = await page.locator('.pdf-paper').boundingBox()
    await page.mouse.move(box.x + 134, box.y + text(284, 272))
    await page.mouse.down()
    await page.mouse.move(box.x + text(347, 222), box.y + text(311, 297))
    await page.mouse.up()
    await click(text('Text annotation', '文字批注'))
    await page.locator('.pdf-paper').click({ position: { x: 765, y: 280 } })
    await page.locator('.pdf-draft input').fill(text('Check dates', '确认日期'))
    await page.locator('.pdf-draft input').press('Enter')
    await page.locator('.pdf-stamp img').waitFor()
    await click(text('Pan', '拖动页面'))
    await capture('pdf')
    if (!zh) {
      await change('zh-CN')
      await page.getByText(/Export or close edited PDFs/).waitFor()
      await page.keyboard.press('Escape')
      await page.locator('.pdf-stamp img').waitFor()
    }
    await click(text('Undo', '撤销'))
    await click(text('Undo', '撤销'))
    await tab(home)
    await page.locator('.pane:visible .cm-content input[type=checkbox]').first().uncheck()
  }

  await page.goto(process.env.MOYU_URL || 'http://localhost:1420')
  await checkSample('en')
  await change('zh-CN')
  await checkSample('zh-CN')
  await page.locator('.saved').filter({ hasText: '已保存' }).waitFor()
  await page.reload()
  await locale('zh-CN')
  await cover()
  assert.equal(
    await page.locator('.pane:visible .cm-content input[type=checkbox]').first().isChecked(),
    false,
  )
  await change('en')
  await locale('en')
  await cover()
  await page.locator('.tab.active').getByText('Western Sichuan Trek').waitFor()
  assert.equal(
    await page.locator('.pane:visible .cm-content input[type=checkbox]').first().isChecked(),
    false,
  )
  assert.deepEqual(errors, [])
  console.log('Language switch, PDF edit protection, separate sample vaults and saved preferences OK')
} finally {
  await browser.close()
}
