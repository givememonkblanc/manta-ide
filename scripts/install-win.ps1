# Windows source installer for Manta IDE (uses built-in PowerShell + WScript.Shell)
# Usage: powershell -File .\scripts\install-win.ps1
param([switch]$BuildOnly)
$ErrorActionPreference = "Stop"

$BunBin = Join-Path $env:USERPROFILE ".bun\bin"
if ((Test-Path $BunBin) -and ($env:Path.Split(";") -notcontains $BunBin)) {
    $env:Path = "$BunBin;$env:Path"
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BinDir = Join-Path $env:USERPROFILE ".local\bin"

Write-Host "[1/4] Installing dependencies & building Manta IDE..." -ForegroundColor Cyan
Push-Location $RepoRoot
try {
    bun install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) { throw "bun install failed (exit $LASTEXITCODE)" }
    bun run legacy:electron:setup
    if ($LASTEXITCODE -ne 0) { throw "Electron installation failed (exit $LASTEXITCODE)" }
    bun run legacy:electron:build
    if ($LASTEXITCODE -ne 0) { throw "bun run legacy:electron:build failed (exit $LASTEXITCODE)" }
} finally {
    Pop-Location
}

$ElectronExe = Join-Path $RepoRoot "node_modules\electron\dist\electron.exe"
if (-not (Test-Path $ElectronExe)) {
    throw "Electron executable missing after installation."
}

if ($BuildOnly) { return }
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
Write-Host "[2/4] Installing manta-ide.cmd and manta-ctl.cmd to $BinDir..." -ForegroundColor Cyan
$IdeLauncher = Join-Path $BinDir "manta-ide.cmd"
$CtlLauncher = Join-Path $BinDir "manta-ctl.cmd"

# cmd.exe decodes following lines as UTF-8 after chcp. Escape literal percent signs.
$CmdRoot = $RepoRoot.Replace('%', '%%')
$Encoding = [System.Text.UTF8Encoding]::new($false)
$Header = "@echo off`r`nsetlocal DisableDelayedExpansion`r`nchcp 65001 >nul`r`n"
$Ide = 'cd /d "' + $CmdRoot + '" || exit /b 1' + "`r`n" + 'start "" "node_modules\electron\dist\electron.exe" . %*'
$Ctl = 'bun run "' + $CmdRoot + '\scripts\ctl.ts" %*'
[System.IO.File]::WriteAllText($IdeLauncher, $Header + $Ide + "`r`n", $Encoding)
[System.IO.File]::WriteAllText($CtlLauncher, $Header + $Ctl + "`r`n", $Encoding)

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
