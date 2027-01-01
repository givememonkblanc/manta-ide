"""Run against an unpacked bundle. Only the temporary copy is modified."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def check(source):
    suffix = ".exe" if os.name == "nt" else ""
    app = "Manta IDE.exe" if suffix else "manta-ide"
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        desktop = root / app
        shutil.copy2(source / app, desktop)
        tools = root / "resources/bin"
        shutil.copytree(source / "resources/bin", tools)
        lock = tools / "manta-cli.lock.json"
        data = json.loads(lock.read_text(encoding="utf-8"))
        pado = tools / ("pado" + suffix)

        def verify(expected):
            result = subprocess.run([desktop, "--check-cli"], capture_output=True, timeout=25)
            if result.returncode != expected:
                raise RuntimeError((result.returncode, result.stdout, result.stderr))

        verify(0)
        lock.write_text(json.dumps(dict(data, revision="0" * 40)), encoding="utf-8")
        verify(1)
        lock.write_text(json.dumps(data), encoding="utf-8")
        pado.unlink()
        verify(1)
        shutil.copy2(tools / ("manta" + suffix), pado)
        verify(1)
        print("Bundle accepted the verified pair and rejected lock drift, missing and incorrect Pado")


if __name__ == "__main__":
    check(Path(sys.argv[1]))
