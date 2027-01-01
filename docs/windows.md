# Manta IDE · Windows x64

## 빠른 시작

통합 설치 파일은 사용자 PATH에 `resources\bin`을 등록합니다. 새 PowerShell에서 `manta --version`, `pado --version`을 실행하세요. 기존 WSL 실행 파일은 유지됩니다.

1. **최신 정식 버전 설치**
   ```powershell
   irm https://raw.githubusercontent.com/givememonkblanc/manta-ide/main/install.ps1 | iex
   ```
   SHA-256 검증 후 설치 프로그램을 실행합니다. 공개 전 로컬 설치는 `MANTA_IDE_SETUP`에 설치 파일 경로를, `MANTA_IDE_SHA256`에 검증된 해시를 지정하세요.
2. **설치파일(`.exe`)**: `Manta-IDE-Setup-x64.exe`를 내려받아 실행합니다. 관리자 권한 없이 `%LOCALAPPDATA%\Programs\Manta IDE`에 설치되며 시작 메뉴·바탕화면 바로가기와 제어판 제거를 지원합니다. (Edge에서 경고가 뜨면 다운로드 항목의 `⋯ → 유지 → 자세히 표시 → 그래도 계속`을 선택하세요.)
3. **포터블 ZIP**: `Manta-IDE-Windows-x64.zip`은 짧은 쓰기 가능 경로(예: `C:\Apps\Manta`)에 압축을 풀고 `Manta IDE.exe`를 바로 실행합니다. **간편 실행판**(`Quick.zip`)은 `Start-Manta-IDE.cmd`를 처음 실행할 때 공식 Electron 런타임을 내려받아 SHA-256 검증 후 설치합니다.
4. **Add**로 폴더를 열고 **Terminal** 탭의 **Terminal**을 눌러 PowerShell을 엽니다. Git 기능을 쓰려면 Git for Windows가 필요합니다. 배포본에 Manta CLI(`manta.exe`)가 기본 포함되어 있으며, AI 채팅은 **Terminal → manta (native)**에서 `/login` 또는 API 키를 설정하면 바로 사용할 수 있습니다.

미리보기는 코드 서명이 없어 SmartScreen 경고가 뜰 수 있습니다. 실행 전 `SHA256SUMS.txt`로 체크섬을 확인하세요. IDE를 사용하면 사용자 프로필에 설정과 작업 기록이 저장됩니다.

## Getting started

Run **`Manta-IDE-Setup-x64.exe`** for a per-user install (no admin rights required) with Start Menu and optional Desktop shortcuts. For a portable copy, extract `Manta-IDE-Windows-x64.zip` into a short writable directory and launch `Manta IDE.exe`, or extract the Quick ZIP and run `Start-Manta-IDE.cmd` (which downloads and SHA-256 verifies Electron on first use).

The preview is unsigned, so Windows SmartScreen may prompt before first launch. Verify `SHA256SUMS.txt` before running. Install Git for Windows for version control. The Manta CLI (`manta.exe`) is bundled — run **Terminal -> manta (native)** to sign in or set an API key for native AI chat.
