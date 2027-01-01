"""Resolve only published Manta releases. Never resolve a moving branch as an IDE dependency."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

from cli_lock import LOCK, read_lock, require, verify_info

REPO = "givememonkblanc/manta"


def newer(tag, current):
    require(re.fullmatch(r"v\d+\.\d+\.\d+", tag), "Expected a stable CLI tag")
    version = tuple(map(int, tag[1:].split(".")))
    baseline = tuple(map(int, current.split("-")[0].split(".")))
    return version > baseline or (version == baseline and "-" in current)


def validate(tag, info, revision):
    require(tag == "v" + info["version"], "Release tag and CLI version differ")
    require(re.fullmatch(r"[0-9a-f]{40}", revision) and revision == info["revision"],
            "Release metadata differs from the CLI tag commit")
    lock = {key: info[key] for key in ("version", "revision", "protocol")}
    verify_info(info, lock)
    return lock


def get_release(tag):
    with TemporaryDirectory() as tmp:
        subprocess.run(["gh", "release", "download", tag, "-R", REPO, "-p", "manta-cli.json",
                        "-p", "SHA256SUMS", "-D", tmp], check=True, timeout=90)
        raw = (Path(tmp) / "manta-cli.json").read_bytes()
        sums = (Path(tmp) / "SHA256SUMS").read_text(encoding="utf-8").splitlines()
        require(hashlib.sha256(raw).hexdigest() + "  manta-cli.json" in sums, "Invalid CLI metadata checksum")
        ref = "refs/tags/" + tag
        refs = subprocess.check_output(["git", "ls-remote", "--tags", "https://github.com/" + REPO + ".git",
                                        ref, ref + "^{}"], text=True, timeout=60)
        commits = {name: sha for sha, name in map(str.split, refs.splitlines())}
        return validate(tag, json.loads(raw), commits.get(ref + "^{}", commits.get(ref, "")))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sync", action="store_true", help="Stage a newer stable CLI lock")
    args = parser.parse_args()
    current = read_lock()
    if args.sync:
        tag = subprocess.check_output(["gh", "release", "view", "-R", REPO, "--json", "tagName",
                                       "--jq", ".tagName"], text=True, timeout=60).strip()
        if not newer(tag, current["version"]):
            return
        candidate = get_release(tag)
        LOCK.write_text(json.dumps(candidate, indent=2) + "\n", encoding="utf-8")
        print(candidate["revision"])
    else:
        require(current == get_release("v" + current["version"]),
                "Publish the exact CLI revision in manta-cli.lock.json before releasing this IDE")


if __name__ == "__main__":
    main()
