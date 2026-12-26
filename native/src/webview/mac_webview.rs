//! Scratch-built, zero-dependency macOS native `WKWebView` host via Objective-C runtime FFI.
//!
//! Dynamically loads `AppKit` and `WebKit` frameworks and creates a real Cocoa `NSWindow` hosting
//! a `WKWebView` pointed at the local Manta IDE bridge URL (with `open <url>` fallback if Cocoa is
//! unavailable, e.g. over headless SSH).

/// Clamps requested window dimensions into safe Cocoa screen bounds.
pub fn clamp_window_size(width: i32, height: i32) -> (f64, f64) {
    let w = width.clamp(640, 3840) as f64;
    let h = height.clamp(480, 2160) as f64;
    (w, h)
}

#[cfg(target_os = "macos")]
pub mod imp {
    use std::ffi::{c_void, CString};
    use std::os::raw::{c_char, c_int, c_long, c_ulong};

    type Id = *mut c_void;
    type Sel = *mut c_void;
    type Class = *mut c_void;

    #[repr(C)]
    #[derive(Copy, Clone)]
    struct NSPoint {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Copy, Clone)]
    struct NSSize {
        width: f64,
        height: f64,
    }

    #[repr(C)]
    #[derive(Copy, Clone)]
    struct NSRect {
        origin: NSPoint,
        size: NSSize,
    }

    const RTLD_NOW: c_int = 2;
    const RTLD_GLOBAL: c_int = 0x8;
    // NSWindowStyleMask: Titled (1) | Closable (2) | Miniaturizable (4) | Resizable (8)
    const WINDOW_STYLE_MASK: c_ulong = 1 | 2 | 4 | 8;
    const NS_BACKING_STORE_BUFFERED: c_ulong = 2;
    const NS_APPLICATION_ACTIVATION_POLICY_REGULAR: c_long = 0;

    #[link(name = "objc")]
    extern "C" {
        fn objc_getClass(name: *const c_char) -> Class;
        fn sel_registerName(name: *const c_char) -> Sel;
        fn objc_msgSend();
    }

    extern "C" {
        fn dlopen(path: *const c_char, mode: c_int) -> *mut c_void;
    }

    unsafe fn cls(name: &str) -> Result<Class, String> {
        let c = CString::new(name).map_err(|_| "invalid class name")?;
        let ptr = objc_getClass(c.as_ptr());
        if ptr.is_null() {
            Err(format!("Objective-C class `{name}` not found"))
        } else {
            Ok(ptr)
        }
    }

    unsafe fn sel(name: &str) -> Sel {
        let c = CString::new(name).expect("valid selector");
        sel_registerName(c.as_ptr())
    }

    unsafe fn msg0(obj: Id, s: Sel) -> Id {
        let f: extern "C" fn(Id, Sel) -> Id = std::mem::transmute(objc_msgSend as *const ());
        f(obj, s)
    }

    unsafe fn msg0_void(obj: Id, s: Sel) {
        let f: extern "C" fn(Id, Sel) = std::mem::transmute(objc_msgSend as *const ());
        f(obj, s);
    }

    unsafe fn msg1_id(obj: Id, s: Sel, a1: Id) -> Id {
        let f: extern "C" fn(Id, Sel, Id) -> Id = std::mem::transmute(objc_msgSend as *const ());
        f(obj, s, a1)
    }

    unsafe fn msg1_id_void(obj: Id, s: Sel, a1: Id) {
        let f: extern "C" fn(Id, Sel, Id) = std::mem::transmute(objc_msgSend as *const ());
        f(obj, s, a1);
    }

    unsafe fn msg1_cstr(obj: Id, s: Sel, a1: *const c_char) -> Id {
        let f: extern "C" fn(Id, Sel, *const c_char) -> Id =
            std::mem::transmute(objc_msgSend as *const ());
        f(obj, s, a1)
    }

    unsafe fn msg1_bool(obj: Id, s: Sel, a1: i8) {
        let f: extern "C" fn(Id, Sel, i8) = std::mem::transmute(objc_msgSend as *const ());
        f(obj, s, a1);
    }

    unsafe fn msg1_long(obj: Id, s: Sel, a1: c_long) -> i8 {
        let f: extern "C" fn(Id, Sel, c_long) -> i8 =
            std::mem::transmute(objc_msgSend as *const ());
        f(obj, s, a1)
    }

    unsafe fn ns_string(text: &str) -> Result<Id, String> {
        let c_str = CString::new(text).map_err(|_| "NUL byte in string")?;
        let ns_str_cls = cls("NSString")?;
        let obj = msg1_cstr(ns_str_cls, sel("stringWithUTF8String:"), c_str.as_ptr());
        if obj.is_null() {
            return Err("NSString stringWithUTF8String: returned null".into());
        }
        Ok(obj)
    }

    pub fn open_wkwebview(url: &str, title: &str, width: i32, height: i32) -> Result<(), String> {
        unsafe {
            for fw in [
                "/System/Library/Frameworks/AppKit.framework/AppKit",
                "/System/Library/Frameworks/WebKit.framework/WebKit",
            ] {
                let c = CString::new(fw).unwrap();
                if dlopen(c.as_ptr(), RTLD_NOW | RTLD_GLOBAL).is_null() {
                    return Err(format!("Failed to load macOS framework {fw}"));
                }
            }

            let pool_cls = cls("NSAutoreleasePool")?;
            let _pool = msg0(msg0(pool_cls, sel("alloc")), sel("init"));

            let app_cls = cls("NSApplication")?;
            let app = msg0(app_cls, sel("sharedApplication"));
            if app.is_null() {
                return Err("NSApplication sharedApplication returned null".into());
            }
            let _ = msg1_long(
                app,
                sel("setActivationPolicy:"),
                NS_APPLICATION_ACTIVATION_POLICY_REGULAR,
            );

            let (w, h) = super::clamp_window_size(width, height);
            let frame = NSRect {
                origin: NSPoint { x: 120.0, y: 120.0 },
                size: NSSize { width: w, height: h },
            };

            let win_cls = cls("NSWindow")?;
            let win_alloc = msg0(win_cls, sel("alloc"));
            let init_win: extern "C" fn(Id, Sel, NSRect, c_ulong, c_ulong, bool) -> Id =
                std::mem::transmute(objc_msgSend as *const ());
            let window = init_win(
                win_alloc,
                sel("initWithContentRect:styleMask:backing:defer:"),
                frame,
                WINDOW_STYLE_MASK,
                NS_BACKING_STORE_BUFFERED,
                false,
            );
            if window.is_null() {
                return Err("NSWindow init failed".into());
            }
            let title_ns = ns_string(title)?;
            msg1_id_void(window, sel("setTitle:"), title_ns);
            msg0_void(window, sel("center"));

            // Create WKWebView with default configuration.
            let cfg_cls = cls("WKWebViewConfiguration")?;
            let cfg = msg0(msg0(cfg_cls, sel("alloc")), sel("init"));
            let wv_cls = cls("WKWebView")?;
            let wv_alloc = msg0(wv_cls, sel("alloc"));
            let init_wv: extern "C" fn(Id, Sel, NSRect, Id) -> Id =
                std::mem::transmute(objc_msgSend as *const ());
            let webview = init_wv(
                wv_alloc,
                sel("initWithFrame:configuration:"),
                NSRect {
                    origin: NSPoint { x: 0.0, y: 0.0 },
                    size: NSSize { width: w, height: h },
                },
                cfg,
            );
            if webview.is_null() {
                return Err("WKWebView init failed".into());
            }

            let url_ns = ns_string(url)?;
            let nsurl_cls = cls("NSURL")?;
            let nsurl = msg1_id(nsurl_cls, sel("URLWithString:"), url_ns);
            if nsurl.is_null() {
                return Err("NSURL URLWithString: returned null".into());
            }
            let req_cls = cls("NSURLRequest")?;
            let req = msg1_id(req_cls, sel("requestWithURL:"), nsurl);
            let _ = msg1_id(webview, sel("loadRequest:"), req);

            msg1_id_void(window, sel("setContentView:"), webview);
            msg1_id_void(window, sel("makeKeyAndOrderFront:"), std::ptr::null_mut());
            msg1_bool(app, sel("activateIgnoringOtherApps:"), 1);

            println!("MANTA_WEBVIEW=wkwebview");
            msg0_void(app, sel("run"));
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamp_window_size_enforces_sane_cocoa_bounds() {
        assert_eq!(clamp_window_size(1400, 900), (1400.0, 900.0));
        assert_eq!(clamp_window_size(100, 200), (640.0, 480.0));
        assert_eq!(clamp_window_size(9999, 9999), (3840.0, 2160.0));
    }
}
