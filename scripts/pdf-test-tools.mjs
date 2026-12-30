import { readFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

// Some PDF producers split words into runs and encode Chinese as compatibility radicals.
export const compact = (text) => text.normalize('NFKC').replace(/\s/g, '')

export async function extract(bytes) {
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

export async function importFile(page, name, buffer, title = 'Import file') {
  const chooser = page.waitForEvent('filechooser')
  await page.getByTitle(title, { exact: true }).click()
  const mimeType = name.endsWith('.pdf') ? 'application/pdf' : 'text/markdown'
  await (await chooser).setFiles({ name, mimeType, buffer })
  await page.locator('.tab.active').getByText(name.replace(/\.md$/, ''), { exact: true }).waitFor()
  await page
    .locator(
      name.endsWith('.pdf') ? '.pdf-editor:visible .pdf-paper canvas' : '.pane:visible .cm-content',
    )
    .waitFor()
}

export async function download(page, click) {
  const result = page.waitForEvent('download')
  await click()
  return readFile(await (await result).path())
}
