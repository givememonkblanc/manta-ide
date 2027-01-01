# Windows x64, per user. Use the same verified Setup as interactive installs.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Asset = "Manta-IDE-Setup-x64.exe"
$Releases = "https://github.com/givememonkblanc/manta-ide/releases"
$Tag = $env:MANTA_IDE_TAG
if ($Tag -and $Tag -notmatch '^v\d+\.\d+\.\d+(-[\w.-]+)?$') { throw "Invalid MANTA_IDE_TAG" }
$Base = if ($Tag) { "$Releases/download/$Tag" } else { "$Releases/latest/download" }
$InstallDir = if ($env:MANTA_IDE_INSTALL_DIR) { [IO.Path]::GetFullPath($env:MANTA_IDE_INSTALL_DIR) } else { Join-Path $env:LOCALAPPDATA "Programs\Manta IDE" }
if (Get-Process -Name "Manta IDE","manta-desktop" -ErrorAction SilentlyContinue) {
    throw "Close Manta IDE before upgrading."
}

$TmpDir = Join-Path ([IO.Path]::GetTempPath()) ("manta-ide-install-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $TmpDir | Out-Null
$Setup = Join-Path $TmpDir $Asset
$Sums = Join-Path $TmpDir "SHA256SUMS.txt"
try {
    if ($env:MANTA_IDE_SETUP) {
        Copy-Item -LiteralPath $env:MANTA_IDE_SETUP -Destination $Setup
        $Expected = $env:MANTA_IDE_SHA256
    } else {
        Invoke-WebRequest -UseBasicParsing -Uri "$Base/SHA256SUMS.txt" -OutFile $Sums
        if (-not (Select-String -LiteralPath $Sums -Pattern '^[a-fA-F0-9]{64}\s+manta-cli\.lock\.json$' -Quiet)) {
            throw "This release predates paired installation. Select a paired Manta IDE release."
        }
        $Entry = Select-String -LiteralPath $Sums -Pattern '^([a-fA-F0-9]{64})\s+Manta-IDE-Setup-x64\.exe$'
        if (@($Entry).Count -ne 1) { throw "Missing or ambiguous Setup checksum" }
        $Expected = $Entry.Matches[0].Groups[1].Value
        Invoke-WebRequest -UseBasicParsing -Uri "$Base/$Asset" -OutFile $Setup
    }
    if (!$Expected -or (Get-FileHash -LiteralPath $Setup -Algorithm SHA256).Hash -ne $Expected) {
        throw "SHA256 mismatch or missing checksum for $Asset"
    }
    $Arguments = @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/NORESTARTAPPLICATIONS',('/DIR="{0}"' -f $InstallDir))
    $Process = Start-Process -FilePath $Setup -ArgumentList $Arguments -PassThru -Wait -WindowStyle Hidden
    if ($Process.ExitCode) { throw "Manta Setup failed ($($Process.ExitCode))" }
    $Exe = Join-Path $InstallDir "Manta IDE.exe"
    $Status = & $Exe --check-cli | Out-String
    if ($LASTEXITCODE) { throw "Installed CLI failed verification. Reinstall Manta IDE." }
    $Bin = Join-Path $InstallDir "resources\bin"
    $env:Path = (@($Bin) + @($env:Path -split ';' | Where-Object { $_ -and $_ -ne $Bin })) -join ';'
    Write-Host $Status.Trim() -ForegroundColor Green
    Write-Host "Installed to $InstallDir. Run manta or pado in a new terminal."
} finally {
    Remove-Item -LiteralPath $Setup,$Sums -Force -ErrorAction SilentlyContinue
    [IO.Directory]::Delete($TmpDir)
}
