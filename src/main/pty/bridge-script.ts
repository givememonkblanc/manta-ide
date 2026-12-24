/**
 * Inline Python 3 stdlib PTY bridge (zero native C++ ABI rebuilds across Electron/Bun/Node).
 * Reads newline-delimited JSON commands on stdin:
 *   {"t":"i","d":"<base64>"} -> write input bytes to PTY master
 *   {"t":"r","c":120,"r":36} -> resize PTY via TIOCSWINSZ + SIGWINCH
 * Emits raw PTY output bytes on stdout and exits with the child's exit code.
 */
export const PTY_BRIDGE_SCRIPT = `
import base64, fcntl, json, os, pty, select, signal, struct, sys, termios

cols = int(sys.argv[1])
rows = int(sys.argv[2])
cmd = sys.argv[3:]

pid, master_fd = pty.fork()
if pid == 0:
    os.execvp(cmd[0], cmd)

def set_size(c, r):
    try:
        fcntl.ioctl(master_fd, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))
    except OSError:
        pass

set_size(cols, rows)

stdin_fd = sys.stdin.fileno()
stdout_fd = sys.stdout.fileno()
buf = b""

def cleanup(signum=None, frame=None):
    try:
        os.killpg(pid, signal.SIGHUP)
    except OSError:
        pass
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError:
        pass

signal.signal(signal.SIGTERM, cleanup)
signal.signal(signal.SIGINT, cleanup)

try:
    while True:
        rlist, _, _ = select.select([master_fd, stdin_fd], [], [], 0.2)
        if master_fd in rlist:
            try:
                data = os.read(master_fd, 16384)
            except OSError:
                break
            if not data:
                break
            os.write(stdout_fd, data)
        if stdin_fd in rlist:
            chunk = os.read(stdin_fd, 16384)
            if not chunk:
                cleanup()
                sys.exit(0)
            buf += chunk
            while b"\\n" in buf:
                line, buf = buf.split(b"\\n", 1)
                if not line.strip():
                    continue
                try:
                    msg = json.loads(line.decode("utf-8"))
                    if msg.get("t") == "i":
                        os.write(master_fd, base64.b64decode(msg["d"]))
                    elif msg.get("t") == "r":
                        set_size(int(msg["c"]), int(msg["r"]))
                except Exception:
                    pass
        wpid, status = os.waitpid(pid, os.WNOHANG)
        if wpid == pid:
            code = os.waitstatus_to_exitcode(status)
            sys.exit(code if code >= 0 else 1)
    # Linux reports PTY EOF as EIO, often before the nonblocking wait above.
    _, status = os.waitpid(pid, 0)
    code = os.waitstatus_to_exitcode(status)
    sys.exit(code if code >= 0 else 1)
finally:
    try:
        os.close(master_fd)
    except OSError:
        pass
`;
