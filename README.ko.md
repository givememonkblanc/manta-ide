<p align="center">
  <img src="docs/brand/social.png" alt="Manta IDE — Parallel Git worktrees for coding agents" width="100%">
</p>

<p align="center">
  <a href="https://github.com/givememonkblanc/manta-ide/actions/workflows/ci.yml"><img src="https://github.com/givememonkblanc/manta-ide/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/givememonkblanc/manta-ide/releases"><img src="https://img.shields.io/github/v/release/givememonkblanc/manta-ide?include_prereleases&label=release" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-blue.svg" alt="License: Apache-2.0"></a>
  <img src="https://img.shields.io/badge/Rust-native%20shell-orange.svg" alt="Rust · native shell">
  <a href="https://github.com/givememonkblanc/manta-ide/stargazers"><img src="https://img.shields.io/github/stars/givememonkblanc/manta-ide?style=social" alt="GitHub stars"></a>
</p>

<h3 align="center">에이전트마다 워크트리를 나누고 대화 옆에서 변경 사항을 검토하세요.</h3>

<p align="center">
  터미널을 켜 둔 채 작업을 전환하고, 변경된 줄을 클릭해 에이전트에게 의견을 보내세요. <strong>Manta CLI</strong>가 포함되며 Windows에서는 <strong>PowerShell</strong>을 ConPTY로 실행합니다.
</p>

<p align="center">
  <a href="https://github.com/givememonkblanc/manta-ide/releases">다운로드</a> ·
  <a href="#api-키-없이-체험하기">체험하기</a> ·
  <a href="#소스에서-실행">소스 빌드</a> ·
  <a href="README.md">English</a>
</p>

---

<p align="center">
  <img src="docs/demo.gif" alt="Manta IDE — Git worktree, terminal and diff review" width="100%">
  <br>
  <sub><code>dusk</code>에 패치를 적용하고 <code>palette.css</code>를 검토한 뒤 변경 사항이 없는 <code>main</code>으로 돌아가는 실제 녹화입니다.</sub>
</p>

---

## 앱 사용 방식과 공유

**내 작업 → 명세부터 출시까지 → 추천 환경 → 배포 설정**에서 용도를 선택하세요.

- **나만 사용**에서 이 PC 또는 기존 SSH 서버에 배포합니다. 다른 기기로 공유하려면 이 PC에서 실행한 HTTP 앱의 포트를 확인하세요.
- **다른 기기**는 [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)를 씁니다. 두 장치에 Tailscale을 설치하고 로그인한 다음 HTTPS와 Serve를 허용하세요. 기존 Serve/Funnel 설정이 있으면 덮어쓰지 않습니다. **라이브 → PC·서버 연결 → Tailscale 기기 찾기**에서 온라인 기기를 선택하면 SSH 주소가 채워집니다. 원격 작업은 별도로 SSH 키, 검증된 호스트 키, Docker가 필요합니다.
- **링크 공유**에서 임시 Cloudflare 링크를 생성합니다. 이메일을 지정하면 해당 주소로 일회용 인증을 요구합니다. 비워 두면 누구든 링크로 앱 전체에 접근할 수 있습니다. Windows x64 설치본에 cloudflared가 포함됩니다. 다른 환경에서는 2026.9.2 이상을 설치하세요. [Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)은 SSE를 지원하지 않습니다.
- **정식 배포**에서는 Node.js와 Wrangler 4(`npm install -g wrangler@4`)가 필요합니다. 전체 검사 후 정적 사이트의 빌드 폴더로 배포 예행연습을 할 수 있습니다. 계정을 연결하고 전송할 파일을 검토한 후 공개 발행을 승인하세요. 같은 이름의 Worker를 교체할 수 있고 요금이 발생할 수 있습니다. 도메인과 삭제는 Cloudflare에서 관리합니다.

한 번에 임시 공유 하나를 열 수 있습니다. **공유 종료**를 누르거나 만타를 닫으면 종료되며 최대 1시간 동안 유지됩니다. 포트를 다른 앱에 재사용하기 전에 공유를 종료하세요. 관리 화면, 인증 정보와 개발용 비밀이 포함된 앱은 공유하지 마세요. 만타를 닫아도 정식 배포된 사이트는 유지됩니다.

## AWS 자동 생성 (미리 보기)

**내 작업 → 명세부터 출시까지 → 추천 환경 → 배포 설정 → 고급 설정 → AWS 자동 생성**에서 시작합니다.

1. [AWS CLI v2](https://aws.amazon.com/cli/) 최신 버전을 설치하고 브라우저로 로그인하거나 기존 프로필을 연결하세요. 인증 정보는 AWS CLI가 관리합니다. 계정 번호와 미국 버지니아 북부 리전(us-east-1)을 확인하세요.
2. 도메인을 비우면 CloudFront HTTPS 주소를 발급합니다. 직접 보유한 도메인은 이 계정에 위임된 공개 Route 53 영역에서 사용하지 않는 주소를 입력하세요. 도메인 구매는 별도입니다.
3. Docker 앱은 PostgreSQL을 선택할 수 있습니다. 새 RDS를 만들고 앱에 DATABASE_URL을 제공합니다. 기존 DB의 데이터는 가져오지 않습니다. 도메인과 DB 사용 여부는 첫 배포에서 결정하세요.
4. 전체 검사를 통과하면 **생성 내역 확인**에서 파일 목록과 과금 항목을 검토하세요. 승인하면 서버와 사설망, IAM 권한, 저장소, HTTPS 설정을 생성합니다. 만타를 닫아도 CloudFormation이 계속 진행합니다. 다시 열어 **AWS 상태 조회**를 누르면 진행 상태가 표시됩니다.
5. 서버를 재부팅하면 Docker와 systemd가 앱과 상태 확인을 재개합니다. DB는 7일간 자동 백업하며 **지금 백업**으로 수동 스냅샷을 만들 수 있습니다. 복구 전 쓰기를 중단하세요. 선택한 백업 이후 변경은 새 DB에 반영되지 않습니다. 기존 DB는 보존되며 비용이 계속 발생합니다.

EC2, NAT 게이트웨이, 공인 IP, 저장소 및 DB 등은 앱을 닫아도 과금됩니다. [권한과 리소스 정리 방법](https://github.com/givememonkblanc/manta/blob/main/docs/managed-aws.md)을 확인하세요.

## 추천 환경과 자동 복구

**내 작업 → 명세부터 출시까지 → 추천 환경**에서 만타가 감지한 빌드 폴더, Dockerfile, 프레임워크와 데이터베이스 사용 여부를 확인합니다.
기존 프로젝트의 배포 명령도 계속 사용할 수 있습니다.

1. **이 PC에서 체험**을 선택하거나 **클라우드 서버 연결**에서 기존 SSH 별칭 또는 사용자@서버 주소를 지정합니다. Windows 설치본에는 로컬 체험용 Python이 포함됩니다.
2. 서비스 이름과 서버 내부 포트를 정한 뒤 **연결 검사**를 누릅니다. 검사에 성공한 설정은 작업본별로 저장됩니다. 원격 대상에는 호스트 키를 확인한 SSH 연결, Python 3.10 이상과 로그아웃 후에도 프로세스가 유지되는 Linux 계정이 필요합니다. 컨테이너는 Docker 실행 권한이 필요합니다.
3. 전체 검사 통과 후 **전송 파일 확인**에서 민감한 파일이 없는지 확인합니다. 정적 사이트는 빌드 폴더를, Docker는 현재 Git 추적 파일을 서버로 전송합니다. 최대 5,000개 파일, 32 MiB까지 지원합니다. 파일이나 목적지가 달라지면 다시 승인해야 합니다.
4. **승인 후 배포**하면 서버에서 약 2초마다 HTTP 응답을 확인합니다. 연속 3회 실패하면 재시작하며, 5분 동안 재시작은 최대 2회로 제한합니다. 정상화되지 않으면 이전 정상 버전이 있을 때 자동으로 복구합니다. **운영 상태 조회**에서 최근 20개 이벤트를 확인할 수 있습니다.

서버 주소와 키는 사용자가 관리합니다. 클라우드 계정이나 유료 자원을 생성하지 않습니다. 기본 접속 범위는 서버의 127.0.0.1이며 외부 공개와 HTTPS는 별도 설정이 필요합니다.
만타 종료 후에도 감시하지만 대상 컴퓨터를 끄거나 감시 프로세스가 종료된 경우 재배포가 필요합니다. 데이터베이스는 별도로 백업하고 복구하세요.
**서비스 중지** 후 파일까지 제거하려면 `manta cloud remove --host HOST --name NAME`을 사용합니다.

## 명세부터 출시까지

**내 작업**에서 새 요청을 적고 **출시 명세로 이어가기**를 누르거나 기존 프로젝트의 **명세부터 출시까지**를 여세요.
완료 기준을 적고 작업본을 선택합니다. AI로 구현하거나 자동 수정하려면 별도 Git 작업본을 만드세요.
생성된 명령을 확인한 뒤 전체 검사를 시작합니다. 기능 QA, 부하·경계 테스트, 보안 검사, 레드팀 반례 검토, 빌드를 순서대로 실행합니다.
검사 명령을 지정하지 않으면 해당 단계는 통과할 수 없습니다. 레드팀 단계는 별도 AI 검토로 대체할 수 있습니다.
자동 수정은 선택한 명령이나 AI로 한 번만 시도하고 모든 검사를 다시 실행합니다.

**배포 승인** 시 소스가 달라졌으면 중단합니다. 배포와 운영 확인은 프로젝트가 제공한 명령으로 실행하며 수동 복구 후에도 상태를 재확인합니다.
앱에서 패널을 열어 둔 동안 1분 간격으로 상태 확인을 선택할 수 있습니다. **기록**에는 단계별 결과와 실행 시간만 저장합니다.
사용할 명령은 프로젝트 루트의 `.manta-delivery.json`에 작성하고 인증 정보는 별도로 관리하세요.
[로컬 실습](examples/delivery)에서 외부 서비스 없이 전체 과정을 시험해 볼 수 있습니다.

## API 키 없이 체험하기

아래 명령은 Manta CLI와 Pado가 포함된 최신 정식 설치 파일의 SHA-256을 검증합니다. 첫 통합 버전 공개 전에는 소스에서 빌드하거나 검증된 설치 파일을 사용하세요. 특정 통합 버전을 선택하려면 `MANTA_IDE_TAG`를 설정하세요.

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/givememonkblanc/manta-ide/main/install.ps1 | iex
```

**Linux (x64):**
```sh
curl -fsSL https://raw.githubusercontent.com/givememonkblanc/manta-ide/main/install.sh | sh
```

설치 후 새 터미널에서 `manta --version`과 `pado --version`으로 확인하세요. [릴리스 목록](https://github.com/givememonkblanc/manta-ide/releases)에서 직접 설치하거나 [Windows 설치 안내](docs/windows.md)를 참고하세요.

Git이 설치된 PC에서 아래 명령으로 체험용 저장소를 만드세요. 모델이나 Node.js, Bun을 설치할 필요가 없습니다.

```sh
git clone --depth 1 https://github.com/givememonkblanc/manta-ide.git manta-demo
```

1. **Add**에서 `manta-demo` 폴더를 엽니다. 저장소 옆 **+**를 누르고 브랜치 이름에 `dusk`를 입력하세요. 초기화 명령은 비워 두고 **Create Worktree**를 누릅니다.
2. **dusk**를 선택합니다. **Terminal** 탭에서 **Terminal**을 누르고 `git apply examples/prism/dusk.patch`를 실행합니다.
3. **Changes**에서 `palette.css`를 열면 색상 세 개가 바뀌어 있습니다. **main**으로 돌아가 변경이 없는지 확인하세요.

[첫 사용 경험 공유](https://github.com/givememonkblanc/manta-ide/issues/new?template=first-run.yml) · [오류 제보](https://github.com/givememonkblanc/manta-ide/issues/new?template=bug.yml) · [토론(Discussions)](https://github.com/givememonkblanc/manta-ide/discussions) · [보안 안내](SECURITY.md) · [기여 방법](CONTRIBUTING.md)

## 왜 Manta IDE인가요?

기존 병렬 코딩 에이전트 도구는 대부분 macOS/Linux(`tmux`) 중심이라 Windows에서 WSL2를 강제합니다. Manta IDE는 **WSL2 없이 네이티브 PowerShell(ConPTY)**로 워크트리 병렬 작업과 인라인 diff 리뷰를 한 화면에서 처리합니다.

| 항목 | Manta IDE | 기존 `tmux` 기반 워크트리 도구 | 일반 단일 폴더 IDE |
| --- | --- | --- | --- |
| **작업별 독립 Git 워크트리** | 클릭 한 번으로 생성 (`main` 보호) | CLI 명령 기반 | 수동 브랜치 전환 |
| **Windows 네이티브 PowerShell** | ConPTY 기본 지원 (WSL2 불필요) | WSL2 / `tmux` 필요 | 지원 |
| **Diff 줄 클릭 → 에이전트 피드백** | 대화·터미널 옆에서 즉시 전송 | 별도 `git diff` 확인 | 리뷰 전송 없음 |
| **에이전트 선택** | 내장 Rust `manta` + Codex + AGY + 셸 | CLI 에이전트 | 특정 벤더 종속 |
| **1줄 설치 + API 키 없는 체험** | `irm \| iex` / `curl \| sh` 제공 | API 키 필요 | 로그인 필요 |

<p align="center">
  <img src="docs/fanout-merge.gif" alt="Manta IDE — compare and merge two agent branches" width="100%">
  <br>
  <sub>두 에이전트의 브랜치를 비교해 하나를 병합하고 나머지를 정리합니다. 데모 저장소에서 에이전트 커밋만 모의로 만들었습니다.</sub>
</p>

## 소스에서 실행

Bun 1.5.0, Rust 안정 버전 툴체인, Git을 준비하세요. Linux는 그래픽 환경과 GTK 3, WebKit2GTK가 필요합니다. Windows 10 22H2와 Windows 11 x64에서는 WebView2 런타임과 ConPTY 기반 PowerShell을 사용합니다.

저장소 루트에서 아래 명령을 실행하세요. `start`는 렌더러를 빌드한 뒤 Rust 네이티브 셸을 실행합니다.

```sh
bun install --frozen-lockfile
bun run start
```

동결된 Electron 셸은 `legacy:electron:*` 스크립트로 계속 빌드할 수 있습니다(`bun run legacy:electron:setup` 후 `bun run legacy:electron:start`). Node.js 22.13 이상이 필요하고 Linux와 macOS에서는 터미널에 Python 3가 필요합니다. Windows에서는 PowerShell에서 아래 명령으로 이 Electron 빌드를 설치할 수 있습니다. 설치 스크립트가 사용자 PATH에 `manta-ide`와 `manta-ctl`을 추가하고 바로가기를 만듭니다. 설치 후에도 소스 폴더를 유지하세요.

```powershell
powershell -File .\scripts\install-win.ps1
```

## 첫 작업

1. 왼쪽 **추가**(영문 UI는 **Add**)에서 신뢰할 수 있는 저장소나 폴더를 엽니다. 모델을 연결하기 전에도 파일과 터미널을 사용할 수 있습니다.
2. 브랜치별로 작업하려면 저장소 옆의 **+**(새 Git 워크트리)를 누릅니다. 자동으로 채워진 초기화 명령은 실행 전에 읽어보세요.
3. 기본 채팅을 사용하려면 [Manta CLI](https://github.com/givememonkblanc/manta)에 모델을 연결합니다. 소스에서 실행할 경우 CLI를 별도로 설치하세요. 터미널에서 `manta --help`가 동작하는지 확인하세요. 모델이 연결되지 않은 상태에서는 채팅 입력창 위에 연결 안내가 나타나며, 안내의 버튼으로 Manta 터미널을 열어 `/login`으로 로그인할 수 있습니다.
4. **Chat**에서 작업을 요청하고 **Changes**에서 수정 파일을 선택합니다. 변경된 줄을 클릭하면 에이전트에게 검토 의견을 보낼 수 있습니다. 스테이징한 파일이 없으면 **Commit**이 모든 변경을 스테이징하므로 먼저 목록을 확인하세요.

**BUILD**에서는 도구 요청이 자동 승인될 수 있습니다. **PLAN**도 운영체제 수준에서 실행을 격리하지 않습니다.

## 처음 연 프로젝트에서 다음 할 일 찾기

- 상단 **프로젝트 이름**을 누르면 루트 파일과 패키지 설정에서 찾은 기술, 설치된 AI 도구, 최근 커밋과 이어서 열 수 있는 대화를 볼 수 있습니다. 도구가 감지돼도 로그인 여부는 별도로 확인해야 합니다.
- 기본 모드에서 **기능 추가**, **버그 수정**, **디자인 개선**을 누르면 초안이 만들어집니다. Git 원본에서 수정 요청을 보내기 전에는 작업 위치를 선택하세요. 안전 작업본으로 옮긴 요청은 내용을 확인한 뒤 직접 보내세요.
- **실행하기**에서 명령을 확인하세요. 신뢰하는 프로젝트에서만 설치와 실행을 진행하세요. 서버가 로컬 주소를 출력하면 **미리보기 열기**를 누를 수 있습니다. 실행을 마치면 **실행 중지**를 누르세요. 자동 감지가 안 되면 미리보기 탭에 주소를 직접 입력하세요.
- **작업 보고서**는 현재 변경 파일, 최근 AI 응답, 이 세션에 기록된 마지막 검사 결과를 보여줍니다. 여러 작업의 변경이 함께 표시될 수 있습니다. 적용 전에는 안전 개발 화면에서 다시 검증하세요.
- **만타 가이드**는 질문에 맞는 기능을 로컬에서 추천합니다. AI에게 묻기를 선택하면 새 Plan 대화에서 질문과 기술 구성, 작업 이름을 설정된 Manta 모델에 보냅니다.

## 기존 프로젝트에서 안전하게 시작하기

상단에서 **기본 모드**와 **고급 모드**를 전환합니다. 기본 모드에서는 프로젝트와 작업본을 간단히 보여주고 고급 모드에서는 기존 Git 도구와 관제, 그래프 편집기를 제공합니다. 선택은 이 PC에 저장됩니다.

1. Git 원본의 변경을 커밋한 뒤 **안전 개발 → 안전 작업본 만들기**를 누르세요. 원본의 현재 커밋을 기준으로 별도 작업 트리를 만듭니다. 일반 채팅은 현재 폴더를 대상으로 합니다. 작업본으로 이동한 뒤 초안을 직접 보내세요.
2. 작업본 채팅은 AI에게 이 작업본 안에서만 수정하고 요청 범위 밖의 기능과 디자인을 유지하도록 안내합니다. Git 작업 트리는 보안 샌드박스가 아닙니다. 무시된 파일과 설치된 의존성은 자동으로 복사되지 않습니다.
3. **화면 비교**에서 실행 중인 로컬 서버 두 개를 나란히 보거나 스크린샷 두 장을 선택해 경계선을 움직이세요. **자동화**에서 테스트, 품질 검사, 배포 준비, 병렬 검사를 미리 보고 실행할 수 있습니다. 템플릿은 직접 저장할 때만 기존 그래프를 교체합니다.
4. **검사·적용**에서 파일 목록을 검토하고 작업본에 저장하세요. 등록된 검사를 선택해 통과한 뒤 원본 적용을 승인합니다. **원클릭 복원**은 이 PC의 해당 프로젝트에서 마지막 안전 개발 적용을 취소합니다. 원본의 브랜치가 달라지거나 새 커밋 또는 미저장 변경이 있으면 중단합니다. 별도 작업본은 유지됩니다. 원격 변경은 되돌리지 않습니다.

## 여러 에이전트 관리하기

**일반 폴더**에서도 바로 자동 협업을 선택할 수 있습니다. 만타는 앱 전용 공간에서만 Git으로 작업본을 관리합니다. UTF-8 코드·설정·문서 파일 중 지원하는 형식을 파일당 2MiB, 총 128MiB, 최대 1만 개까지 복사합니다. 숨김 파일, 의존성 폴더, 미디어, 대부분의 TXT 파일과 링크는 제외합니다. AI에는 JPG·JPEG와 TXT 개수를 포함한 파일 수 집계를 전달합니다. 검증이 끝나면 파일별로 확인하고 반영하세요. 원본에서 수정된 파일은 덮어쓰지 않으며 삭제는 직접 처리해야 합니다.

네이티브 앱에서 Codex 로그인과 OpenCode 설정을 마친 뒤 일반 폴더 또는 변경 사항을 커밋한 Git 프로젝트를 여세요. **내 작업 → 자동 협업**에서 목표 하나를 적고 **함께 맡기기**를 누르세요. Codex가 두 AI의 역할과 순서를 정합니다. 두 번째 AI는 같은 작업본에서 첫 번째 AI가 바꾼 파일과 작업 보고를 확인하고 이어서 작업합니다. **협업 과정**을 펼치면 단계별 기록을 볼 수 있습니다.

만타가 이 PC에서 프로젝트 테스트를 실행하면 새 읽기 전용 Codex 세션이 원래 요청과 변경 파일, 검사 결과를 대조합니다. 수정과 재검증은 최대 두 번 진행합니다. 테스트를 찾지 못하거나 문제가 남거나 실행이 중단되면 직접 확인해야 합니다. 작업본은 파일 변경을 분리하며 명령 실행은 이 PC에서 이루어집니다. 신뢰하는 프로젝트에서만 사용하고 결과를 검토한 뒤 반영하세요. 같은 목표에 대한 보충 설명은 기존 카드에, 다른 목표는 새 카드에 적으세요.


기본 모드는 **내 작업**에서 시작합니다. **새 작업**에서 프로젝트를 고르고 AI와 대화하거나 여러 AI에게 작업을 나눠 맡기세요. 진행 중인 작업과 확인할 변경은 한 목록에서 열 수 있습니다. 안전 개발과 자동화는 **도구**에 있습니다.

검색, 이력, 사용량 등은 **전체 에이전트 관리**에서 확인할 수 있습니다. 고급 모드는 IDE에서 시작합니다.

- 작업본을 고르고 **새 에이전트**에서 채팅이나 터미널을 여세요. **병렬 실행**에서는 공통 목표와 각 에이전트의 역할을 정할 수 있습니다. 에이전트마다 별도 작업본을 만들며, 같은 작업본에 직접 연 세션끼리는 파일을 공유합니다.
- **확인 필요**에서 오류, 응답, 질문과 승인 요청으로 추정되는 출력, 겹친 파일을 확인하세요. 승인은 원래 세션에서 직접 처리합니다. 읽음 표시는 권한에 영향을 주지 않습니다.
- **변경·병합**에서 파일을 비교하고 필요한 줄만 선택해 검사할 수 있습니다. 파일 수는 해당 작업본 전체 기준입니다. 줄 번호는 미커밋 변경이 있으면 그 변경을, 없으면 브랜치 변경을 기준으로 표시합니다. 저장할 작업본과 검사 명령을 확인하세요.
- **프로젝트 지침**은 이 PC에 저장되고 같은 프로젝트의 작업본에서 공유됩니다. 포함을 켜면 채팅, 병렬 요청, 워크플로 에이전트에 전달됩니다. 비밀 정보는 넣지 마세요.
- **워크플로**에서 에이전트와 검사, 분기, 합류를 연결하세요. 직접 연결한 에이전트의 답변을 각각 최대 4천 자까지 전달합니다. 수정 모드는 별도 Git 작업본에서만 가능합니다. 응답 후에는 검사를 연결해 결과를 검증하세요. 그래프를 내보내면 요청 문구도 포함됩니다.
- **이력**은 최근 상태 변화 300건을 이 PC에 기록합니다. **사용량**은 에이전트 터미널 출력의 Total tokens와 Total cost(USD)를 읽어 표시합니다. 실제 청구 내역과 다를 수 있습니다.

### 기본 모드에서 변경 마무리하기

1. **변경 검토**에서 필요한 부분만 선택해 적용하세요. 다음 파일이나 같은 작업본의 다른 실행 중인 컴퓨터가 있으면 검토 화면이 이어집니다. 다른 컴퓨터의 변경은 직접 선택해야 적용됩니다.
2. 마지막 파일을 적용하면 대상 작업본에서 **검사 실행**이 열립니다. 표시된 명령을 확인하고 눌러 실행하세요. 다른 명령과 파일별 적용 내역은 펼쳐 볼 수 있습니다.
3. 검사에 실패하면 채팅에 수정 요청 초안을 만들 수 있습니다. 전송 전에 내용을 확인하세요. 통과하면 **검토 마치고 Git 변경 열기**에서 커밋할 파일을 확인하세요. 안전 작업본이라면 안전 개발 화면에서 원본 적용을 진행합니다.

검토 중에 앱을 닫아도 최근에 가져온 파일과 출처가 작업 공간별로 이 PC에 남습니다. 검사 결과는 현재 세션에서만 표시하며 새 변경을 적용하면 다시 검사해야 합니다.

## 라이브 뷰에서 컴퓨터 나눠 쓰기

네이티브 만타에서 Git 프로젝트를 열고 상단 **라이브 뷰**를 선택하세요. Docker CLI와 실행 중인 Linux 컨테이너 엔진이 필요합니다. 활성 Docker 컨텍스트를 먼저 확인하세요. **Linux 이미지 준비**는 최초 한 번 인터넷을 통해 수 GB의 데스크톱 도구를 설치합니다. 기존 로컬 채팅과 터미널은 그대로 사용할 수 있습니다.

1. **컴퓨터 만들기**에서 작업본, 시작 앱, CPU와 메모리 상한을 고릅니다. 마지막 커밋을 Git 아카이브로 복사합니다. 미커밋 파일, 호스트 로그인, Git 이력, 서브모듈 내용은 복사하지 않습니다. 커밋에 들어 있는 비밀 정보는 포함될 수 있습니다.
2. 오프라인에서는 편집기나 터미널로 시작하세요. **+ 앱**에서 Firefox, Codex, Claude Code, OpenCode도 열 수 있습니다. 클라우드 AI는 생성 시 네트워크를 허용하고 게스트에서 따로 로그인해야 합니다. 기본값은 네트워크 차단입니다. 허용하면 Docker 브리지를 통해 내부망에도 접근할 수 있습니다.
3. 점 모양 손잡이로 패널을 옮기고, 두 화면 사이의 비율은 상단에서 조절합니다. 더블클릭으로 확대합니다. **직접 제어**를 켠 패널만 입력을 받습니다. 한글은 하단 붙여넣기 칸을 쓰세요. Shift + Esc로 제어를 해제합니다. 직접 제어 중에도 프로세스는 계속 돌아갑니다.
4. 각 게스트에서 프로젝트는 ~/project 에 있습니다. ~/manta-screen 으로 게스트 화면을 저장하고 xdotool로 조작할 수 있습니다. **변경 검토**에서 로컬 파일과 비교하고 선택한 부분을 원래 작업본에 저장합니다. 최대 500개, 파일당 256 KiB 이하 UTF-8 텍스트만 지원합니다. 삭제는 반영하지 않습니다.
5. 화면을 숨기거나 만타를 닫아도 컨테이너는 유지됩니다. 일시정지는 모든 프로세스를 멈춥니다. 종료하면 저장한 파일만 남고, 다시 시작할 때 시작 앱이 새로 열립니다. 종료 후 복제하면 게스트 로그인 정보까지 복사됩니다. 삭제 전 필요한 작업을 가져오세요.

컨테이너마다 화면과 프로세스, 파일, 클립보드가 분리됩니다. Linux 커널은 공유합니다. 신뢰하는 Docker 엔진과 프로젝트로 사용하세요. 호스트 폴더와 Docker 소켓을 마운트하거나 게스트 포트를 공개하지 않습니다. 기존 세션을 자동으로 옮기지는 않습니다.

### 다른 PC와 서버에서 실행하기

1. 신뢰하는 PC 또는 서버에 SSH 키 로그인과 Linux 컨테이너용 Docker를 준비하세요. 이 PC에는 Docker CLI와 OpenSSH가 필요합니다. 원격 사용자는 해당 Docker 엔진을 사용할 권한이 필요합니다. 물리 장비의 전체 화면 대신 해당 장비에서 만든 만타 작업 공간이 열립니다.
2. 아래 예시처럼 이 PC의 `~/.ssh/config`에 장비 별칭을 등록합니다. 먼저 호스트 키를 별도 경로로 확인하고 등록하세요. 터미널에서 `ssh office-pc docker info`와 `docker --host ssh://office-pc info`가 비밀번호 입력 없이 작동하는지 확인하세요. [Docker SSH 연결 가이드](https://docs.docker.com/engine/security/protect-access/)
3. **라이브 → PC·서버 연결**에서 별도 PC 또는 원격 서버를 선택하고 별칭을 입력하세요. **확인 후 연결**을 누르고 필요하면 해당 장비의 이미지를 준비하세요. **여기서 작업 시작**으로 프로젝트와 앱을 선택합니다.
4. 전송을 확인하면 최신 커밋의 파일과 지시문이 SSH를 통해 선택한 장비로 복사됩니다. 커밋된 비밀 정보도 포함되므로 내용을 먼저 확인하세요. 다른 장비의 변경을 같은 프로젝트로 가져오려면 **변경 검토**에서 선택하고 검사하세요.
5. **연결 관리**에서 연결을 해제하면 해당 장비의 모니터링만 중지됩니다. 작업은 계속 실행됩니다. 같은 만타 프로필로 다시 연결하세요. 등록을 삭제하려면 먼저 변경을 가져오고 해당 장비의 작업 공간을 종료·삭제해야 합니다.

```sshconfig
Host office-pc
    HostName pc.example.org
    User developer
    Port 22
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    BatchMode yes
    StrictHostKeyChecking yes
    ForwardAgent no
```

### 두 에이전트가 같은 파일을 편집했다면

**변경 검토**와 작업본 **선택 병합**은 공통 시작본, 현재 파일, 가져올 파일을 비교합니다. 라이브 뷰에서는 컴퓨터를 만들 때 복사한 프로젝트가 시작본입니다. Git 작업본끼리는 두 HEAD의 공통 조상 커밋을 사용합니다. 공통 시작본을 확인할 수 없으면 병합을 중단합니다.

먼저 한 에이전트의 변경을 적용한 다음 다른 에이전트의 결과를 여세요. 현재 파일에서만 바뀐 줄은 유지하고 이미 반영한 수정은 건너뜁니다. **충돌 제외 선택**은 서로 다르게 고친 구간을 제외합니다. 충돌은 기본적으로 현재 내용을 유지합니다. **공통 시작본**을 펼쳐 비교하고 필요할 때만 **가져올 내용 사용**을 선택하세요. 미리보기에서 결과를 확인한 뒤 적용합니다. 두 수정의 기능이 서로 맞는지는 프로젝트 테스트로 확인하세요.

## 워크스페이스

상단 **전체 프로젝트**를 열고 이름을 입력하세요. **새로 만들기**는 빈 공간을 만들고 **복제**는 현재 구성을 복사합니다. 메뉴를 다시 열어 카탈로그에서 프로젝트를 선택하세요. 개별 공간에서 폴더를 빼도 디스크의 파일과 다른 공간은 유지됩니다.

- 작업 트리 탭, 마지막 선택, 미리보기 주소, 배치와 워크플로는 공간별로 이 PC에 저장합니다. 같은 작업 트리의 파일과 대화, 실행 중인 세션은 공유합니다. 전환 전에 편집을 마치고 반복 검사를 중지하세요.
- **관제**에서 작업 트리로 이동하고 **비교**에서 변경 내용을 나란히 검토하세요. 검토 패널 상단을 창 왼쪽이나 오른쪽으로 끌고 **보기**에서 배치를 저장할 수 있습니다.
- **워크플로**에서 단계를 끌어 순서를 바꾸고 각 단계를 눌러 실행하세요. 테스트는 현재 작업 트리에서 화면에 표시된 명령을 실행합니다. 검토와 병합은 직접 진행합니다.
- `.manta` 파일에는 프로젝트 이름, 배치, 단계가 들어갑니다. 템플릿은 프로젝트 이름을 제외합니다. 가져올 때 카탈로그에서 이름이 하나만 일치하는 프로젝트를 연결합니다. 가져오면 단계가 자동 실행되지 않으니 연결된 프로젝트를 확인한 뒤 실행하세요.

### 워크플로 그래프

**워크플로 → 그래프**에서 작업 트리와 프로젝트의 작업을 선택하세요. 기본 예시는 현재 작업 트리와 다른 작업 트리 하나(있는 경우)의 테스트를 병렬로 실행합니다. 아래 실행 계획에서 대상과 명령을 확인하고 **그래프 실행**을 누르세요. 같은 폴더를 동시에 수정하는 명령은 선후 관계를 지정하거나 별도 작업 트리로 분리하세요.

- **병렬 작업**은 독립 노드를, **후속 작업**은 선택한 노드의 성공에 연결된 작업을 추가합니다. 총 16개, 동시 4개까지 지원합니다.
- 받는 노드를 선택하고 앞 노드 번호 옆의 조건을 지정하세요. **성공**, **실패**(시간 초과 포함), **완료**(성공 또는 실패), **—**(연결 해제)를 지원합니다. 모든 선행 노드가 끝난 뒤 모든 조건 또는 하나 이상의 조건을 확인합니다. 건너뛴 노드는 완료로 간주하지 않습니다.
- 여러 작업을 **완료**로 **모두 통과?** 노드에 연결하고, 이 노드의 성공과 실패에 각각 다른 작업을 연결하면 결과에 맞는 경로만 실행합니다. **도착**은 경로 선택을 표시합니다. 작업을 클릭하면 출력과 실행 시간을 확인할 수 있습니다.
- **후속 실행 중지**는 진행 중인 명령의 종료를 기다립니다. 그래프는 워크스페이스와 함께 저장되며 가져올 때 자동 실행되지 않습니다. 기존 수동 실행과 에이전트 생성, 비교는 **단계별 실행**에서 이용하세요.

## 주요 기능

- **Changes**에서 스테이징·커밋·푸시를 하고, **vs base** 보기로 에이전트가 커밋한 작업도 계속 검토합니다. **Merge**로 워크트리 브랜치를 베이스 브랜치에 병합(머지 커밋 또는 스쿼시)하고, 충돌하면 병합을 중단한 뒤 에이전트에게 해결을 맡길 수 있습니다. 병합 후 워크트리와 브랜치를 함께 정리할 수 있습니다.
- **Fan out**으로 한 프롬프트를 여러 에이전트에게 보내 각자 별도 워크트리에서 작업시키고, **Compare**로 결과를 나란히 비교해 가장 좋은 것을 병합하고 나머지는 폐기합니다.
- 사이드바에서 병렬 에이전트의 상태(*working*, *needs you*, *failed*, *done*)를 한눈에 보고, 보고 있지 않은 워크트리는 데스크톱 알림을 받습니다.
- **Ctrl+P**로 파일을 열고 **Ctrl+Shift+F**로 전체 텍스트를 검색합니다. **Ctrl+K**는 명령 팔레트입니다.
- **Chat**의 엔진 선택에서 Manta 계열 외에 Claude Code, Codex, Antigravity, OpenCode를 직접 고를 수 있습니다. 각 도구의 CLI와 로그인을 그대로 사용합니다.
- **Terminal**에서 여러 탭과 분할 화면을 사용합니다. AGY, Codex, Claude Code, OpenCode를 각각 탭으로 띄울 수 있으며 해당 CLI와 계정이 필요합니다.
- **Preview**는 실행 중인 웹 앱을 표시합니다.
- [Remora](https://github.com/givememonkblanc/remora)로 모델을 연결하면 IDE가 CLI에 제품 식별자 `ide`를 전달합니다. 로컬 Reef 발신함이 있으면 AGY 직접 연결의 실행 시간과 사용량을 기록할 수 있습니다.

제어 CLI는 기존 Electron 셸에서만 동작합니다. 그 셸을 실행한 상태에서 저장소 루트의 `bun run legacy:electron:ctl worktrees`와 `bun run legacy:electron:ctl terminals`로 현재 상태를 조회합니다. 네이티브 셸 실행은 `bun run start`, 타입 검사·테스트·빌드는 `bun run check`로 실행합니다.

## Electron 없는 Rust 네이티브 셸 (기본 릴리스 엔진)

[`native/`](native/README.md)는 외부 크레이트 0개(`[dependencies]` 비어 있음)로 직접 작성한 **~650KB Rust 데스크톱 셸**입니다. `v0.2.0`부터 모든 공식 릴리스가 번들 Chromium 대신 OS WebView(Windows 임베디드 Win32 WebView2, Linux GTK3+WebKit2GTK) 위에서 실행됩니다.

| 항목 | 기존 Electron (`v0.1.0-preview.4`, 동결) | Rust 네이티브 셸 (`v0.2.0-preview.2`, 기본) |
| --- | --- | --- |
| Windows 설치파일 (`manta.exe` 포함) | **142MB** | **7.6MB** (**19배 축소**) |
| Windows 포터블 ZIP (`manta.exe` 포함) | **163MB** | **6.7MB** (**25배 축소**) |
| Linux x64 압축본 (`manta` 포함) | **126MB** | **7.2MB** (**17배 축소**) |
| macOS arm64 번들 (`manta` 포함) | — | **6.5MB** |
| Windows 터미널 | `node-pty` ConPTY | 네이티브 `CreatePseudoConsole` ConPTY FFI |
| 워크트리, 터미널, 채팅, diff 검토, 팬아웃, 병합/되돌리기 | 지원 | 지원 |

`src/main/`(Electron)은 버그 수정만 허용하는 동결 상태이며, 모든 차기 백엔드 작업과 릴리스는 [`native/`](native/README.md)를 기준으로 배포합니다. 방향은 [로드맵](docs/ROADMAP.md)을 참고하세요.

```sh
bun run build:renderer
cd native && cargo test && cargo build --release
./target/release/manta-desktop --dist ../dist/renderer
```

[아키텍처](docs/ARCHITECTURE.md) · [로드맵](docs/ROADMAP.md) · [변경 이력](CHANGELOG.md) · [기여하기](CONTRIBUTING.md) · [보안](SECURITY.md)

<details>
<summary>Manta 프로젝트별 역할</summary>

- **[Manta CLI](https://github.com/givememonkblanc/manta)** — 풀스크린 TUI, 병렬 DAG 도구, ACP 서버, `--verify` 종료코드 계약을 갖춘 Rust 코딩 에이전트 (Manta IDE 릴리스에 기본 포함).
- **[Remora](https://github.com/givememonkblanc/remora)** — 로컬 LLM 게이트웨이, OpenAI/Anthropic 변환, 비용 라우터, 슬라이딩 윈도우 레이트리밋·모더레이션 가드.
- **[Fin](https://github.com/givememonkblanc/fin)** — 실행 전 승인 카드와 감사 로그를 갖춘 로컬-퍼스트 개인·운영 에이전트.
- **[Manta Lab](https://github.com/givememonkblanc/manta-lab)** — 평가·관측 스위트(`Reef` 트레이스·궤적 익스포트, `Arena` 멀티턴·레드팀 벤치마크, `Coral` 데이터셋, `Tide` 자동 플라이휠 CI).
- **Manta Train** (비공개) — PyTorch LoRA/QLoRA 학습, 시크릿 차단 데이터 플라이휠, `remora-serving` 무회귀 GGUF 승격·롤백.

</details>

[Apache-2.0 라이선스](LICENSE) · [고지](NOTICE)

---

<p align="center">
  <strong>Manta 생태계</strong>
  <br>
  <a href="https://github.com/givememonkblanc/manta">Manta CLI</a> ·
  <strong>Manta IDE</strong> ·
  <a href="https://github.com/givememonkblanc/remora">Remora</a> ·
  <a href="https://github.com/givememonkblanc/fin">Fin</a> ·
  <a href="https://github.com/givememonkblanc/manta-lab">Manta Lab</a> ·
  Manta Train (비공개)
</p>

기본 모드에서 세션을 유지할 수 없고 대기 중인 요청도 없는 경우 Pado는 **도구 → Pado · 오더와 결재**에서 열 수 있습니다.

### CLI 버전 관리

Windows, Linux, macOS 배포본은 [manta-cli.lock.json](manta-cli.lock.json)에 기록한 동일한 커밋에서 Manta와 Pado를 빌드합니다.
IDE와 CLI의 버전은 독립적으로 관리합니다. `python scripts/cli_lock.py`로 지정한 커밋을 확인하고
CLI 저장소에서 `cargo build --locked --release -p manta-cli --bins`로 빌드하세요.
업데이트할 때는 `python <cli>/scripts/check_ide.py <IDE 실행 파일> <CLI 실행 파일>`로 두 프로그램을 테스트합니다.
IDE 저장소에서 `python scripts/cli_lock.py --update --source <cli> --cli <CLI 실행 파일>`를 실행하고 변경된 커밋과 CI 결과를 확인하세요.
CLI 저장소에 푸시해도 이미 설치된 프로그램은 변경되지 않습니다.
