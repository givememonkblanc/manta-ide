"""Create a portable Linux x64 (.tar.gz) or macOS (.zip) bundle for the pinned Electron runtime."""
import argparse
import hashlib
import json
import shutil
import subprocess
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
VERSION = MANIFEST["devDependencies"]["electron"]
CHECKSUMS = json.loads((ROOT / "node_modules/electron/checksums.json").read_text(encoding="utf-8"))
LICENSE_PACKAGES = [
    "react", "react-dom", "scheduler", "lucide-react",
    "@xterm/xterm", "@xterm/addon-fit", "@xterm/addon-search", "@xterm/addon-web-links",
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_electron_zip(platform: str, provided: Path | None, work: Path) -> Path:
    archive = f"electron-v{VERSION}-{platform}.zip"
    expected = CHECKSUMS[archive]
    zip_path = provided
    if zip_path is None:
        zip_path = work / archive
        url = f"https://github.com/electron/electron/releases/download/v{VERSION}/{archive}"
        urllib.request.urlretrieve(url, zip_path)
    if sha256_file(zip_path) != expected:
        raise SystemExit(f"SHA256 mismatch for {archive}")
    return zip_path


def copy_app_overlay(app_dir: Path) -> None:
    app_dir.mkdir(parents=True, exist_ok=True)
    meta = {k: MANIFEST[k] for k in ("name", "productName", "version", "main", "license")}
    (app_dir / "package.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    for rel in [
        "LICENSE", "NOTICE", "assets/manta-icon.png",
        "dist/main/index.js", "dist/main/preload.js",
        "dist/renderer/index.html", "dist/renderer/manta-icon.png",
    ]:
        dest = app_dir / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / rel, dest)
    for asset in sorted((ROOT / "dist/renderer/assets").iterdir()):
        if asset.suffix in (".js", ".css"):
            dest = app_dir / asset.relative_to(ROOT)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(asset, dest)
    lic_dir = app_dir / "licenses"
    lic_dir.mkdir(exist_ok=True)
    for pkg in LICENSE_PACKAGES:
        pkg_dir = ROOT / "node_modules" / pkg
        for f in pkg_dir.iterdir():
            if f.is_file() and f.name.lower().startswith("license"):
                shutil.copy2(f, lic_dir / f"{pkg.replace('/', '-')}-{f.name}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--platform", choices=("linux-x64", "darwin-arm64", "darwin-x64"), required=True)
    parser.add_argument("--electron", type=Path, help="Existing pinned Electron ZIP to verify and use")
    parser.add_argument("--cli", type=Path, help="Optional Manta CLI binary to bundle under resources/bin/manta")
    args = parser.parse_args()
    out_path = args.output.resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="manta-bundle-") as tmp:
        work = Path(tmp)
        zip_path = ensure_electron_zip(args.platform, args.electron, work)
        stage = work / "Manta-IDE"
        stage.mkdir()

        if args.platform.startswith("darwin-"):
            # Preserve macOS framework symlinks and resource forks.
            subprocess.run(["ditto", "-x", "-k", str(zip_path), str(stage)], check=True)
            app_bundle = stage / "Manta IDE.app"
            (stage / "Electron.app").rename(app_bundle)
            res = app_bundle / "Contents/Resources"
            (res / "default_app.asar").unlink(missing_ok=True)
            copy_app_overlay(res / "app")
            if args.cli:
                bin_dir = res / "bin"
                bin_dir.mkdir(parents=True, exist_ok=True)
                dest_cli = bin_dir / "manta"
                shutil.copy2(args.cli, dest_cli)
                dest_cli.chmod(0o755)
            subprocess.run(
                ["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", str(app_bundle), str(out_path)],
                check=True,
            )
        else:
            subprocess.run(["unzip", "-q", str(zip_path), "-d", str(stage)], check=True)
            (stage / "resources/default_app.asar").unlink(missing_ok=True)
            (stage / "electron").rename(stage / "manta-ide")
            copy_app_overlay(stage / "resources/app")
            if args.cli:
                bin_dir = stage / "resources/bin"
                bin_dir.mkdir(parents=True, exist_ok=True)
                dest_cli = bin_dir / "manta"
                shutil.copy2(args.cli, dest_cli)
                dest_cli.chmod(0o755)
            subprocess.run(["tar", "-czf", str(out_path), "-C", str(work), "Manta-IDE"], check=True)

    print(out_path.name, sha256_file(out_path))


if __name__ == "__main__":
    main()
