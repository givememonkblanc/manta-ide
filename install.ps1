# Manta IDE Windows x64 one-line installer
# Usage: irm https://raw.githubusercontent.com/givememonkblanc/manta-ide/main/install.ps1 | iex
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo = "givememonkblanc/manta-ide"
$Tag = if ($env:MANTA_IDE_TAG) { $env:MANTA_IDE_TAG } else { "v0.1.0-preview.2" }
$Asset = "Manta-IDE-Windows-x64.zip"
$BaseUrl = "https://github.com/$Repo/releases/download/$Tag"
$InstallDir = if ($env:MANTA_IDE_INSTALL_DIR) { $env:MANTA_IDE_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "Programs\Manta IDE" }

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

    if (Test-Path -LiteralPath $InstallDir) {
        Remove-Item -LiteralPath $InstallDir -Recurse -Force
    }
    New-Item -ItemType Directory -Path (Split-Path -Parent $InstallDir) -Force | Out-Null
    Move-Item -LiteralPath $StageDir -Destination $InstallDir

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
