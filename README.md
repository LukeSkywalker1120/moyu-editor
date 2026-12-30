# Moyu

**English** · [简体中文](README.zh-CN.md)

Moyu is a local-first Markdown and PDF editor built with Rust and Tauri. Open a folder, link notes to documents, and edit PDF text without leaving your workspace. Your files stay on your computer.

[Quick start](#quick-start) · [Edit a PDF](#edit-a-pdf) · [Check revisions](#check-revisions) · [Cite text](#cite-text) · [Export notes](#export-notes) · [Keyboard shortcuts](#keyboard-shortcuts) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

![Moyu showing a Markdown travel journal, file tree, outline, and graph of linked notes](docs/workspace.png)

## Quick start

Moyu has been built and tested on Apple Silicon Macs. Other platforms have not been tested yet.

Install Node.js 24, Rust 1.90 or later, and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. On macOS, install the Xcode Command Line Tools.

```sh
git clone https://github.com/LukeSkywalker1120/moyu-editor.git
cd moyu-editor
npm ci
npm run desktop
```

The first build downloads dependencies. You can then edit local documents offline without an account. External links open in your default browser.

**Language.** The default is English. Open **Settings → Language** in the lower left to switch to Simplified Chinese. Moyu reloads and remembers your choice. Each language has its own sample vault. Switching languages leaves your own files and folder names unchanged.

To build the macOS app, run these commands.

```sh
npm run tauri -- build --bundles app
open src-tauri/target/release/bundle/macos/Moyu.app
```

For a browser preview, run `npm run dev` and open [localhost:1420](http://localhost:1420). The sample vault uses IndexedDB. Folders opened in the browser are temporary copies. Use the desktop app to save changes to local files.

## Explore the sample vault

A vault is a folder of notes and attachments. On first launch, Moyu creates a sample vault in its app data directory. Start with **Western Sichuan Trek**.

1. Click a line to edit its Markdown. Move the cursor away to see formatted headings, tasks, tags, and images. The book icon opens the reading view. Choose **More actions → Source mode** to see the entire file as Markdown.
2. Type `[[` and pick a note or PDF. Use an alias like `[[Photography Notes|shot list]]` to change the link text. Follow a link or check the backlinks in the right sidebar.
3. Open the graph from the left sidebar. Drag a node to reposition it, scroll to zoom, and click a file to open it.
4. To use your own files, click the vault name in the lower left and choose **Open local folder**. **Import file** copies a single file into the selected folder.

The desktop app saves text about 650 ms after you stop typing. It checks the version on disk before writing. If another app changed the file, save a copy of your draft before reloading. Moyu checks for unsaved changes when you close the window.

## Edit a PDF

1. Open **Trail Guide.pdf** from the file tree and select **Edit text**. A light purple underline marks the text you can edit.
2. Click a line and type to preview your change in place. Press Enter or click elsewhere to apply it. Press Esc to cancel. Clear the line and confirm to delete it.
3. Choose **Export copy** or press ⌘ S on macOS or Ctrl S on Windows and Linux. The exported text stays searchable, selectable, and editable. The original file stays intact. Export any changes you want to keep before closing.

![Editing the title of the trail guide directly on the PDF page](docs/pdf-text.png)

Text editing works best for horizontal English and Chinese titles, dates, and short sentences. Moyu embeds Noto Sans SC, so the typeface may differ from the original. Long lines shrink to fit the available width. Other paragraphs stay in place. Scans, outlined glyphs, vertical text, and text inside nested form objects cannot be edited directly. OCR and encrypted PDFs are currently unsupported.

Drag with **Highlight** to mark a passage. Choose **Text annotation**, click the page, type, and press Enter to add a note. You can also rotate, reorder, and delete pages. Undo and redo work across text edits, annotations, and page operations.

![Highlighting a passage and adding a note in the PDF editor](docs/pdf.png)

Export flattens highlights. New text notes are stored as PDF FreeText annotations with a printable appearance so another reviewer can read the request. Deleting or reordering pages rebuilds the document and may discard bookmarks and form metadata. Do not use text edits or deletions to redact sensitive information.

## Check revisions

1. Open the original PDF, choose **Check revisions**, and select a revised PDF. Both files stay on your computer.
2. Leave the list empty to use text comments such as `8 am → 9 am`. You can also paste a list of changes, one pair per line with an arrow or tab between the old and new text. A pasted list takes precedence over PDF comments.
3. Compare the highlighted text and page numbers. Record a decision for each request and choose **Export report** to save the decisions and excerpts as Markdown before closing the check.

Check up to 500 requests at a time. Review duplicate phrases, rewrites, skipped comments, and pages with no extractable text manually. A text match cannot verify artwork, layout, or meaning.

![Moyu flagging an unchanged 48-hour shipping time after a request for 72 hours](docs/review.png)

## Cite text

In a PDF, choose **Cite** and click a line. Copy the link or append it to an open Markdown note. The wiki link includes the original file path, page number, quoted text, and some surrounding text. Keep this in mind when sharing notes.

Follow the citation to locate and highlight the passage. If you saved a new edition under another name, import it into the same vault and choose **Find in another PDF**. Review any approximate or duplicate matches, then choose **Update note link**. You can undo the edit in the note. Ordinary file links lack the text needed to relocate a passage.

## Export notes

Click the printer in a Markdown note or choose **More actions → Export PDF**. Preview A4 pages, change the font size, and optionally start each H2 on a new page. Choose **Save PDF** to save the exact file in the preview. Moyu keeps headings with their content where possible, scales local images, keeps individual table rows together, and repeats table headers across pages.

Most text remains searchable. Links appear as styled text. A warning identifies characters outside the bundled font, which are rendered as images using local system fonts. If a single table row exceeds the page height, split it or reduce the font size.

## Keyboard shortcuts

| macOS | Windows / Linux | Action |
| --- | --- | --- |
| ⌘ , | Ctrl , | Open settings and change the language |
| ⌘ N | Ctrl N | Create a note |
| ⌘ O | Ctrl O | Switch vaults |
| ⌘ K | Ctrl K | Search file names and text |
| ⌘ F | Ctrl F | Find in the current text editor |
| ⌘ S | Ctrl S | Save text or export a PDF copy |
| ⌘ B / ⌘ I | Ctrl B / Ctrl I | Bold or italic |
| ⌘ W | Ctrl W | Close the current tab |

## File support

| Format | Features |
| --- | --- |
| Markdown (`.md`, `.markdown`) | Live preview, source and reading modes, tables, tasks, local images, outlines, backlinks, A4 preview and export |
| PDF | In-place line editing, page navigation, zoom, highlights, text annotations, rotation, reordering, deletion, revision checks, relocatable citations, and copy export |
| UTF-8 text | Edit TXT, JSON, TOML, YAML, CSV, Rust, JavaScript, TypeScript, Python, HTML, CSS, and more |
| Images | Preview PNG, JPEG, WebP, and GIF |

Text files are limited to 8 MiB each. PDFs and images are limited to 128 MiB each. Large Markdown files open in source mode. Vault search returns up to 200 matching lines and excludes PDF contents.

The file tree skips hidden entries, symbolic links, `node_modules`, and `target`. Refresh the file list from the vault menu after adding or removing files outside Moyu. Update links manually after renaming a file.

## Development and testing

- The [Rust file layer](src-tauri/src/vault.rs) handles paths, encoding, size limits, revision conflicts, and atomic writes.
- [Tauri commands](src-tauri/src/main.rs) handle folder selection, sample vaults, search, link indexing, imports, and exports.
- The [React and TypeScript interface](src/main.tsx) uses CodeMirror 6 for editing, markdown-it for reading, and D3 Force for the graph.
- The [PDF editor](src/PdfEditor.tsx) renders pages with PDF.js. A [local PDFium worker](src/pdfEngine.worker.ts) finds and removes the selected text objects. The [text writer](src/pdfText.ts) uses pdf-lib and fontkit to embed replacement text for both preview and export.

```sh
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

With Google Chrome installed and `npm run dev` running, use a separate terminal to run the browser tests. Each test uses an isolated session.

- `npm run smoke` covers writing, saving, navigation, search, PDF export, and narrow screens.
- `npm run test:pdf` edits Chinese and English PDF text and reopens the export to check text extraction, glyph rendering, undo, redo, and re-editing.
- `npm run test:workflows` checks comment round trips, revision reports, relocated citations, and paginated tables.
- `npm run test:language` checks language switching, separate sample vaults, and persistence across reloads.

Moyu is an independent open-source project. See the [contribution guide](CONTRIBUTING.md) and [third-party notices](THIRD_PARTY_NOTICES.md).
