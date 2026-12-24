# Manta IDE

[English](README.md) · [보안 안내](SECURITY.md) · [기여 방법](CONTRIBUTING.md)

[Manta 코딩 에이전트](https://github.com/givememonkblanc/manta)와 함께 작업하는 데스크톱 IDE입니다. 작업마다 Git 워크트리를 분리하고 대화창 옆에서 코드 변경 내용을 검토할 수 있습니다.

![워크트리별 작업 목록, 새 색상 테마를 추가하는 대화, Git 변경 내역](docs/workspace.png)

화면은 예제 저장소와 대본에 따라 응답하는 로컬 에이전트로 촬영했습니다. 파일 수정, 테스트, Git 변경 비교는 실제로 실행했습니다.

## 설치

**Windows x64 미리보기**는 ZIP 전체를 푼 뒤 간편 실행판은 `Start-Manta-IDE.cmd`, 오프라인 전체판은 `Manta IDE.exe`를 실행하세요. 간편 실행판은 처음 한 번 Electron을 내려받아 SHA-256을 확인합니다. 두 버전 모두 Node.js와 Bun을 따로 설치할 필요가 없습니다. [Windows 실행 안내](docs/windows.md)

### 소스에서 실행

Node.js 22.13 이상, Bun 1.5.0, Git을 준비하세요. Linux와 macOS에서는 터미널에 Python 3가 필요합니다. Linux는 그래픽 환경과 Electron 실행 라이브러리가 필요하며 일부 구형 CPU에서는 `unzip`도 사용합니다. Windows 10 22H2와 Windows 11 x64에서는 ConPTY로 PowerShell을 실행합니다.

저장소 루트에서 아래 명령을 실행하세요. 최초 설정 시 Electron 실행 파일을 내려받습니다.

```sh
bun install --frozen-lockfile
bun run setup:electron
bun run start
```

Windows에서는 대신 PowerShell에서 아래 명령을 실행해도 됩니다. 설치 스크립트가 사용자 PATH에 `manta-ide`와 `manta-ctl`을 추가하고 바로가기를 만듭니다. 설치 후에도 소스 폴더를 유지하세요.

```powershell
powershell -File .\scripts\install-win.ps1
```

## 첫 작업

1. 왼쪽 **Add**에서 신뢰할 수 있는 저장소나 폴더를 엽니다. 모델을 연결하기 전에도 파일과 터미널을 사용할 수 있습니다.
2. 브랜치별로 작업하려면 저장소 옆의 **New Git Worktree**를 누릅니다. 자동으로 채워진 초기화 명령은 실행 전에 읽어보세요.
3. 기본 채팅을 사용하려면 [Manta CLI](https://github.com/givememonkblanc/manta)에 모델을 연결합니다. 소스에서 실행할 경우 CLI를 별도로 설치하세요. 터미널에서 `manta --help`가 동작하는지 확인하세요.
4. **Chat**에서 작업을 요청하고 **Changes**에서 수정 파일을 선택합니다. 변경된 줄을 클릭하면 에이전트에게 검토 의견을 보낼 수 있습니다. 스테이징한 파일이 없으면 **Commit**이 모든 변경을 스테이징하므로 먼저 목록을 확인하세요.

**BUILD**에서는 도구 요청이 자동 승인될 수 있습니다. **PLAN**도 운영체제 수준에서 실행을 격리하지 않습니다. **Mobile**을 켜면 모든 IPv4 인터페이스에서 연결을 받습니다. 접속 URL에 인증 토큰이 있으니 외부에 공유하지 마세요.

## 주요 기능

- **Ctrl+P**로 파일을 열고 **Ctrl+Shift+F**로 전체 텍스트를 검색합니다. **Ctrl+K**는 명령 팔레트입니다.
- **Terminal**에서 여러 탭과 분할 화면을 사용합니다. AGY와 Codex는 해당 CLI와 계정이 필요합니다.
- **Preview**는 실행 중인 웹 앱을 표시합니다. **Devices**는 Manta Hub에 연결합니다.
- **Embedded**에서 PlatformIO 프로젝트를 빌드하고 보드에 업로드합니다. 빈 폴더에서 ESP32 또는 STM32 예제를 만들 수도 있습니다. 업로드 전에 포트를 확인하고 시리얼 모니터를 닫으세요.
- [Remora](https://github.com/givememonkblanc/remora)로 모델을 연결하면 IDE가 CLI에 제품 식별자 `ide`를 전달합니다. 로컬 Reef 발신함이 있으면 AGY 직접 연결의 실행 시간과 사용량을 기록할 수 있습니다.

IDE 실행 중 저장소 루트에서 `bun run ctl worktrees`와 `bun run ctl terminals`로 현재 상태를 조회합니다. 개발 모드는 `bun run dev`, 타입 검사·테스트·빌드는 `bun run check`로 실행합니다.

[Apache-2.0 라이선스](LICENSE) · [고지](NOTICE)
