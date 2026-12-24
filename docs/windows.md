# Manta IDE · Windows x64

## 빠른 시작

1. Windows 10 22H2 또는 Windows 11 x64에서 압축을 쓰기 가능한 짧은 경로에 모두 풉니다. 예를 들어 C:\Apps\Manta를 사용할 수 있습니다.
2. 간편 실행판에서는 Start-Manta-IDE.cmd를 실행합니다. 내부 app.zip은 그대로 두세요. 처음 한 번 GitHub에서 공식 Electron 런타임을 내려받아 두 ZIP의 SHA-256을 검사한 뒤 같은 폴더에 설치합니다. 이미 런타임을 포함한 전체판은 Manta IDE.exe로 바로 실행합니다.
3. **Add**로 폴더를 열고 **Terminal** 탭의 **Terminal**을 눌러 PowerShell을 엽니다. Git 기능을 쓰려면 Git for Windows가 필요합니다. 제공한 미리보기에는 Manta CLI가 포함되어 있습니다. AI 채팅은 별도로 모델을 설정해야 합니다.

미리보기는 코드 서명이 없습니다. 신뢰할 수 있는 배포처와 체크섬을 확인하세요. 설치 시 관리자 권한이나 PATH 변경은 필요 없습니다. IDE를 사용하면 사용자 프로필에 설정과 작업 기록이 저장됩니다.

## Getting started

Extract the entire ZIP into a writable directory. Run Start-Manta-IDE.cmd and leave app.zip intact. The launcher verifies both archives and downloads Electron from its official GitHub release on first use. For offline setup, put the exact Electron Windows x64 ZIP named in the launcher beside app.zip. The full portable distribution opens directly with Manta IDE.exe.

The preview is unsigned. Verify the source and checksum before running it. Setup needs no administrator access or PATH changes. The IDE saves preferences and workspace history in your user profile. Install Git for Windows for version control. Configure a model separately for chat.
