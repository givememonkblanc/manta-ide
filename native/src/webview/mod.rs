//! Scratch-built native OS WebView host (zero Electron, zero Tauri, zero external crates).
//! - Linux: dynamic `dlopen` of `libgtk-3.so.0` + `libwebkit2gtk-4.1.so.0` (or `4.0`).
//! - Windows: embedded native Win32 WebView2 window (via `WebView2Loader.dll`), with automatic
//!   fallback to built-in Edge chromeless app mode (`--app=<url>`).
//! - macOS: launches default browser (`open`).

pub mod mac_webview;
pub mod win_webview2;

/// Call from `main()` before spawning any background threads (avoids POSIX `setenv` race).
pub fn init_platform_env() {
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
            && std::fs::File::open("/dev/dri/renderD128").is_err()
        {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
            std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
        }
    }
}

pub fn open_native_window(url: &str, title: &str, width: i32, height: i32) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        if try_open_webkitgtk(url, title, width, height).is_ok() {
            return Ok(());
        }
        return open_browser_app_fallback(url, width, height);
    }

    #[cfg(windows)]
    {
        match win_webview2::imp::open_webview2(url, title, width, height) {
            Ok(()) => return Ok(()),
            Err(e) => {
                eprintln!("Embedded WebView2 unavailable ({e}); falling back to Edge app window.");
                return open_windows_edge_app(url, width, height);
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        match mac_webview::imp::open_wkwebview(url, title, width, height) {
            Ok(()) => return Ok(()),
            Err(e) => {
                eprintln!("Native WKWebView unavailable ({e}); falling back to default browser.");
                std::process::Command::new("open")
                    .arg(url)
                    .status()
                    .map_err(|e| e.to_string())?;
                return Ok(());
            }
        }
    }
}

#[cfg(target_os = "linux")]
fn try_open_webkitgtk(url: &str, title: &str, width: i32, height: i32) -> Result<(), String> {
    use std::ffi::{c_void, CString};
    use std::os::raw::{c_char, c_int};

    const RTLD_NOW: c_int = 2;
    const RTLD_GLOBAL: c_int = 0x100;

    #[link(name = "dl")]
    extern "C" {
        fn dlopen(filename: *const c_char, flag: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
    }

    unsafe fn open_lib(names: &[&str]) -> Option<*mut c_void> {
        for name in names {
            let c = CString::new(*name).ok()?;
            let h = dlopen(c.as_ptr(), RTLD_NOW | RTLD_GLOBAL);
            if !h.is_null() {
                return Some(h);
            }
        }
        None
    }

    unsafe fn sym<T>(lib: *mut c_void, name: &str) -> Result<T, String> {
        let c = CString::new(name).map_err(|e| e.to_string())?;
        let ptr = dlsym(lib, c.as_ptr());
        if ptr.is_null() {
            return Err(format!("Missing symbol {name}"));
        }
        Ok(std::mem::transmute_copy(&ptr))
    }

    extern "C" fn on_destroy(_widget: *mut c_void, quit_fn: *mut c_void) {
        if !quit_fn.is_null() {
            let quit: extern "C" fn() = unsafe { std::mem::transmute(quit_fn) };
            quit();
        }
    }

    unsafe {
        let gtk = open_lib(&["libgtk-3.so.0", "libgtk-3.so"]).ok_or("libgtk-3 not found")?;
        let wk = open_lib(&["libwebkit2gtk-4.1.so.0", "libwebkit2gtk-4.0.so.37"])
            .ok_or("libwebkit2gtk not found")?;

        let gtk_init_check: extern "C" fn(*mut c_int, *mut *mut *mut c_char) -> c_int =
            sym(gtk, "gtk_init_check")?;
        let gtk_window_new: extern "C" fn(c_int) -> *mut c_void = sym(gtk, "gtk_window_new")?;
        let gtk_window_set_title: extern "C" fn(*mut c_void, *const c_char) =
            sym(gtk, "gtk_window_set_title")?;
        let gtk_window_set_default_size: extern "C" fn(*mut c_void, c_int, c_int) =
            sym(gtk, "gtk_window_set_default_size")?;
        let gtk_container_add: extern "C" fn(*mut c_void, *mut c_void) =
            sym(gtk, "gtk_container_add")?;
        let gtk_widget_show_all: extern "C" fn(*mut c_void) = sym(gtk, "gtk_widget_show_all")?;
        let gtk_main: extern "C" fn() = sym(gtk, "gtk_main")?;
        let gtk_main_quit: *mut c_void = sym(gtk, "gtk_main_quit")?;
        let g_signal_connect_data: extern "C" fn(
            *mut c_void,
            *const c_char,
            *mut c_void,
            *mut c_void,
            *mut c_void,
            c_int,
        ) -> u64 = sym(gtk, "g_signal_connect_data")?;

        let webkit_web_view_new: extern "C" fn() -> *mut c_void =
            sym(wk, "webkit_web_view_new")?;
        let webkit_web_view_load_uri: extern "C" fn(*mut c_void, *const c_char) =
            sym(wk, "webkit_web_view_load_uri")?;

        let mut argc: c_int = 0;
        let mut argv: *mut *mut c_char = std::ptr::null_mut();
        if gtk_init_check(&mut argc, &mut argv) == 0 {
            return Err("No graphical display (gtk_init_check failed)".to_string());
        }

        let win = gtk_window_new(0); // GTK_WINDOW_TOPLEVEL
        let c_title = CString::new(title).map_err(|e| e.to_string())?;
        gtk_window_set_title(win, c_title.as_ptr());
        gtk_window_set_default_size(win, width, height);

        let destroy_sig = CString::new("destroy").unwrap();
        g_signal_connect_data(
            win,
            destroy_sig.as_ptr(),
            on_destroy as *mut c_void,
            gtk_main_quit,
            std::ptr::null_mut(),
            0,
        );

        let view = webkit_web_view_new();
        let c_url = CString::new(url).map_err(|e| e.to_string())?;
        webkit_web_view_load_uri(view, c_url.as_ptr());
        gtk_container_add(win, view);
        gtk_widget_show_all(win);
        println!("MANTA_WEBVIEW=webkitgtk");
        let _ = std::io::Write::flush(&mut std::io::stdout());
        gtk_main();
        Ok(())
    }
}

#[cfg(target_os = "linux")]
fn open_browser_app_fallback(url: &str, width: i32, height: i32) -> Result<(), String> {
    for bin in ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"] {
        if let Ok(mut child) = std::process::Command::new(bin)
            .arg(format!("--app={url}"))
            .arg(format!("--window-size={width},{height}"))
            .spawn()
        {
            println!("MANTA_WEBVIEW=browser-app");
            let _ = child.wait();
            return Ok(());
        }
    }
    Err("Neither WebKitGTK nor a Chromium-based browser was available".to_string())
}

#[cfg(windows)]
fn open_windows_edge_app(url: &str, width: i32, height: i32) -> Result<(), String> {
    let profile = win_webview2::webview_data_dir("edge-profile");
    let _ = std::fs::create_dir_all(&profile);
    let candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        "msedge.exe",
    ];
    for bin in candidates {
        if let Ok(mut child) = std::process::Command::new(bin)
            .arg(format!("--app={url}"))
            .arg(format!("--window-size={width},{height}"))
            .arg(format!("--user-data-dir={}", profile.to_string_lossy()))
            .spawn()
        {
            println!("MANTA_WEBVIEW=edge-app");
            let _ = std::io::Write::flush(&mut std::io::stdout());
            let _ = child.wait();
            return Ok(());
        }
    }
    Err("Microsoft Edge not found for native app window".to_string())
}
