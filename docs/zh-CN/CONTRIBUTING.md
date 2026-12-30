# 参与墨屿开发

[English](../../CONTRIBUTING.md) · **简体中文** · [返回中文首页](../../README.zh-CN.md)

欢迎提交问题、文档修订和代码。报告问题时，请附上操作系统、墨屿版本、复现步骤、预期和实际结果。请用脱敏的最小示例替代私人笔记和 PDF。

## 本地运行

安装 Node.js 24、Rust 稳定版和 [Tauri 2 的系统依赖](https://v2.tauri.app/start/prerequisites/)，在仓库根目录运行以下命令。

```sh
npm ci
npm run desktop
```

桌面端直接读写本地文件。测试保存、重命名和导出时，请使用示例知识库或临时目录。

## 参与翻译

中英文文档应保持内容同步。请链接到对应的另一种语言版本，并使用同一语言的界面截图。修改界面文案时，请同时提供英文和简体中文，包括按钮提示、无障碍名称和错误消息。通过「设置 → 语言」检查两个版本。

## 提交前检查

每个拉取请求尽量聚焦一个改动，说明使用场景、验证方法和结果。修复缺陷时请补充回归测试，界面调整可附截图。

```sh
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

如涉及界面改动，请一并运行[浏览器测试](../../README.zh-CN.md#开发与验证)。

项目采用 [MIT 许可证](../../LICENSE)。引入新依赖或素材时，请核对授权并更新[第三方声明](THIRD_PARTY_NOTICES.md)和相应的锁文件。
