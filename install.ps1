# Manta IDE Windows x64 one-line installer
# Usage: irm https://raw.githubusercontent.com/givememonkblanc/manta-ide/main/install.ps1 | iex
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo = "givememonkblanc/manta-ide"
$Tag = if ($env:MANTA_IDE_TAG) { $env:MANTA_IDE_TAG } else { "v0.2.0-preview.10" }
$Asset = "Manta-IDE-Windows-x64.zip"
$BaseUrl = "https://github.com/$Repo/releases/download/$Tag"
$InstallDir = if ($env:MANTA_IDE_INSTALL_DIR) { $env:MANTA_IDE_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "Programs\Manta IDE" }

$VersionFile = Join-Path $InstallDir ".manta-ide-version"
$ExistingVersion = if (Test-Path -LiteralPath $VersionFile) {
    (Get-Content -LiteralPath $VersionFile -Raw).Trim()
} elseif (Test-Path -LiteralPath (Join-Path $InstallDir "Manta IDE.exe")) {
    "previous version"
} else {
    $null
}

if ($ExistingVersion) {
    if ($ExistingVersion -eq $Tag) {
        Write-Host "Manta IDE $Tag is already installed at $InstallDir (reinstalling safely)..." -ForegroundColor Yellow
    } else {
        Write-Host "Existing Manta IDE detected ($ExistingVersion). Updating safely to $Tag..." -ForegroundColor Yellow
    }
}

$Running = Get-Process -Name "Manta IDE", "manta-desktop" -ErrorAction SilentlyContinue
if ($Running) {
    throw "Manta IDE is currently running. Please close Manta IDE and run the installer again so your existing installation is not disturbed."
}

$TmpDir = Join-Path ([IO.Path]::GetTempPath()) ("manta-ide-install-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $TmpDir -Force | Out-Null

try {
    $ZipPath = Join-Path $TmpDir $Asset
    $SumsPath = Join-Path $TmpDir "SHA256SUMS.txt"

    Write-Host "Downloading Manta IDE $Tag ($Asset)..." -ForegroundColor Cyan
    Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/SHA256SUMS.txt" -OutFile $SumsPath
    Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/$Asset" -OutFile $ZipPath

    $Expected = (Get-Content $SumsPath | Where-Object { $_ -match "\s+$Asset$" } | Select-Object -First 1)
    if (-not $Expected) { throw "Checksum entry not found for $Asset" }
    $ExpectedHash = ($Expected.Trim() -split "\s+")[0].ToLowerInvariant()
    $ActualHash = (Get-FileHash -LiteralPath $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($ActualHash -ne $ExpectedHash) {
        throw "SHA256 mismatch for $Asset (expected $ExpectedHash, got $ActualHash)"
    }
    Write-Host "SHA256 verified." -ForegroundColor Green

    $StageDir = Join-Path $TmpDir "stage"
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($ZipPath, $StageDir)
    if (-not (Test-Path -LiteralPath (Join-Path $StageDir "Manta IDE.exe"))) {
        throw "Downloaded archive is missing Manta IDE.exe; existing installation untouched."
    }
    Set-Content -LiteralPath (Join-Path $StageDir ".manta-ide-version") -Value $Tag -NoNewline

    $ParentDir = Split-Path -Parent $InstallDir
    New-Item -ItemType Directory -Path $ParentDir -Force | Out-Null

    # Atomic swap with rollback: move existing install to .bak first so any failure restores it.
    $BackupDir = "$InstallDir.bak-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    $BackedUp = $false
    try {
        if (Test-Path -LiteralPath $InstallDir) {
            Move-Item -LiteralPath $InstallDir -Destination $BackupDir
            $BackedUp = $true
        }
        Move-Item -LiteralPath $StageDir -Destination $InstallDir
    } catch {
        if ($BackedUp -and -not (Test-Path -LiteralPath $InstallDir) -and (Test-Path -LiteralPath $BackupDir)) {
            try { Move-Item -LiteralPath $BackupDir -Destination $InstallDir } catch {}
        }
        throw "Failed to replace $InstallDir (previous installation restored): $_"
    }
    if ($BackedUp -and (Test-Path -LiteralPath $BackupDir)) {
        Remove-Item -LiteralPath $BackupDir -Recurse -Force -ErrorAction SilentlyContinue
    }

    $ExePath = Join-Path $InstallDir "Manta IDE.exe"
    if (-not (Test-Path -LiteralPath $ExePath)) { throw "Manta IDE.exe missing after install" }

    # Create Start Menu and Desktop shortcuts (best-effort)
    try {
        $Wsh = New-Object -ComObject WScript.Shell
        $StartMenu = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Manta IDE.lnk"
        $Desktop = Join-Path ([Environment]::GetFolderPath("Desktop")) "Manta IDE.lnk"
        foreach ($LnkPath in @($StartMenu, $Desktop)) {
            $Sc = $Wsh.CreateShortcut($LnkPath)
            $Sc.TargetPath = $ExePath
            $Sc.WorkingDirectory = $InstallDir
            $Sc.IconLocation = "$ExePath,0"
            $Sc.Save()
        }
    } catch {
        Write-Warning "Installed successfully, but could not create shortcuts: $_"
    }

    Write-Host ""
    Write-Host "Manta IDE $Tag installed to: $InstallDir" -ForegroundColor Green
    Write-Host "Launch from Start Menu, Desktop shortcut, or run: `"$ExePath`""
} finally {
    Remove-Item -LiteralPath $TmpDir -Recurse -Force -ErrorAction SilentlyContinue
}
