@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
set "MANTA_FOLDER=Manta-IDE-@APP_ID@"
if exist "%MANTA_FOLDER%\Manta IDE.exe" goto ready
echo Preparing Manta IDE for Windows x64...
rem Use the inbox Windows PowerShell modules even when launched from PowerShell 7.
setlocal
set "PSModulePath=%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$ProgressPreference = 'SilentlyContinue';" ^
  "function Verify($file, $expected) { if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) { throw ('SHA256 mismatch for ' + $file) } };" ^
  "Verify 'app.zip' '@APP_SHA@';" ^
  "$tmp = New-Item -ItemType Directory -Path ([guid]::NewGuid().ToString('N'));" ^
  "try {" ^
  "  $zip = Join-Path $PWD '@ARCHIVE@';" ^
  "  if (!(Test-Path -LiteralPath $zip)) {" ^
  "    Write-Host 'Downloading Electron @VERSION@ from GitHub...';" ^
  "    $zip = Join-Path $tmp.FullName 'runtime.zip';" ^
  "    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12;" ^
  "    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/electron/electron/releases/download/v@VERSION@/@ARCHIVE@' -OutFile $zip;" ^
  "  };" ^
  "  Verify $zip '@RUNTIME_SHA@';" ^
  "  Add-Type -AssemblyName System.IO.Compression.FileSystem;" ^
  "  $dest = Join-Path $tmp.FullName 'desktop';" ^
  "  [IO.Compression.ZipFile]::ExtractToDirectory($zip, $dest);" ^
  "  [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $PWD 'app.zip'), $dest);" ^
  "  Remove-Item -LiteralPath (Join-Path $dest 'resources\default_app.asar') -ErrorAction SilentlyContinue;" ^
  "  Rename-Item -LiteralPath (Join-Path $dest 'electron.exe') -NewName 'Manta IDE.exe';" ^
  "  $target = Join-Path $PWD $env:MANTA_FOLDER;" ^
  "  for ($attempt = 0; ; $attempt++) {" ^
  "    try { [IO.Directory]::Move($dest, $target); break }" ^
  "    catch [IO.IOException], [UnauthorizedAccessException] {" ^
  "      if ($attempt -ge 10 -or (Test-Path -LiteralPath $target)) { throw };" ^
  "      Start-Sleep -Milliseconds 500;" ^
  "    }" ^
  "  }" ^
  "} finally { Remove-Item -LiteralPath $tmp.FullName -Force -Recurse }"
if errorlevel 1 (
  echo Setup failed. Check the network and archive hashes, then retry.
  if /i not "%~1"=="/prepare" pause
  exit /b 1
)
endlocal
:ready
if /i "%~1"=="/prepare" exit /b 0
start "" /d "%CD%\%MANTA_FOLDER%" "%CD%\%MANTA_FOLDER%\Manta IDE.exe"
