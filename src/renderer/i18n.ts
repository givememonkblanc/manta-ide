import { useSyncExternalStore } from "react";

import type { AgentPresetId } from "../shared/types";
import type { WorktreeStatus } from "../shared/worktreeStatus";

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

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const en = {
    addShort: "Add",
    refreshReposTitle: "Refresh projects & worktrees",
    addRepoTitle: "Open Folder or Git Project",
    statusWaiting: (n: number) => `${n} need you`,
    statusFailed: (n: number) => `${n} failed`,
    statusWorking: (n: number) => `${n} working`,
    openFolder: "Open Folder",
    openFolderOrGit: "Open Folder or Git Project",
    openingFolder: "Waiting for the folder dialog…",
    loadingFolder: (name: string) => `Reading "${name}"… (checking Git status)`,
    pickFolderDialogTitle: "Open Folder or Git Project",
    removedFromList: (name: string) => `Removed "${name}" from the list. Its files on disk were not touched.`,
    creatingWorktreeHint: "Git is checking out the files for the new worktree. Large repositories can take several seconds.",
    cmdMeasureLatency: "Measure Terminal Input Latency",
    latencyNeedsTerminal: "Open a shell tab in Terminal mode first, then run the measurement at an empty prompt.",
    latencyRunning: "Measuring terminal input latency…",
    latencyResult: (r: { samples: number; missed: number; medianMs: number; maxMs: number; rpcMedianMs: number }) =>
      `Typed character → on screen: median ${r.medianMs} ms, max ${r.maxMs} ms (${r.samples - r.missed}/${r.samples} seen; local request ${r.rpcMedianMs} ms). Screen-capture delay is not included.`,
    modelSetupUseCodex: "Codex is already signed in on this computer. You can chat through it right away.",
    modelSetupSwitchCodex: "Use manta·codex",
    engineNativeConnected: (sources: string) => `Connected · ${sources}`,
    engineNativeMissing: "No model connected",
    engineCodexReady: "Codex CLI · signed in",
    engineCodexSignIn: "Codex CLI · not signed in (run codex login)",
    engineCodexMissing: "Codex CLI not installed",
    engineAgyReady: "Antigravity (agy) · installed",
    engineAgyMissing: "Antigravity (agy) not installed",
    engineGroupManta: "Through Manta",
    engineGroupDirect: "Agents, directly",
    engineInstalled: (name: string) => `${name} · installed`,
    engineMissing: (name: string) => `${name} not installed`,
    modeLabel: { plan: "PLAN · read only", build: "BUILD · may edit", yolo: "YOLO · no approval" } as Record<
      "plan" | "build" | "yolo",
      string
    >,
    modeSelectTitle: "What this session may do without asking. Set before the first message; it cannot be changed afterwards.",
    modeLockedTitle: "Permission mode of this session. It was fixed when the conversation started — open a new chat to use another.",
    yoloConfirm:
      "YOLO lets the agent run any command and change any file without asking, for this whole session. It cannot be switched off later; you would have to start a new chat.\n\nUse it only in a project you can afford to break. Continue?",
    statusTab: "Project",
    pendingTitle: (n: number) => `Waiting for you: ${n} proposed rule change${n === 1 ? "" : "s"}`,
    proposalRemove: (id: string) => `Remove rule ${id}`,
    proposalReason: "Proposed because",
    approve: "Approve",
    reject: "Reject",
    scopeGlobal: "all my projects",
    scopeProject: "this project",
    sessionsTitle: "Sessions on this project",
    sessionThis: "This folder",
    sessionUnregistered: "Unregistered session",
    sessionUnregisteredHint: "uncommitted work found in another folder of this repository",
    sessionFiles: (n: number) => `${n} changed file${n === 1 ? "" : "s"}`,
    sessionIdle: (m: number) => (m < 1 ? "active now" : `active ${m} min ago`),
    sessionStale: "stale, probably abandoned",
    rulesTitle: (n: number) => `Rules (${n})`,
    ruleWhy: "Why",
    ruleGuideline: "guideline",
    ruleChecked: "checked automatically",
    recordsTitle: "Thought records",
    overlapNotice: (n: number) => `${n} other session${n === 1 ? " is" : "s are"} working on this project. See the Project tab.`,
    thoughtsIntro:
      "What was wanted and decided, session by session. Kept in Manta's private store outside the project — never committed with the code.",
    thoughtsUnavailable: (why: string) =>
      why === "unsupported"
        ? "Thought records are kept in a private store managed by the Manta CLI, which this shell cannot reach."
        : `Thought records are unavailable: ${why}`,
    thoughtsEmptyTitle: "No thought records yet",
    thoughtsEmptyBody:
      "When a piece of work is done, press “Save thought record” in the chat. The session writes down what you wanted, what was decided and what was reversed, so the next session — in any engine — can start from it instead of from a transcript.",
    thoughtIntent: "Intent",
    thoughtDecisions: "Decisions",
    thoughtReversed: "Reversed",
    thoughtResult: "Result",
    thoughtOpen: "Open",
    thoughtCommits: "Commits",
    thoughtPartlyReversed: "Partly reversed later by",
    saveThought: "Save thought record",
    saveThoughtTitle: "Ask this session to write down what was wanted, decided and reversed, and save it in the repository",
    thoughtRequestVisible: "Write the thought record for this conversation.",
    thoughtSaving: "Writing the thought record…",
    thoughtSaved: (title: string) => `Saved thought record “${title}” in the private store (not in the project).`,
    thoughtSaveFailed: "The reply was not a usable record, so nothing was saved. Try again.",
    carryThoughts: (n: number) => `Start from ${n} thought record${n === 1 ? "" : "s"}`,
    carryThoughtsTitle: "Send the project's recent thought records to this new session ahead of your first message",
    withThoughts: "thought records included",
    engineStatusTitle: "Which account or model this chat engine uses",
    modelSetupTitle: "No model is connected yet",
    modelSetupBody:
      "Manta native chat needs a model before it can answer. Sign in with ChatGPT, or add an OpenAI, Anthropic or Gemini API key. Files, terminals and diff review work without one.",
    modelSetupStep: "Open a Manta terminal, type /login and follow the prompts. Then come back and press Check again.",
    modelSetupOpenTerminal: "Open Manta terminal to sign in",
    modelSetupRecheck: "Check again",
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

    // Shared
    cancel: "Cancel",
    close: "Close",
    copy: "Copy",
    copied: "Copied",
    loading: "Loading...",
    open: "Open",
    create: "Create",
    merge: "Merge",
    commit: "Commit",
    baseRef: "Base branch / ref",
    headCurrent: "HEAD (current)",
    commitsFiles: (commits: number, files: number) =>
      `${plural(commits, "commit")} · ${plural(files, "file")}`,
    statusLabel: {
      failed: "failed",
      waiting: "needs you",
      working: "working",
      done: "done",
      idle: "",
    } as Record<WorktreeStatus, string>,
    presetLabel: {
      "manta-native": "manta (native)",
      "manta-agy": "manta (agy)",
      "manta-codex": "manta (codex)",
      agy: "Antigravity",
      codex: "Codex",
      claude: "Claude Code",
      opencode: "OpenCode",
      shell: "Terminal",
    } as Record<AgentPresetId, string>,
    presetDescription: {
      "manta-native": "Manta's own agent · uses your API key, ChatGPT sign-in or a local model",
      "manta-agy": "Manta interface, run by your Antigravity account (agy)",
      "manta-codex": "Manta interface, run by your Codex / ChatGPT account",
      agy: "Google Antigravity CLI in its own interface",
      codex: "OpenAI Codex CLI in its own interface",
      claude: "Anthropic Claude Code CLI in its own interface",
      opencode: "OpenCode CLI in its own interface",
      shell: "Plain shell, no agent",
    } as Record<AgentPresetId, string>,

    // App shell & command palette
    updateAvailable: (latest: string, url: string) =>
      `New Manta IDE release available (${latest}) — ${url || "GitHub Releases"}`,
    groupAgent: "Agent",
    groupView: "View",
    groupHelp: "Help",
    groupSearch: "Search",
    groupInspector: "Inspector",
    groupWorkspace: "Workspace",
    groupTask: "Task",
    groupWorktree: "Worktree",
    groupSwitch: "Switch",
    cmdLaunch: (label: string) => `Launch ${label}`,
    cmdModeChat: "Switch to Web Chat Mode",
    cmdModeTerminal: "Switch to Terminal PTY Mode",
    cmdEnvCheck: "Check Environment (git, agent CLIs)",
    cmdQuickOpen: "Quick Open File...",
    cmdSearchText: "Search Text Across Files...",
    cmdSplit: "Split Terminal",
    cmdUnsplit: "Unsplit Terminal",
    cmdSplitTopBottom: "Switch Split to Top / Bottom",
    cmdSplitLeftRight: "Switch Split to Left / Right",
    cmdOpenChanges: "Open Git Changes & Diff",
    cmdOpenFiles: "Open Workspace Files & Editor",
    cmdOpenPreview: "Open Embedded Web Preview",
    cmdToggleSidebar: "Toggle Sidebar",
    cmdToggleInspector: "Toggle Right Inspector",
    cmdAddRepo: "Add Git Repository or Folder...",
    cmdRunTask: (name: string) => `Run ${name}`,
    cmdNewWorktreeIn: (repo: string) => `New Git Worktree in ${repo}...`,
    cmdFanoutIn: (repo: string) => `Fan out a task to several agents in ${repo}...`,
    folderHint: "folder",
    palettePlaceholder: "Type a command, worktree, or agent...",
    noCommands: "No matching commands.",

    // Sidebar
    newWorktreeTitle: "New Git Worktree",
    fanoutTitle: "Fan out a task to several agents and compare the results",
    removeRepoTitle: "Remove from this list (files on disk are not deleted)",
    compareTitle: "Compare the results side by side",
    fanoutRow: (n: number) => `${n} agents · Compare`,
    removeWorktreeTitle: "Remove worktree",
    pillNew: "new",

    // Toolbar
    tasksTitle: "Run project tasks (package.json / Cargo / Makefile / manta.json)",
    tasksHead: "Workspace Tasks",
    quickSearchTitle: "Quick Open / Cross-file Search (Ctrl+P / Ctrl+Shift+F)",
    hideInspector: "Hide Inspector (Ctrl+Shift+I)",
    showInspector: "Show Inspector (Ctrl+Shift+I)",

    // Terminal
    launcherTitle: "Launch an Agent or Terminal",
    launcherSub: "Each worktree runs independent parallel tabs in full interactive PTY.",
    launcherNoWorktree:
      "Add a Git repository or folder on the left sidebar to manage worktrees and parallel agents.",
    processExited: (code: string) => `[process exited with code ${code}]`,
    findInTerminal: "Find in terminal...",
    findInTerminalTitle: "Find in terminal (Ctrl+F)",
    prevMatch: "Previous match",
    nextMatch: "Next match",
    closeEsc: "Close (Esc)",
    renameTabTitle: "Double-click to rename tab",
    splitTag: "split",
    restartSession: "Restart exited session",
    closeTab: "Close tab (Ctrl+Shift+W)",
    switchSplitTopBottom: "Switch to top/bottom split",
    switchSplitLeftRight: "Switch to left/right split",
    closeSplit: "Close split pane (Ctrl+Shift+\\)",
    splitTerminal: "Split terminal (Ctrl+Shift+\\)",
    unsplit: "Unsplit",
    split: "Split",

    // Chat
    closeThread: "Close chat thread",
    restoredNote:
      "Restored from your last session. The agent starts fresh and does not remember this conversation, so repeat any context it needs.",
    streaming: "streaming",
    openMantaTerminal: "Open Manta Terminal (/login)",
    openShell: "Open Shell",
    backendTitle: "Agent backend",
    modeToggleTitle: "Toggle BUILD (auto-edit) vs PLAN (read-only analysis)",
    attachImage: "Attach screenshot or image",
    removeAttachment: "Remove attachment",
    codeLabel: "code",
    toolInput: "input:",

    // Inspector
    refreshInspector: "Refresh inspector",
    noActiveWorktree: "No active worktree selected.",

    // Changes tab
    noTextDiff: "(No textual diff)",
    noChangesVsBase: "(File has no changes against base)",
    fileNowClean: "(File is now clean)",
    diffLoadError: (err: string) => `Error loading diff: ${err}`,
    committed: (msg: string) => `Committed: ${msg}`,
    prCreated: (url: string) => `PR created: ${url}`,
    plainFolderNote:
      "Plain folder workspace — Git actions are disabled. Use the Files tab to browse & edit.",
    askedAgentConflicts: "Asked the agent to resolve merge conflicts",
    mergedInto: (base: string) => `Merged into ${base}`,
    pull: "Pull",
    push: "Push",
    pulled: "Pulled",
    pushed: "Pushed",
    createPr: "Create PR",
    createPrTitle: "Create GitHub Pull Request (gh pr create)",
    nothingToMerge: (base: string) => `Nothing to merge into ${base}`,
    mergeInto: (base: string) => `Merge into ${base}`,
    prTitlePlaceholder: "Pull Request title...",
    commitPlaceholderStaged: (n: number) => `Commit message (${n} staged)...`,
    commitPlaceholderAll: "Commit message (stages all if none staged)...",
    stageAllTitle: "Stage all changes",
    diffScope: "Diff scope",
    filterChanges: "Filter by file or path",
    filterScope: "The filter only changes the list. Stage all and commit still include hidden files in scope.",
    uncommitted: "Uncommitted",
    vsBase: (base: string) => `vs ${base}`,
    vsBaseTitle: (base: string) => `Committed changes since diverging from ${base}`,
    noCommittedVsBase: (base: string) => `No committed changes against ${base}.`,
    workingTreeClean: "Working tree is clean.",
    discard: "Discard",
    stageFileTitle: "Stage file",
    unstageFileTitle: "Unstage file",
    discardTitle: "Discard changes",
    reviewCommentSent: (file: string) => `Sent review comment on ${file} to active agent`,

    // Diff viewer
    diffHeader: "Git Diff",
    clickLineHint: "Click any line to comment → Agent",
    clickLineTitle: "Click to attach review comment for the active agent",
    reviewPlaceholder: "Write review instruction to send to active agent...",
    selectChangedFile: "Select a changed file above to inspect its diff.",

    // Files tab
    fileReadError: (err: string) => `Error reading file: ${err}`,
    fileViewer: "File Viewer",
    truncated: "truncated (256KB)",
    edit: "Edit",
    save: "Save",
    saving: "Saving...",
    selectFile: "Select a file above to view or edit its contents.",

    // Preview tab
    previewUrlError: "Only http:// and https:// URLs are allowed in Preview.",
    reloadPreview: "Reload preview",
    openInBrowser: "Open in system browser",
    previewFrameTitle: "Manta Live Preview",

    // Fan-out
    fanoutAgentLabel: (label: string) => label,
    fanoutStartedSome: (started: number, total: number) => `Started ${started} of ${total} agents.`,
    fanoutHeading: "Fan out a task",
    fanoutIntro:
      "Describe the shared goal, then optionally assign each agent a role. Each works in a separate worktree for review and selective merging.",
    prompt: "Prompt",
    fanoutPromptPlaceholder: "e.g. Fix the login redirect loop and add a regression test",
    agentsPickTwo: "Agents (pick at least two)",
    fanoutWorktrees: (n: number) => plural(n, "worktree"),
    fanoutStarting: (done: number, total: number) => `Starting ${done}/${total}...`,
    fanOutTo: (n: number) => `Fan out to ${n} agents`,

    // Compare
    pickChanges: "Pick changes",
    compareResults: "Compare results",
    compareMergedBefore: "Merged ",
    compareMergedAfter: (n: number) =>
      `. Remove the other ${n} attempt${n === 1 ? "" : "s"} (worktrees and branches)?`,
    removing: "Removing...",
    yesDiscard: "Yes, discard them",
    keep: "Keep",
    discardOthers: "Discard others…",
    check: "Check",
    checkPlaceholder: "Command to verify each attempt, e.g. npm test",
    runOnAllTitle: "Runs the command in each attempt's worktree, one after another",
    running: "Running...",
    runOnAll: "Run on all",
    diffUnavailable: "(diff unavailable)",
    mergedPill: "merged",
    noComparison: "no comparison",
    nUncommitted: (n: number) => `${n} uncommitted`,
    runCheckTitle: "Run the check command in this attempt's worktree",
    checking: "Checking...",
    runCheck: "Run check",
    commitChangesTitle: "Commit this agent's uncommitted work so it can be compared and merged",
    committing: "Committing...",
    commitChanges: "Commit changes",
    mergeAnyway: "Merge anyway",
    mergeThisOne: "Merge this one",
    runningCheck: "Running check…",
    couldNotRun: (msg: string) => `Could not run: ${msg}`,
    checkResult: (timedOut: boolean, exitCode: number | null) =>
      timedOut ? "Timed out" : exitCode === 0 ? "Passed" : `Failed (exit ${exitCode ?? "?"})`,
    hideOutput: "Hide output",
    showOutput: "Show output",
    noOutput: "(no output)",
    nothingCommittedYet: "Nothing committed yet. Commit the changes to compare them.",
    noCommittedYet: "No committed changes yet.",
    selectFileDiff: "Select a file to see its diff.",

    // Remove worktree
    removeWorktreeHeading: "Remove Git Worktree",
    removeWtBefore: "Remove worktree ",
    removeWtAfter: " and close any running agent tabs inside it?",
    dirtyForceNote: (n: number) =>
      `This worktree has ${n} uncommitted change(s). Enable force removal to discard them.`,
    forceRemove: "Force remove (`git worktree remove --force`)",
    alsoDeleteBranchBefore: "Also delete branch ",
    alsoDeleteBranchAfter: "",
    alreadyMerged: (base: string) => ` (already merged into ${base})`,
    unmergedBefore: (n: number, base: string) =>
      `${n} commit${n === 1 ? "" : "s"} on this branch are not merged into ${base} and will be lost from the branch. To recover them later, run `,
    unmergedAfter: ". Squash-merged work also appears as unmerged here.",
    removeWorktree: "Remove Worktree",
    removeWorktreeAndBranch: "Remove Worktree & Branch",

    // Environment check
    envCheck: "Environment check",
    envGitMissing: "Git was not found. Manta IDE needs it to create worktrees.",
    envNoAgent:
      "No agent CLI found. Install at least one below, or use the plain Terminal to run anything you like.",
    envRepair: "Manta CLI and Pado failed the compatibility check. Reinstall Manta IDE to restore both, then check again.",
    envAllGood: "Everything you need is installed. Create a worktree and launch an agent.",
    notFound: "not found",
    getIt: "Get it",
    copyCommand: "Copy command",
    checkAgain: "Check again",
    done: "Done",

    // Merge
    mergeSummaryBefore: (commits: number, files: number) =>
      `${plural(commits, "commit")} · ${plural(files, "file")} will be merged into `,
    mergeSummaryAfter: ".",
    dirtyMergeNote: (n: number) =>
      `This worktree has ${n} uncommitted change(s). Commit or discard them before merging.`,
    behindNote: (base: string, n: number) =>
      `${base} has moved ${plural(n, "commit")} ahead since this branch started. Conflicts, if any, abort the merge without changing anything.`,
    strategy: "Strategy",
    strategyNoFf: "Merge commit (keeps history, easy to revert)",
    strategySquash: "Squash into one commit",
    messageOptional: "Message (optional)",
    cleanupAfterMerge: "Remove the worktree and branch after merging",
    mergeAborted: (conflicts: string, base: string) =>
      `Merge aborted — nothing was changed. Conflicts in: ${conflicts}. Ask the agent to merge ${base} into this branch and resolve them, then try again.`,
    askAgentResolve: "Ask agent to resolve conflicts",
    merging: "Merging...",
    undoneWorktree: (branch: string) => `Merge undone. ${branch} is back as a worktree.`,
    undoneBase: (base: string) => `Merge undone. ${base} is back to how it was.`,
    mergedNote: ["Merged ", " into ", "."] as [string, string, string],
    undoing: "Undoing...",
    undoMerge: "Undo merge",
    dismiss: "Dismiss",

    // New worktree
    branchNameRequired: "Enter a branch name (e.g. feat/new-panel).",
    branchName: "Branch name",
    setupCommand: "Setup command (optional — review before running)",
    setupPlaceholder: "e.g. bun install && cp ../.env .env",
    creating: "Creating...",
    createWorktree: "Create Worktree",

    // Quick open
    quickOpenPlaceholder: "Quick open file by path (Ctrl+P)...",
    grepPlaceholder: "Search text across all files (Ctrl+Shift+F)...",
    grepTab: "Grep",
    noFiles: "No matching files found.",
    typeTwoChars: "Type at least 2 characters to search across the worktree.",
    searching: "Searching...",
    noMatchesFor: (q: string) => `No matches for "${q}".`,

    // Notifications
    notifyWorktreeFallback: "worktree",
    notifyWaiting: "An agent is waiting for you.",
    notifyFailed: "A session exited with an error.",
    notifyFinished: (label: string) => `Finished (${label}).`,
};

const ko: typeof en = {
    addShort: "추가",
    refreshReposTitle: "프로젝트 및 워크트리 새로고침",
    addRepoTitle: "폴더 또는 Git 프로젝트 열기",
    statusWaiting: (n: number) => `확인 필요 ${n}`,
    statusFailed: (n: number) => `실패 ${n}`,
    statusWorking: (n: number) => `작업 중 ${n}`,
    openFolder: "폴더 열기",
    openFolderOrGit: "폴더 또는 Git 프로젝트 열기",
    openingFolder: "폴더 선택 창을 기다리는 중…",
    loadingFolder: (name: string) => `"${name}" 읽는 중… (Git 상태 확인)`,
    pickFolderDialogTitle: "폴더 또는 Git 프로젝트 열기",
    removedFromList: (name: string) => `"${name}"을(를) 목록에서 제거했습니다. 디스크의 파일은 그대로입니다.`,
    creatingWorktreeHint: "Git이 새 워크트리에 파일을 체크아웃하는 중입니다. 큰 저장소는 몇 초 걸릴 수 있습니다.",
    cmdMeasureLatency: "터미널 입력 지연 측정",
    latencyNeedsTerminal: "먼저 터미널 모드에서 셸 탭을 열고, 빈 프롬프트 상태에서 측정을 실행하세요.",
    latencyRunning: "터미널 입력 지연을 측정하는 중…",
    latencyResult: (r: { samples: number; missed: number; medianMs: number; maxMs: number; rpcMedianMs: number }) =>
      `입력한 글자 → 화면 표시: 중앙값 ${r.medianMs}ms, 최대 ${r.maxMs}ms (${r.samples}회 중 ${r.samples - r.missed}회 확인, 내부 요청 ${r.rpcMedianMs}ms). 화면 캡처 지연은 포함되지 않습니다.`,
    modelSetupUseCodex: "이 PC에는 Codex가 이미 로그인되어 있습니다. 바로 그쪽으로 대화할 수 있습니다.",
    modelSetupSwitchCodex: "manta·codex로 전환",
    engineNativeConnected: (sources: string) => `연결됨 · ${sources}`,
    engineNativeMissing: "연결된 모델 없음",
    engineCodexReady: "Codex CLI · 로그인됨",
    engineCodexSignIn: "Codex CLI · 로그인 필요 (codex login 실행)",
    engineCodexMissing: "Codex CLI 미설치",
    engineAgyReady: "Antigravity(agy) · 설치됨",
    engineAgyMissing: "Antigravity(agy) 미설치",
    engineGroupManta: "Manta 경유",
    engineGroupDirect: "에이전트 직접 연결",
    engineInstalled: (name: string) => `${name} · 설치됨`,
    engineMissing: (name: string) => `${name} 미설치`,
    modeLabel: { plan: "PLAN · 읽기 전용", build: "BUILD · 수정 허용", yolo: "YOLO · 승인 없이 실행" },
    modeSelectTitle: "이 세션이 묻지 않고 할 수 있는 일입니다. 첫 메시지 전에 정하며, 그 뒤에는 바꿀 수 없습니다.",
    modeLockedTitle: "이 세션의 권한 모드입니다. 대화를 시작할 때 고정됐습니다. 다른 모드를 쓰려면 새 채팅을 여세요.",
    yoloConfirm:
      "YOLO는 이 세션 내내 에이전트가 묻지 않고 어떤 명령이든 실행하고 어떤 파일이든 바꾸게 합니다. 나중에 끌 수 없고, 끄려면 새 채팅을 열어야 합니다.\n\n망가져도 되는 프로젝트에서만 쓰세요. 계속할까요?",
    statusTab: "현황",
    pendingTitle: (n: number) => `승인 대기: 규칙 변경 제안 ${n}건`,
    proposalRemove: (id: string) => `규칙 ${id} 삭제`,
    proposalReason: "제안 이유",
    approve: "승인",
    reject: "거절",
    scopeGlobal: "내 모든 프로젝트",
    scopeProject: "이 프로젝트",
    sessionsTitle: "이 프로젝트의 세션",
    sessionThis: "이 폴더",
    sessionUnregistered: "등록 안 된 세션",
    sessionUnregisteredHint: "같은 저장소의 다른 폴더에서 커밋 안 된 작업을 발견함",
    sessionFiles: (n: number) => `변경 파일 ${n}개`,
    sessionIdle: (m: number) => (m < 1 ? "방금 활동" : `${m}분 전 활동`),
    sessionStale: "오래됨, 중단된 것으로 보임",
    rulesTitle: (n: number) => `규칙 (${n})`,
    ruleWhy: "이유",
    ruleGuideline: "지침",
    ruleChecked: "자동 검사",
    recordsTitle: "생각 기록",
    overlapNotice: (n: number) => `다른 세션 ${n}개가 이 프로젝트에서 작업 중입니다. 현황 탭을 확인하세요.`,
    thoughtsIntro:
      "세션마다 무엇을 원했고 무엇을 정했는지의 이력입니다. 프로젝트 밖 Manta 비공개 보관소에 있어 코드와 함께 커밋되지 않습니다.",
    thoughtsUnavailable: (why: string) =>
      why === "unsupported"
        ? "생각 기록은 Manta CLI가 관리하는 비공개 보관소에 저장되는데, 이 셸에서는 접근할 수 없습니다."
        : `생각 기록을 쓸 수 없습니다: ${why}`,
    thoughtsEmptyTitle: "아직 생각 기록이 없습니다",
    thoughtsEmptyBody:
      "작업 한 덩어리가 끝나면 채팅에서 ‘생각 기록 남기기’를 누르세요. 그 세션이 무엇을 원했는지, 무엇을 정했는지, 무엇을 뒤집었는지를 적어 둡니다. 다음 세션은 어느 엔진이든 대화 원문이 아니라 이 기록에서 시작합니다.",
    thoughtIntent: "의도",
    thoughtDecisions: "결정",
    thoughtReversed: "뒤집은 것",
    thoughtResult: "결과",
    thoughtOpen: "남은 것",
    thoughtCommits: "커밋",
    thoughtPartlyReversed: "이후 일부가 뒤집힘:",
    saveThought: "생각 기록 남기기",
    saveThoughtTitle: "이 세션에게 무엇을 원했고 정했고 뒤집었는지 적게 해서 저장소에 저장합니다",
    thoughtRequestVisible: "이 대화의 생각 기록을 작성해 주세요.",
    thoughtSaving: "생각 기록을 작성하는 중…",
    thoughtSaved: (title: string) => `생각 기록 “${title}”을(를) 비공개 보관소에 저장했습니다 (프로젝트 폴더가 아닙니다).`,
    thoughtSaveFailed: "답변이 기록 형식이 아니어서 저장하지 않았습니다. 다시 시도해 주세요.",
    carryThoughts: (n: number) => `생각 기록 ${n}건에서 시작`,
    carryThoughtsTitle: "이 새 세션의 첫 메시지 앞에 프로젝트의 최근 생각 기록을 함께 보냅니다",
    withThoughts: "생각 기록 포함",
    engineStatusTitle: "이 채팅 엔진이 사용하는 계정 또는 모델",
    modelSetupTitle: "아직 연결된 모델이 없습니다",
    modelSetupBody:
      "Manta 기본 채팅은 모델이 연결되어야 답할 수 있습니다. ChatGPT로 로그인하거나 OpenAI·Anthropic·Gemini API 키를 등록하세요. 파일, 터미널, diff 검토는 모델 없이도 쓸 수 있습니다.",
    modelSetupStep: "Manta 터미널을 열고 /login 을 입력해 안내를 따르세요. 끝나면 돌아와 ‘다시 확인’을 누르세요.",
    modelSetupOpenTerminal: "Manta 터미널 열어 로그인하기",
    modelSetupRecheck: "다시 확인",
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

    // Shared
    cancel: "취소",
    close: "닫기",
    copy: "복사",
    copied: "복사됨",
    loading: "불러오는 중…",
    open: "열기",
    create: "만들기",
    merge: "병합",
    commit: "커밋",
    baseRef: "기준 브랜치 / ref",
    headCurrent: "HEAD (현재)",
    commitsFiles: (commits: number, files: number) => `커밋 ${commits}개 · 파일 ${files}개`,
    statusLabel: {
      failed: "실패",
      waiting: "확인 필요",
      working: "작업 중",
      done: "완료",
      idle: "",
    },
    presetLabel: {
      "manta-native": "manta (native)",
      "manta-agy": "manta (agy)",
      "manta-codex": "manta (codex)",
      agy: "Antigravity",
      codex: "Codex",
      claude: "Claude Code",
      opencode: "OpenCode",
      shell: "터미널",
    },
    presetDescription: {
      "manta-native": "Manta 자체 에이전트 · 내 API 키, ChatGPT 로그인 또는 로컬 모델 사용",
      "manta-agy": "Manta 화면에서 Antigravity 계정(agy)으로 실행",
      "manta-codex": "Manta 화면에서 Codex(ChatGPT) 계정으로 실행",
      agy: "Google Antigravity CLI 원래 화면 그대로",
      codex: "OpenAI Codex CLI 원래 화면 그대로",
      claude: "Anthropic Claude Code CLI 원래 화면 그대로",
      opencode: "OpenCode CLI 원래 화면 그대로",
      shell: "일반 셸 (에이전트 없음)",
    },

    // App shell & command palette
    updateAvailable: (latest: string, url: string) =>
      `새 Manta IDE 버전(${latest})이 출시되었습니다 — ${url || "GitHub Releases"}`,
    groupAgent: "에이전트",
    groupView: "보기",
    groupHelp: "도움말",
    groupSearch: "검색",
    groupInspector: "인스펙터",
    groupWorkspace: "프로젝트",
    groupTask: "작업",
    groupWorktree: "워크트리",
    groupSwitch: "전환",
    cmdLaunch: (label: string) => `${label} 실행`,
    cmdModeChat: "채팅 모드로 전환",
    cmdModeTerminal: "터미널(PTY) 모드로 전환",
    cmdEnvCheck: "환경 점검 (git, 에이전트 CLI)",
    cmdQuickOpen: "파일 빠르게 열기…",
    cmdSearchText: "전체 파일에서 텍스트 검색…",
    cmdSplit: "터미널 분할",
    cmdUnsplit: "터미널 분할 해제",
    cmdSplitTopBottom: "분할을 위/아래로 전환",
    cmdSplitLeftRight: "분할을 좌/우로 전환",
    cmdOpenChanges: "Git 변경사항 및 diff 열기",
    cmdOpenFiles: "파일 및 편집기 열기",
    cmdOpenPreview: "내장 웹 미리보기 열기",
    cmdToggleSidebar: "사이드바 표시/숨기기",
    cmdToggleInspector: "오른쪽 인스펙터 표시/숨기기",
    cmdAddRepo: "Git 저장소 또는 폴더 추가…",
    cmdRunTask: (name: string) => `${name} 실행`,
    cmdNewWorktreeIn: (repo: string) => `${repo}에 새 Git 워크트리 만들기…`,
    cmdFanoutIn: (repo: string) => `${repo}에서 여러 에이전트에게 작업 나눠 맡기기…`,
    folderHint: "폴더",
    palettePlaceholder: "명령, 워크트리, 에이전트 검색…",
    noCommands: "일치하는 명령이 없습니다.",

    // Sidebar
    newWorktreeTitle: "새 Git 워크트리",
    fanoutTitle: "여러 에이전트에게 같은 작업을 맡기고 결과 비교",
    removeRepoTitle: "목록에서 제거 (디스크의 파일은 삭제되지 않습니다)",
    compareTitle: "결과를 나란히 비교",
    fanoutRow: (n: number) => `에이전트 ${n}개 · 비교`,
    removeWorktreeTitle: "워크트리 제거",
    pillNew: "신규",

    // Toolbar
    tasksTitle: "프로젝트 작업 실행 (package.json / Cargo / Makefile / manta.json)",
    tasksHead: "프로젝트 작업",
    quickSearchTitle: "파일 빠르게 열기 / 전체 검색 (Ctrl+P / Ctrl+Shift+F)",
    hideInspector: "인스펙터 숨기기 (Ctrl+Shift+I)",
    showInspector: "인스펙터 표시 (Ctrl+Shift+I)",

    // Terminal
    launcherTitle: "에이전트 또는 터미널 실행",
    launcherSub: "워크트리마다 독립된 탭을 병렬로 띄워 대화형 PTY로 실행합니다.",
    launcherNoWorktree:
      "왼쪽 사이드바에서 Git 저장소나 폴더를 추가하면 워크트리와 병렬 에이전트를 관리할 수 있습니다.",
    processExited: (code: string) => `[프로세스가 종료되었습니다 (종료 코드 ${code})]`,
    findInTerminal: "터미널에서 찾기…",
    findInTerminalTitle: "터미널에서 찾기 (Ctrl+F)",
    prevMatch: "이전 결과",
    nextMatch: "다음 결과",
    closeEsc: "닫기 (Esc)",
    renameTabTitle: "더블클릭하여 탭 이름 변경",
    splitTag: "분할",
    restartSession: "종료된 세션 다시 시작",
    closeTab: "탭 닫기 (Ctrl+Shift+W)",
    switchSplitTopBottom: "위/아래 분할로 전환",
    switchSplitLeftRight: "좌/우 분할로 전환",
    closeSplit: "분할 닫기 (Ctrl+Shift+\\)",
    splitTerminal: "터미널 분할 (Ctrl+Shift+\\)",
    unsplit: "분할 해제",
    split: "분할",

    // Chat
    closeThread: "채팅 닫기",
    restoredNote:
      "지난 세션에서 복원한 대화입니다. 에이전트는 새로 시작해 이 대화를 기억하지 못하니, 필요한 맥락은 다시 알려 주세요.",
    streaming: "응답 중",
    openMantaTerminal: "Manta 터미널 열기 (/login)",
    openShell: "셸 열기",
    backendTitle: "에이전트 백엔드",
    modeToggleTitle: "BUILD(자동 수정)와 PLAN(읽기 전용 분석) 전환",
    attachImage: "스크린샷 또는 이미지 첨부",
    removeAttachment: "첨부 제거",
    codeLabel: "코드",
    toolInput: "입력:",

    // Inspector
    refreshInspector: "인스펙터 새로고침",
    noActiveWorktree: "선택된 워크트리가 없습니다.",

    // Changes tab
    noTextDiff: "(텍스트 diff 없음)",
    noChangesVsBase: "(기준 브랜치 대비 변경 없음)",
    fileNowClean: "(변경사항이 없어졌습니다)",
    diffLoadError: (err: string) => `diff를 불러오지 못했습니다: ${err}`,
    committed: (msg: string) => `커밋 완료: ${msg}`,
    prCreated: (url: string) => `PR 생성 완료: ${url}`,
    plainFolderNote:
      "일반 폴더입니다 — Git 기능은 사용할 수 없습니다. 파일 탭에서 탐색하고 편집하세요.",
    askedAgentConflicts: "에이전트에게 병합 충돌 해결을 요청했습니다",
    mergedInto: (base: string) => `${base}에 병합했습니다`,
    pull: "풀",
    push: "푸시",
    pulled: "풀 완료",
    pushed: "푸시 완료",
    createPr: "PR 만들기",
    createPrTitle: "GitHub PR 만들기 (gh pr create)",
    nothingToMerge: (base: string) => `${base}에 병합할 내용이 없습니다`,
    mergeInto: (base: string) => `${base}에 병합`,
    prTitlePlaceholder: "PR 제목…",
    commitPlaceholderStaged: (n: number) => `커밋 메시지 (스테이징 ${n}개)…`,
    commitPlaceholderAll: "커밋 메시지 (스테이징한 파일이 없으면 전체 스테이징)…",
    stageAllTitle: "모든 변경사항 스테이징",
    diffScope: "diff 범위",
    filterChanges: "파일명 또는 경로 검색",
    filterScope: "검색은 목록에만 적용됩니다. 전체 스테이지와 커밋 대상은 그대로입니다.",
    uncommitted: "커밋 안 됨",
    vsBase: (base: string) => `${base} 대비`,
    vsBaseTitle: (base: string) => `${base}에서 갈라진 뒤 커밋된 변경사항`,
    noCommittedVsBase: (base: string) => `${base} 대비 커밋된 변경사항이 없습니다.`,
    workingTreeClean: "변경사항이 없습니다.",
    discard: "버리기",
    stageFileTitle: "파일 스테이징",
    unstageFileTitle: "스테이징 취소",
    discardTitle: "변경사항 버리기",
    reviewCommentSent: (file: string) => `${file} 리뷰 코멘트를 현재 에이전트에게 보냈습니다`,

    // Diff viewer
    diffHeader: "Git diff",
    clickLineHint: "줄을 클릭해 에이전트에게 코멘트 보내기",
    clickLineTitle: "클릭하면 현재 에이전트에게 보낼 리뷰 코멘트를 작성합니다",
    reviewPlaceholder: "현재 에이전트에게 보낼 리뷰 지시를 입력하세요…",
    selectChangedFile: "위에서 변경된 파일을 선택하면 diff를 볼 수 있습니다.",

    // Files tab
    fileReadError: (err: string) => `파일을 읽지 못했습니다: ${err}`,
    fileViewer: "파일 뷰어",
    truncated: "일부만 표시 (256KB)",
    edit: "편집",
    save: "저장",
    saving: "저장 중…",
    selectFile: "위에서 파일을 선택하면 내용을 보거나 편집할 수 있습니다.",

    // Preview tab
    previewUrlError: "미리보기에는 http:// 및 https:// 주소만 사용할 수 있습니다.",
    reloadPreview: "미리보기 새로고침",
    openInBrowser: "기본 브라우저에서 열기",
    previewFrameTitle: "Manta 실시간 미리보기",

    // Fan-out
    fanoutAgentLabel: (label: string) =>
      label.replace(/^Chat ·/, "채팅 ·").replace(/^Terminal ·/, "터미널 ·"),
    fanoutStartedSome: (started: number, total: number) =>
      `에이전트 ${total}개 중 ${started}개를 시작했습니다.`,
    fanoutHeading: "작업 나눠 맡기기",
    fanoutIntro:
      "공통 목표를 적고 필요하면 에이전트별 역할을 지정하세요. 각자 별도 작업본에서 작업하고, 결과를 비교해 원하는 부분을 병합할 수 있습니다.",
    prompt: "프롬프트",
    fanoutPromptPlaceholder: "예: 로그인 리디렉션 반복 문제를 고치고 회귀 테스트 추가",
    agentsPickTwo: "에이전트 (2개 이상 선택)",
    fanoutWorktrees: (n: number) => `워크트리 ${n}개`,
    fanoutStarting: (done: number, total: number) => `시작 중 ${done}/${total}…`,
    fanOutTo: (n: number) => `에이전트 ${n}개에게 맡기기`,

    // Compare
    pickChanges: "선택 병합",
    compareResults: "결과 비교",
    compareMergedBefore: "",
    compareMergedAfter: (n: number) =>
      ` 병합 완료. 나머지 시도 ${n}개(워크트리와 브랜치)를 제거할까요?`,
    removing: "제거 중…",
    yesDiscard: "네, 제거합니다",
    keep: "유지",
    discardOthers: "나머지 제거…",
    check: "검증",
    checkPlaceholder: "각 시도를 검증할 명령 (예: npm test)",
    runOnAllTitle: "각 시도의 워크트리에서 명령을 차례로 실행합니다",
    running: "실행 중…",
    runOnAll: "전체 실행",
    diffUnavailable: "(diff를 불러올 수 없음)",
    mergedPill: "병합됨",
    noComparison: "비교 불가",
    nUncommitted: (n: number) => `커밋 안 됨 ${n}`,
    runCheckTitle: "이 시도의 워크트리에서 검증 명령 실행",
    checking: "검증 중…",
    runCheck: "검증 실행",
    commitChangesTitle: "이 에이전트의 커밋되지 않은 작업을 커밋해 비교·병합할 수 있게 합니다",
    committing: "커밋 중…",
    commitChanges: "변경사항 커밋",
    mergeAnyway: "그래도 병합",
    mergeThisOne: "이 결과 병합",
    runningCheck: "검증 실행 중…",
    couldNotRun: (msg: string) => `실행하지 못했습니다: ${msg}`,
    checkResult: (timedOut: boolean, exitCode: number | null) =>
      timedOut ? "시간 초과" : exitCode === 0 ? "통과" : `실패 (종료 코드 ${exitCode ?? "?"})`,
    hideOutput: "출력 숨기기",
    showOutput: "출력 보기",
    noOutput: "(출력 없음)",
    nothingCommittedYet: "아직 커밋된 내용이 없습니다. 변경사항을 커밋하면 비교할 수 있습니다.",
    noCommittedYet: "아직 커밋된 변경사항이 없습니다.",
    selectFileDiff: "파일을 선택하면 diff를 볼 수 있습니다.",

    // Remove worktree
    removeWorktreeHeading: "Git 워크트리 제거",
    removeWtBefore: "",
    removeWtAfter: " 워크트리를 제거하고 그 안에서 실행 중인 에이전트 탭을 모두 닫을까요?",
    dirtyForceNote: (n: number) =>
      `이 워크트리에 커밋되지 않은 변경사항이 ${n}개 있습니다. 강제 제거를 켜면 함께 버려집니다.`,
    forceRemove: "강제 제거 (`git worktree remove --force`)",
    alsoDeleteBranchBefore: "",
    alsoDeleteBranchAfter: " 브랜치도 삭제",
    alreadyMerged: (base: string) => ` (이미 ${base}에 병합됨)`,
    unmergedBefore: (n: number, base: string) =>
      `이 브랜치의 커밋 ${n}개가 ${base}에 병합되지 않았으며, 브랜치와 함께 사라집니다. 나중에 복구하려면 다음 명령을 실행하세요: `,
    unmergedAfter: ". squash 병합한 작업도 여기서는 병합되지 않은 것으로 표시됩니다.",
    removeWorktree: "워크트리 제거",
    removeWorktreeAndBranch: "워크트리와 브랜치 제거",

    // Environment check
    envCheck: "환경 점검",
    envGitMissing: "Git을 찾지 못했습니다. 워크트리를 만들려면 Git이 필요합니다.",
    envNoAgent:
      "에이전트 CLI를 찾지 못했습니다. 아래에서 하나 이상 설치하거나, 일반 터미널에서 원하는 명령을 직접 실행하세요.",
    envRepair: "Manta CLI와 Pado 호환성 검사에 실패했습니다. Manta IDE를 다시 설치한 뒤 재검사해 주세요.",
    envAllGood: "필요한 도구가 모두 설치되어 있습니다. 워크트리를 만들고 에이전트를 실행해 보세요.",
    notFound: "찾을 수 없음",
    getIt: "받기",
    copyCommand: "명령 복사",
    checkAgain: "다시 점검",
    done: "완료",

    // Merge
    mergeSummaryBefore: (commits: number, files: number) =>
      `커밋 ${commits}개 · 파일 ${files}개를 `,
    mergeSummaryAfter: "에 병합합니다.",
    dirtyMergeNote: (n: number) =>
      `이 워크트리에 커밋되지 않은 변경사항이 ${n}개 있습니다. 병합하기 전에 커밋하거나 버리세요.`,
    behindNote: (base: string, n: number) =>
      `이 브랜치를 만든 뒤 ${base}에 커밋 ${n}개가 추가되었습니다. 충돌이 생기면 아무것도 바꾸지 않고 병합을 중단합니다.`,
    strategy: "방식",
    strategyNoFf: "병합 커밋 (히스토리 유지, 되돌리기 쉬움)",
    strategySquash: "하나의 커밋으로 squash",
    messageOptional: "메시지 (선택)",
    cleanupAfterMerge: "병합 후 워크트리와 브랜치 제거",
    mergeAborted: (conflicts: string, base: string) =>
      `병합을 중단했습니다 — 변경된 것은 없습니다. 충돌 파일: ${conflicts}. 에이전트에게 ${base} 브랜치를 이 브랜치로 병합해 충돌을 해결하도록 요청한 뒤 다시 시도하세요.`,
    askAgentResolve: "에이전트에게 충돌 해결 요청",
    merging: "병합 중…",
    undoneWorktree: (branch: string) =>
      `병합을 되돌렸습니다. ${branch} 브랜치를 워크트리로 복원했습니다.`,
    undoneBase: (base: string) => `병합을 되돌렸습니다. ${base} 브랜치를 이전 상태로 되돌렸습니다.`,
    mergedNote: ["", " 브랜치를 ", "에 병합했습니다."],
    undoing: "되돌리는 중…",
    undoMerge: "병합 되돌리기",
    dismiss: "닫기",

    // New worktree
    branchNameRequired: "브랜치 이름을 입력하세요 (예: feat/new-panel).",
    branchName: "브랜치 이름",
    setupCommand: "초기화 명령 (선택 — 실행 전에 내용을 확인하세요)",
    setupPlaceholder: "예: bun install && cp ../.env .env",
    creating: "만드는 중…",
    createWorktree: "워크트리 만들기",

    // Quick open
    quickOpenPlaceholder: "경로로 파일 빠르게 열기 (Ctrl+P)…",
    grepPlaceholder: "전체 파일에서 텍스트 검색 (Ctrl+Shift+F)…",
    grepTab: "텍스트",
    noFiles: "일치하는 파일이 없습니다.",
    typeTwoChars: "워크트리 전체를 검색하려면 2자 이상 입력하세요.",
    searching: "검색 중…",
    noMatchesFor: (q: string) => `"${q}"에 대한 결과가 없습니다.`,

    // Notifications
    notifyWorktreeFallback: "워크트리",
    notifyWaiting: "에이전트가 응답을 기다리고 있습니다.",
    notifyFailed: "세션이 오류로 종료되었습니다.",
    notifyFinished: (label: string) => `완료되었습니다 (${label}).`,
};

export type Strings = typeof en;

const MESSAGES: Record<UiLang, Strings> = { en, ko };

export function getStrings(lang: UiLang): Strings {
  return MESSAGES[lang];
}

// Module-level language store: every component reads the same language without prop threading.
let currentLang: UiLang = detectInitialLang();
const listeners = new Set<() => void>();

function applyDocumentLang(lang: UiLang): void {
  if (typeof document !== "undefined") document.documentElement.lang = lang;
}
applyDocumentLang(currentLang);

export function getLang(): UiLang {
  return currentLang;
}

export function setLang(lang: UiLang): void {
  if (lang === currentLang) return;
  currentLang = lang;
  saveLang(lang);
  applyDocumentLang(lang);
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Current language; re-renders the component when it changes. */
export function useLang(): UiLang {
  return useSyncExternalStore(subscribe, getLang, getLang);
}

/** Message table for the current language; re-renders the component when it changes. */
export function useStrings(): Strings {
  return MESSAGES[useLang()];
}

/** Non-hook access for event handlers and callbacks that run outside render. */
export function currentStrings(): Strings {
  return MESSAGES[currentLang];
}
