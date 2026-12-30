# 第三方软件与素材

[English](../../THIRD_PARTY_NOTICES.md) · **简体中文** · [返回中文首页](../../README.zh-CN.md)

墨屿自身的代码采用 [MIT 许可证](../../LICENSE)。第三方组件保留各自的版权与许可。以下列出主要依赖，具体版本见 [package-lock.json](../../package-lock.json) 和 [Cargo.lock](../../src-tauri/Cargo.lock)。

| 组件 | 许可证 |
| --- | --- |
| Tauri、tauri-build、@tauri-apps/api、Serde、serde_json、sha2、tempfile、regex | MIT 或 Apache-2.0 |
| rfd、open、React、React DOM、CodeMirror、Lezer、markdown-it、pdf-lib | MIT |
| walkdir | Unlicense 或 MIT |
| rustix | Apache-2.0（可选 LLVM 例外条款）或 MIT |
| D3 Force 及其 D3 依赖 | ISC |
| Lucide 图标 | ISC，源自 Feather 的图标另受 MIT 许可 |
| DOMPurify | MPL-2.0 或 Apache-2.0 |
| Mozilla PDF.js（pdfjs-dist） | Apache-2.0 |
| @embedpdf/pdfium、@pdf-lib/fontkit | MIT |
| PDFium | BSD 三条款，另含第三方组件声明 |
| Noto Sans SC（由 @expo-google-fonts/noto-sans-sc 提供） | 字体采用 SIL OFL 1.1，封装代码采用 MIT |

## PDF 原文编辑

构建时将 EmbedPDF、PDFium 和 Noto Sans SC 的许可声明分别复制到 `public/licenses/embedpdf.txt`、`public/licenses/pdfium.txt` 和 `public/licenses/noto-sans-sc.txt`。这些文件随应用一起打包。

Noto Sans SC 字体版权归 Adobe 所有（Copyright 2014–2021 Adobe，保留字体名称 “Source”）。[构建脚本](../../scripts/pdf-fonts.mjs) 对常规和粗体字体的字形数据做字节对齐并更新偏移量及校验和，以便嵌入 PDF 字体子集。字形轮廓保持不变，处理后的字体仍采用 SIL OFL 1.1。

## PDF.js 离线资源

构建时从 `node_modules/pdfjs-dist/` 复制以下资源至 `public/pdfjs/`，并保留各目录中的许可文件。

| 资源 | 随附声明 |
| --- | --- |
| Adobe 字符映射 | `cmaps/LICENSE`，BSD 三条款 |
| PDFium / Foxit 字体 | `standard_fonts/LICENSE_FOXIT`，BSD 三条款 |
| Liberation 字体 | `standard_fonts/LICENSE_LIBERATION`，SIL OFL 1.1 |
| JBIG2 解码器及其封装 | `wasm/LICENSE_JBIG2`，BSD 三条款。另见 `LICENSE_PDFJS_JBIG2`，Apache-2.0 |
| OpenJPEG 及其封装 | `wasm/LICENSE_OPENJPEG` 和 `LICENSE_PDFJS_OPENJPEG`，BSD 两条款 |
| qcms 及其封装 | `wasm/LICENSE_QCMS`，MIT。另见 `LICENSE_PDFJS_QCMS`，BSD 两条款 |

分发构建产物时，请一并保留所用组件的完整许可文件和版权声明，包括 `pdfjs-dist/LICENSE` 与 `lucide-react/LICENSE`。

## 示例内容

示例知识库中的雪山湖泊插画（`public/sample/lake.png`）由 AI 生成，也用于示例 PDF（`public/sample/guide.pdf` 和 `public/sample/guide.zh-CN.pdf`）。路线和预算仅用于演示编辑器功能。
