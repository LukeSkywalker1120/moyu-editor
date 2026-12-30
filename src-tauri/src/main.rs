#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "macos")]
mod menu;
mod vault;
use serde::Serialize;
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};
use tauri::{ipc::Response, Manager, State};
use vault::{Entry, Hit, Result, TextDoc, Vault};

const LAKE: &[u8] = include_bytes!("../../public/sample/lake.png");

// The single application window and its native menu use the same language.
static CHINESE: AtomicBool = AtomicBool::new(false);

fn is_chinese() -> bool {
    CHINESE.load(Ordering::Relaxed)
}

fn t(en: &'static str, zh: &'static str) -> &'static str {
    if is_chinese() {
        zh
    } else {
        en
    }
}

fn set_language(app: &tauri::AppHandle, language: &str) -> tauri::Result<()> {
    let zh = language == "zh-CN";
    if CHINESE.swap(zh, Ordering::Relaxed) != zh {
        if let Some(window) = app.get_webview_window("main") {
            window.set_title(t("Moyu", "墨屿 Moyu"))?;
        }
        #[cfg(target_os = "macos")]
        app.set_menu(menu::build(app)?)?;
    }
    Ok(())
}

#[derive(Default)]
struct Library(Mutex<Option<Arc<Vault>>>);

impl Library {
    fn current(&self) -> Result<Arc<Vault>> {
        self.0
            .lock()
            .map_err(|_| t("Cannot access the vault.", "无法访问知识库"))?
            .clone()
            .ok_or_else(|| t("Open a vault first.", "请先打开知识库").into())
    }
    fn switch(&self, dir: &Path, vault: Vault) -> Result<Workspace> {
        let data = describe(&vault, dir)?;
        fs::create_dir_all(dir).map_err(msg)?;
        let mut slot = self
            .0
            .lock()
            .map_err(|_| t("Could not switch vaults.", "无法切换知识库"))?;
        fs::write(
            dir.join("last.json"),
            serde_json::to_vec(vault.root()).map_err(msg)?,
        )
        .map_err(msg)?;
        *slot = Some(Arc::new(vault));
        Ok(data)
    }
}

fn msg(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[derive(Serialize)]
struct Workspace {
    root: String,
    entries: Vec<Entry>,
    sample: bool,
}

fn describe(vault: &Vault, dir: &Path) -> Result<Workspace> {
    Ok(Workspace {
        root: vault.root().to_string_lossy().to_string(),
        entries: vault.list()?,
        sample: is_sample(dir, vault.root()),
    })
}

struct Sample {
    name: &'static str,
    notes: &'static str,
    attachments: &'static str,
    lake: &'static str,
    pdf: &'static str,
    guide: &'static [u8],
}

const EN: Sample = Sample {
    name: "My Vault",
    notes: include_str!("../../public/sample/notes.json"),
    attachments: "Attachments",
    lake: "Alpine Sunset.png",
    pdf: "Trail Guide.pdf",
    guide: include_bytes!("../../public/sample/guide.pdf"),
};

const ZH: Sample = Sample {
    name: "我的知识库",
    notes: include_str!("../../public/sample/notes.zh-CN.json"),
    attachments: "附件",
    lake: "雪山日落.png",
    pdf: "路线手册.pdf",
    guide: include_bytes!("../../public/sample/guide.zh-CN.pdf"),
};

// Vault roots in last.json are canonical. A user folder with the same name
// anywhere else must keep opening exactly as it did before a language change.
fn is_sample(dir: &Path, root: &Path) -> bool {
    dir.canonicalize()
        .is_ok_and(|base| root == base.join(EN.name) || root == base.join(ZH.name))
}

fn restore(dir: &Path, example: &Sample) -> Result<Vault> {
    let last = fs::read(dir.join("last.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<PathBuf>(&b).ok())
        .filter(|p| p.is_dir() && !is_sample(dir, p));
    match last {
        Some(path) => Vault::open(path),
        None => sample(dir, example),
    }
}

// Populate the built-in example only on first creation, never merge it into a user's folder.
fn sample(dir: &Path, example: &Sample) -> Result<Vault> {
    let root = dir.join(example.name);
    if root.exists() {
        return Vault::open(root);
    }
    fs::create_dir_all(dir).map_err(msg)?;
    let temp = tempfile::tempdir_in(dir).map_err(msg)?;
    let notes: BTreeMap<String, String> = serde_json::from_str(example.notes).map_err(msg)?;
    for (path, text) in notes {
        let file = temp.path().join(path);
        fs::create_dir_all(file.parent().unwrap()).map_err(msg)?;
        fs::write(file, text).map_err(msg)?;
    }
    let attachments = temp.path().join(example.attachments);
    fs::create_dir(&attachments).map_err(msg)?;
    fs::write(attachments.join(example.lake), LAKE).map_err(msg)?;
    fs::write(attachments.join(example.pdf), example.guide).map_err(msg)?;
    fs::rename(temp.path(), &root).map_err(msg)?;
    Vault::open(root)
}

#[tauri::command]
async fn workspace(
    app: tauri::AppHandle,
    lib: State<'_, Library>,
    action: &str,
    language: Option<String>,
) -> Result<Option<Workspace>> {
    if let Some(language) = language {
        set_language(&app, &language).map_err(msg)?;
    }
    let example = if is_chinese() { &ZH } else { &EN };
    let dir = app.path().app_data_dir().map_err(msg)?;
    let vault = match action {
        "refresh" => return describe(&*lib.current()?, &dir).map(Some),
        "choose" => match rfd::AsyncFileDialog::new()
            .set_title(t("Open Folder as Vault", "打开文件夹作为知识库"))
            .pick_folder()
            .await
        {
            Some(file) => Vault::open(file.path().into())?,
            None => return Ok(None),
        },
        "sample" => sample(&dir, example)?,
        "start" => restore(&dir, example)?,
        _ => return Err(t("Unknown action.", "未知操作").into()),
    };
    lib.switch(&dir, vault).map(Some)
}

#[tauri::command]
async fn read_text(lib: State<'_, Library>, path: String) -> Result<TextDoc> {
    lib.current()?.read_text(&path)
}
#[tauri::command]
async fn read_bytes(lib: State<'_, Library>, path: String) -> Result<Response> {
    lib.current()?.read_bytes(&path).map(Response::new)
}
#[tauri::command]
async fn save_text(
    lib: State<'_, Library>,
    path: String,
    text: String,
    revision: String,
) -> Result<String> {
    lib.current()?.save_text(&path, &text, &revision)
}
#[tauri::command]
async fn create(lib: State<'_, Library>, path: String, folder: bool, text: String) -> Result<()> {
    let v = lib.current()?;
    if folder {
        v.create_folder(&path)
    } else {
        v.create_file(&path, text.as_bytes())
    }
}
#[tauri::command]
async fn rename(lib: State<'_, Library>, path: String, dest: String) -> Result<()> {
    lib.current()?.rename(&path, &dest)
}
#[tauri::command]
async fn search(lib: State<'_, Library>, query: String) -> Result<Vec<Hit>> {
    let vault = lib.current()?;
    tauri::async_runtime::spawn_blocking(move || vault.search(&query))
        .await
        .map_err(msg)?
}

fn wiki_links(text: &str, re: &regex::Regex) -> Vec<String> {
    let mut links = vec![];
    let mut fence = None;
    for line in text.lines() {
        let start = line.trim_start();
        if start.starts_with("```") || start.starts_with("~~~") {
            if fence.is_none() {
                fence = Some(&start[..3]);
            } else if fence == Some(&start[..3]) {
                fence = None;
            }
            continue;
        }
        if fence.is_some() {
            continue;
        }
        for m in re.captures_iter(line) {
            let target = m[1].split(['|', '#']).next().unwrap_or("").trim();
            if !target.is_empty() {
                links.push(target.to_owned());
            }
        }
    }
    links.sort();
    links.dedup();
    links
}

#[tauri::command]
async fn index_links(lib: State<'_, Library>) -> Result<BTreeMap<String, Vec<String>>> {
    let v = lib.current()?;
    tauri::async_runtime::spawn_blocking(move || {
        let re = regex::Regex::new(r"\[\[([^\[\]\n]+)\]\]").unwrap();
        let mut index = BTreeMap::new();
        for file in v.list()? {
            if file.kind == "markdown" {
                if let Ok(doc) = v.read_text(&file.path) {
                    index.insert(file.path, wiki_links(&doc.text, &re));
                }
            }
        }
        Ok(index)
    })
    .await
    .map_err(msg)?
}

#[tauri::command]
async fn import_file(lib: State<'_, Library>, folder: String) -> Result<Option<String>> {
    let vault = lib.current()?;
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_title(t("Copy File to Vault", "将文件复制到知识库"))
        .pick_file()
        .await
    else {
        return Ok(None);
    };
    if file.path().metadata().map_err(msg)?.len() > 128 * 1024 * 1024 {
        return Err(t("File exceeds the 128 MiB limit.", "文件不能超过 128 MiB").into());
    }
    let path = if folder.is_empty() {
        file.file_name()
    } else {
        format!("{folder}/{}", file.file_name())
    };
    vault.create_file(&path, &fs::read(file.path()).map_err(msg)?)?;
    Ok(Some(path))
}

#[tauri::command]
async fn export_pdf(request: tauri::ipc::Request<'_>) -> Result<bool> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(t("Missing PDF data.", "缺少 PDF 数据").into());
    };
    if !bytes.starts_with(b"%PDF-") {
        return Err(t("Invalid PDF.", "不是有效的 PDF").into());
    }
    let safe_name = t("Edited copy.pdf", "批注副本.pdf");
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_file_name(safe_name)
        .add_filter("PDF", &["pdf"])
        .save_file()
        .await
    else {
        return Ok(false);
    };
    write_pdf_copy(&file.path().with_extension("pdf"), bytes)?;
    Ok(true)
}

fn write_pdf_copy(dest: &Path, bytes: &[u8]) -> Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(dest.parent().ok_or(t(
        "Could not determine the export location.",
        "无法确定导出位置",
    ))?)
    .map_err(msg)?;
    tmp.write_all(bytes).map_err(msg)?;
    tmp.as_file().sync_all().map_err(msg)?;
    tmp.persist_noclobber(dest).map_err(|e| {
        format!(
            "{} {e}",
            t(
                "Could not export. Choose a new filename.",
                "无法导出，请使用新的文件名。"
            )
        )
    })?;
    Ok(())
}

#[tauri::command]
fn reveal(lib: State<'_, Library>) -> Result<()> {
    open::that(lib.current()?.root()).map_err(msg)
}
#[tauri::command]
fn open_url(url: String) -> Result<()> {
    if url.starts_with("https://") || url.starts_with("http://") {
        open::that(url).map_err(msg)
    } else {
        Err(t(
            "Only HTTP and HTTPS links are supported.",
            "仅支持 http 和 https 链接",
        )
        .into())
    }
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu::build).on_menu_event(menu::route);
    builder
        .manage(Library::default())
        .invoke_handler(tauri::generate_handler![
            workspace,
            read_text,
            read_bytes,
            save_text,
            create,
            rename,
            search,
            index_links,
            import_file,
            export_pdf,
            reveal,
            open_url
        ])
        .run(tauri::generate_context!())
        .unwrap_or_else(|error| panic!("{} {error}", t("Could not start Moyu.", "无法启动墨屿")));
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exported_pdf_cannot_replace_existing_file() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("original.pdf");
        write_pdf_copy(&path, EN.guide).unwrap();
        assert!(write_pdf_copy(&path, b"%PDF-other").is_err());
        assert_eq!(fs::read(path).unwrap(), EN.guide);
        assert_eq!(tmp.path().read_dir().unwrap().count(), 1);
    }

    #[test]
    fn wiki_index_skips_examples_and_resolves_aliases() {
        let re = regex::Regex::new(r"\[\[([^\[\]\n]+)\]\]").unwrap();
        let text = "[[笔记#第一章]] [[笔记|别名]]\n~~~\n[[示例]]\n~~~\n[[资料.pdf]]";
        assert_eq!(wiki_links(text, &re), vec!["笔记", "资料.pdf"]);
    }

    #[test]
    fn sample_languages_keep_independent_edits() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::default();
        let re = regex::Regex::new(r"\[\[([^\[\]\n]+)\]\]").unwrap();
        let examples = [
            (&ZH, "旅行手记/川西徒步计划.md", "徒步装备清单", "测试笔记"),
            (
                &EN,
                "Travel Journal/Western Sichuan Trek.md",
                "Packing List",
                "Test note",
            ),
        ];
        for (example, note, link, edit) in examples {
            let vault = restore(dir.path(), example).unwrap();
            let doc = vault.read_text(note).unwrap();
            assert!(wiki_links(&doc.text, &re).iter().any(|name| name == link));
            let pdf = format!("{}/{}", example.attachments, example.pdf);
            assert!(vault.read_bytes(&pdf).unwrap().starts_with(b"%PDF-"));
            vault.save_text(note, edit, &doc.revision).unwrap();
            assert!(lib.switch(dir.path(), vault).unwrap().sample);
        }
        for (example, note, _, edit) in examples {
            let reopened = restore(dir.path(), example).unwrap();
            assert_eq!(reopened.read_text(note).unwrap().text, edit);
            assert_eq!(reopened.search(edit).unwrap()[0].path, note);
        }
    }

    #[test]
    fn language_change_keeps_real_vault_even_with_a_sample_name() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("data");
        let user = dir.path().join(EN.name);
        fs::create_dir(&user).unwrap();
        let vault = Vault::open(user.clone()).unwrap();
        let lib = Library::default();
        assert!(!lib.switch(&data, vault).unwrap().sample);
        let restored = restore(&data, &ZH).unwrap();
        assert_eq!(restored.root(), user.canonicalize().unwrap());
        assert!(restored.list().unwrap().is_empty());
        assert!(!data.join(ZH.name).exists());
    }
}
