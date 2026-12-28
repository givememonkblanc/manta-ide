//! OS clipboard text, read and written by the shell itself.
//!
//! The WebView's `navigator.clipboard.readText()` makes WebView2 show a "127.0.0.1 wants to see
//! text copied to the clipboard" permission prompt, so terminal paste looked broken. Going
//! through the OS directly needs no prompt and behaves like a native terminal.

/// Upper bound for a paste, so a huge clipboard cannot flood a terminal or the RPC response.
const MAX_CLIPBOARD_BYTES: usize = 4 * 1024 * 1024;

pub fn read_text() -> Result<String, String> {
    let mut text = imp::read_text()?;
    if text.len() > MAX_CLIPBOARD_BYTES {
        let mut end = MAX_CLIPBOARD_BYTES;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
    }
    Ok(text)
}

pub fn write_text(text: &str) -> Result<(), String> {
    if text.len() > MAX_CLIPBOARD_BYTES {
        return Err("Text is too large for the clipboard".to_string());
    }
    imp::write_text(text)
}

#[cfg(windows)]
mod imp {
    use std::ffi::c_void;

    type Handle = *mut c_void;
    const CF_UNICODETEXT: u32 = 13;
    const GMEM_MOVEABLE: u32 = 0x0002;

    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(owner: Handle) -> i32;
        fn CloseClipboard() -> i32;
        fn EmptyClipboard() -> i32;
        fn IsClipboardFormatAvailable(format: u32) -> i32;
        fn GetClipboardData(format: u32) -> Handle;
        fn SetClipboardData(format: u32, mem: Handle) -> Handle;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalAlloc(flags: u32, bytes: usize) -> Handle;
        fn GlobalFree(mem: Handle) -> Handle;
        fn GlobalLock(mem: Handle) -> *mut c_void;
        fn GlobalUnlock(mem: Handle) -> i32;
        fn GlobalSize(mem: Handle) -> usize;
    }

    /// Another program may hold the clipboard for a moment; retry briefly like other apps do.
    fn open() -> Result<(), String> {
        for _ in 0..10 {
            if unsafe { OpenClipboard(std::ptr::null_mut()) } != 0 {
                return Ok(());
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        Err("The clipboard is in use by another program".to_string())
    }

    pub fn read_text() -> Result<String, String> {
        open()?;
        let text = unsafe {
            let mut out = String::new();
            if IsClipboardFormatAvailable(CF_UNICODETEXT) != 0 {
                let mem = GetClipboardData(CF_UNICODETEXT);
                if !mem.is_null() {
                    let ptr = GlobalLock(mem) as *const u16;
                    if !ptr.is_null() {
                        // Bounded by the allocation size in case the data is not NUL-terminated.
                        let max = GlobalSize(mem) / 2;
                        let mut len = 0usize;
                        while len < max && *ptr.add(len) != 0 {
                            len += 1;
                        }
                        out = String::from_utf16_lossy(std::slice::from_raw_parts(ptr, len));
                        GlobalUnlock(mem);
                    }
                }
            }
            CloseClipboard();
            out
        };
        Ok(text)
    }

    pub fn write_text(text: &str) -> Result<(), String> {
        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        open()?;
        unsafe {
            let mem = GlobalAlloc(GMEM_MOVEABLE, wide.len() * 2);
            if mem.is_null() {
                CloseClipboard();
                return Err("Out of memory".to_string());
            }
            let dst = GlobalLock(mem) as *mut u16;
            if dst.is_null() {
                GlobalFree(mem);
                CloseClipboard();
                return Err("Could not lock clipboard memory".to_string());
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), dst, wide.len());
            GlobalUnlock(mem);
            EmptyClipboard();
            // On success the system owns `mem`; free it only if the hand-over failed.
            let ok = !SetClipboardData(CF_UNICODETEXT, mem).is_null();
            if !ok {
                GlobalFree(mem);
            }
            CloseClipboard();
            if ok {
                Ok(())
            } else {
                Err("Could not set clipboard data".to_string())
            }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use std::io::Write;
    use std::process::{Command, Stdio};

    const READERS: &[(&str, &[&str])] = if cfg!(target_os = "macos") {
        &[("pbpaste", &[])]
    } else {
        &[
            ("wl-paste", &["--no-newline"]),
            ("xclip", &["-selection", "clipboard", "-o"]),
            ("xsel", &["--clipboard", "--output"]),
        ]
    };
    const WRITERS: &[(&str, &[&str])] = if cfg!(target_os = "macos") {
        &[("pbcopy", &[])]
    } else {
        &[
            ("wl-copy", &[]),
            ("xclip", &["-selection", "clipboard"]),
            ("xsel", &["--clipboard", "--input"]),
        ]
    };
    const MISSING: &str = "No clipboard tool found (install wl-clipboard, xclip or xsel)";

    pub fn read_text() -> Result<String, String> {
        for (cmd, args) in READERS {
            if let Ok(out) = Command::new(cmd).args(*args).stderr(Stdio::null()).output() {
                // An empty clipboard makes these tools exit non-zero; that is not an error.
                return Ok(if out.status.success() {
                    String::from_utf8_lossy(&out.stdout).to_string()
                } else {
                    String::new()
                });
            }
        }
        Err(MISSING.to_string())
    }

    pub fn write_text(text: &str) -> Result<(), String> {
        for (cmd, args) in WRITERS {
            let Ok(mut child) = Command::new(cmd)
                .args(*args)
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
            else {
                continue;
            };
            let wrote = child.stdin.take().is_some_and(|mut stdin| stdin.write_all(text.as_bytes()).is_ok());
            if child.wait().is_ok_and(|s| s.success()) && wrote {
                return Ok(());
            }
        }
        Err(MISSING.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn oversized_text_is_rejected_before_touching_the_clipboard() {
        let big = "x".repeat(MAX_CLIPBOARD_BYTES + 1);
        assert!(write_text(&big).is_err());
    }

    /// Exercises the real Win32 clipboard. Skipped where the session has no clipboard (some CI
    /// runners), detected by the write failing.
    #[cfg(windows)]
    #[test]
    fn windows_clipboard_round_trips_unicode_text() {
        let sample = "Manta 붙여넣기 ✓ line1\r\nline2";
        if write_text(sample).is_err() {
            eprintln!("clipboard unavailable in this session; skipping");
            return;
        }
        assert_eq!(read_text().unwrap(), sample);
    }
}
