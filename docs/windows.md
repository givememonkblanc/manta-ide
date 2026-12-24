# Manta IDE · Windows x64

## 빠른 시작

1. **PowerShell 1줄 설치 (권장 · 브라우저 경고 없음)**:
   ```powershell
   irm https://raw.githubusercontent.com/givememonkblanc/manta-ide/main/install.ps1 | iex
   ```
   SHA-256을 자동 검증한 뒤 `%LOCALAPPDATA%\Programs\Manta IDE`에 설치하고 시작 메뉴·바탕화면 바로가기를 만듭니다. (Scoop 사용자라면 `scoop bucket add manta https://github.com/givememonkblanc/manta-ide; scoop install manta/manta-ide`도 가능합니다.)
2. **설치파일(`.exe`)**: `Manta-IDE-Setup-x64.exe`를 내려받아 실행합니다. 관리자 권한 없이 `%LOCALAPPDATA%\Programs\Manta IDE`에 설치되며 시작 메뉴·바탕화면 바로가기와 제어판 제거를 지원합니다. (Edge에서 경고가 뜨면 다운로드 항목의 `⋯ → 유지 → 자세히 표시 → 그래도 계속`을 선택하세요.)
3. **포터블 ZIP**: `Manta-IDE-Windows-x64.zip`은 짧은 쓰기 가능 경로(예: `C:\Apps\Manta`)에 압축을 풀고 `Manta IDE.exe`를 바로 실행합니다. **간편 실행판**(`Quick.zip`)은 `Start-Manta-IDE.cmd`를 처음 실행할 때 공식 Electron 런타임을 내려받아 SHA-256 검증 후 설치합니다.
4. **Add**로 폴더를 열고 **Terminal** 탭의 **Terminal**을 눌러 PowerShell을 엽니다. Git 기능을 쓰려면 Git for Windows가 필요합니다. 배포본에 Manta CLI(`manta.exe`)가 기본 포함되어 있으며, AI 채팅은 **Terminal → manta (native)**에서 `/login` 또는 API 키를 설정하면 바로 사용할 수 있습니다.

미리보기는 코드 서명이 없어 SmartScreen 경고가 뜰 수 있습니다. 실행 전 `SHA256SUMS.txt`로 체크섬을 확인하세요. IDE를 사용하면 사용자 프로필에 설정과 작업 기록이 저장됩니다.

## Getting started

Run **`Manta-IDE-Setup-x64.exe`** for a per-user install (no admin rights required) with Start Menu and optional Desktop shortcuts. For a portable copy, extract `Manta-IDE-Windows-x64.zip` into a short writable directory and launch `Manta IDE.exe`, or extract the Quick ZIP and run `Start-Manta-IDE.cmd` (which downloads and SHA-256 verifies Electron on first use).

The preview is unsigned, so Windows SmartScreen may prompt before first launch. Verify `SHA256SUMS.txt` before running. Install Git for Windows for version control. The Manta CLI (`manta.exe`) is bundled — run **Terminal -> manta (native)** to sign in or set an API key for native AI chat.
