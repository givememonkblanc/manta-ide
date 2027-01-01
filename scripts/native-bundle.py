"""Package the zero-dependency Rust Manta Desktop shell + React renderer + optional Manta CLI.

Replaces the ~142 MB Electron bundles with ~5-10 MB native OS-WebView packages:
- windows-x64:  Manta-IDE-Windows-x64.zip   (Manta IDE.exe + WebView2Loader.dll + renderer/ + resources/bin/manta.exe)
- linux-x64:    Manta-IDE-Linux-x64.tar.gz  (Manta-IDE/manta-ide + renderer/ + resources/bin/manta)
- darwin-arm64: Manta-IDE-macOS-arm64.zip   (Manta IDE.app/Contents/MacOS/manta-ide + Resources/renderer/ + bin/manta)
"""
from cli_lock import check_versions, inspect_cli, read_lock, verify_info

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import urllib.request
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
RENDERER_LICENSE_PACKAGES = [
    "react",
    "react-dom",
    "scheduler",
    "lucide-react",
    "@xterm/xterm",
    "@xterm/addon-fit",
    "@xterm/addon-search",
    "@xterm/addon-web-links",
]

# Pinned official Microsoft.Web.WebView2 NuGet package (BSD-3-Clause, 166 KB x64 loader).
WV2_VERSION = "1.0.3124.44"
WV2_NUPKG_URL = (
    f"https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/"
    f"{WV2_VERSION}/microsoft.web.webview2.{WV2_VERSION}.nupkg"
)
WV2_NUPKG_SHA256 = "31d61a59a5d5ae2ef5dcb9f175b626c1d64218217f879701ec73ed8fd74b65ae"
WV2_DLL_X64_SHA256 = "a8a6cd8d6df1f913671bcd96b6298b6f53fd066a84ae891e4d865bc1b8e8e9e4"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_pe_x64(path: Path, label: str) -> None:
    with path.open("rb") as f:
        if f.read(2) != b"MZ":
            raise SystemExit(f"{label}: expected a Windows PE executable ({path})")
        f.seek(60)
        pe_off = int.from_bytes(f.read(4), "little")
        f.seek(pe_off)
        if f.read(6) != b"PE\0\0\x64\x86":
            raise SystemExit(f"{label}: expected an x64 Windows PE binary ({path})")


def bundle_quick_tunnel(bin_dir: Path) -> None:
    version = "2026.12.2"
    providers = bin_dir / "providers"
    providers.mkdir(exist_ok=True)
    for name, url, expected in [
        ("cloudflared.exe", f"https://github.com/cloudflare/cloudflared/releases/download/{version}/cloudflared-windows-amd64.exe",
         "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264"),
        ("cloudflared-LICENSE.txt", f"https://raw.githubusercontent.com/cloudflare/cloudflared/{version}/LICENSE",
         "58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd"),
    ]:
        dest = providers / name
        urllib.request.urlretrieve(url, dest)
        if sha256_file(dest) != expected:
            raise SystemExit(f"Unverified Cloudflare asset: {name}")
    verify_pe_x64(providers / "cloudflared.exe", "cloudflared")


def bundle_local_supervisor(work: Path, bin_dir: Path) -> None:
    # The official Windows embeddable distribution includes LICENSE.txt.
    version = "3.14.11"
    url = f"https://www.python.org/ftp/python/{version}/python-{version}-embed-amd64.zip"
    archive = work / "runtime.zip"
    urllib.request.urlretrieve(url, archive)
    expected = "52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964"
    if hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
        raise SystemExit("Local supervisor runtime checksum mismatch")
    with ZipFile(archive) as package:
        package.extractall(bin_dir / "runtime")


def fetch_webview2_loader(work: Path) -> tuple[Path, Path]:
    """Download and SHA-256-verify official WebView2Loader.dll (x64) and its BSD-3-Clause license."""
    nupkg = work / f"webview2-{WV2_VERSION}.nupkg"
    urllib.request.urlretrieve(WV2_NUPKG_URL, nupkg)
    got_pkg = sha256_file(nupkg)
    if got_pkg != WV2_NUPKG_SHA256:
        raise SystemExit(f"WebView2 nupkg SHA-256 mismatch: expected {WV2_NUPKG_SHA256}, got {got_pkg}")
    with ZipFile(nupkg) as z:
        dll_bytes = z.read("build/native/x64/WebView2Loader.dll")
        got_dll = sha256_bytes(dll_bytes)
        if got_dll != WV2_DLL_X64_SHA256:
            raise SystemExit(f"WebView2Loader.dll SHA-256 mismatch: expected {WV2_DLL_X64_SHA256}, got {got_dll}")
        lic_bytes = z.read("LICENSE.txt")
    dll_path = work / "WebView2Loader.dll"
    lic_path = work / "WebView2Loader-LICENSE.txt"
    dll_path.write_bytes(dll_bytes)
    lic_path.write_bytes(lic_bytes)
    return dll_path, lic_path


def copy_renderer_and_licenses(dest_root: Path, renderer_dir: Path, extra_licenses: list[tuple[str, Path]] = ()) -> None:
    if not (renderer_dir / "index.html").is_file():
        raise SystemExit(f"Renderer bundle missing: {renderer_dir / 'index.html'}. Run `bun run build:renderer` first.")
    shutil.copytree(renderer_dir, dest_root / "renderer")
    for top in ("LICENSE", "NOTICE"):
        src = ROOT / top
        if src.is_file():
            shutil.copy2(src, dest_root / top)
    lic_dir = dest_root / "licenses"
    lic_dir.mkdir(parents=True, exist_ok=True)
    for pkg in RENDERER_LICENSE_PACKAGES:
        pkg_dir = ROOT / "node_modules" / pkg
        if not pkg_dir.is_dir():
            continue
        for f in pkg_dir.iterdir():
            if f.is_file() and f.name.lower().startswith("license"):
                shutil.copy2(f, lic_dir / f"{pkg.replace('/', '-')}-{f.name}")
    for name, src in extra_licenses:
        shutil.copy2(src, lic_dir / name)


def build_info_plist(version: str) -> str:
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Manta IDE</string>
  <key>CFBundleDisplayName</key><string>Manta IDE</string>
  <key>CFBundleIdentifier</key><string>dev.manta.ide</string>
  <key>CFBundleVersion</key><string>{version}</string>
  <key>CFBundleShortVersionString</key><string>{version}</string>
  <key>CFBundleExecutable</key><string>manta-ide</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
"""


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Output archive path (.zip or .tar.gz)")
    parser.add_argument("--platform", choices=("windows-x64", "linux-x64", "darwin-arm64", "darwin-x64"), required=True)
    parser.add_argument("--bin", dest="desktop_bin", type=Path, required=True, help="Built native manta-desktop binary")
    parser.add_argument("--renderer", type=Path, default=ROOT / "dist/renderer", help="Built React renderer directory")
    parser.add_argument("--cli", type=Path, help="Optional Manta CLI binary to bundle under resources/bin/")
    parser.add_argument("--webview2-dll", type=Path, help="Optional local WebView2Loader.dll (otherwise fetched & verified)")
    args = parser.parse_args()

    check_versions()
    if args.cli:
        verify_info(inspect_cli(args.cli), read_lock())

    out_path = args.output.resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if not args.desktop_bin.is_file():
        raise SystemExit(f"Native desktop binary not found: {args.desktop_bin}")

    with tempfile.TemporaryDirectory(prefix="manta-native-pkg-") as tmp:
        work = Path(tmp)

        if args.platform == "windows-x64":
            verify_pe_x64(args.desktop_bin, "manta-desktop.exe")
            stage = work / "win"
            stage.mkdir()
            shutil.copy2(args.desktop_bin, stage / "Manta IDE.exe")

            extra_lics: list[tuple[str, Path]] = []
            if args.webview2_dll:
                verify_pe_x64(args.webview2_dll, "WebView2Loader.dll")
                shutil.copy2(args.webview2_dll, stage / "WebView2Loader.dll")
            else:
                dll_path, lic_path = fetch_webview2_loader(work)
                verify_pe_x64(dll_path, "WebView2Loader.dll")
                shutil.copy2(dll_path, stage / "WebView2Loader.dll")
                extra_lics.append(("Microsoft-WebView2Loader-LICENSE.txt", lic_path))

            copy_renderer_and_licenses(stage, args.renderer, extra_lics)
            if args.cli:
                verify_pe_x64(args.cli, "manta.exe")
                bin_dir = stage / "resources/bin"
                bin_dir.mkdir(parents=True, exist_ok=True)
                (bin_dir / "manta-cli.lock.json").write_text(json.dumps(read_lock(), indent=2) + "\n", encoding="utf-8")
                bundle_local_supervisor(work, bin_dir)
                bundle_quick_tunnel(bin_dir)
                shutil.copy2(args.cli, bin_dir / "manta.exe")
                # `pado` is built beside `manta` from the same package; the IDE's groupware pages ask it.
                pado = args.cli.with_name("pado.exe")
                if pado.is_file():
                    shutil.copy2(pado, bin_dir / "pado.exe")

            with ZipFile(out_path, "w", ZIP_DEFLATED, compresslevel=6) as zf:
                for p in sorted(stage.rglob("*")):
                    if p.is_file():
                        zf.write(p, p.relative_to(stage).as_posix())

        elif args.platform == "linux-x64":
            stage = work / "Manta-IDE"
            stage.mkdir()
            dest_bin = stage / "manta-ide"
            shutil.copy2(args.desktop_bin, dest_bin)
            dest_bin.chmod(0o755)
            copy_renderer_and_licenses(stage, args.renderer)
            icon = ROOT / "assets/manta-icon.png"
            if icon.is_file():
                (stage / "assets").mkdir(exist_ok=True)
                shutil.copy2(icon, stage / "assets/manta-icon.png")
            if args.cli:
                bin_dir = stage / "resources/bin"
                bin_dir.mkdir(parents=True, exist_ok=True)
                (bin_dir / "manta-cli.lock.json").write_text(json.dumps(read_lock(), indent=2) + "\n", encoding="utf-8")
                dest_cli = bin_dir / "manta"
                shutil.copy2(args.cli, dest_cli)
                dest_cli.chmod(0o755)
                pado = args.cli.with_name("pado")
                if pado.is_file():
                    shutil.copy2(pado, bin_dir / "pado")
                    (bin_dir / "pado").chmod(0o755)
            subprocess.run(["tar", "-czf", str(out_path), "-C", str(work), "Manta-IDE"], check=True)

        else:
            app_bundle = work / "Manta IDE.app"
            macos_dir = app_bundle / "Contents/MacOS"
            res_dir = app_bundle / "Contents/Resources"
            macos_dir.mkdir(parents=True)
            res_dir.mkdir(parents=True)
            (app_bundle / "Contents/Info.plist").write_text(
                build_info_plist(MANIFEST.get("version", "0.2.0")), encoding="utf-8"
            )
            dest_bin = macos_dir / "manta-ide"
            shutil.copy2(args.desktop_bin, dest_bin)
            dest_bin.chmod(0o755)
            copy_renderer_and_licenses(res_dir, args.renderer)
            icon = ROOT / "assets/manta-icon.png"
            if icon.is_file():
                shutil.copy2(icon, res_dir / "manta-icon.png")
            if args.cli:
                bin_dir = res_dir / "bin"
                bin_dir.mkdir(parents=True, exist_ok=True)
                (bin_dir / "manta-cli.lock.json").write_text(json.dumps(read_lock(), indent=2) + "\n", encoding="utf-8")
                dest_cli = bin_dir / "manta"
                shutil.copy2(args.cli, dest_cli)
                dest_cli.chmod(0o755)
                pado = args.cli.with_name("pado")
                if pado.is_file():
                    shutil.copy2(pado, bin_dir / "pado")
                    (bin_dir / "pado").chmod(0o755)
            if shutil.which("ditto"):
                subprocess.run(
                    ["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", str(app_bundle), str(out_path)],
                    check=True,
                )
            else:
                with ZipFile(out_path, "w", ZIP_DEFLATED, compresslevel=6) as zf:
                    for p in sorted(app_bundle.rglob("*")):
                        if p.is_file():
                            zf.write(p, p.relative_to(work).as_posix())

    size_mb = os.path.getsize(out_path) / (1024 * 1024)
    print(f"{out_path.name} ({size_mb:.2f} MB) {sha256_file(out_path)}")


if __name__ == "__main__":
    main()
