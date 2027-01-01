//! A plain folder is never initialized, staged or checked out. Only the private
//! baseline and its linked working copy live under Manta's profile.
use super::{resolve_workspace_path, run_git};
use crate::json::Json;
use crate::security::{canonical_path, generate_token, safe_resolve_inside, write_private_file};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};

const MAX_FILE: u64 = 2 * 1024 * 1024;
const MAX_TOTAL: u64 = 128 * 1024 * 1024;
fn err(e: std::io::Error) -> String {
    e.to_string()
}
fn link(m: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    m.is_symlink()
}
fn excluded(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n.starts_with('.')
        || matches!(
            n.as_str(),
            "node_modules"
                | "target"
                | "dist"
                | "build"
                | "venv"
                | "__pycache__"
                | "vendor"
                | "coverage"
                | "credentials.json"
                | "secrets.json"
                | "id_rsa"
                | "id_ed25519"
        )
}
fn source(path: &Path) -> bool {
    let name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    matches!(
        name.as_str(),
        "makefile"
            | "dockerfile"
            | "gemfile"
            | "procfile"
            | "cargo.lock"
            | "bun.lock"
            | "yarn.lock"
            | "poetry.lock"
            | "uv.lock"
            | "cmakelists.txt"
            | "requirements.txt"
            | "readme.txt"
    ) || matches!(
        path.extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_ascii_lowercase()
            .as_str(),
        "rs" | "toml"
            | "py"
            | "pyi"
            | "js"
            | "mjs"
            | "cjs"
            | "ts"
            | "tsx"
            | "jsx"
            | "mts"
            | "cts"
            | "vue"
            | "svelte"
            | "css"
            | "scss"
            | "less"
            | "html"
            | "htm"
            | "svg"
            | "xml"
            | "json"
            | "jsonc"
            | "yaml"
            | "yml"
            | "md"
            | "mdx"
            | "rst"
            | "ini"
            | "cfg"
            | "sh"
            | "ps1"
            | "sql"
            | "go"
            | "mod"
            | "sum"
            | "c"
            | "cc"
            | "cpp"
            | "h"
            | "hpp"
            | "cs"
            | "csproj"
            | "sln"
            | "java"
            | "kt"
            | "gradle"
            | "swift"
            | "php"
            | "rb"
            | "dart"
            | "lua"
            | "r"
    )
}

#[derive(Default)]
struct Stats {
    count: usize,
    copied: usize,
    bytes: u64,
    jpg: usize,
    txt: usize,
}
impl Stats {
    fn copy(&mut self, from: &Path, to: &Path, depth: usize) -> Result<(), String> {
        if depth > 60 {
            return Err("Folder nesting limit exceeded".into());
        }
        for entry in fs::read_dir(from).map_err(err)? {
            let entry = entry.map_err(err)?;
            let name = entry.file_name();
            if excluded(&name.to_string_lossy()) {
                continue;
            }
            let path = entry.path();
            let kind = entry.file_type().map_err(err)?;
            if kind.is_symlink() {
                continue;
            }
            let dest = to.join(name);
            if kind.is_dir() {
                if link(&fs::symlink_metadata(&path).map_err(err)?) || path.join(".git").exists() {
                    continue;
                }
                self.copy(&path, &dest, depth + 1)?;
            } else if kind.is_file() {
                self.count += 1;
                match path
                    .extension()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_ascii_lowercase()
                    .as_str()
                {
                    "jpg" | "jpeg" => self.jpg += 1,
                    "txt" => self.txt += 1,
                    _ => {}
                }
                if !source(&path) {
                    continue;
                }
                let m = fs::symlink_metadata(&path).map_err(err)?;
                if link(&m) || m.len() > MAX_FILE {
                    continue;
                }
                if self.copied >= 10000 || self.bytes + m.len() > MAX_TOTAL {
                    return Err("Too many source files. Open a smaller project folder.".into());
                }
                let contents = fs::read(&path).map_err(err)?;
                if contents.contains(&0) || std::str::from_utf8(&contents).is_err() {
                    continue;
                }
                fs::create_dir_all(to).map_err(err)?;
                fs::write(dest, &contents).map_err(err)?;
                self.copied += 1;
                self.bytes += contents.len() as u64;
            }
        }
        Ok(())
    }
}
fn init(root: &Path, dir: &Path, id: &str) -> Result<Json, String> {
    let base = dir.join("base");
    let work = dir.join("work");
    fs::create_dir(&base).map_err(err)?;
    let mut stats = Stats::default();
    stats.copy(root, &base, 0)?;
    let branch = format!("fanout/folder-{id}/team");
    run_git(&base, &["init", "-q", "-b", "original"])?;
    run_git(&base, &["config", "core.autocrlf", "false"])?;
    run_git(&base, &["add", "-f", "--", "."])?;
    run_git(
        &base,
        &[
            "-c",
            "user.name=Manta",
            "-c",
            "user.email=local@manta.invalid",
            "-c",
            "commit.gpgSign=false",
            "commit",
            "--allow-empty",
            "-qm",
            "Folder snapshot",
        ],
    )?;
    let head = run_git(&base, &["rev-parse", "HEAD"])?;
    run_git(
        &base,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            &branch,
            work.to_str().ok_or("Invalid profile path")?,
            "HEAD",
        ],
    )?;
    let mut info = Json::obj();
    info.insert(
        "path".into(),
        Json::from(canonical_path(&work).to_string_lossy().to_string()),
    );
    info.insert("branch".into(), Json::from(branch));
    info.insert("head".into(), Json::from(head.trim()));
    info.insert("isMain".into(), Json::from(false));
    info.insert("dirtyCount".into(), Json::from(0usize));
    info.insert("folderTeam".into(), Json::from(true));
    info.insert("copied".into(), Json::from(stats.copied));
    info.insert("total".into(), Json::from(stats.count));
    let info = Json::Obj(info);
    let summary=format!("Plain folder source snapshot. Scanned {} regular files (JPG/JPEG {}, TXT {}), included {} UTF-8 code/config/doc files. Hidden, dependency, large, dataset and media files may be absent. Never infer deletions or access the original. If no test suite exists for a coding task, include a small root-level *.test.cjs (node --test) or test_*.py (unittest) matching the project unless prohibited.",stats.count,stats.jpg,stats.txt,stats.copied);
    write_private_file(&dir.join("summary"), &summary)?;
    write_private_file(&dir.join("tree.json"), &info.stringify())?;
    write_private_file(
        &dir.join("origin"),
        root.to_str().ok_or("Invalid source path")?,
    )?;
    Ok(info)
}

pub fn create(root: &str, storage: &Path) -> Result<Json, String> {
    let (root, git) = resolve_workspace_path(root)?;
    if git || !root.is_dir() || root.join(".git").exists() {
        return Err("Select a plain project folder".into());
    }
    if canonical_path(storage.parent().ok_or("Missing profile")?).starts_with(&root) {
        return Err("Open a subfolder outside the Manta profile".into());
    }
    fs::create_dir_all(storage).map_err(err)?;
    let id = &generate_token()[..16];
    let dir = canonical_path(storage).join(id);
    fs::create_dir(&dir).map_err(err)?;
    let result = init(&root, &dir, id);
    if result.is_err() {
        let _ = fs::remove_dir_all(&dir);
    }
    result
}

pub fn attach(storage: &Path, repos: &mut [Json]) {
    let Ok(entries) = fs::read_dir(storage) else {
        return;
    };
    for e in entries.flatten() {
        let dir = e.path();
        let Ok(root) = fs::read_to_string(dir.join("origin")) else {
            continue;
        };
        let Some(Json::Obj(repo)) = repos
            .iter_mut()
            .find(|r| r.get("path").and_then(Json::as_str) == Some(root.as_str()))
        else {
            continue;
        };
        let Ok(raw) = fs::read_to_string(dir.join("tree.json")) else {
            continue;
        };
        let Ok(tree) = Json::parse(&raw) else {
            continue;
        };
        let work = dir.join("work");
        if work.join(".git").is_file()
            && tree.get("path").and_then(Json::as_str) == canonical_path(&work).to_str()
        {
            if let Some(Json::Arr(trees)) = repo.get_mut("worktrees") {
                trees.push(tree)
            }
        }
    }
}

pub fn directory(storage: &Path, work: &Path) -> Option<PathBuf> {
    let dir = work.parent()?;
    let id = dir.file_name()?.to_str()?;
    if id.len() != 16
        || !id.bytes().all(|b| b.is_ascii_hexdigit())
        || canonical_path(work) != work
        || work.file_name()? != "work"
        || dir.parent()? != canonical_path(storage)
        || !dir.join("origin").is_file()
    {
        return None;
    }
    Some(dir.to_owned())
}

pub(crate) fn file_path(root: &Path, rel: &str) -> Result<PathBuf, String> {
    if rel.is_empty() || rel.contains([':', '\\']) || rel.chars().any(char::is_control) {
        return Err("Invalid relative path".into());
    }
    let mut current = root.to_path_buf();
    for part in Path::new(rel).components() {
        let Component::Normal(n) = part else {
            return Err("Unsafe path".into());
        };
        if excluded(&n.to_string_lossy()) {
            return Err("Protected path".into());
        }
        current.push(n);
        if let Ok(meta) = fs::symlink_metadata(&current) {
            if link(&meta) {
                return Err("Links are not supported".into());
            }
        }
    }
    safe_resolve_inside(root, rel)
}

pub(crate) fn text(path: &Path) -> Result<Option<String>, String> {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Ok(m) if m.is_file() && !link(&m) && m.len() <= MAX_FILE => {
            let s = fs::read_to_string(path).map_err(err)?;
            if s.contains('\0') {
                return Err("Binary files require manual review".into());
            }
            Ok(Some(s))
        }
        _ => Err("Only small UTF-8 text files can be applied".into()),
    }
}

pub fn review(
    storage: &Path,
    root: &str,
    work: &str,
    rel: &str,
    expected: Option<&str>,
) -> Result<Json, String> {
    let work = Path::new(work);
    let dir = directory(storage, work).ok_or("Unknown folder copy")?;
    if fs::read_to_string(dir.join("origin")).map_err(err)? != root
        || canonical_path(Path::new(root)) != Path::new(root)
    {
        return Err("Project changed".into());
    }
    let base = dir.join("base");
    let original = file_path(Path::new(root), rel)?;
    let modified = file_path(work, rel)?;
    let before = text(&file_path(&base, rel)?)?;
    let after = text(&modified)?.ok_or("Deletions require manual review")?;
    let current = text(&original)?;
    let applied = current.as_deref() == Some(after.as_str());
    let conflict = !applied && current != before;
    if let Some(seen) = expected {
        if !run_git(&base, &["status", "--porcelain", "-uall"])?.is_empty()
            || run_git(&base, &["rev-parse", "HEAD"])? != run_git(work, &["rev-parse", "HEAD"])?
        {
            return Err("Baseline changed. Create a new work copy.".into());
        }
        if conflict
            || seen != after
            || before.as_deref() == Some(seen)
            || Path::new(root).join(".git").exists()
        {
            return Err("Original or copy changed. Review again.".into());
        }
        if !applied {
            let parent = original.parent().ok_or("Invalid destination")?;
            fs::create_dir_all(parent).map_err(err)?;
            let temp = parent.join(format!(".manta-{}", generate_token()));
            let mut f = fs::OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&temp)
                .map_err(err)?;
            let result = (|| {
                f.write_all(after.as_bytes()).map_err(err)?;
                f.sync_all().map_err(err)?;
                drop(f);
                if text(&file_path(Path::new(root), rel)?)? != before {
                    return Err("Original changed".to_string());
                }
                if before.is_some() {
                    fs::set_permissions(&temp, fs::metadata(&original).map_err(err)?.permissions())
                        .map_err(err)?;
                    fs::rename(&temp, &original).map_err(err)
                } else {
                    fs::hard_link(&temp, &original).map_err(err)
                }
            })();
            let _ = fs::remove_file(&temp);
            result?;
        }
    }
    let mut data = Json::obj();
    data.insert(
        "before".into(),
        before.map(Json::from).unwrap_or(Json::Null),
    );
    data.insert("after".into(), Json::from(after));
    data.insert("conflict".into(), Json::from(conflict));
    data.insert("applied".into(), Json::from(applied || expected.is_some()));
    Ok(Json::Obj(data))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture {
        dir: PathBuf,
        root: String,
        storage: PathBuf,
    }
    impl Fixture {
        fn new() -> Self {
            let dir =
                std::env::temp_dir().join(format!("manta-folder-{}", &generate_token()[..12]));
            let source = dir.join("테스트 folder");
            fs::create_dir_all(&source).unwrap();
            let storage = dir.join("profile").join("folder-teams");
            let root = canonical_path(&source).to_string_lossy().to_string();
            Self { dir, root, storage }
        }
        fn start(&self) -> String {
            let t = create(&self.root, &self.storage).unwrap();
            t.get("path").unwrap().as_str().unwrap().into()
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn snapshots_only_sources_and_recovers_with_the_project() {
        let demo = Fixture::new();
        let root = Path::new(&demo.root);
        for name in [
            "main.py",
            "credentials.json",
            ".env",
            "sample.jpg",
            "label.txt",
            "binary.js",
            "secrets.json",
        ] {
            fs::write(
                root.join(name),
                if name == "binary.js" {
                    "\0"
                } else {
                    "data\r\n"
                },
            )
            .unwrap();
        }
        fs::create_dir(root.join("node_modules")).unwrap();
        fs::write(root.join("node_modules/dependency.js"), "x").unwrap();
        let work = demo.start();
        let copy = Path::new(&work);
        assert_eq!(
            fs::read_to_string(copy.join("main.py")).unwrap(),
            "data\r\n"
        );
        assert_eq!(fs::read_dir(copy).unwrap().count(), 2);
        assert!(!root.join(".git").exists());
        let mut store = super::super::WorkspaceStore::load(Some(demo.dir.join("profile")));
        store.add_repo(&demo.root).unwrap();
        let restored =
            super::super::WorkspaceStore::load(Some(demo.dir.join("profile"))).list_repos();
        let project = &restored.as_arr().unwrap()[0];
        assert_eq!(project.get("isGit").unwrap().as_bool(), Some(false));
        let trees = project.get("worktrees").unwrap().as_arr().unwrap();
        assert_eq!(trees.len(), 2);
        assert_eq!(trees[1].get("path").unwrap().as_str(), Some(work.as_str()));
    }
    #[test]
    fn empty_project_only_applies_the_reviewed_new_file() {
        let demo = Fixture::new();
        let work = demo.start();
        let copy = Path::new(&work);
        fs::create_dir_all(copy.join("src")).unwrap();
        fs::write(copy.join("src/new.js"), "new").unwrap();
        fs::write(copy.join("other.js"), "other").unwrap();
        let apply =
            |file: &str, seen: &str| review(&demo.storage, &demo.root, &work, file, Some(seen));
        assert!(apply("../origin", "bad").is_err());
        assert!(apply(".git/config", "bad").is_err());
        assert!(apply("src/new.js", "stale").is_err());
        assert!(review(&demo.storage, "wrong", &work, "src/new.js", Some("new")).is_err());
        let root = Path::new(&demo.root);
        assert_eq!(fs::read_dir(root).unwrap().count(), 0);
        apply("src/new.js", "new").unwrap();
        assert_eq!(fs::read_to_string(root.join("src/new.js")).unwrap(), "new");
        assert!(!root.join("other.js").exists() && !root.join(".git").exists());
        fs::write(root.join("other.js"), "human edit").unwrap();
        assert!(apply("other.js", "other").is_err());
        assert_eq!(
            fs::read_to_string(root.join("other.js")).unwrap(),
            "human edit"
        );
    }
    #[test]
    fn conflicts_and_deletions_are_not_overwritten() {
        let demo = Fixture::new();
        let original = Path::new(&demo.root).join("기존.rs");
        fs::write(&original, "initial").unwrap();
        let work = demo.start();
        let change = Path::new(&work).join("기존.rs");
        fs::write(&change, "edited").unwrap();
        let apply = || review(&demo.storage, &demo.root, &work, "기존.rs", Some("edited"));
        fs::write(&original, "concurrent").unwrap();
        assert!(apply().is_err());
        assert_eq!(fs::read_to_string(&original).unwrap(), "concurrent");
        fs::write(&original, "initial").unwrap();
        apply().unwrap();
        assert_eq!(fs::read_to_string(&original).unwrap(), "edited");
        fs::remove_file(change).unwrap();
        assert!(apply().is_err());
    }
    #[test]
    fn refuses_repo_or_recursive_profile() {
        let demo = Fixture::new();
        let root = Path::new(&demo.root);
        assert!(create(&demo.root, &root.join("profile")).is_err());
        run_git(root, &["init", "-q"]).unwrap();
        assert!(create(&demo.root, &demo.storage).is_err());
    }
}
