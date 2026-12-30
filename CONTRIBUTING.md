# Contributing to Moyu

**English** · [简体中文](docs/zh-CN/CONTRIBUTING.md) · [Back to the README](README.md)

We welcome bug reports, documentation improvements, and code contributions. When reporting a bug, include your operating system, Moyu version, steps to reproduce, expected behavior, and what happened. Use a small example with all personal information removed. Keep private notes and PDFs out of reports.

## Run locally

Install Node.js 24, stable Rust, and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/). From the repository root, run the following commands.

```sh
npm ci
npm run desktop
```

The desktop app reads and writes files directly. Test saves, renames, and exports in the sample vault or a temporary directory.

## Work on translations

Keep the English and Simplified Chinese documentation in sync. Link translated pages to their counterparts and use screenshots from the matching language. When changing interface text, supply both translations, including button titles, accessible names, and error messages. Try both languages under **Settings → Language**.

## Before opening a pull request

Keep each pull request focused on one change. Describe the use case, how you tested it, and the results. Include a regression test for a bug fix and screenshots for visual changes where helpful.

```sh
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

For interface changes, run the [browser tests](README.md#development-and-testing) as well.

Moyu uses the [MIT license](LICENSE). When adding a dependency or asset, check its license and update the [third-party notices](THIRD_PARTY_NOTICES.md) and relevant lockfiles.
