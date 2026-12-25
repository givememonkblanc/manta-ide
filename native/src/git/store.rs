//! Persisted workspace state (`state.json`) and native OS folder picker.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::json::Json;
use crate::security::{canonical_path, config_dir, write_private_file};
#[cfg(windows)]
use crate::security::hide_console_window;

use super::{list_repo_state, resolve_workspace_path};

/// Persisted workspace state compatible with Electron Manta IDE's `state.json`.
pub struct WorkspaceStore {
    state_file: PathBuf,
    pub repo_paths: Vec<String>,
    pub layout: BTreeMap<String, Json>,
}

impl WorkspaceStore {
    pub fn load(custom_config: Option<PathBuf>) -> Self {
        let dir = custom_config.unwrap_or_else(|| config_dir("manta-ide"));
        let state_file = dir.join("state.json");
        let mut store = Self {
            state_file,
            repo_paths: Vec::new(),
            layout: default_layout(),
        };
        if let Ok(raw) = fs::read_to_string(&store.state_file) {
            if let Ok(parsed) = Json::parse(&raw) {
                if let Some(arr) = parsed.get("repoPaths").and_then(Json::as_arr) {
                    store.repo_paths = arr
                        .iter()
                        .filter_map(Json::as_str)
                        .map(String::from)
                        .collect();
                }
                if let Some(lay) = parsed.get("layout").and_then(Json::as_obj) {
                    for (k, v) in lay {
                        store.layout.insert(k.clone(), v.clone());
                    }
                }
            }
        }
        store
    }

    pub fn save(&self) {
        let mut root = Json::obj();
        root.insert(
            "repoPaths".into(),
            Json::Arr(self.repo_paths.iter().cloned().map(Json::Str).collect()),
        );
        root.insert("layout".into(), Json::Obj(self.layout.clone()));
        let _ = write_private_file(&self.state_file, &Json::Obj(root).stringify());
    }

    pub fn list_repos(&self) -> Json {
        let items: Vec<Json> = self
            .repo_paths
            .iter()
            .filter_map(|p| list_repo_state(p))
            .collect();
        Json::Arr(items)
    }

    pub fn add_repo(&mut self, input: &str) -> Result<Json, String> {
        let (root, _) = resolve_workspace_path(input)?;
        let root_s = root.to_string_lossy().to_string();
        if !self.repo_paths.iter().any(|p| p == &root_s) {
            self.repo_paths.push(root_s);
            self.save();
        }
        Ok(self.list_repos())
    }

    pub fn remove_repo(&mut self, input: &str) -> Json {
        let target = canonical_path(Path::new(input)).to_string_lossy().to_string();
        self.repo_paths.retain(|p| p != input && p != &target);
        self.save();
        self.list_repos()
    }
}

fn default_layout() -> BTreeMap<String, Json> {
    let mut m = Json::obj();
    m.insert("sidebarWidth".into(), Json::from(240i64));
    m.insert("inspectorWidth".into(), Json::from(440i64));
    m.insert("inspectorTab".into(), Json::from("changes"));
    m
}

pub fn pick_folder_dialog() -> Option<String> {
    #[cfg(target_os = "linux")]
    {
        if let Ok(out) = Command::new("zenity")
            .args(["--file-selection", "--directory", "--title=Open Folder or Git Repository"])
            .output()
        {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !s.is_empty() {
                    return Some(s);
                }
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = Command::new("osascript")
            .args(["-e", "POSIX path of (choose folder with prompt \"Open Folder or Git Repository\")"])
            .output()
        {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !s.is_empty() {
                    return Some(s);
                }
            }
        }
    }
    #[cfg(windows)]
    {
        let ps = "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }";
        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-STA", "-Command", ps]);
        hide_console_window(&mut cmd);
        if let Ok(out) = cmd.output() {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !s.is_empty() {
                    return Some(s);
                }
            }
        }
    }
    None
}
