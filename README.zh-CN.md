# 墨屿 Moyu

[English](README.md) · **简体中文**

一个用 Rust 和 Tauri 构建的本地桌面编辑器。打开一个文件夹，在 Markdown 笔记里链接资料，直接修改 PDF 原文或添加批注。文件保存在自己的电脑上。

[快速运行](#快速运行) · [编辑 PDF](#编辑-pdf) · [参与开发](docs/zh-CN/CONTRIBUTING.md) · [MIT 许可证](LICENSE)

![墨屿中的 Markdown 编辑器、文件树、大纲和局部关系图](docs/zh-CN/workspace.png)

## 切换为简体中文

墨屿首次启动时使用英文。点击左下角的设置图标，选择 **Settings → Language → 简体中文**，应用会自动重新加载并记住选择。切换前请先导出需要保留的 PDF 修改。

中英文示例知识库分别保存。切换语言后，你可以切回原来的语言继续编辑那套示例。自己打开的本地文件夹会保留原有的文件名和内容。

## 从一篇笔记开始

首次打开中文示例库时，墨屿会在应用数据目录中创建示例笔记。打开《川西徒步计划》，试试下面几个操作。

1. 点击一段文字，直接修改 Markdown。移开光标后，标题、清单、标签和图片会恢复排版。右上角的书本按钮切换阅读模式，更多菜单中可以切换源码模式。
2. 输入 `[[`，选择一篇笔记或一份 PDF。也可以手写 `[[摄影笔记|拍照思路]]`。点链接跳转，或者在右侧查看哪些文档引用了当前笔记。
3. 从左侧打开关系图谱。拖动节点调整位置，滚轮缩放，单击文件名打开文档。
4. 点击左下角的知识库名称，选择「打开本地文件夹」。也可以用文件栏的导入按钮，将单个文件复制到当前目录。

桌面版直接编辑你选择的目录。文本停止输入约 650 毫秒后自动保存，写入前检查磁盘上的版本。遇到外部修改时，先用「另存副本」保留草稿，再重新载入原文件。关闭窗口前会检查未保存的改动。

## 编辑 PDF

1. 从文件树打开 PDF，例如示例库里的《路线手册.pdf》。点击工具栏的「编辑原文」，可修改的文字会标成淡紫色。
2. 单击一行，直接输入新文字。输入时可以看到变化，按回车或点击其他位置确认，按 Esc 取消。清空一行并确认即可删除该行。
3. 点击「导出副本」或按 ⌘ S（Windows / Linux 用 Ctrl S）保存新的 PDF。修改过的文字仍可搜索、复制和再次编辑。原件保持不变，请在关闭前导出需要保留的修改。

![在 PDF 页面上直接修改中文标题](docs/zh-CN/pdf-text.png)

适合修改横排中英文的标题、日期和短句。新文字使用内置的 Noto Sans SC 字体，字形可能与原文略有不同。内容超出可用宽度时会缩小字号，后面的段落不会自动重新排版。扫描图片、已转为轮廓的字、竖排文字和嵌套在表单对象中的文字暂不支持直接修改。当前版本不提供 OCR，也不支持加密 PDF。

选择高亮工具并拖动鼠标，或选择文字批注工具，单击页面后输入文字并按回车。使用工具栏旋转、前移、后移或删除当前页。原文修改、批注和页面操作都能撤销、重做。

![PDF 阅读与批注工具](docs/zh-CN/pdf.png)

导出时批注会合并到页面。删除或重排页面会重建文档，书签和表单元数据可能无法保留。请勿将文字替换或删除用于敏感信息脱密。

## 快速运行

已在 Apple Silicon Mac 上构建和启动。其他平台尚未实测。

准备 Node.js 24、Rust 1.90 或更高版本，以及目标平台的 [Tauri 2 系统依赖](https://v2.tauri.app/start/prerequisites/)。在 macOS 上需要 Xcode 命令行工具。

```sh
git clone https://github.com/LukeSkywalker1120/moyu-editor.git
cd moyu-editor
npm ci
npm run desktop
```

首次构建会下载依赖。日常打开和编辑本地文件无需登录或连接服务器。点击外部链接时，桌面版会调用系统浏览器。

在 macOS 上打包应用，执行下面的命令。

```sh
npm run tauri -- build --bundles app
open src-tauri/target/release/bundle/macos/Moyu.app
```

只想试用界面时，用 `npm run dev` 启动浏览器演示版，在浏览器打开 `http://localhost:1420`。示例库使用 IndexedDB 保存，浏览器选择的本地文件夹只会载入临时副本。需要写回原文件时请使用桌面版。

## 快捷键

| macOS | Windows / Linux | 操作 |
| --- | --- | --- |
| ⌘ , | Ctrl , | 打开设置，切换语言 |
| ⌘ N | Ctrl N | 新建笔记 |
| ⌘ O | Ctrl O | 切换知识库 |
| ⌘ K | Ctrl K | 搜索文件名和文本正文 |
| ⌘ F | Ctrl F | 在当前编辑区查找 |
| ⌘ S | Ctrl S | 保存文本或导出 PDF 副本 |
| ⌘ B / ⌘ I | Ctrl B / Ctrl I | 加粗或斜体 |
| ⌘ W | Ctrl W | 关闭当前标签 |

## 文件支持

| 格式 | 能力 |
| --- | --- |
| Markdown（`.md`、`.markdown`） | 实时编辑、源码、阅读、表格、任务列表、本地图片、大纲、双向链接 |
| PDF | 逐行修改原文、翻页、缩放、高亮、中文批注、旋转、调整页序、删除页面、导出副本 |
| UTF-8 文本 | 编辑 TXT、JSON、TOML、YAML、CSV、Rust、JS、TS、Python、HTML、CSS 等 |
| 图片 | 预览 PNG、JPEG、WebP 和 GIF |

单个文本文件上限为 8 MiB，PDF 和图片上限为 128 MiB。大型 Markdown 文件会自动使用源码编辑。搜索最多返回 200 行正文结果，不索引 PDF 内文。文件树跳过隐藏项、符号链接、`node_modules` 和 `target`。从外部增删文件后，可在知识库菜单中刷新文件列表。重命名文件后，其他笔记中的旧链接需要手动更新。

## 开发与验证

- [Rust 文件层](src-tauri/src/vault.rs) 管理路径、编码、大小限制、版本冲突和原子写入。
- [Tauri 命令](src-tauri/src/main.rs) 负责目录选择、示例库、搜索、双链索引和文件导入导出。
- [React 与 TypeScript 界面](src/main.tsx) 使用 CodeMirror 6 编辑文本、Markdown-it 渲染阅读视图、D3 Force 绘制关系图。
- [PDF 编辑器](src/PdfEditor.tsx) 使用 PDF.js 渲染页面。[本地 PDFium 线程](src/pdfEngine.worker.ts) 识别并移除选中的文字对象，[文字写入模块](src/pdfText.ts) 使用 pdf-lib 和 fontkit 嵌入新文字，预览和导出使用相同的处理流程。

```sh
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

安装 Google Chrome 后，在 `npm run dev` 运行时另开终端执行以下测试。测试使用临时浏览器会话。

- `npm run smoke` 覆盖写作、保存、跳转、搜索、PDF 导出及窄屏操作。
- `npm run test:pdf` 修改中英文原文并重新打开导出的 PDF，检查文字提取、中文显示、再次编辑、撤销和重做，以及无文字页面的提示。
- `npm run test:language` 检查语言切换、两套示例库的独立保存和重启后的语言偏好。

墨屿是独立的开源项目。欢迎阅读[贡献指南](docs/zh-CN/CONTRIBUTING.md)和[第三方声明](docs/zh-CN/THIRD_PARTY_NOTICES.md)。
