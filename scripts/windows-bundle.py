"""Create a Windows x64 app overlay for the pinned Electron distribution."""
import argparse
import hashlib
import json
from pathlib import Path
from io import BytesIO
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / 'package.json').read_text())
electron = root / 'node_modules/electron'
version = manifest['devDependencies']['electron']
archive = f'electron-v{version}-win32-x64.zip'
checksum = json.loads((electron / 'checksums.json').read_text())[archive]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('output', type=Path)
parser.add_argument('--cli', type=Path, help='Include the Windows x64 Manta CLI')
parser.add_argument('--cli-notices', type=Path, help='License notices for the bundled CLI and dependencies')
mode = parser.add_mutually_exclusive_group()
mode.add_argument('--bootstrap', action='store_true', help='Include a launcher that downloads and verifies Electron')
mode.add_argument('--electron', type=Path, help='Build a standalone ZIP using this Electron archive')
args = parser.parse_args()
if args.electron:
    if hashlib.sha256(args.electron.read_bytes()).hexdigest() != checksum:
        raise SystemExit('Incorrect Windows Electron archive or checksum')
if args.cli:
    with args.cli.open('rb') as binary:
        if binary.read(2) != b'MZ':
            raise SystemExit('Expected a Windows executable')
        binary.seek(60)
        binary.seek(int.from_bytes(binary.read(4), 'little'))
        if binary.read(6) != b'PE\0\0\x64\x86':
            raise SystemExit('Expected an x64 executable')
app = 'resources/app/'
pty = root / 'node_modules/node-pty'
payload = BytesIO() if args.bootstrap else args.output
with ZipFile(payload, 'w', ZIP_DEFLATED, compresslevel=4) as out:
    if args.electron:
        with ZipFile(args.electron) as src:
            for entry in src.infolist():
                if entry.is_dir() or entry.filename == 'resources/default_app.asar':
                    continue
                dest = 'Manta IDE.exe' if entry.filename == 'electron.exe' else entry.filename
                out.writestr(dest, src.read(entry))
    if args.cli:
        out.write(args.cli, 'resources/bin/manta.exe')
        if args.cli_notices:
            out.write(args.cli_notices, 'resources/bin/CLI-NOTICES.txt')
    out.writestr(app + 'package.json', json.dumps({k: manifest[k] for k in
                  ('name', 'productName', 'version', 'main', 'license')}))
    for name in ['LICENSE', 'NOTICE', 'assets/manta-icon.ico', 'dist/main/index.js',
                 'dist/main/preload.js', 'dist/renderer/index.html', 'dist/renderer/manta-icon.png']:
        out.write(root / name, app + name)
    for path in sorted((root / 'dist/renderer/assets').iterdir()):
        if path.suffix in ('.js', '.css'):
            out.write(path, app + path.relative_to(root).as_posix())
    files = [pty / 'LICENSE', pty / 'package.json']
    files += [f for f in (pty / 'lib').rglob('*.js') if not f.name.endswith('.test.js')]
    files += [pty / 'prebuilds/win32-x64' / name for name in ('conpty.node', 'conpty/conpty.dll', 'conpty/OpenConsole.exe')]
    for path in files:
        out.write(path, app + path.relative_to(root).as_posix())
    for name in ['cross-spawn', 'path-key', 'shebang-command', 'shebang-regex', 'node-addon-api', 'react', 'react-dom', 'scheduler',
                 'lucide-react', '@xterm/xterm', '@xterm/addon-fit', '@xterm/addon-search', '@xterm/addon-web-links']:
        package = root / 'node_modules' / name
        for f in package.iterdir():
            if f.is_file() and f.name.lower().startswith('license'):
                out.write(f, app + 'licenses/' + name.replace('/', '-') + '-' + f.name)
if args.bootstrap:
    digest = hashlib.sha256(payload.getvalue()).hexdigest()
    launcher = (root / 'scripts/Start-Manta-IDE.cmd').read_text(encoding='ascii')
    for key, value in {'APP_ID': digest[:12], 'APP_SHA': digest, 'ARCHIVE': archive,
                       'VERSION': version, 'RUNTIME_SHA': checksum}.items():
        launcher = launcher.replace('@' + key + '@', value)
    with ZipFile(args.output, 'w') as out:
        out.writestr('Start-Manta-IDE.cmd', launcher.replace('\n', '\r\n'))
        out.writestr('app.zip', payload.getvalue())
        out.writestr('README.txt', (root / 'docs/windows.md').read_text(encoding='utf-8').encode('utf-8-sig'))
print(args.output.name, hashlib.sha256(args.output.read_bytes()).hexdigest())
