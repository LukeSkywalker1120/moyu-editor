//! Filesystem boundary for a user-selected folder. The UI only sees relative paths.
use crate::{is_chinese, t};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, Metadata},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard},
};
use tempfile::NamedTempFile;
use walkdir::WalkDir;

pub type Result<T> = std::result::Result<T, String>;

const TEXT_LIMIT: u64 = 8 * 1024 * 1024;
const BINARY_LIMIT: u64 = 128 * 1024 * 1024;
const HIT_LIMIT: usize = 200;

#[derive(Debug, Serialize)]
pub struct Entry {
    pub path: String,
    pub kind: String,
    pub size: u64,
}

#[derive(Debug, Serialize)]
pub struct TextDoc {
    pub text: String,
    pub revision: String,
}

#[derive(Debug, Serialize)]
pub struct Hit {
    pub path: String,
    pub line: usize,
    pub snippet: String,
}

#[derive(Debug, Clone)]
pub struct Vault {
    root: PathBuf,
    // Serialize revision checks and commits across clones of the same workspace.
    writes: Arc<Mutex<()>>,
}

fn kind(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "md" | "markdown" => Some("markdown"),
        "pdf" => Some("pdf"),
        "png" | "jpg" | "jpeg" | "gif" | "webp" => Some("image"),
        "txt" | "json" | "rs" | "toml" | "yaml" | "yml" | "csv" | "log" | "css" | "html" | "js"
        | "ts" | "py" | "xml" | "ini" | "tex" => Some("text"),
        _ => None,
    }
}

fn is_text(kind: &str) -> bool {
    matches!(kind, "markdown" | "text")
}

fn byte_limit(kind: &str) -> u64 {
    if is_text(kind) {
        TEXT_LIMIT
    } else {
        BINARY_LIMIT
    }
}

fn size_check(size: u64, kind: &str) -> Result<()> {
    let limit = byte_limit(kind);
    if size > limit {
        let mib = limit / 1024 / 1024;
        return Err(if is_chinese() {
            format!("文件超过 {mib} MiB 上限")
        } else {
            format!("File exceeds the {mib} MiB limit.")
        });
    }
    Ok(())
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && !name.ends_with([' ', '.'])
        && !name.contains(['\\', '/', ':'])
        && !name.chars().any(char::is_control)
        && !name.eq_ignore_ascii_case("node_modules")
        && !name.eq_ignore_ascii_case("target")
}

fn is_link(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Junctions also redirect access outside the chosen folder.
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    meta.is_symlink()
}

fn io_message(error: io::Error) -> String {
    match error.kind() {
        io::ErrorKind::AlreadyExists => t(
            "A file or folder with that name already exists.",
            "已存在同名文件或文件夹",
        )
        .into(),
        io::ErrorKind::NotFound => t("File or folder not found.", "找不到文件或文件夹").into(),
        io::ErrorKind::PermissionDenied => t(
            "Permission denied for this file or folder.",
            "没有访问此文件或文件夹的权限",
        )
        .into(),
        _ => error.to_string(),
    }
}

fn revision(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn decode(bytes: Vec<u8>) -> Result<String> {
    if bytes.contains(&0) {
        return Err(t(
            "Cannot open a binary file as text.",
            "无法将二进制文件作为文本打开",
        )
        .into());
    }
    String::from_utf8(bytes).map_err(|_| {
        t(
            "Only UTF-8 text files are supported.",
            "仅支持 UTF-8 编码的文本文件",
        )
        .into()
    })
}

fn read_file(path: &Path, kind: &str) -> Result<Vec<u8>> {
    let meta = fs::symlink_metadata(path).map_err(io_message)?;
    if is_link(&meta) || !meta.is_file() {
        return Err(t("Select a regular file.", "请选择普通文件").into());
    }
    size_check(meta.len(), kind)?;
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    File::open(path)
        .map_err(io_message)?
        .take(byte_limit(kind) + 1)
        .read_to_end(&mut bytes)
        .map_err(io_message)?;
    size_check(bytes.len() as u64, kind)?;
    Ok(bytes)
}

// Stage next to the destination so the final rename stays on one filesystem.
fn stage(path: &Path, bytes: &[u8]) -> Result<NamedTempFile> {
    let mut temp = NamedTempFile::new_in(
        path.parent()
            .ok_or(t("Invalid destination.", "无法确定保存位置。"))?,
    )
    .map_err(io_message)?;
    temp.write_all(bytes).map_err(io_message)?;
    temp.as_file().sync_all().map_err(io_message)?;
    Ok(temp)
}

// New vault files and exports must never clobber an existing file.
pub fn write_new(path: &Path, bytes: &[u8]) -> Result<()> {
    stage(path, bytes)?
        .persist_noclobber(path)
        .map_err(|e| io_message(e.error))?;
    Ok(())
}

impl Vault {
    pub fn open(root: PathBuf) -> Result<Self> {
        let root = root.canonicalize().map_err(io_message)?;
        if !root.is_dir() {
            return Err(t("Select a folder.", "请选择一个文件夹").into());
        }
        fs::read_dir(&root).map_err(io_message)?;
        Ok(Self {
            root,
            writes: Arc::default(),
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn writing(&self) -> Result<MutexGuard<'_, ()>> {
        self.writes.lock().map_err(|_| {
            t(
                "Could not write to the vault. Reopen the vault and try again.",
                "文件库写入失败，请重新打开",
            )
            .into()
        })
    }

    fn check_root(&self) -> Result<()> {
        let meta = fs::symlink_metadata(&self.root).map_err(io_message)?;
        // Also reject redirection through a replaced ancestor of the vault.
        if is_link(&meta)
            || !meta.is_dir()
            || self.root.canonicalize().map_err(io_message)? != self.root
        {
            return Err(t(
                "The vault moved. Reopen it to continue.",
                "文件库位置已变更，请重新打开",
            )
            .into());
        }
        Ok(())
    }

    /// Resolve both existing files and new names, rejecting links at every level.
    fn resolve(&self, path: &str, new: bool) -> Result<PathBuf> {
        self.check_root()?;
        let mut full = self.root.clone();
        let mut parts = path.split('/').peekable();
        while let Some(name) = parts.next() {
            if !valid_name(name) {
                return Err(t("Invalid path or hidden folder.", "路径无效或指向隐藏目录").into());
            }
            full.push(name);
            let last = parts.peek().is_none();
            match fs::symlink_metadata(&full) {
                Err(e) if last && new && e.kind() == io::ErrorKind::NotFound => return Ok(full),
                Err(e) => return Err(io_message(e)),
                Ok(_) if last && new => {
                    return Err(t(
                        "A file or folder with that name already exists.",
                        "已存在同名文件或文件夹",
                    )
                    .into())
                }
                Ok(meta) if is_link(&meta) => {
                    return Err(t("Symbolic links are not supported.", "不支持符号链接").into())
                }
                Ok(meta) if !last && !meta.is_dir() => {
                    return Err(t("The parent path is not a folder.", "父路径不是文件夹").into())
                }
                Ok(_) => {}
            }
        }
        Ok(full)
    }

    pub fn list(&self) -> Result<Vec<Entry>> {
        self.check_root()?;
        let mut entries = Vec::new();
        let walker = WalkDir::new(&self.root)
            .min_depth(1)
            .follow_root_links(false)
            .into_iter()
            .filter_entry(|entry| {
                entry.file_name().to_str().is_some_and(valid_name)
                    && !entry.file_type().is_symlink()
                    && (!cfg!(windows) || entry.metadata().is_ok_and(|meta| !is_link(&meta)))
            });

        for entry in walker {
            let entry = match entry {
                Ok(entry) => entry,
                Err(e) if e.depth() > 0 => continue, // A single inaccessible child needn't hide the vault.
                Err(e) => return Err(e.to_string()),
            };
            let (kind, size) = if entry.file_type().is_dir() {
                ("folder", 0)
            } else if entry.file_type().is_file() {
                let Some(kind) = kind(entry.path()) else {
                    continue;
                };
                let Ok(meta) = entry.metadata() else { continue };
                (kind, meta.len())
            } else {
                continue;
            };
            let relative = entry
                .path()
                .strip_prefix(&self.root)
                .map_err(|e| e.to_string())?;
            entries.push(Entry {
                path: relative.to_string_lossy().replace('\\', "/"),
                kind: kind.into(),
                size,
            });
        }
        entries.sort_unstable_by(|a, b| a.path.cmp(&b.path));
        Ok(entries)
    }

    pub fn read_bytes(&self, path: &str) -> Result<Vec<u8>> {
        let full = self.resolve(path, false)?;
        read_file(
            &full,
            kind(&full).ok_or(t("Unsupported file type.", "不支持此文件格式"))?,
        )
    }

    pub fn read_text(&self, path: &str) -> Result<TextDoc> {
        if !kind(Path::new(path)).is_some_and(is_text) {
            return Err(t("Select a text file.", "请选择文本文件").into());
        }
        let text = decode(self.read_bytes(path)?)?;
        Ok(TextDoc {
            revision: revision(text.as_bytes()),
            text,
        })
    }

    pub fn save_text(&self, path: &str, text: &str, expected: &str) -> Result<String> {
        size_check(text.len() as u64, "text")?;
        if text.contains('\0') {
            return Err(t("Text cannot contain null bytes.", "文本不能包含空字节").into());
        }
        let _lock = self.writing()?;
        let full = self.resolve(path, false)?;
        let kind = kind(&full)
            .filter(|k| is_text(k))
            .ok_or(t("Select a text file.", "请选择文本文件"))?;
        let permissions = fs::metadata(&full).map_err(io_message)?.permissions();
        if permissions.readonly() {
            return Err(t("This file is read-only.", "文件为只读").into());
        }

        let temp = stage(&full, text.as_bytes())?;
        temp.as_file()
            .set_permissions(permissions)
            .map_err(io_message)?;
        // Check the content as late as possible, even on filesystems with coarse mtimes.
        if revision(&read_file(&full, kind)?) != expected {
            return Err(t(
                "This file changed elsewhere. Reopen it or save a copy.",
                "文件已在外部修改，请重新打开或另存为。",
            )
            .into());
        }
        temp.persist(&full).map_err(|e| io_message(e.error))?;
        Ok(revision(text.as_bytes()))
    }

    pub fn create_file(&self, path: &str, bytes: &[u8]) -> Result<()> {
        let _lock = self.writing()?;
        let full = self.resolve(path, true)?;
        let kind = kind(&full).ok_or(t("Unsupported file type.", "不支持此文件格式"))?;
        size_check(bytes.len() as u64, kind)?;
        if is_text(kind) && (bytes.contains(&0) || std::str::from_utf8(bytes).is_err()) {
            return Err(t(
                "Only UTF-8 text files are supported.",
                "仅支持 UTF-8 编码的文本文件",
            )
            .into());
        }
        write_new(&full, bytes)
    }

    pub fn create_folder(&self, path: &str) -> Result<()> {
        let _lock = self.writing()?;
        fs::create_dir(self.resolve(path, true)?).map_err(io_message)
    }

    pub fn rename(&self, path: &str, dest: &str) -> Result<()> {
        let _lock = self.writing()?;
        let from = self.resolve(path, false)?;
        let to = self.resolve(dest, true)?;
        if !from.is_dir() {
            let old = kind(&from).ok_or(t("Unsupported file type.", "不支持此文件格式"))?;
            let new = kind(&to).ok_or(t("Unsupported file type.", "不支持此文件格式"))?;
            if !from.is_file() || old != new && !(is_text(old) && is_text(new)) {
                return Err(t(
                    "Renaming a file cannot change its format.",
                    "不能通过重命名转换文件格式",
                )
                .into());
            }
        }
        #[cfg(any(target_os = "linux", target_os = "macos"))]
        {
            use rustix::fs::{renameat_with, RenameFlags, CWD};
            renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE)
                .map_err(|e| io_message(e.into()))
        }
        #[cfg(not(any(target_os = "linux", target_os = "macos")))]
        fs::rename(from, to).map_err(io_message)
    }

    pub fn search(&self, query: &str) -> Result<Vec<Hit>> {
        let needle = query.trim().to_lowercase();
        let mut hits = Vec::new();
        if needle.is_empty() {
            return Ok(hits);
        }
        for entry in self.list()? {
            if !is_text(&entry.kind) || entry.size > TEXT_LIMIT {
                continue;
            }
            let Ok(text) = self.read_bytes(&entry.path).and_then(decode) else {
                continue;
            };
            for (index, line) in text.lines().enumerate() {
                let line = line.trim();
                let lower = line.to_lowercase();
                let Some(pos) = lower.find(&needle) else {
                    continue;
                };
                let start = lower[..pos].chars().count().saturating_sub(48);
                hits.push(Hit {
                    path: entry.path.clone(),
                    line: index + 1,
                    snippet: line.chars().skip(start).take(180).collect(),
                });
                if hits.len() == HIT_LIMIT {
                    return Ok(hits);
                }
            }
        }
        Ok(hits)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::{tempdir, TempDir};

    fn setup() -> (TempDir, Vault) {
        let dir = tempdir().unwrap();
        let vault = Vault::open(dir.path().to_owned()).unwrap();
        (dir, vault)
    }

    #[test]
    fn nested_entries_and_safe_renames() {
        let (_dir, v) = setup();
        v.create_folder("笔记").unwrap();
        v.create_file("笔记/新.MD", "你好".as_bytes()).unwrap();
        v.create_file("A.pdf", b"%PDF-").unwrap();
        v.create_file("图.jpg", &[0xff, 0xd8]).unwrap();
        assert!(v.create_file("笔记/新.MD", b"").is_err());
        assert!(v.rename("笔记/新.MD", "A.pdf").is_err());
        assert!(v.rename("笔记/新.MD", "B.pdf").is_err());
        v.rename("笔记/新.MD", "笔记/新.markdown").unwrap();
        v.rename("笔记", "文档").unwrap();
        let entries = v.list().unwrap();
        let paths: Vec<_> = entries
            .iter()
            .map(|e| (e.path.as_str(), e.kind.as_str(), e.size))
            .collect();
        assert_eq!(
            paths,
            [
                ("A.pdf", "pdf", 5),
                ("图.jpg", "image", 2),
                ("文档", "folder", 0),
                ("文档/新.markdown", "markdown", 6),
            ]
        );
        assert_eq!(v.read_bytes("图.jpg").unwrap(), [0xff, 0xd8]);
        assert!(v.read_text("A.pdf").is_err());
    }

    #[test]
    fn stale_saves_preserve_external_changes() {
        let (_dir, v) = setup();
        v.create_file("note.md", b"abc").unwrap();
        let note = v.read_text("note.md").unwrap();
        let rev = v.save_text("note.md", "xyz", &note.revision).unwrap();
        assert_eq!(v.read_text("note.md").unwrap().revision, rev);
        assert!(v.save_text("note.md", "old", &note.revision).is_err());
        fs::write(v.root().join("note.md"), b"new").unwrap();
        assert!(v.save_text("note.md", "bad", &rev).is_err());
        assert_eq!(v.read_text("note.md").unwrap().text, "new");
        assert_eq!(fs::read_dir(v.root()).unwrap().count(), 1);
    }

    #[test]
    fn only_one_writer_can_commit_a_revision() {
        let (_dir, v) = setup();
        v.create_file("note.md", b"").unwrap();
        let note = v.read_text("note.md").unwrap();
        std::thread::scope(|s| {
            let other = v.clone();
            let a = s.spawn(|| v.save_text("note.md", "a", &note.revision));
            let b = other.save_text("note.md", "b", &note.revision);
            assert_ne!(a.join().unwrap().is_ok(), b.is_ok());
        });
    }

    #[test]
    fn ignore_hidden_generated_and_unsupported_files() {
        let (_dir, v) = setup();
        for dir in [".git", "node_modules", "target"] {
            let path = v.root().join(dir);
            fs::create_dir(&path).unwrap();
            fs::write(path.join("x.md"), b"secret").unwrap();
            assert!(v.read_text(&format!("{dir}/x.md")).is_err());
        }
        fs::write(v.root().join("unknown.exe"), b"secret").unwrap();
        assert!(v.read_bytes("unknown.exe").is_err());
        assert!(v.list().unwrap().is_empty());
        for name in [
            "",
            "../x.md",
            "a/../x.md",
            "/tmp/x.md",
            "C:\\x.md",
            "x:stream.md",
            ".secret.md",
            "x.txt/",
        ] {
            assert!(v.create_file(name, b"").is_err(), "{name}");
        }
        assert!(v.create_file("invalid.md", &[0xff]).is_err());
        assert!(v.create_file("bad.txt", &[0]).is_err());
        File::create(v.root().join("big.txt"))
            .unwrap()
            .set_len(TEXT_LIMIT + 1)
            .unwrap();
        assert!(v.read_text("big.txt").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn reject_redirected_ancestor() {
        let dir = tempdir().unwrap();
        let parent = dir.path().join("parent");
        let moved = dir.path().join("moved");
        fs::create_dir_all(parent.join("vault")).unwrap();
        let vault = Vault::open(parent.join("vault")).unwrap();
        fs::rename(&parent, &moved).unwrap();
        std::os::unix::fs::symlink(&moved, &parent).unwrap();
        assert!(vault.create_file("new.md", b"").is_err());
        assert!(vault.list().is_err());
    }

    #[cfg(unix)]
    #[test]
    fn no_link_traversal_or_replacement() {
        use std::os::unix::fs::symlink;
        let (_dir, v) = setup();
        let outside = tempdir().unwrap();
        let secret = outside.path().join("secret.md");
        fs::write(&secret, b"secret").unwrap();
        symlink(outside.path(), v.root().join("outside")).unwrap();
        symlink(&secret, v.root().join("file.md")).unwrap();
        symlink(outside.path().join("missing"), v.root().join("dangling.md")).unwrap();
        assert!(v.list().unwrap().is_empty());
        assert!(v.read_text("outside/secret.md").is_err());
        assert!(v.read_text("file.md").is_err());
        assert!(v.create_file("outside/written.md", b"").is_err());
        assert!(v.create_file("dangling.md", b"").is_err());
        assert!(v.rename("file.md", "new.md").is_err());
        assert!(v.create_folder("outside/dir").is_err());
        assert_eq!(fs::read(&secret).unwrap(), b"secret");
    }

    #[test]
    fn search_utf8_lines_and_limit_results() {
        let (_dir, v) = setup();
        let content = format!("首行\n{}Rust 笔记\r\n", "文".repeat(250));
        v.create_file("a.txt", content.as_bytes()).unwrap();
        v.create_file("b.pdf", content.as_bytes()).unwrap();
        let hits = v.search("rUsT 笔记").unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].line, 2);
        assert!(hits[0].snippet.contains("Rust 笔记"));
        assert!(v.search("  ").unwrap().is_empty());
        v.create_file("c.log", "笔记\n".repeat(205).as_bytes())
            .unwrap();
        assert_eq!(v.search("笔记").unwrap().len(), HIT_LIMIT);
    }
}
