"""Guest-only desktop. Runs as the image's node user without host mounts."""
import base64
import io
import json
import os
from pathlib import Path
import subprocess as sp
import sys
import time

from PIL import Image, ImageDraw
from Xlib import X, display

home = Path.home()
work = home / "project"
width, height = 1120, 700
null = sp.DEVNULL


def spawn(*argv):
    return sp.Popen(argv, cwd=work, stdin=null, stdout=null, stderr=null, start_new_session=True)


def run(*argv, **kw):
    return sp.check_output(argv, cwd=work, stderr=null, timeout=120 if sys.argv[1] == "init" else 6, **kw)


def launch(app, task=""):
    if app in ("codex", "claude", "opencode", "shell"):
        cmd = ["bash", "-l"] if app == "shell" else [app]
        if app != "shell" and task:
            prompt = ("You are in a separate Linux desktop. Work only in ~/project. "
                      "Use ~/manta-screen to capture the guest screen and xdotool for GUI actions. "
                      "Do not publish or send credentials.\n" + task)
            cmd.extend(["--prompt", prompt] if app == "opencode" else [prompt])
        # Bun loads native libraries from TMPDIR. Keep /tmp mounted noexec.
        if app == "opencode":
            cache = home / ".cache/manta-tmp"
            cache.mkdir(parents=True, exist_ok=True)
            cmd = ["env", "TMPDIR=" + str(cache), *cmd]
        # A failed sign-in or an offline CLI must leave a readable diagnostic.
        flags = ["-hold"] if app != "shell" else []
        spawn("xterm", *flags, "-tn", "xterm-256color", "-title", os.environ["MANTA_NAME"] + "  /  " + app,
              "-fa", "DejaVu Sans Mono", "-fs", "13",
              "-bg", "#10141d", "-fg", "#e2e8f7", "-cr", "#809cff", "-geometry",
              "96x27+66+48", "-e", *cmd)
    elif app == "editor":
        spawn("mousepad", "--disable-server", str(home / "Notes.txt"))
    elif app == "browser":
        spawn("firefox-esr", "--new-window", "about:blank")
    else:
        raise ValueError("Unknown application")


def frame(screen):
    shot = screen.get_image(0, 0, width, height, X.ZPixmap, 0xffffffff)
    img = Image.frombytes("RGB", (width, height), shot.data, "raw", "BGRX")
    pointer = screen.query_pointer()
    x, y = pointer.root_x, pointer.root_y
    ImageDraw.Draw(img).polygon([(x,y),(x+5,y+18),(x+9,y+11),(x+17,y+9)],
                                fill="#f8fafc", outline="#293148")
    return img


def boot():
    while not (home / ".ready").exists():
        time.sleep(.1)
    spawn("Xvfb", ":91", "-screen", "0", "1120x700x24", "-nolisten", "tcp", "-noreset")
    for _ in range(80):
        if sp.run(["xdpyinfo"], stdout=null, stderr=null).returncode == 0:
            break
        time.sleep(.08)
    run("xsetroot", "-solid", "#243452")
    run("xset", "s", "off")
    spawn("openbox")
    time.sleep(.35)
    if not (home / "Notes.txt").exists():
        (home / "Notes.txt").write_text("MANTA    /    " + os.environ["MANTA_NAME"] +
            "\n\nLinux desktop   ·   ~/project\n\n" + os.environ["MANTA_AGENT"] +
            "\n\nUse the toolbar to switch apps or open a terminal.\n")
    assignment = home / ".assignment"
    task = assignment.read_text() if assignment.exists() else ""
    assignment.unlink(missing_ok=True)
    launch(os.environ["MANTA_AGENT"], task)
    while True:
        time.sleep(60)


def target(name):
    path = work / name
    if (not name or path.is_symlink() or not path.resolve().is_relative_to(work)
            or ".git" in path.parts or not path.is_file() or path.stat().st_size > 262144):
        raise ValueError("Open a regular UTF-8 project file up to 256 KiB")
    return path


def original(name):
    # Use the actual imported archive, even if the agent committed on top.
    entry = run("git", "--no-replace-objects", "--literal-pathspecs", "ls-tree",
                "-z", "--full-tree", "refs/manta/start", "--", name)
    if not entry:
        return None
    info, path = entry.rstrip(b"\0").split(b"\t", 1)
    mode, kind, oid = info.split()
    if path.decode() != name or mode not in (b"100644", b"100755") or kind != b"blob":
        raise ValueError("Expected a regular file in the starting snapshot")
    if int(run("git", "cat-file", "-s", oid)) > 262144:
        raise ValueError("Starting file exceeds 256 KiB")
    text = run("git", "cat-file", "blob", oid).decode()
    if "\0" in text:
        raise ValueError("Binary starting file")
    return text


def request(q, screen):
    op = q["op"]
    if op == "frame":
        buf = io.BytesIO()
        frame(screen).save(buf, "JPEG", quality=79, subsampling=0)
        return base64.b64encode(buf.getvalue()).decode()
    if op == "open":
        launch(q["app"])
    elif op == "input":
        for item in q["events"][:80]:
            kind = item[0]
            if kind == "key":
                run("xdotool", "key", "--clearmodifiers", "--delay", "1", item[1])
            elif kind == "paste":
                # The clipboard belongs exclusively to this X server.
                sp.run(["xclip", "-selection", "clipboard", "-in"], input=item[1].encode(),
                       stdout=null, stderr=null, timeout=3, check=True)
                win = run("xdotool", "getactivewindow").strip().decode()
                cls = run("xprop", "-id", win, "WM_CLASS")
                if b"XTerm" in cls:
                    sp.run(["xclip", "-selection", "primary", "-in"], input=item[1].encode(),
                           stdout=null, stderr=null, timeout=3, check=True)
                    run("xdotool", "key", "shift+Insert")
                else:
                    run("xdotool", "key", "ctrl+v")
            else:
                x, y = item[1:3]
                button = item[3] if len(item)>3 else 1
                from Xlib.ext import xtest
                conn = connection
                xtest.fake_input(conn, X.MotionNotify, x=x, y=y)
                if kind in ("down", "wheel"):
                    xtest.fake_input(conn, X.ButtonPress, button)
                if kind in ("up", "wheel"):
                    xtest.fake_input(conn, X.ButtonRelease, button)
                conn.sync()
    elif op == "files":
        return sorted(set(filter(None, (run("git", "diff", "--no-renames", "--diff-filter=d", "--name-only", "-z", "refs/manta/start") +
            run("git", "ls-files", "-z", "--others", "--exclude-standard")).decode().split("\0"))))[:500]
    elif op in ("read", "snapshot"):
        text = target(q["file"]).read_bytes().decode()
        if "\0" in text:
            raise ValueError("Binary file")
        if op == "snapshot":
            return {"base": original(q["file"]), "source": text}
        return text
    else:
        raise ValueError("Invalid request")
    return True


if sys.argv[1] == "start":
    boot()
elif sys.argv[1] == "init":
    work.mkdir(exist_ok=True)
    run("tar", "-xf", "-", "--no-same-owner", "--no-same-permissions", stdin=sys.stdin)
    run("git", "init", "-q", "-b", "main")
    run("git", "add", "-f", "-A")
    run("git", "-c", "user.name=Manta", "-c", "user.email=desktop@localhost",
        "commit", "--allow-empty", "-qm", "Project snapshot")
    run("git", "update-ref", "refs/manta/start", "HEAD")
    (home / "manta-screen").write_text("#!/bin/sh\nexec python3 /home/node/.desktop.py shot\n")
    (home / "manta-screen").chmod(0o700)
    (home / ".ready").touch()
else:
    connection = display.Display()
    screen = connection.screen().root
    if sys.argv[1] == "shot":
        frame(screen).save("/tmp/manta-screen.png")
        print("/tmp/manta-screen.png")
    else:
        for line in sys.stdin:
            try:
                result = {"data": request(json.loads(line), screen)}
            except Exception as exc:
                result = {"error": str(exc)[:200]}
            print(json.dumps(result, ensure_ascii=False), flush=True)
