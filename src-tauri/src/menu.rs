use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem as Item, Submenu},
    AppHandle, Emitter, Manager, Wry,
};

// Both Quit and Close Tab go through the same save/annotation guards as the UI.
pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let command =
        |id: &str, name: &str, key: &str| MenuItem::with_id(app, id, name, true, Some(key));
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                "Moyu",
                true,
                &[
                    &Item::about(app, Some("关于墨屿"), None)?,
                    &command("settings", "设置…", "Cmd+,")?,
                    &Item::separator(app)?,
                    &Item::services(app, Some("服务"))?,
                    &Item::hide(app, Some("隐藏墨屿"))?,
                    &Item::hide_others(app, Some("隐藏其他应用"))?,
                    &Item::separator(app)?,
                    &command("quit", "退出墨屿", "Cmd+Q")?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "文件",
                true,
                &[
                    &command("new", "新建笔记", "Cmd+N")?,
                    &command("vault", "打开知识库…", "Cmd+O")?,
                    &command("save", "保存或导出 PDF", "Cmd+S")?,
                    &Item::separator(app)?,
                    &command("close", "关闭标签页", "Cmd+W")?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "编辑",
                true,
                &[
                    &Item::undo(app, Some("撤销"))?,
                    &Item::redo(app, Some("重做"))?,
                    &Item::separator(app)?,
                    &Item::cut(app, Some("剪切"))?,
                    &Item::copy(app, Some("复制"))?,
                    &Item::paste(app, Some("粘贴"))?,
                    &Item::select_all(app, Some("全选"))?,
                    &command("search", "搜索知识库", "Cmd+K")?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "窗口",
                true,
                &[
                    &Item::minimize(app, Some("最小化"))?,
                    &Item::maximize(app, Some("缩放"))?,
                    &Item::fullscreen(app, Some("切换全屏"))?,
                ],
            )?,
        ],
    )
}

pub fn route(app: &AppHandle, event: tauri::menu::MenuEvent) {
    if let Some(window) = app.get_webview_window("main") {
        match event.id().as_ref() {
            "quit" => {
                let _ = window.close();
            }
            id @ ("new" | "vault" | "save" | "close" | "settings" | "search") => {
                let _ = window.emit("moyu-menu", id);
            }
            _ => {}
        }
    }
}
