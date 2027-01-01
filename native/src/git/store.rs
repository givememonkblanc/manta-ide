//! Persisted workspace state (`state.json`) and native OS folder picker.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::json::Json;
use crate::security::{canonical_path, config_dir, write_private_file};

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

    /// Reads every project's Git state. Each project is inspected on its own thread so one large
    /// repository (slow `git status`) does not hold up the whole sidebar.
    pub fn folder_storage(&self) -> PathBuf {
        self.state_file.parent().unwrap().join("folder-teams")
    }

    pub fn list_repos(&self) -> Json {
        let mut items: Vec<Json> = std::thread::scope(|scope| {
            let handles: Vec<_> = self
                .repo_paths
                .iter()
                .map(|p| scope.spawn(move || list_repo_state(p)))
                .collect();
            handles
                .into_iter()
                .filter_map(|h| h.join().ok().flatten())
                .collect()
        });
        super::folder::attach(&self.folder_storage(), &mut items);
        Json::Arr(items)
    }

    /// Where the folder picker should start: next to the most recently added project that still
    /// exists, otherwise the home folder. Never the OS "last used folder", which on Windows is
    /// remembered per executable and can point at an unrelated directory.
    pub fn picker_start_dir(&self) -> Option<PathBuf> {
        self.repo_paths
            .iter()
            .rev()
            .filter_map(|p| Path::new(p).parent().map(Path::to_path_buf))
            .find(|d| d.is_dir())
            .or_else(home_dir)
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

pub fn home_dir() -> Option<PathBuf> {
    let var = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(var)
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
}

const DEFAULT_PICKER_TITLE: &str = "Open Folder or Git Repository";

/// Keeps a renderer-supplied dialog title short and free of control characters.
pub fn sanitize_dialog_title(title: Option<&str>) -> String {
    let cleaned: String = title
        .unwrap_or("")
        .chars()
        .filter(|c| !c.is_control())
        .take(80)
        .collect();
    let cleaned = cleaned.trim();
    if cleaned.is_empty() {
        DEFAULT_PICKER_TITLE.to_string()
    } else {
        cleaned.to_string()
    }
}

/// Opens the OS folder picker starting in `start` (see [`WorkspaceStore::picker_start_dir`]).
#[cfg_attr(not(any(target_os = "linux", target_os = "macos", windows)), allow(unused_variables))]
pub fn pick_folder_dialog(start: Option<&Path>, title: Option<&str>) -> Option<String> {
    let title = sanitize_dialog_title(title);
    #[cfg(target_os = "linux")]
    {
        let mut cmd = Command::new("zenity");
        cmd.args(["--file-selection", "--directory"]).arg(format!("--title={title}"));
        if let Some(dir) = start {
            // A trailing separator makes zenity open *inside* the folder instead of selecting it.
            cmd.arg(format!("--filename={}/", dir.to_string_lossy().trim_end_matches('/')));
        }
        if let Ok(out) = cmd.output()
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
        let quote = |v: &str| v.replace('\\', "\\\\").replace('"', "\\\"");
        let mut script = format!("POSIX path of (choose folder with prompt \"{}\"", quote(&title));
        if let Some(dir) = start {
            script.push_str(&format!(
                " default location (POSIX file \"{}\")",
                quote(&dir.to_string_lossy())
            ));
        }
        script.push(')');
        if let Ok(out) = Command::new("osascript").args(["-e", &script]).output()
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
        return win_pick_folder_dialog(start.map(Path::to_path_buf), title);
    }
    #[cfg(not(windows))]
    None
}

/// Native Win32 COM `IFileOpenDialog` (`FOS_PICKFOLDERS`) — opens the modern Windows Explorer
/// folder picker directly inside this process with zero PowerShell or console windows.
#[cfg(windows)]
fn win_pick_folder_dialog(start: Option<PathBuf>, title: String) -> Option<String> {
    // Run on a dedicated short-lived thread so COM STA initialization never collides with any
    // caller thread's apartment state.
    std::thread::spawn(move || win_pick_folder_dialog_sta(start, title))
        .join()
        .ok()
        .flatten()
}

#[cfg(windows)]
fn win_pick_folder_dialog_sta(start: Option<PathBuf>, title: String) -> Option<String> {
    use std::ffi::c_void;
    use std::ptr::null_mut;

    type Hwnd = *mut c_void;
    type Hresult = i32;

    const COINIT_APARTMENTTHREADED: u32 = 0x2;
    const COINIT_DISABLE_OLE1DDE: u32 = 0x4;
    const CLSCTX_INPROC_SERVER: u32 = 0x1;
    const FOS_PICKFOLDERS: u32 = 0x0000_0020;
    const FOS_FORCEFILESYSTEM: u32 = 0x0000_0040;
    const FOS_PATHMUSTEXIST: u32 = 0x0000_0800;
    const SIGDN_FILESYSPATH: u32 = 0x8005_8000;

    #[repr(C)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    // CLSID_FileOpenDialog = {DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7}
    const CLSID_FILE_OPEN_DIALOG: Guid = Guid {
        data1: 0xDC1C_5A9C,
        data2: 0xE88A,
        data3: 0x4DDE,
        data4: [0xA5, 0xA1, 0x60, 0xF8, 0x2A, 0x20, 0xAE, 0xF7],
    };

    // IID_IFileOpenDialog = {D57C7288-D4AD-4768-BE02-9D969532D960}
    const IID_IFILE_OPEN_DIALOG: Guid = Guid {
        data1: 0xD57C_7288,
        data2: 0xD4AD,
        data3: 0x4768,
        data4: [0xBE, 0x02, 0x9D, 0x96, 0x95, 0x32, 0xD9, 0x60],
    };

    #[repr(C)]
    struct IUnknownVtbl {
        query_interface: unsafe extern "system" fn(*mut c_void, *const Guid, *mut *mut c_void) -> Hresult,
        add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
        release: unsafe extern "system" fn(*mut c_void) -> u32,
    }

    #[repr(C)]
    struct IFileDialogVtbl {
        base: IUnknownVtbl,
        // 3: IModalWindow::Show
        show: unsafe extern "system" fn(*mut c_void, Hwnd) -> Hresult,
        // 4..8: SetFileTypes, SetFileTypeIndex, GetFileTypeIndex, Advise, Unadvise
        _pad4: *const c_void,
        _pad5: *const c_void,
        _pad6: *const c_void,
        _pad7: *const c_void,
        _pad8: *const c_void,
        // 9: SetOptions
        set_options: unsafe extern "system" fn(*mut c_void, u32) -> Hresult,
        // 10: GetOptions
        get_options: unsafe extern "system" fn(*mut c_void, *mut u32) -> Hresult,
        // 11: SetDefaultFolder
        _pad11: *const c_void,
        // 12: SetFolder — forces the starting folder, overriding the per-app "last used" one
        set_folder: unsafe extern "system" fn(*mut c_void, *mut c_void) -> Hresult,
        // 13..16: GetFolder, GetCurrentSelection, SetFileName, GetFileName
        _pad13: *const c_void,
        _pad14: *const c_void,
        _pad15: *const c_void,
        _pad16: *const c_void,
        // 17: SetTitle
        set_title: unsafe extern "system" fn(*mut c_void, *const u16) -> Hresult,
        // 18..19: SetOkButtonLabel, SetFileNameLabel
        _pad18: *const c_void,
        _pad19: *const c_void,
        // 20: GetResult
        get_result: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> Hresult,
    }

    #[repr(C)]
    struct IShellItemVtbl {
        base: IUnknownVtbl,
        // 3: BindToHandler, 4: GetParent
        _pad3: *const c_void,
        _pad4: *const c_void,
        // 5: GetDisplayName
        get_display_name: unsafe extern "system" fn(*mut c_void, u32, *mut *mut u16) -> Hresult,
    }

    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(pv_reserved: *mut c_void, dw_co_init: u32) -> Hresult;
        fn CoUninitialize();
        fn CoCreateInstance(
            rclsid: *const Guid,
            p_unk_outer: *mut c_void,
            dw_cls_context: u32,
            riid: *const Guid,
            ppv: *mut *mut c_void,
        ) -> Hresult;
        fn CoTaskMemFree(pv: *mut c_void);
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> Hwnd;
    }

    // IID_IShellItem = {43826D1E-E718-42EE-BC55-A1E261C37BFE}
    const IID_ISHELL_ITEM: Guid = Guid {
        data1: 0x4382_6D1E,
        data2: 0xE718,
        data3: 0x42EE,
        data4: [0xBC, 0x55, 0xA1, 0xE2, 0x61, 0xC3, 0x7B, 0xFE],
    };

    #[link(name = "shell32")]
    extern "system" {
        fn SHCreateItemFromParsingName(
            psz_path: *const u16,
            pbc: *mut c_void,
            riid: *const Guid,
            ppv: *mut *mut c_void,
        ) -> Hresult;
    }

    unsafe {
        let init_hr = CoInitializeEx(null_mut(), COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let should_uninit = init_hr >= 0;

        let mut dialog: *mut c_void = null_mut();
        let hr = CoCreateInstance(
            &CLSID_FILE_OPEN_DIALOG,
            null_mut(),
            CLSCTX_INPROC_SERVER,
            &IID_IFILE_OPEN_DIALOG,
            &mut dialog,
        );
        if hr < 0 || dialog.is_null() {
            if should_uninit {
                CoUninitialize();
            }
            return None;
        }

        let vtbl = *(dialog as *const *const IFileDialogVtbl);
        let mut opts: u32 = 0;
        let _ = ((*vtbl).get_options)(dialog, &mut opts);
        let _ = ((*vtbl).set_options)(
            dialog,
            opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST,
        );

        let title: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
        let _ = ((*vtbl).set_title)(dialog, title.as_ptr());

        if let Some(dir) = start {
            use std::os::windows::ffi::OsStrExt;
            let wide: Vec<u16> = dir.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
            let mut folder: *mut c_void = null_mut();
            if SHCreateItemFromParsingName(wide.as_ptr(), null_mut(), &IID_ISHELL_ITEM, &mut folder) >= 0
                && !folder.is_null()
            {
                let _ = ((*vtbl).set_folder)(dialog, folder);
                let folder_vtbl = *(folder as *const *const IUnknownVtbl);
                ((*folder_vtbl).release)(folder);
            }
        }

        let owner = GetForegroundWindow();
        let show_hr = ((*vtbl).show)(dialog, owner);
        let mut selected: Option<String> = None;

        if show_hr >= 0 {
            let mut item: *mut c_void = null_mut();
            if ((*vtbl).get_result)(dialog, &mut item) >= 0 && !item.is_null() {
                let item_vtbl = *(item as *const *const IShellItemVtbl);
                let mut psz_path: *mut u16 = null_mut();
                if ((*item_vtbl).get_display_name)(item, SIGDN_FILESYSPATH, &mut psz_path) >= 0
                    && !psz_path.is_null()
                {
                    let mut len = 0usize;
                    while *psz_path.add(len) != 0 {
                        len += 1;
                    }
                    let slice = std::slice::from_raw_parts(psz_path, len);
                    let path = String::from_utf16_lossy(slice);
                    CoTaskMemFree(psz_path as *mut c_void);
                    if !path.trim().is_empty() {
                        selected = Some(path);
                    }
                }
                ((*item_vtbl).base.release)(item);
            }
        }

        ((*vtbl).base.release)(dialog);
        if should_uninit {
            CoUninitialize();
        }
        selected
    }
}
