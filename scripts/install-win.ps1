# Windows source installer for Manta IDE (uses built-in PowerShell + WScript.Shell)
# Usage: powershell -ExecutionPolicy Bypass -File .\scripts\install-win.ps1
$ErrorActionPreference = "Stop"

$BunBin = Join-Path $env:USERPROFILE ".bun\bin"
if ((Test-Path $BunBin) -and ($env:Path.Split(";") -notcontains $BunBin)) {
    $env:Path = "$BunBin;$env:Path"
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BinDir = Join-Path $env:USERPROFILE ".local\bin"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

Write-Host "[1/4] Installing dependencies & building Manta IDE..." -ForegroundColor Cyan
Push-Location $RepoRoot
try {
    bun install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) { throw "bun install failed (exit $LASTEXITCODE)" }
    bun run setup:electron
    if ($LASTEXITCODE -ne 0) { throw "Electron installation failed (exit $LASTEXITCODE)" }
    bun run build
    if ($LASTEXITCODE -ne 0) { throw "bun run build failed (exit $LASTEXITCODE)" }
} finally {
    Pop-Location
}

$ElectronExe = Join-Path $RepoRoot "node_modules\electron\dist\electron.exe"
if (-not (Test-Path $ElectronExe)) {
    $ElectronExe = Join-Path $RepoRoot "node_modules\.bin\electron.cmd"
}

Write-Host "[2/4] Installing manta-ide.cmd and manta-ctl.cmd to $BinDir..." -ForegroundColor Cyan
$IdeLauncher = Join-Path $BinDir "manta-ide.cmd"
$CtlLauncher = Join-Path $BinDir "manta-ctl.cmd"

@"
@echo off
setlocal
cd /d "$RepoRoot"
start "" "$ElectronExe" . %*
"@ | Set-Content -Encoding ASCII $IdeLauncher

@"
@echo off
setlocal
bun run "$RepoRoot\scripts\ctl.ts" %*
"@ | Set-Content -Encoding ASCII $CtlLauncher

Write-Host "[3/4] Adding $BinDir to User PATH (if needed)..." -ForegroundColor Cyan
$CurrentPath = [Environment]::GetEnvironmentVariable("Path", "User")
if (-not $CurrentPath) { $CurrentPath = "" }
if ($CurrentPath.Split(";") -notcontains $BinDir) {
    $NewPath = if ($CurrentPath) { "$CurrentPath;$BinDir" } else { $BinDir }
    [Environment]::SetEnvironmentVariable("Path", $NewPath, "User")
    Write-Host "  Added $BinDir to User PATH (restart terminal to take effect)."
}

Write-Host "[4/4] Creating Desktop & Start Menu shortcuts with Manta icon..." -ForegroundColor Cyan
$IconPath = Join-Path $RepoRoot "assets\manta-icon.ico"
$Wsh = New-Object -ComObject WScript.Shell

$Shortcuts = @(
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Manta IDE.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Programs")) "Manta IDE.lnk")
)

foreach ($LnkPath in $Shortcuts) {
    $Shortcut = $Wsh.CreateShortcut($LnkPath)
    $Shortcut.TargetPath = $ElectronExe
    $Shortcut.Arguments = "`"$RepoRoot`""
    $Shortcut.WorkingDirectory = $RepoRoot
    $Shortcut.IconLocation = $IconPath
    $Shortcut.Description = "Manta IDE - Multi-Worktree, Web Chat, Mobile Remote & Multi-Device Control Room"
    $Shortcut.Save()
}

Write-Host "Done! Launch 'Manta IDE' from your Desktop / Start Menu, or run 'manta-ide' from PowerShell." -ForegroundColor Green
