//! Windows ConPTY (`CreatePseudoConsole`) terminal backend, plus the platform-independent helpers
//! it relies on (UTF-8 chunk decoding, command-line quoting) so those can be unit tested anywhere.
//!
//! Replaces the earlier piped PowerShell shortcut: with a real pseudo console, full-screen TUIs
//! (Codex, other agent CLIs, `vim`), colors, line editing and window resizing all work.

/// Incremental UTF-8 decoder: a multi-byte character split across two `ReadFile` chunks is held
/// back until it completes instead of being turned into replacement characters.
#[derive(Default)]
pub struct Utf8Chunker {
    pending: Vec<u8>,
}

impl Utf8Chunker {
    pub fn push(&mut self, bytes: &[u8]) -> String {
        self.pending.extend_from_slice(bytes);
        let mut out = String::new();
        let mut start = 0;
        loop {
            match std::str::from_utf8(&self.pending[start..]) {
                Ok(s) => {
                    out.push_str(s);
                    start = self.pending.len();
                    break;
                }
                Err(e) => {
                    let valid = e.valid_up_to();
                    if let Ok(s) = std::str::from_utf8(&self.pending[start..start + valid]) {
                        out.push_str(s);
                    }
                    start += valid;
                    match e.error_len() {
                        Some(n) => {
                            out.push('\u{FFFD}');
                            start += n;
                        }
                        None => break, // incomplete sequence at the end: wait for more bytes
                    }
                }
            }
        }
        self.pending.drain(..start);
        out
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
/// Quotes one argument following the `CommandLineToArgvW` rules.
pub fn quote_arg(arg: &str) -> String {
    if !arg.is_empty() && !arg.contains([' ', '\t', '\n', '\x0b', '"']) {
        return arg.to_string();
    }
    let mut out = String::from("\"");
    let mut backslashes = 0usize;
    for c in arg.chars() {
        match c {
            '\\' => backslashes += 1,
            '"' => {
                out.push_str(&"\\".repeat(backslashes * 2 + 1));
                out.push('"');
                backslashes = 0;
            }
            _ => {
                out.push_str(&"\\".repeat(backslashes));
                out.push(c);
                backslashes = 0;
            }
        }
    }
    out.push_str(&"\\".repeat(backslashes * 2));
    out.push('"');
    out
}

#[cfg_attr(not(windows), allow(dead_code))]
/// Builds a single Windows command line from an argv vector.
pub fn build_command_line(cmd: &[String]) -> String {
    cmd.iter().map(|a| quote_arg(a)).collect::<Vec<_>>().join(" ")
}

#[cfg(windows)]
pub mod win {
    use std::ffi::c_void;
    use std::sync::{Arc, Mutex};

    use super::{build_command_line, Utf8Chunker};
    use crate::terminal::PtyHandle;

    type Handle = *mut c_void;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Coord {
        x: i16,
        y: i16,
    }

    #[repr(C)]
    struct StartupInfoW {
        cb: u32,
        reserved: *mut u16,
        desktop: *mut u16,
        title: *mut u16,
        x: u32,
        y: u32,
        x_size: u32,
        y_size: u32,
        x_count_chars: u32,
        y_count_chars: u32,
        fill_attribute: u32,
        flags: u32,
        show_window: u16,
        cb_reserved2: u16,
        reserved2: *mut u8,
        std_input: Handle,
        std_output: Handle,
        std_error: Handle,
    }

    #[repr(C)]
    struct StartupInfoExW {
        startup_info: StartupInfoW,
        attribute_list: *mut c_void,
    }

    #[repr(C)]
    struct ProcessInformation {
        process: Handle,
        thread: Handle,
        process_id: u32,
        thread_id: u32,
    }

    const EXTENDED_STARTUPINFO_PRESENT: u32 = 0x0008_0000;
    const CREATE_UNICODE_ENVIRONMENT: u32 = 0x0000_0400;
    const PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE: usize = 0x0002_0016;
    const INFINITE: u32 = 0xFFFF_FFFF;
    const STARTF_USESTDHANDLES: u32 = 0x0000_0100;
    const INVALID_HANDLE_VALUE: Handle = -1isize as Handle;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreatePipe(read: *mut Handle, write: *mut Handle, attrs: *mut c_void, size: u32) -> i32;
        fn CreatePseudoConsole(size: Coord, input: Handle, output: Handle, flags: u32, out: *mut Handle) -> i32;
        fn ResizePseudoConsole(console: Handle, size: Coord) -> i32;
        fn ClosePseudoConsole(console: Handle);
        fn InitializeProcThreadAttributeList(list: *mut c_void, count: u32, flags: u32, size: *mut usize) -> i32;
        fn UpdateProcThreadAttribute(
            list: *mut c_void,
            flags: u32,
            attribute: usize,
            value: *mut c_void,
            size: usize,
            previous: *mut c_void,
            return_size: *mut usize,
        ) -> i32;
        fn DeleteProcThreadAttributeList(list: *mut c_void);
        fn CreateProcessW(
            application: *const u16,
            command_line: *mut u16,
            process_attrs: *mut c_void,
            thread_attrs: *mut c_void,
            inherit_handles: i32,
            flags: u32,
            environment: *mut c_void,
            current_dir: *const u16,
            startup_info: *mut StartupInfoW,
            process_info: *mut ProcessInformation,
        ) -> i32;
        fn ReadFile(file: Handle, buf: *mut u8, len: u32, read: *mut u32, overlapped: *mut c_void) -> i32;
        fn WriteFile(file: Handle, buf: *const u8, len: u32, written: *mut u32, overlapped: *mut c_void) -> i32;
        fn CloseHandle(handle: Handle) -> i32;
        fn TerminateProcess(process: Handle, exit_code: u32) -> i32;
        fn WaitForSingleObject(handle: Handle, millis: u32) -> u32;
        fn GetExitCodeProcess(process: Handle, code: *mut u32) -> i32;
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Handles are stored as integers (0 = already closed) so the struct is `Send` and every handle
    /// is released exactly once no matter whether `kill`, `Drop` or the exit watcher gets there first.
    struct Shared {
        console: Mutex<usize>,
        input: Mutex<usize>,
        process: Mutex<usize>,
    }

    fn take(slot: &Mutex<usize>) -> Option<Handle> {
        let mut g = slot.lock().unwrap();
        if *g == 0 {
            return None;
        }
        let h = *g as Handle;
        *g = 0;
        Some(h)
    }

    impl Shared {
        fn close_console(&self) {
            if let Some(h) = take(&self.console) {
                unsafe { ClosePseudoConsole(h) };
            }
        }
        fn close_input(&self) {
            if let Some(h) = take(&self.input) {
                unsafe { CloseHandle(h) };
            }
        }
        fn close_process(&self) {
            if let Some(h) = take(&self.process) {
                unsafe { CloseHandle(h) };
            }
        }
    }

    struct ConPty {
        shared: Arc<Shared>,
    }

    impl PtyHandle for ConPty {
        fn write_all(&mut self, data: &[u8]) {
            let guard = self.shared.input.lock().unwrap();
            if *guard == 0 {
                return;
            }
            let mut sent = 0usize;
            while sent < data.len() {
                let mut written = 0u32;
                let chunk = (data.len() - sent).min(u32::MAX as usize) as u32;
                let ok = unsafe {
                    WriteFile(*guard as Handle, data[sent..].as_ptr(), chunk, &mut written, std::ptr::null_mut())
                };
                if ok == 0 || written == 0 {
                    break;
                }
                sent += written as usize;
            }
        }

        fn resize(&mut self, cols: u16, rows: u16) {
            let guard = self.shared.console.lock().unwrap();
            if *guard != 0 {
                let size = Coord { x: cols.max(2) as i16, y: rows.max(2) as i16 };
                unsafe { ResizePseudoConsole(*guard as Handle, size) };
            }
        }

        fn kill(&mut self) {
            // The exit watcher notices the dead process and releases the rest.
            let guard = self.shared.process.lock().unwrap();
            if *guard != 0 {
                unsafe { TerminateProcess(*guard as Handle, 1) };
            }
        }
    }

    impl Drop for ConPty {
        fn drop(&mut self) {
            self.kill();
        }
    }

    pub fn spawn(
        cmd: &[String],
        cwd: &str,
        cols: u16,
        rows: u16,
        on_data: Arc<dyn Fn(String) + Send + Sync>,
        on_exit: Arc<dyn Fn(Option<i32>) + Send + Sync>,
    ) -> Result<Box<dyn PtyHandle + Send>, String> {
        if cmd.is_empty() {
            return Err("Empty command".to_string());
        }
        unsafe {
            let (mut in_read, mut in_write): (Handle, Handle) = (std::ptr::null_mut(), std::ptr::null_mut());
            let (mut out_read, mut out_write): (Handle, Handle) = (std::ptr::null_mut(), std::ptr::null_mut());
            if CreatePipe(&mut in_read, &mut in_write, std::ptr::null_mut(), 0) == 0
                || CreatePipe(&mut out_read, &mut out_write, std::ptr::null_mut(), 0) == 0
            {
                return Err("CreatePipe failed".to_string());
            }

            let mut console: Handle = std::ptr::null_mut();
            let size = Coord { x: cols.max(2) as i16, y: rows.max(2) as i16 };
            let hr = CreatePseudoConsole(size, in_read, out_write, 0, &mut console);
            // The pseudo console owns its ends now.
            CloseHandle(in_read);
            CloseHandle(out_write);
            if hr < 0 {
                CloseHandle(in_write);
                CloseHandle(out_read);
                return Err(format!("CreatePseudoConsole failed (HRESULT 0x{:08X}); ConPTY needs Windows 10 1809+", hr as u32));
            }

            // Attach the pseudo console to the child through a process-thread attribute list.
            let mut attr_size: usize = 0;
            InitializeProcThreadAttributeList(std::ptr::null_mut(), 1, 0, &mut attr_size);
            let mut attr_buf = vec![0u64; attr_size.div_ceil(8).max(1)];
            let attr_list = attr_buf.as_mut_ptr() as *mut c_void;
            let fail = |msg: String, console: Handle, in_write: Handle, out_read: Handle| -> String {
                ClosePseudoConsole(console);
                CloseHandle(in_write);
                CloseHandle(out_read);
                msg
            };
            if InitializeProcThreadAttributeList(attr_list, 1, 0, &mut attr_size) == 0 {
                return Err(fail("InitializeProcThreadAttributeList failed".into(), console, in_write, out_read));
            }
            if UpdateProcThreadAttribute(
                attr_list,
                0,
                PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE,
                console,
                std::mem::size_of::<Handle>(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            ) == 0
            {
                DeleteProcThreadAttributeList(attr_list);
                return Err(fail("UpdateProcThreadAttribute failed".into(), console, in_write, out_read));
            }

            let mut si: StartupInfoExW = std::mem::zeroed();
            si.startup_info.cb = std::mem::size_of::<StartupInfoExW>() as u32;
            si.attribute_list = attr_list;
            // If our own stdio is redirected (CI, pipes), the child would otherwise inherit those
            // handles instead of the pseudo console. Marking all three as invalid makes it use the
            // console attached through the attribute list.
            si.startup_info.flags = STARTF_USESTDHANDLES;
            si.startup_info.std_input = INVALID_HANDLE_VALUE;
            si.startup_info.std_output = INVALID_HANDLE_VALUE;
            si.startup_info.std_error = INVALID_HANDLE_VALUE;
            let mut pi: ProcessInformation = std::mem::zeroed();
            let mut cmdline = wide(&build_command_line(cmd));
            let cwd_w = wide(cwd);
            let ok = CreateProcessW(
                std::ptr::null(),
                cmdline.as_mut_ptr(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                0,
                EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT,
                std::ptr::null_mut(),
                cwd_w.as_ptr(),
                &mut si.startup_info,
                &mut pi,
            );
            DeleteProcThreadAttributeList(attr_list);
            if ok == 0 {
                let err = std::io::Error::last_os_error();
                // "File not found" alone does not say which file or why; name the lookup.
                let hint = if err.kind() == std::io::ErrorKind::NotFound {
                    format!(
                        " — \"{0}\" was not found on PATH (looked for {0}.exe, {0}.cmd, {0}.bat). Install it, or open a new terminal tab and check that it runs there.",
                        cmd[0]
                    )
                } else {
                    String::new()
                };
                return Err(fail(format!("Failed to start {}: {err}{hint}", cmd[0]), console, in_write, out_read));
            }
            CloseHandle(pi.thread);

            let shared = Arc::new(Shared {
                console: Mutex::new(console as usize),
                input: Mutex::new(in_write as usize),
                process: Mutex::new(pi.process as usize),
            });

            // Reader: drains the pseudo console output until it is closed.
            let out_read_addr = out_read as usize;
            let reader = std::thread::spawn(move || {
                let handle = out_read_addr as Handle;
                let mut chunker = Utf8Chunker::default();
                let mut buf = [0u8; 8192];
                loop {
                    let mut n = 0u32;
                    let ok = ReadFile(handle, buf.as_mut_ptr(), buf.len() as u32, &mut n, std::ptr::null_mut());
                    if ok == 0 || n == 0 {
                        break;
                    }
                    let text = chunker.push(&buf[..n as usize]);
                    if !text.is_empty() {
                        on_data(text);
                    }
                }
                CloseHandle(handle);
            });

            // Watcher: reports the exit only after all output was delivered.
            let watcher_shared = Arc::clone(&shared);
            let process_addr = pi.process as usize;
            std::thread::spawn(move || {
                let process = process_addr as Handle;
                WaitForSingleObject(process, INFINITE);
                let mut code = 0u32;
                let have_code = GetExitCodeProcess(process, &mut code) != 0;
                // Closing the console ends the output stream so the reader can finish.
                watcher_shared.close_console();
                let _ = reader.join();
                watcher_shared.close_input();
                watcher_shared.close_process();
                on_exit(if have_code { Some(code as i32) } else { None });
            });

            Ok(Box::new(ConPty { shared }))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf8_chunker_holds_back_split_characters() {
        let bytes = "가나다 ✓ ok".as_bytes();
        // Feed one byte at a time: output must be the original text, never replacement chars.
        let mut c = Utf8Chunker::default();
        let mut out = String::new();
        for b in bytes {
            out.push_str(&c.push(&[*b]));
        }
        assert_eq!(out, "가나다 ✓ ok");

        // Genuinely invalid bytes become U+FFFD and decoding continues.
        let mut c = Utf8Chunker::default();
        assert_eq!(c.push(&[b'a', 0xFF, b'b']), "a\u{FFFD}b");
    }

    #[test]
    fn quotes_arguments_like_command_line_to_argv() {
        assert_eq!(quote_arg("plain"), "plain");
        assert_eq!(quote_arg(""), "\"\"");
        assert_eq!(quote_arg("has space"), "\"has space\"");
        assert_eq!(quote_arg("say \"hi\""), "\"say \\\"hi\\\"\"");
        assert_eq!(quote_arg("C:\\Program Files\\x\\"), "\"C:\\Program Files\\x\\\\\"");
        assert_eq!(
            build_command_line(&["powershell.exe".into(), "-Command".into(), "Write-Output 'a b'".into()]),
            "powershell.exe -Command \"Write-Output 'a b'\""
        );
    }
}
