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
  },
  ko: {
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
  },
} as const;

export function getStrings(lang: UiLang) {
  return MESSAGES[lang];
}
