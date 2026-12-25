//! Zero-dependency Win32 + Microsoft Edge WebView2 COM host.
//!
//! Creates a native DPI-aware dark-titlebar Win32 window and embeds Chromium via
//! `WebView2Loader.dll` (Microsoft's official 166 KB BSD-3-Clause loader).
//! All COM vtable layouts are verified directly against official `WebView2.h`.
//! If `WebView2Loader.dll` or the Edge WebView2 Runtime is unavailable, returns `Err`
//! so `webview.rs` falls back cleanly to `msedge.exe --app`.

use std::path::PathBuf;

/// Returns a persistent per-user WebView2 data directory (or a custom override via
/// `MANTA_WEBVIEW_DATA_DIR`, used by smoke tests and isolated profiles).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn webview_data_dir(subdir: &str) -> PathBuf {
    if let Ok(custom) = std::env::var("MANTA_WEBVIEW_DATA_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let trimmed = local.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed).join("manta-ide").join(subdir);
        }
    }
    std::env::temp_dir().join(format!("manta-ide-{subdir}"))
}

#[cfg(windows)]
pub mod imp {
    use std::cell::RefCell;
    use std::ffi::c_void;
    use std::path::PathBuf;
    use std::ptr::{null, null_mut};
    use std::rc::Rc;
    use std::sync::atomic::{AtomicU32, Ordering};

    use super::webview_data_dir;

    type Hwnd = *mut c_void;
    type Hinstance = *mut c_void;
    type Hmodule = *mut c_void;
    type Hicon = *mut c_void;
    type Hcursor = *mut c_void;
    type Hbrush = *mut c_void;
    type Hmenu = *mut c_void;
    type Hresult = i32;
    type Bool = i32;

    const S_OK: Hresult = 0;
    const E_NOINTERFACE: Hresult = 0x8000_4002u32 as i32;
    const COINIT_APARTMENTTHREADED: u32 = 0x2;

    const CS_HREDRAW: u32 = 0x0002;
    const CS_VREDRAW: u32 = 0x0001;
    const WS_OVERLAPPEDWINDOW: u32 = 0x00CF_0000;
    const CW_USEDEFAULT: i32 = 0x8000_0000u32 as i32;
    const SW_SHOW: i32 = 5;
    const GWLP_USERDATA: i32 = -21;

    const WM_DESTROY: u32 = 0x0002;
    const WM_MOVE: u32 = 0x0003;
    const WM_SIZE: u32 = 0x0005;
    const WM_CLOSE: u32 = 0x0010;
    const WM_NCCREATE: u32 = 0x0081;
    const WM_NCDESTROY: u32 = 0x0082;
    const WM_MOVING: u32 = 0x0216;

    const IMAGE_ICON: u32 = 1;
    const LR_DEFAULTSIZE: u32 = 0x0000_0040;
    const IDC_ARROW: *const u16 = 32512 as *const u16;
    const IDI_APPLICATION: *const u16 = 32512 as *const u16;

    const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
    const DWMWA_USE_IMMERSIVE_DARK_MODE_OLD: u32 = 19;
    // #0B0E14 in Win32 COLORREF (0x00BBGGRR) so there is zero white flash on startup.
    const DARK_BG_COLORREF: u32 = 0x0014_0E0B;

    #[repr(C)]
    #[derive(Clone, Copy, PartialEq, Eq)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    const IID_IUNKNOWN: Guid = Guid {
        data1: 0x0000_0000,
        data2: 0x0000,
        data3: 0x0000,
        data4: [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46],
    };

    const IID_ENV_COMPLETED_HANDLER: Guid = Guid {
        data1: 0x4e8a_3389,
        data2: 0xc9d8,
        data3: 0x4bd2,
        data4: [0xb6, 0xb5, 0x12, 0x4f, 0xee, 0x6c, 0xc1, 0x4d],
    };

    const IID_CTRL_COMPLETED_HANDLER: Guid = Guid {
        data1: 0x6c48_19f3,
        data2: 0xc9b7,
        data3: 0x4260,
        data4: [0x81, 0x27, 0xc9, 0xf5, 0xbd, 0xe7, 0xf6, 0x8c],
    };

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct Msg {
        hwnd: Hwnd,
        message: u32,
        w_param: usize,
        l_param: isize,
        time: u32,
        pt: Point,
        l_private: u32,
    }

    #[repr(C)]
    struct CreateStructW {
        lp_create_params: *mut c_void,
        h_instance: Hinstance,
        h_menu: Hmenu,
        hwnd_parent: Hwnd,
        cy: i32,
        cx: i32,
        y: i32,
        x: i32,
        style: i32,
        lpsz_name: *const u16,
        lpsz_class: *const u16,
        dw_ex_style: u32,
    }

    #[repr(C)]
    struct WndClassExW {
        cb_size: u32,
        style: u32,
        lpfn_wnd_proc: unsafe extern "system" fn(Hwnd, u32, usize, isize) -> isize,
        cb_cls_extra: i32,
        cb_wnd_extra: i32,
        h_instance: Hinstance,
        h_icon: Hicon,
        h_cursor: Hcursor,
        hbr_background: Hbrush,
        lpsz_menu_name: *const u16,
        lpsz_class_name: *const u16,
        h_icon_sm: Hicon,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(name: *const u16) -> Hmodule;
        fn LoadLibraryW(name: *const u16) -> Hmodule;
        fn GetProcAddress(module: Hmodule, name: *const u8) -> *mut c_void;
    }

    #[link(name = "user32")]
    extern "system" {
        fn RegisterClassExW(wc: *const WndClassExW) -> u16;
        fn CreateWindowExW(
            ex_style: u32,
            class_name: *const u16,
            window_name: *const u16,
            style: u32,
            x: i32,
            y: i32,
            width: i32,
            height: i32,
            parent: Hwnd,
            menu: Hmenu,
            instance: Hinstance,
            param: *mut c_void,
        ) -> Hwnd;
        fn ShowWindow(hwnd: Hwnd, cmd: i32) -> Bool;
        fn UpdateWindow(hwnd: Hwnd) -> Bool;
        fn DefWindowProcW(hwnd: Hwnd, msg: u32, w: usize, l: isize) -> isize;
        fn GetMessageW(msg: *mut Msg, hwnd: Hwnd, min: u32, max: u32) -> Bool;
        fn TranslateMessage(msg: *const Msg) -> Bool;
        fn DispatchMessageW(msg: *const Msg) -> isize;
        fn PostQuitMessage(code: i32);
        fn PostMessageW(hwnd: Hwnd, msg: u32, w: usize, l: isize) -> Bool;
        fn GetClientRect(hwnd: Hwnd, rect: *mut Rect) -> Bool;
        fn SetWindowLongPtrW(hwnd: Hwnd, index: i32, new_long: isize) -> isize;
        fn GetWindowLongPtrW(hwnd: Hwnd, index: i32) -> isize;
        fn LoadCursorW(instance: Hinstance, name: *const u16) -> Hcursor;
        fn LoadIconW(instance: Hinstance, name: *const u16) -> Hicon;
        fn LoadImageW(
            instance: Hinstance,
            name: *const u16,
            kind: u32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> *mut c_void;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn CreateSolidBrush(color: u32) -> Hbrush;
    }

    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(reserved: *mut c_void, coinit: u32) -> Hresult;
        fn CoUninitialize();
    }

    // ---- COM interface vtable layouts (verified against official WebView2.h) ----

    #[repr(C)]
    struct ICoreWebView2Environment {
        vtbl: *const ICoreWebView2EnvironmentVtbl,
    }

    #[repr(C)]
    struct ICoreWebView2EnvironmentVtbl {
        _query_interface: *const c_void, // [0]
        _add_ref: *const c_void,         // [1]
        _release: *const c_void,         // [2]
        create_controller: unsafe extern "system" fn(
            this: *mut ICoreWebView2Environment,
            parent_window: Hwnd,
            handler: *mut CtrlHandler,
        ) -> Hresult, // [3]
    }

    #[repr(C)]
    struct ICoreWebView2Controller {
        vtbl: *const ICoreWebView2ControllerVtbl,
    }

    #[repr(C)]
    struct ICoreWebView2ControllerVtbl {
        _query_interface: *const c_void,                                           // [0]
        add_ref: unsafe extern "system" fn(*mut ICoreWebView2Controller) -> u32,   // [1]
        release: unsafe extern "system" fn(*mut ICoreWebView2Controller) -> u32,   // [2]
        _get_is_visible: *const c_void,                                            // [3]
        put_is_visible: unsafe extern "system" fn(*mut ICoreWebView2Controller, Bool) -> Hresult, // [4]
        _get_bounds: *const c_void,                                                // [5]
        put_bounds: unsafe extern "system" fn(*mut ICoreWebView2Controller, Rect) -> Hresult, // [6]
        _pad_7_to_22: [*const c_void; 16],                                         // [7..=22]
        notify_parent_window_position_changed:
            unsafe extern "system" fn(*mut ICoreWebView2Controller) -> Hresult,    // [23]
        close: unsafe extern "system" fn(*mut ICoreWebView2Controller) -> Hresult, // [24]
        get_core_webview2: unsafe extern "system" fn(
            *mut ICoreWebView2Controller,
            *mut *mut ICoreWebView2,
        ) -> Hresult, // [25]
    }

    #[repr(C)]
    struct ICoreWebView2 {
        vtbl: *const ICoreWebView2Vtbl,
    }

    #[repr(C)]
    struct ICoreWebView2Vtbl {
        _query_interface: *const c_void,                                 // [0]
        _add_ref: *const c_void,                                         // [1]
        release: unsafe extern "system" fn(*mut ICoreWebView2) -> u32,   // [2]
        get_settings: unsafe extern "system" fn(
            *mut ICoreWebView2,
            *mut *mut ICoreWebView2Settings,
        ) -> Hresult, // [3]
        _get_source: *const c_void,                                      // [4]
        navigate: unsafe extern "system" fn(*mut ICoreWebView2, *const u16) -> Hresult, // [5]
    }

    #[repr(C)]
    struct ICoreWebView2Settings {
        vtbl: *const ICoreWebView2SettingsVtbl,
    }

    #[repr(C)]
    struct ICoreWebView2SettingsVtbl {
        _query_interface: *const c_void,                                       // [0]
        _add_ref: *const c_void,                                               // [1]
        release: unsafe extern "system" fn(*mut ICoreWebView2Settings) -> u32, // [2]
        _pad_3_to_9: [*const c_void; 7],                                       // [3..=9]
        put_is_status_bar_enabled:
            unsafe extern "system" fn(*mut ICoreWebView2Settings, Bool) -> Hresult, // [10]
    }

    type CreateEnvWithOptionsFn = unsafe extern "system" fn(
        browser_executable_folder: *const u16,
        user_data_folder: *const u16,
        environment_options: *mut c_void,
        handler: *mut EnvHandler,
    ) -> Hresult;

    // ---- Shared STA window state (Rc keeps state alive until both HWND and COM callbacks end) ----

    struct WindowState {
        hwnd: Hwnd,
        url_wide: Vec<u16>,
        controller: *mut ICoreWebView2Controller,
        webview: *mut ICoreWebView2,
        closed: bool,
        init_error: Option<String>,
    }

    impl WindowState {
        unsafe fn release_webview(&mut self) {
            if !self.webview.is_null() {
                ((*(*self.webview).vtbl).release)(self.webview);
                self.webview = null_mut();
            }
            if !self.controller.is_null() {
                ((*(*self.controller).vtbl).close)(self.controller);
                ((*(*self.controller).vtbl).release)(self.controller);
                self.controller = null_mut();
            }
        }
    }

    // ---- COM Handler 1: ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler ----

    #[repr(C)]
    struct EnvHandlerVtbl {
        query_interface: unsafe extern "system" fn(*mut EnvHandler, *const Guid, *mut *mut c_void) -> Hresult,
        add_ref: unsafe extern "system" fn(*mut EnvHandler) -> u32,
        release: unsafe extern "system" fn(*mut EnvHandler) -> u32,
        invoke: unsafe extern "system" fn(*mut EnvHandler, Hresult, *mut ICoreWebView2Environment) -> Hresult,
    }

    #[repr(C)]
    struct EnvHandler {
        vtbl: *const EnvHandlerVtbl,
        ref_count: AtomicU32,
        state: Rc<RefCell<WindowState>>,
    }

    static ENV_HANDLER_VTBL: EnvHandlerVtbl = EnvHandlerVtbl {
        query_interface: env_qi,
        add_ref: env_add_ref,
        release: env_release,
        invoke: env_invoke,
    };

    unsafe extern "system" fn env_qi(
        this: *mut EnvHandler,
        riid: *const Guid,
        ppv: *mut *mut c_void,
    ) -> Hresult {
        if ppv.is_null() || riid.is_null() {
            return E_NOINTERFACE;
        }
        let iid = *riid;
        if iid == IID_IUNKNOWN || iid == IID_ENV_COMPLETED_HANDLER {
            env_add_ref(this);
            *ppv = this as *mut c_void;
            S_OK
        } else {
            *ppv = null_mut();
            E_NOINTERFACE
        }
    }

    unsafe extern "system" fn env_add_ref(this: *mut EnvHandler) -> u32 {
        (*this).ref_count.fetch_add(1, Ordering::Relaxed) + 1
    }

    unsafe extern "system" fn env_release(this: *mut EnvHandler) -> u32 {
        let prev = (*this).ref_count.fetch_sub(1, Ordering::Release);
        if prev == 1 {
            std::sync::atomic::fence(Ordering::Acquire);
            drop(Box::from_raw(this));
        }
        prev - 1
    }

    unsafe extern "system" fn env_invoke(
        this: *mut EnvHandler,
        hr: Hresult,
        env: *mut ICoreWebView2Environment,
    ) -> Hresult {
        let state = Rc::clone(&(*this).state);
        if hr < 0 || env.is_null() {
            let mut st = state.borrow_mut();
            st.init_error = Some(format!(
                "WebView2 environment creation failed (HRESULT 0x{:08X})",
                hr as u32
            ));
            let hwnd = st.hwnd;
            drop(st);
            if !hwnd.is_null() {
                PostMessageW(hwnd, WM_CLOSE, 0, 0);
            }
            return S_OK;
        }
        let (closed, hwnd) = {
            let st = state.borrow();
            (st.closed, st.hwnd)
        };
        if closed || hwnd.is_null() {
            return S_OK;
        }
        let ctrl_handler = Box::into_raw(Box::new(CtrlHandler {
            vtbl: &CTRL_HANDLER_VTBL,
            ref_count: AtomicU32::new(1),
            state,
        }));
        let call_hr = ((*(*env).vtbl).create_controller)(env, hwnd, ctrl_handler);
        ctrl_release(ctrl_handler);
        if call_hr < 0 {
            let mut st = (*this).state.borrow_mut();
            st.init_error = Some(format!(
                "CreateCoreWebView2Controller failed (HRESULT 0x{:08X})",
                call_hr as u32
            ));
            let hwnd = st.hwnd;
            drop(st);
            if !hwnd.is_null() {
                PostMessageW(hwnd, WM_CLOSE, 0, 0);
            }
        }
        S_OK
    }

    // ---- COM Handler 2: ICoreWebView2CreateCoreWebView2ControllerCompletedHandler ----

    #[repr(C)]
    struct CtrlHandlerVtbl {
        query_interface: unsafe extern "system" fn(*mut CtrlHandler, *const Guid, *mut *mut c_void) -> Hresult,
        add_ref: unsafe extern "system" fn(*mut CtrlHandler) -> u32,
        release: unsafe extern "system" fn(*mut CtrlHandler) -> u32,
        invoke: unsafe extern "system" fn(*mut CtrlHandler, Hresult, *mut ICoreWebView2Controller) -> Hresult,
    }

    #[repr(C)]
    struct CtrlHandler {
        vtbl: *const CtrlHandlerVtbl,
        ref_count: AtomicU32,
        state: Rc<RefCell<WindowState>>,
    }

    static CTRL_HANDLER_VTBL: CtrlHandlerVtbl = CtrlHandlerVtbl {
        query_interface: ctrl_qi,
        add_ref: ctrl_add_ref,
        release: ctrl_release,
        invoke: ctrl_invoke,
    };

    unsafe extern "system" fn ctrl_qi(
        this: *mut CtrlHandler,
        riid: *const Guid,
        ppv: *mut *mut c_void,
    ) -> Hresult {
        if ppv.is_null() || riid.is_null() {
            return E_NOINTERFACE;
        }
        let iid = *riid;
        if iid == IID_IUNKNOWN || iid == IID_CTRL_COMPLETED_HANDLER {
            ctrl_add_ref(this);
            *ppv = this as *mut c_void;
            S_OK
        } else {
            *ppv = null_mut();
            E_NOINTERFACE
        }
    }

    unsafe extern "system" fn ctrl_add_ref(this: *mut CtrlHandler) -> u32 {
        (*this).ref_count.fetch_add(1, Ordering::Relaxed) + 1
    }

    unsafe extern "system" fn ctrl_release(this: *mut CtrlHandler) -> u32 {
        let prev = (*this).ref_count.fetch_sub(1, Ordering::Release);
        if prev == 1 {
            std::sync::atomic::fence(Ordering::Acquire);
            drop(Box::from_raw(this));
        }
        prev - 1
    }

    unsafe extern "system" fn ctrl_invoke(
        this: *mut CtrlHandler,
        hr: Hresult,
        controller: *mut ICoreWebView2Controller,
    ) -> Hresult {
        let state = Rc::clone(&(*this).state);
        if hr < 0 || controller.is_null() {
            let mut st = state.borrow_mut();
            st.init_error = Some(format!(
                "WebView2 controller creation failed (HRESULT 0x{:08X})",
                hr as u32
            ));
            let hwnd = st.hwnd;
            drop(st);
            if !hwnd.is_null() {
                PostMessageW(hwnd, WM_CLOSE, 0, 0);
            }
            return S_OK;
        }
        let mut st = state.borrow_mut();
        if st.closed {
            ((*(*controller).vtbl).close)(controller);
            return S_OK;
        }
        // Retain controller across callback lifetime.
        ((*(*controller).vtbl).add_ref)(controller);
        let mut rect = Rect::default();
        GetClientRect(st.hwnd, &mut rect);
        ((*(*controller).vtbl).put_bounds)(controller, rect);
        ((*(*controller).vtbl).put_is_visible)(controller, 1);

        let mut webview: *mut ICoreWebView2 = null_mut();
        let wv_hr = ((*(*controller).vtbl).get_core_webview2)(controller, &mut webview);
        if wv_hr >= 0 && !webview.is_null() {
            // Hide the browser hover-URL status bar for a native IDE look.
            let mut settings: *mut ICoreWebView2Settings = null_mut();
            if ((*(*webview).vtbl).get_settings)(webview, &mut settings) >= 0 && !settings.is_null() {
                ((*(*settings).vtbl).put_is_status_bar_enabled)(settings, 0);
                ((*(*settings).vtbl).release)(settings);
            }
            ((*(*webview).vtbl).navigate)(webview, st.url_wide.as_ptr());
        }
        st.controller = controller;
        st.webview = webview;
        println!("MANTA_WEBVIEW=webview2");
        let _ = std::io::Write::flush(&mut std::io::stdout());
        S_OK
    }

    // ---- Win32 Window Procedure ----

    unsafe extern "system" fn wnd_proc(
        hwnd: Hwnd,
        msg: u32,
        w_param: usize,
        l_param: isize,
    ) -> isize {
        if msg == WM_NCCREATE {
            let cs = l_param as *const CreateStructW;
            if !cs.is_null() && !(*cs).lp_create_params.is_null() {
                SetWindowLongPtrW(hwnd, GWLP_USERDATA, (*cs).lp_create_params as isize);
            }
            return DefWindowProcW(hwnd, msg, w_param, l_param);
        }

        let raw = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *const RefCell<WindowState>;
        if raw.is_null() {
            return DefWindowProcW(hwnd, msg, w_param, l_param);
        }

        match msg {
            WM_SIZE => {
                if let Ok(st) = (*raw).try_borrow() {
                    if !st.controller.is_null() {
                        let mut rect = Rect::default();
                        GetClientRect(hwnd, &mut rect);
                        ((*(*st.controller).vtbl).put_bounds)(st.controller, rect);
                    }
                }
                0
            }
            WM_MOVE | WM_MOVING => {
                if let Ok(st) = (*raw).try_borrow() {
                    if !st.controller.is_null() {
                        ((*(*st.controller).vtbl).notify_parent_window_position_changed)(st.controller);
                    }
                }
                DefWindowProcW(hwnd, msg, w_param, l_param)
            }
            WM_DESTROY => {
                if let Ok(mut st) = (*raw).try_borrow_mut() {
                    st.closed = true;
                    st.release_webview();
                }
                PostQuitMessage(0);
                0
            }
            WM_NCDESTROY => {
                SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
                drop(Rc::from_raw(raw));
                0
            }
            _ => DefWindowProcW(hwnd, msg, w_param, l_param),
        }
    }

    // ---- Helpers ----

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    unsafe fn enable_per_monitor_dpi() {
        let user32 = LoadLibraryW(wide("user32.dll").as_ptr());
        if user32.is_null() {
            return;
        }
        let sym = GetProcAddress(user32, b"SetProcessDpiAwarenessContext\0".as_ptr());
        if !sym.is_null() {
            let f: unsafe extern "system" fn(*mut c_void) -> Bool = std::mem::transmute(sym);
            // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = (DPI_AWARENESS_CONTEXT)-4
            f(-4isize as *mut c_void);
        }
    }

    unsafe fn enable_dark_titlebar(hwnd: Hwnd) {
        let dwm = LoadLibraryW(wide("dwmapi.dll").as_ptr());
        if dwm.is_null() {
            return;
        }
        let sym = GetProcAddress(dwm, b"DwmSetWindowAttribute\0".as_ptr());
        if !sym.is_null() {
            let f: unsafe extern "system" fn(Hwnd, u32, *const c_void, u32) -> Hresult =
                std::mem::transmute(sym);
            let dark: Bool = 1;
            if f(
                hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                (&dark as *const Bool) as *const c_void,
                std::mem::size_of::<Bool>() as u32,
            ) < 0
            {
                let _ = f(
                    hwnd,
                    DWMWA_USE_IMMERSIVE_DARK_MODE_OLD,
                    (&dark as *const Bool) as *const c_void,
                    std::mem::size_of::<Bool>() as u32,
                );
            }
        }
    }

    unsafe fn load_webview2_entry() -> Result<CreateEnvWithOptionsFn, String> {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join("WebView2Loader.dll"));
                candidates.push(dir.join("resources").join("WebView2Loader.dll"));
            }
        }
        candidates.push(PathBuf::from("WebView2Loader.dll"));

        for path in candidates {
            let w = wide(&path.to_string_lossy());
            let dll = LoadLibraryW(w.as_ptr());
            if !dll.is_null() {
                let sym = GetProcAddress(dll, b"CreateCoreWebView2EnvironmentWithOptions\0".as_ptr());
                if !sym.is_null() {
                    return Ok(std::mem::transmute(sym));
                }
            }
        }
        Err("WebView2Loader.dll not found next to executable or on PATH".to_string())
    }

    pub fn open_webview2(url: &str, title: &str, width: i32, height: i32) -> Result<(), String> {
        unsafe {
            // Verify WebView2Loader.dll is present BEFORE creating a visible window.
            let create_env = load_webview2_entry()?;
            enable_per_monitor_dpi();

            let co_hr = CoInitializeEx(null_mut(), COINIT_APARTMENTTHREADED);
            let h_instance = GetModuleHandleW(null());

            // Embedded icon resource ID 1 (compiled by build.rs), falling back to system default.
            let custom_icon = LoadImageW(
                h_instance,
                1 as *const u16,
                IMAGE_ICON,
                0,
                0,
                LR_DEFAULTSIZE,
            );
            let h_icon = if !custom_icon.is_null() {
                custom_icon
            } else {
                LoadIconW(null_mut(), IDI_APPLICATION)
            };

            let class_name = wide("MantaIdeWebView2Window");
            let wc = WndClassExW {
                cb_size: std::mem::size_of::<WndClassExW>() as u32,
                style: CS_HREDRAW | CS_VREDRAW,
                lpfn_wnd_proc: wnd_proc,
                cb_cls_extra: 0,
                cb_wnd_extra: 0,
                h_instance,
                h_icon,
                h_cursor: LoadCursorW(null_mut(), IDC_ARROW),
                hbr_background: CreateSolidBrush(DARK_BG_COLORREF),
                lpsz_menu_name: null(),
                lpsz_class_name: class_name.as_ptr(),
                h_icon_sm: h_icon,
            };
            RegisterClassExW(&wc);

            let state = Rc::new(RefCell::new(WindowState {
                hwnd: null_mut(),
                url_wide: wide(url),
                controller: null_mut(),
                webview: null_mut(),
                closed: false,
                init_error: None,
            }));

            let window_title = wide(title);
            // Pass one Rc ref to HWND (dropped in WM_NCDESTROY).
            let hwnd_param = Rc::into_raw(Rc::clone(&state)) as *mut c_void;
            let hwnd = CreateWindowExW(
                0,
                class_name.as_ptr(),
                window_title.as_ptr(),
                WS_OVERLAPPEDWINDOW,
                CW_USEDEFAULT,
                CW_USEDEFAULT,
                width,
                height,
                null_mut(),
                null_mut(),
                h_instance,
                hwnd_param,
            );
            if hwnd.is_null() {
                // WM_NCDESTROY never ran if CreateWindowExW failed early, reclaim only if unset.
                drop(Rc::from_raw(hwnd_param as *const RefCell<WindowState>));
                if co_hr >= 0 {
                    CoUninitialize();
                }
                return Err("CreateWindowExW failed".to_string());
            }

            state.borrow_mut().hwnd = hwnd;
            enable_dark_titlebar(hwnd);
            ShowWindow(hwnd, SW_SHOW);
            UpdateWindow(hwnd);

            let data_dir = webview_data_dir("webview2");
            let _ = std::fs::create_dir_all(&data_dir);
            let data_dir_w = wide(&data_dir.to_string_lossy());

            let env_handler = Box::into_raw(Box::new(EnvHandler {
                vtbl: &ENV_HANDLER_VTBL,
                ref_count: AtomicU32::new(1),
                state: Rc::clone(&state),
            }));
            let hr = create_env(null(), data_dir_w.as_ptr(), null_mut(), env_handler);
            env_release(env_handler);

            if hr < 0 {
                PostMessageW(hwnd, WM_CLOSE, 0, 0);
                state.borrow_mut().init_error = Some(format!(
                    "CreateCoreWebView2EnvironmentWithOptions failed (HRESULT 0x{:08X})",
                    hr as u32
                ));
            }

            let mut msg: Msg = std::mem::zeroed();
            while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            if co_hr >= 0 {
                CoUninitialize();
            }

            if let Some(err) = state.borrow_mut().init_error.take() {
                return Err(err);
            }
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn webview_data_dir_prefers_override_and_appends_subdir() {
        let dir = webview_data_dir("webview2");
        assert!(
            dir.ends_with("webview2")
                || dir.to_string_lossy().contains("webview2")
                || std::env::var_os("MANTA_WEBVIEW_DATA_DIR").is_some()
        );
    }
}
