# Third-party software and assets

**English** · [简体中文](docs/zh-CN/THIRD_PARTY_NOTICES.md) · [Back to the README](README.md)

Moyu's own code uses the [MIT license](LICENSE). Third-party components retain their respective copyrights and licenses. The following table lists the main dependencies. For exact versions, see [package-lock.json](package-lock.json) and [Cargo.lock](src-tauri/Cargo.lock).

| Component | License |
| --- | --- |
| Tauri, tauri-build, @tauri-apps/api, Serde, serde_json, sha2, tempfile, regex | MIT or Apache-2.0 |
| rfd, open, React, React DOM, CodeMirror, Lezer, markdown-it, pdf-lib | MIT |
| walkdir | Unlicense or MIT |
| rustix | Apache-2.0 with an optional LLVM exception, or MIT |
| D3 Force and its D3 dependencies | ISC |
| Lucide icons | ISC, with an additional MIT license for icons derived from Feather |
| DOMPurify | MPL-2.0 or Apache-2.0 |
| Mozilla PDF.js (pdfjs-dist) | Apache-2.0 |
| @embedpdf/pdfium, @pdf-lib/fontkit | MIT |
| PDFium | BSD 3-Clause, with additional third-party notices |
| Noto Sans SC from @expo-google-fonts/noto-sans-sc | SIL OFL 1.1 for the fonts, MIT for the wrapper |

## PDF text editing

The build copies the EmbedPDF, PDFium, and Noto Sans SC notices to `public/licenses/embedpdf.txt`, `public/licenses/pdfium.txt`, and `public/licenses/noto-sans-sc.txt`. The app bundles these files.

Noto Sans SC is copyright 2014–2021 Adobe, with the reserved font name “Source”. To embed font subsets in PDFs, the [build script](scripts/pdf-fonts.mjs) aligns glyph records in the regular and bold fonts and updates their offsets and checksums. The glyph outlines are unchanged. The processed fonts remain under SIL OFL 1.1.

## Offline PDF.js resources

The build copies resources from `node_modules/pdfjs-dist/` to `public/pdfjs/` and retains the license files in each directory.

| Resource | Bundled notice |
| --- | --- |
| Adobe character maps | `cmaps/LICENSE`, BSD 3-Clause |
| PDFium / Foxit fonts | `standard_fonts/LICENSE_FOXIT`, BSD 3-Clause |
| Liberation fonts | `standard_fonts/LICENSE_LIBERATION`, SIL OFL 1.1 |
| JBIG2 decoder and wrapper | `wasm/LICENSE_JBIG2`, BSD 3-Clause, and `LICENSE_PDFJS_JBIG2`, Apache-2.0 |
| OpenJPEG and wrapper | `wasm/LICENSE_OPENJPEG` and `LICENSE_PDFJS_OPENJPEG`, BSD 2-Clause |
| qcms and wrapper | `wasm/LICENSE_QCMS`, MIT, and `LICENSE_PDFJS_QCMS`, BSD 2-Clause |

When distributing builds, include the full license files and copyright notices for all components used, including `pdfjs-dist/LICENSE` and `lucide-react/LICENSE`.

## Sample content

The AI-generated mountain lake illustration (`public/sample/lake.png`) appears in the sample vaults and both trail guides (`public/sample/guide.pdf` and `public/sample/guide.zh-CN.pdf`). The itineraries and budgets are examples for exploring the editor.
