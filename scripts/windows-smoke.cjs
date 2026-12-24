// Test entry point for a disposable unpacked Windows build only.
const { app } = require("electron");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const root = fs.mkdtempSync(path.join(app.getPath("temp"), "manta-smoke-"));
const repo = path.join(root, "만타 예제");
fs.mkdirSync(repo);
app.setPath("userData", root);
for (const key of ["APPDATA", "LOCALAPPDATA", "USERPROFILE", "HOME"]) process.env[key] = root;
process.env.GIT_CONFIG_GLOBAL = path.join(root, "gitconfig");
delete process.env.MANTA_IDE_DEV_URL;
delete process.env.RUSTCODE_IDE_DEV_URL;
const git = (...args) => execFileSync("git", args, { cwd: repo, windowsHide: true });
git("init", "-q", "-b", "main");
fs.writeFileSync(path.join(repo, "한글 파일.txt"), "before\n");
git("add", ".");
git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "init");

async function checkWorkspace(dir) {
  const api = window.ide;
  const [state] = await api.addRepo(dir);
  if (!state.isGit || state.worktrees.length !== 1) throw Error("Missing primary worktree");
  const { createdPath, repos } = await api.createWorktree({ repoPath: dir, branchName: "ci/test" });
  if (!repos[0].worktrees.some(w => w.path === createdPath && w.branch === "ci/test")) {
    throw Error(JSON.stringify({ createdPath, listed: repos[0].worktrees.map(w => w.path) }));
  }
  await api.removeWorktree(dir, createdPath, false);
  const name = "한글 파일.txt";
  await api.writeFile(dir, name, "after\n");
  const diff = await api.gitDiff(dir, name);
  if (!(await api.gitStatus(dir)).some(c => c.path === name) ||
      !diff.includes("+++ b/" + name) || !diff.includes("+after")) throw Error("Git diff mismatch");
  let session = await api.spawnTerminal(dir, "shell", 100, 28);
  for (let i = 0; i < 2; i++) {
    if (i) session = await api.restartTerminal(session.id);
    const { id } = session;
    api.resizeTerminal(id, 110, 32);
    api.writeTerminal(id, "Write-Output ('MANTA_' + 'WIN_OK')\r");
    const deadline = Date.now() + 20000;
    while (!(await api.getTerminalBuffer(id)).buffer.includes("MANTA_WIN_OK")) {
      if (Date.now() >= deadline) throw Error("No PowerShell output");
      await new Promise(resolve => setTimeout(resolve, 150));
    }
  }
  await api.closeTerminal(session.id);
  if ((await api.listTerminals()).length) throw Error("Terminal still open");
  // Let ConPTY native handles finish closing before app.quit() tears down Electron.
  await new Promise(resolve => setTimeout(resolve, 250));
}

const finish = (error) => {
  if (error) {
    console.error(error);
    app.exit(1);
    return;
  }
  console.log("Windows desktop, Git and PowerShell passed");
  app.quit();
};
setTimeout(() => finish(Error("Desktop smoke test timed out")), 75000);
app.once("browser-window-created", (_, win) => {
  win.webContents.once("did-finish-load", () => {
    win.webContents.executeJavaScript(`(${checkWorkspace})(${JSON.stringify(repo)})`)
      .then(() => finish(), finish);
  });
});
require("./dist/main/index.js");
