export type UiLang = "en" | "ko";

const STORAGE_KEY = "manta-ide.lang";

export function detectInitialLang(): UiLang {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "ko" || saved === "en") return saved;
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  const nav = typeof navigator !== "undefined" ? navigator.language || "" : "";
  return nav.toLowerCase().startsWith("ko") ? "ko" : "en";
}

export function saveLang(lang: UiLang): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Ignore storage errors.
  }
}

const MESSAGES = {
  en: {
    addShort: "Add",
    refreshReposTitle: "Refresh projects & worktrees",
    addRepoTitle: "Open Folder or Git Project",
    statusWaiting: (n: number) => `${n} need you`,
    statusFailed: (n: number) => `${n} failed`,
    statusWorking: (n: number) => `${n} working`,
    openFolder: "Open Folder",
    openFolderOrGit: "Open Folder or Git Project",
    openingFolder: "Opening folder…",
    openedFolder: (name: string) => `Opened "${name}".`,
    folderOpenFailed: "Could not open folder.",
    sidebarEmpty: "Open a local folder or Git project to get started.",
    toolbarEmpty: "Open a folder to start working",
    chatTab: "Chat",
    terminalTab: "Terminal",
    tasksTab: "Tasks",
    changesTab: "Changes",
    filesTab: "Files",
    previewTab: "Preview",
    welcomeTitle: "Welcome to Manta IDE",
    welcomeSubtitle:
      "Work on your local project with an AI coding assistant, terminal, and side-by-side diff review — all in one window.",
    step1Title: "1. Open a project folder",
    step1Desc: "Pick any local folder or Git repository. Your existing files stay untouched.",
    step2Title: "2. Chat or run commands",
    step2Desc: "Ask an AI assistant to inspect or edit code, or open a native terminal tab.",
    step3Title: "3. Review changes safely",
    step3Desc: "Inspect diffs side by side, or split tasks into separate Git branches when ready.",
    toggleLangTitle: "Switch UI language (English / 한국어)",
    newChat: "New Chat",
    chatEmptyTitle: "What are we building today?",
    chatEmptySub:
      "Ask the AI assistant to inspect files, fix bugs, or explain code — with live streaming and side-by-side diff review.",
    starterPrompts: [
      "Summarize this repository architecture and key entry points",
      "Run the workspace test suite and explain any failures",
      "Review current uncommitted git changes for bugs or risks",
    ],
    thinking: "Thinking…",
    send: "Send",
    stop: "Stop",
    chatPlaceholder: (backend: string, mode: string) =>
      `Ask ${backend} in ${mode} mode... (Enter to send, Shift+Enter for newline)`,
  },
  ko: {
    addShort: "추가",
    refreshReposTitle: "프로젝트 및 워크트리 새로고침",
    addRepoTitle: "폴더 또는 Git 프로젝트 열기",
    statusWaiting: (n: number) => `확인 필요 ${n}`,
    statusFailed: (n: number) => `실패 ${n}`,
    statusWorking: (n: number) => `작업 중 ${n}`,
    openFolder: "폴더 열기",
    openFolderOrGit: "폴더 또는 Git 프로젝트 열기",
    openingFolder: "폴더 여는 중…",
    openedFolder: (name: string) => `"${name}" 프로젝트를 열었습니다.`,
    folderOpenFailed: "폴더를 열지 못했습니다.",
    sidebarEmpty: "로컬 폴더나 Git 프로젝트를 열어 시작하세요.",
    toolbarEmpty: "작업할 폴더를 선택해 주세요",
    chatTab: "채팅",
    terminalTab: "터미널",
    tasksTab: "작업",
    changesTab: "변경사항",
    filesTab: "파일",
    previewTab: "미리보기",
    welcomeTitle: "Manta IDE에 오신 것을 환영합니다",
    welcomeSubtitle:
      "로컬 프로젝트 폴더에서 AI 코딩, 내장 터미널, 코드 변경사항 검토를 한 화면에서 바로 시작할 수 있습니다.",
    step1Title: "1. 프로젝트 폴더 열기",
    step1Desc: "로컬 폴더나 Git 저장소를 선택하세요. 기존 파일은 그대로 안전하게 유지됩니다.",
    step2Title: "2. AI 채팅 또는 터미널 실행",
    step2Desc: "AI에게 코드 분석·수정을 맡기거나 내장 터미널에서 직접 명령을 실행하세요.",
    step3Title: "3. 변경사항 나란히 검토",
    step3Desc: "수정된 코드를 바로 비교·확인하고, 필요할 때 독립 브랜치(Worktree)로 작업을 나눌 수 있습니다.",
    toggleLangTitle: "UI 언어 전환 (한국어 / English)",
    newChat: "새 채팅",
    chatEmptyTitle: "무엇을 만들어 볼까요?",
    chatEmptySub:
      "AI에게 코드 구조 설명, 버그 수정, 테스트 실행을 요청하고 변경된 코드를 옆에서 바로 검토할 수 있습니다.",
    starterPrompts: [
      "이 프로젝트의 전체 구조와 핵심 진입점을 요약해 줘",
      "테스트를 실행하고 실패하는 항목이 있다면 원인을 설명해 줘",
      "현재 커밋되지 않은 변경사항에서 버그나 위험 요소가 있는지 검토해 줘",
    ],
    thinking: "생각 중…",
    send: "보내기",
    stop: "중지",
    chatPlaceholder: (backend: string, mode: string) =>
      `${backend} (${mode})에게 요청하기… (Enter 전송, Shift+Enter 줄바꿈)`,
  },
} as const;

export function getStrings(lang: UiLang) {
  return MESSAGES[lang];
}
