// Exercise the integrated tools on a pair of actual, local PDFs.
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { chromium } from 'playwright'
import { download, extract, importFile } from './pdf-test-tools.mjs'

async function guide(revised) {
  const document = await PDFDocument.create()
  const sheet = (lines) => {
    const page = document.addPage([420, 480])
    lines.forEach((line, i) => page.drawText(line, { x: 34, y: 416 - i * 38, size: 15 }))
  }
  if (revised) sheet(['Map and directions'])
  sheet([
    'Trail guide',
    'Meeting time / 8 am',
    revised ? 'Weight / 590 g' : 'Weight / 640 g',
    'Blue tent',
    'Blue tent',
  ])
  return Buffer.from(await document.save())
}
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1370, height: 890 } })
const errors = []
page.setDefaultTimeout(15000)
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e.message)
})
const $ = (selector) => page.locator(selector)
const tool = (title) => page.getByTitle(title, { exact: true }).filter({ visible: true }).first().click()
const tab = (name) => $('.tab').getByText(name, { exact: true }).click()
const clickText = (root, name) => $(root).getByText(name, { exact: true }).click()
const check = async (name) => {
  if (process.env.CAPTURE) await page.screenshot({ path: 'test-results/' + name + '.png' })
}
try {
  await page.goto(process.env.MOYU_URL || 'http://localhost:1420')
  await $('.note-cover').first().waitFor()
  const revised = await guide(true)
  await importFile(page, 'updated.pdf', revised)
  await importFile(page, 'original.pdf', await guide(false))
  const pdf = '.pdf-editor:visible '
  // Put a structured request on the page using the existing text annotation tool.
  await tool('Text annotation')
  await $(pdf + '.pdf-paper').click({ position: { x: 160, y: 180 } })
  await $(pdf + '.pdf-draft input').fill('8 am → 9 am')
  await $(pdf + '.pdf-draft input').press('Enter')
  await $(pdf + '.pdf-stamp').waitFor()
  const annotated = await download(page, () => tool('Export copy'))
  await importFile(page, 'proof.pdf', annotated)
  const compare = async (manual = '') => {
    await tool('Check revisions')
    await $('.pdf-review input[type=file]').setInputFiles({
      name: 'updated.pdf',
      mimeType: 'application/pdf',
      buffer: revised,
    })
    if (manual) await $('.pdf-review textarea').fill(manual)
    await $('.review-start').click()
    await $('.review-detail .pdf-evidence canvas').first().waitFor()
  }
  await compare()
  assert.equal(await $('[data-result=missed]').count(), 1)
  await $('.review-decisions button').nth(1).click()
  const report = await download(page, () => $('[data-action=export-report]').click())
  assert.match(report.toString(), /Request fix/)
  assert.match(report.toString(), /Meeting time/)
  await tool('Close')
  await compare('8 am → 9 am\n640 g\t590 g\nBlue tent -> Green tent')
  for (const type of ['missed', 'match', 'review'])
    assert.equal(await $('[data-result=' + type + ']').count(), 1)
  await $('[data-result=match]').click()
  await $('.review-pages .pdf-hit').nth(1).waitFor()
  await check('compare')
  await tool('Close')
  console.log('A · Moyu FreeText round trip, checklist, evidence, moved match and Markdown report OK')
  // Follow the link in another edition and accept the change using CodeMirror.
  await tool('Cite text')
  await $(pdf + '.pdf-quote-target[aria-label="Trail guide"]').click()
  await $(pdf + '.pdf-cite-bar .pdf-action').click()
  const link = $('.pane:visible .note-link[data-target*="proof.pdf#page=1"]')
  await link.click()
  await $(pdf + '.pdf-hit').waitFor()
  await $(pdf + '.pdf-cite-bar select').selectOption({ label: 'Travel Journal/updated.pdf' })
  await $(pdf + '.pdf-cite-bar')
    .getByText(/Moved from p\. 1 to p\. 2/)
    .waitFor()
  await $(pdf + '.pdf-hit').waitFor()
  await check('moved')
  await $(pdf + '.pdf-cite-bar .pdf-action').click()
  const moved = $('.pane:visible .note-link[data-target*="updated.pdf#page=2"]')
  await moved.waitFor()
  assert.match(await moved.innerText(), /updated[.]pdf/)
  await tool('Reading view')
  await $('.reader [data-target*="updated.pdf#page=2"]').click()
  await $(pdf + '.pdf-hit').waitFor()
  assert.equal(await $(pdf + '.pdf-toolbar input').inputValue(), '2')
  await tab('Western Sichuan Trek')
  await tool('Back to editing')
  await moved.click()
  await $(pdf + '.pdf-hit').waitFor()
  console.log('B · cite, relocate, update, re-open in reading and editing modes OK')
  // Generate many real rows and assert the PDF text contents, not just the UI.
  const rows = Array.from(
    { length: 80 },
    (_, i) => '| Route-' + String(i).padStart(3, '0') + ' | Checked |',
  )
  const note = [
    '# Trail guide 川西',
    '',
    'Intro',
    '',
    '## Schedule',
    '',
    '| Destination | Status |',
    '| --- | --- |',
    ...rows,
  ].join('\n')
  await importFile(page, 'Schedule.md', Buffer.from(note))
  await tool('Export Markdown to PDF')
  await $('.print-preview canvas').waitFor()
  await $('.print-toggle input').check()
  await $('.print-checks')
    .getByText(/Table headers repeated/)
    .waitFor()
  await $('.print-navigation [title="Next page"]').click()
  await $('.print-preview canvas').waitFor()
  await check('print')
  const printed = await download(page, () => $('.print-save').click())
  const pages = await extract(printed)
  assert(pages[0].includes('Trailguide川西'))
  assert(!pages[0].includes('Schedule'))
  assert(pages.length >= 3)
  for (const page of pages.slice(1)) assert(page.includes('DestinationStatus'))
  assert.equal(pages.join('').match(/Route-\d{3}/g).length, rows.length)
  assert.equal(new Set(pages.join('').match(/Route-\d{3}/g)).size, rows.length)
  assert.deepEqual(errors, [])
  console.log('D · A4 preview, bilingual text, H2 break and multi-page table with repeated headers OK')
} catch (e) {
  console.error((await $('body').innerText()).slice(-600))
  throw e
} finally {
  await browser.close()
}
