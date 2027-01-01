"""Validate the CLI selected for the IDE. Uses only the Python standard library."""
import argparse
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / "manta-cli.lock.json"
PROTOCOL = 1
REQUIRED = {"acp", "docs", "rules", "codex", "task", "history", "delivery", "cloud", "aws", "share", "pado-control-v1", "pado-harnesses-v1", "pado-proof-v1"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read_lock():
    lock = json.loads(LOCK.read_text(encoding="utf-8"))
    require(re.fullmatch(r"[a-f0-9]{40}", lock["revision"]), "Expected a full CLI commit SHA")
    require(re.fullmatch(r"\d+\.\d+\.\d+(?:-[\w.-]+)?", lock["version"]), "Invalid CLI version")
    require(lock["protocol"] == PROTOCOL, "Unsupported IDE protocol")
    return lock


def check_versions(tag=None):
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    for name in ("native/Cargo.toml", "native/Cargo.lock"):
        text = (ROOT / name).read_text(encoding="utf-8")
        require(f'name = "manta-desktop"\nversion = "{version}"' in text, f"{name} must match IDE {version}")
    if tag:
        require(tag == "v" + version or tag.startswith("v" + version + "-"), f"Wrong IDE tag for {version}")


def verify_info(info, lock):
    require(info["protocol"] == PROTOCOL, "Incompatible CLI protocol")
    require(info["version"] == lock["version"], f"Expected CLI {lock['version']}, got {info['version']}")
    require(REQUIRED <= set(info["capabilities"]), "Missing IDE capabilities")


def inspect_cli(binary):
    def run(*args):
        return subprocess.check_output([binary.resolve(), *args], encoding="utf-8", timeout=20).strip()

    try:
        info = json.loads(run("ide-info"))
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError) as exc:
        raise SystemExit(f"Cannot read the Manta IDE contract from {binary}. Build the pinned CLI first.") from exc
    require(run("--version") == "manta " + info["version"], "CLI version drift")
    companion = binary.with_name("pado" + binary.suffix)
    require(companion.is_file(), f"Missing companion {companion}. Build with --bins.")
    version = subprocess.check_output([companion.resolve(), "--version"], encoding="utf-8", timeout=20)
    require(version.strip() == "pado " + info["version"], "Pado and Manta versions differ")
    return info


def revision(source):
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=source, encoding="utf-8").strip()
    require(not git("status", "--porcelain", "--untracked-files=normal"), "CLI checkout is dirty")
    return git("rev-parse", "HEAD")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--cli", type=Path)
    parser.add_argument("--update", action="store_true", help="Record a tested clean CLI checkout")
    parser.add_argument("--tag")
    args = parser.parse_args()
    check_versions(args.tag)
    lock = read_lock()
    if args.update and not (args.source and args.cli):
        parser.error("--update requires --source and --cli")
    commit = revision(args.source) if args.source else None
    info = inspect_cli(args.cli) if args.cli else None
    if args.update:
        lock = dict(lock, revision=commit, version=info["version"])
    if args.source:
        require(commit == lock["revision"], "CLI checkout differs from manta-cli.lock.json")
    if args.cli:
        verify_info(info, lock)
    if args.update:
        LOCK.write_text(json.dumps(lock, indent=2) + "\n", encoding="utf-8")
    print(lock["revision"])
