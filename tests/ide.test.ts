import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { describe, expect, test } from "bun:test";

import {
  getGitDiff,
  getGitStatus,
  gitCommit,
  gitDiscard,
  gitStage,
  gitUnstage,
  listWorktreeDir,
  readWorktreeFile,
  resolveSafePath,
  writeWorktreeFile,
} from "../src/main/git/files";
import {
  detectBaseBranch,
  getBranchChanges,
  getBranchDiff,
  getBranchSummary,
} from "../src/main/git/branch";
import { mergeWorktree, undoMerge } from "../src/main/git/merge";
import { listAllWorktreeFiles, searchWorktreeText } from "../src/main/git/search";
import { discoverWorktreeTasks } from "../src/main/git/tasks";
import {
  createWorktree,
  detectWorktreeSetupScript,
  listRepoWorktrees,
  removeWorktree,
  resolveRepoRoot,
} from "../src/main/git/worktrees";
import { ChatManager } from "../src/main/chat/manager";
import { IdeControlServer } from "../src/main/control/server";
import { HubBridge } from "../src/main/hub/client";
import {
  buildUserPath,
  getConfigDir,
  resolveBinary,
  safeWritePrivateFile,
} from "../src/main/platform";
import { PtyManager } from "../src/main/pty/manager";
import { MediaStore } from "../src/main/remote/media";
import { MantaRemoteServer } from "../src/main/remote/server";
import { WorkspaceStore } from "../src/main/store";

function makeTempRepo(): string {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rustcode-ide-test-"));
  const repo = path.join(base, "demo-repo");
  fs.mkdirSync(repo, { recursive: true });
  execFileSync("git", ["init", "-b", "main", "-q"], { cwd: repo });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: repo });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repo });
  fs.writeFileSync(path.join(repo, "hello.txt"), "line1\nline2\n");
  execFileSync("git", ["add", "hello.txt"], { cwd: repo });
  execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: repo });
  return repo;
}

describe("git worktree & inspector backend", () => {
  test("removes a worktree with branch cleanup modes", async () => {
    const repo = makeTempRepo();
    const env = { ...process.env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@e.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@e.com" };
    const git = (dir: string, ...args: string[]) =>
      execFileSync("git", args, { cwd: dir, env }).toString().trim();
    try {
      await expect(removeWorktree(repo, repo, false, "none")).rejects.toThrow();
      await expect(removeWorktree(repo, repo, false, "bogus" as never)).rejects.toThrow();

      // Unmerged commit: safe mode refuses before closing terminals or removing anything.
      const wt = await createWorktree({ repoPath: repo, branchName: "feat/unmerged", baseRef: "main" });
      fs.writeFileSync(path.join(wt, "n.txt"), "n\n");
      git(wt, "add", "-A");
      git(wt, "commit", "-q", "-m", "work");
      const tip = git(wt, "rev-parse", "HEAD");
      let closed = 0;
      await expect(removeWorktree(repo, wt, false, "safe", () => { closed += 1; })).rejects.toThrow(/not merged/);
      expect(closed).toBe(0);
      expect(fs.existsSync(wt)).toBe(true);

      await removeWorktree(repo, wt, false, "none", () => { closed += 1; });
      expect(closed).toBe(1);
      expect(git(repo, "branch", "--list", "feat/unmerged")).toContain("feat/unmerged");
      git(repo, "worktree", "prune");

      const again = await createWorktree({ repoPath: repo, branchName: "feat/unmerged", baseRef: "main" });
      await removeWorktree(repo, again, false, "force");
      expect(git(repo, "branch", "--list", "feat/unmerged")).toBe("");
      git(repo, "branch", "recovered", tip);

      // Already merged: safe mode deletes the branch with the worktree.
      const merged = await createWorktree({ repoPath: repo, branchName: "feat/merged", baseRef: "main" });
      await removeWorktree(repo, merged, false, "safe");
      expect(fs.existsSync(merged)).toBe(false);
      expect(git(repo, "branch", "--list", "feat/merged")).toBe("");
    } finally {
      fs.rmSync(path.dirname(repo), { recursive: true, force: true });
    }
  });

  test("undoes a merge only while that is safe, restoring branch and worktree", async () => {
    const repo = makeTempRepo();
    const env = { ...process.env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@e.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@e.com" };
    const commitAll = (dir: string, msg: string) => {
      execFileSync("git", ["add", "-A"], { cwd: dir });
      execFileSync("git", ["commit", "-q", "-m", msg], { cwd: dir, env });
    };
    const git = (dir: string, ...args: string[]) => execFileSync("git", args, { cwd: dir, env }).toString().trim();
    const params = (r: Awaited<ReturnType<typeof mergeWorktree>>) => ({
      repoPath: r.repoPath!,
      base: r.base,
      branch: r.branch,
      preMergeHead: r.preMergeHead!,
      mergedHead: r.mergedHead!,
      branchTip: r.branchTip,
      worktreePath: r.worktreePath,
    });
    try {
      const initHead = git(repo, "rev-parse", "HEAD");
      const wt = await createWorktree({ repoPath: repo, branchName: "feat/undo", baseRef: "main" });
      fs.writeFileSync(path.join(wt, "a.txt"), "a\n");
      commitAll(wt, "add a");

      // Merge with cleanup, then undo: main is back, and the agent's branch and worktree return.
      const res = await mergeWorktree(wt, "no-ff", undefined, true);
      expect(fs.existsSync(path.join(repo, "a.txt"))).toBe(true);
      const out = await undoMerge(params(res));
      expect(out.undone).toBe(true);
      expect(git(repo, "rev-parse", "HEAD")).toBe(initHead);
      expect(fs.existsSync(path.join(repo, "a.txt"))).toBe(false);
      expect(git(repo, "branch", "--list", "feat/undo")).toContain("feat/undo");
      expect(fs.existsSync(path.join(wt, "a.txt"))).toBe(true);
      expect(out.restoredWorktreePath).toBe(wt);

      // Squash merge without cleanup undoes as well.
      const squash = await mergeWorktree(wt, "squash", "Add a", false);
      await undoMerge(params(squash));
      expect(git(repo, "rev-parse", "HEAD")).toBe(initHead);

      // Newer commits on main make it unsafe: refuse and change nothing.
      const res3 = await mergeWorktree(wt, "no-ff", undefined, false);
      fs.writeFileSync(path.join(repo, "later.txt"), "later\n");
      commitAll(repo, "later work");
      const after = git(repo, "rev-parse", "HEAD");
      await expect(undoMerge(params(res3))).rejects.toThrow(/new commits/);
      expect(git(repo, "rev-parse", "HEAD")).toBe(after);
      await expect(undoMerge({ ...params(res3), preMergeHead: "--hard" })).rejects.toThrow(/Invalid commit id/);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  test("merges a worktree branch, aborting cleanly on conflict", async () => {
    const repo = makeTempRepo();
    const env = { ...process.env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@e.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@e.com" };
    const commitAll = (dir: string, msg: string) => {
      execFileSync("git", ["add", "-A"], { cwd: dir });
      execFileSync("git", ["commit", "-q", "-m", msg], { cwd: dir, env });
    };
    const git = (dir: string, ...args: string[]) =>
      execFileSync("git", args, { cwd: dir, env }).toString().trim();
    try {
      await expect(mergeWorktree(repo, "no-ff", undefined, false)).rejects.toThrow();
      const wt = await createWorktree({ repoPath: repo, branchName: "feat/ok", baseRef: "main" });
      await expect(mergeWorktree(wt, "no-ff", undefined, false)).rejects.toThrow(/Nothing to merge/);
      await expect(mergeWorktree(wt, "rebase" as never, undefined, false)).rejects.toThrow();
      fs.writeFileSync(path.join(wt, "a.txt"), "a\n");
      await expect(mergeWorktree(wt, "no-ff", undefined, false)).rejects.toThrow(/uncommitted/);
      commitAll(wt, "add a");

      let closed = 0;
      const res = await mergeWorktree(wt, "no-ff", undefined, true, () => {
        closed += 1;
      });
      expect(res.merged).toBe(true);
      expect(res.cleaned).toBe(true);
      expect(closed).toBe(1);
      expect(fs.existsSync(path.join(repo, "a.txt"))).toBe(true);
      expect(fs.existsSync(wt)).toBe(false);
      expect(git(repo, "branch", "--list", "feat/ok")).toBe("");
      expect(git(repo, "log", "-1", "--pretty=%P").split(" ").length).toBe(2);
      git(repo, "branch", "recovered", res.branchTip!);

      const wt2 = await createWorktree({ repoPath: repo, branchName: "feat/squash", baseRef: "main" });
      fs.writeFileSync(path.join(wt2, "b.txt"), "1\n");
      commitAll(wt2, "b1");
      fs.writeFileSync(path.join(wt2, "b.txt"), "2\n");
      commitAll(wt2, "b2");
      expect((await mergeWorktree(wt2, "squash", "Add b", false)).merged).toBe(true);
      expect(git(repo, "log", "-1", "--pretty=%s")).toBe("Add b");
      expect(git(repo, "log", "-1", "--pretty=%P").split(" ").length).toBe(1);
      expect(fs.existsSync(wt2)).toBe(true);

      const wt3 = await createWorktree({ repoPath: repo, branchName: "feat/conflict", baseRef: "main" });
      fs.writeFileSync(path.join(wt3, "hello.txt"), "branch side\n");
      commitAll(wt3, "branch edit");
      fs.writeFileSync(path.join(repo, "hello.txt"), "main side\n");
      commitAll(repo, "main edit");
      const headBefore = git(repo, "rev-parse", "HEAD");
      let closedOnConflict = 0;
      const conflict = await mergeWorktree(wt3, "no-ff", undefined, true, () => {
        closedOnConflict += 1;
      });
      expect(conflict.merged).toBe(false);
      expect(conflict.conflicts).toEqual(["hello.txt"]);
      expect(closedOnConflict).toBe(0);
      expect(git(repo, "status", "--porcelain")).toBe("");
      expect(git(repo, "rev-parse", "HEAD")).toBe(headBefore);
      expect(fs.existsSync(wt3)).toBe(true);
    } finally {
      fs.rmSync(path.dirname(repo), { recursive: true, force: true });
    }
  });

  test("compares a worktree branch against its base after commits", async () => {
    const repo = makeTempRepo();
    try {
      const wt = await createWorktree({ repoPath: repo, branchName: "feat/cmp", baseRef: "main" });
      expect(await detectBaseBranch(repo)).toBeNull();
      expect(await getBranchSummary(repo)).toBeNull();
      expect(await detectBaseBranch(wt)).toBe("main");

      fs.writeFileSync(path.join(wt, "new.txt"), "hi\n");
      fs.appendFileSync(path.join(wt, "hello.txt"), "line3\n");
      execFileSync("git", ["add", "-A"], { cwd: wt });
      execFileSync("git", ["commit", "-q", "-m", "agent work"], {
        cwd: wt,
        env: { ...process.env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@e.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@e.com" },
      });

      // Uncommitted view is empty after the commit, branch view still shows the work.
      expect((await getGitStatus(wt)).length).toBe(0);
      expect(await getBranchSummary(wt)).toEqual({ base: "main", ahead: 1, behind: 0, files: 2 });
      const changes = await getBranchChanges(wt);
      expect(changes.map((c) => `${c.status}:${c.path}`).sort()).toEqual(["A:new.txt", "M:hello.txt"]);
      expect(await getBranchDiff(wt, "hello.txt")).toContain("+line3");

      // Advancing main shows up as behind, and does not leak into the branch diff.
      fs.writeFileSync(path.join(repo, "main-only.txt"), "x\n");
      execFileSync("git", ["add", "-A"], { cwd: repo });
      execFileSync("git", ["commit", "-q", "-m", "main moves"], {
        cwd: repo,
        env: { ...process.env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@e.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@e.com" },
      });
      expect((await getBranchSummary(wt))?.behind).toBe(1);
      expect((await getBranchChanges(wt)).some((c) => c.path === "main-only.txt")).toBe(false);

      // Option-like or unknown refs and path escapes are rejected.
      await expect(getBranchDiff(wt, undefined, "--output=/tmp/x")).rejects.toThrow();
      await expect(getBranchChanges(wt, "no-such-ref")).rejects.toThrow();
      await expect(getBranchDiff(wt, "../escape.txt")).rejects.toThrow();
    } finally {
      fs.rmSync(path.dirname(repo), { recursive: true, force: true });
    }
  });

  test("creates, lists, and removes child git worktrees safely", async () => {
    const repo = makeTempRepo();
    try {
      expect(await resolveRepoRoot(repo)).toBe(fs.realpathSync(repo));

      const wtPath = await createWorktree({
        repoPath: repo,
        branchName: "feat/ide-test",
        baseRef: "main",
      });
      expect(fs.existsSync(path.join(wtPath, "hello.txt"))).toBe(true);

      const state = await listRepoWorktrees(repo);
      expect(state.worktrees.length).toBe(2);
      expect(state.worktrees.some((w) => w.branch === "feat/ide-test")).toBe(true);

      // Refuses removing primary worktree.
      await expect(removeWorktree(repo, repo, true)).rejects.toThrow();

      await removeWorktree(repo, wtPath, false);
      const after = await listRepoWorktrees(repo);
      expect(after.worktrees.length).toBe(1);

      // Non-Git folder context + manta.json setup script detection
      const plainDir = fs.mkdtempSync(path.join(os.tmpdir(), "manta-folder-test-"));
      try {
        fs.writeFileSync(path.join(plainDir, "manta.json"), JSON.stringify({ setup: "echo SETUP_OK" }));
        expect(detectWorktreeSetupScript(plainDir)).toBe("echo SETUP_OK");
        const folderState = await listRepoWorktrees(plainDir);
        expect(folderState.isGit).toBe(false);
        expect(folderState.worktrees[0]?.branch).toBe("folder");
      } finally {
        fs.rmSync(plainDir, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(path.dirname(repo), { recursive: true, force: true });
    }
  });

  test("blocks path/symlink escapes (including symlink parent dirs) and handles Korean git filenames", async () => {
    const repo = makeTempRepo();
    const outsideDir = path.join(path.dirname(repo), "outside-dir");
    fs.mkdirSync(outsideDir, { recursive: true });
    const outside = path.join(outsideDir, "secret.txt");
    fs.writeFileSync(outside, "top-secret");
    fs.symlinkSync(outside, path.join(repo, "escape-link.txt"));
    fs.symlinkSync(outsideDir, path.join(repo, "escape-dir"));

    try {
      expect(() => resolveSafePath(repo, "../../etc/passwd")).toThrow();
      expect(() => resolveSafePath(repo, "escape-link.txt")).toThrow();
      // Creating a non-existent file through a symlinked parent directory MUST be rejected.
      expect(() => writeWorktreeFile(repo, "escape-dir/new-evil.txt", "boom")).toThrow();
      expect(fs.existsSync(path.join(outsideDir, "new-evil.txt"))).toBe(false);

      // Korean non-ASCII filename must survive git status / diff / stage unescaped.
      writeWorktreeFile(repo, "한글-테스트.txt", "만타 테스트\n");
      const krStatus = await getGitStatus(repo);
      expect(krStatus.some((c) => c.path === "한글-테스트.txt" && c.untracked)).toBe(true);
      expect(await getGitDiff(repo, "한글-테스트.txt")).toContain("+만타 테스트");
      await gitStage(repo, "한글-테스트.txt");
      expect(await getGitDiff(repo, "한글-테스트.txt")).toContain("+++ b/한글-테스트.txt");
      expect((await getGitStatus(repo)).some((c) => c.path === "한글-테스트.txt" && c.staged)).toBe(
        true,
      );
      await gitUnstage(repo, "한글-테스트.txt");
      await gitDiscard(repo, "한글-테스트.txt");

      // Modify tracked file + add untracked file
      fs.writeFileSync(path.join(repo, "hello.txt"), "line1\nline2-edited\n");
      fs.writeFileSync(path.join(repo, "new.txt"), "brand new\n");

      const entries = listWorktreeDir(repo);
      expect(entries.some((e) => e.name === "hello.txt")).toBe(true);

      const file = readWorktreeFile(repo, "hello.txt");
      expect(file.content).toContain("line2-edited");
      expect(file.truncated).toBe(false);

      const changes = await getGitStatus(repo);
      expect(changes.some((c) => c.path === "hello.txt")).toBe(true);
      expect(changes.some((c) => c.path === "new.txt" && c.untracked)).toBe(true);

      const modDiff = await getGitDiff(repo, "hello.txt");
      expect(modDiff).toContain("+line2-edited");

      const newDiff = await getGitDiff(repo, "new.txt");
      expect(newDiff).toContain("+brand new");

      // Safe inline file write + path escape rejection
      expect(() => writeWorktreeFile(repo, "../escape.txt", "bad")).toThrow();
      writeWorktreeFile(repo, "new.txt", "updated inline\n");
      expect(readWorktreeFile(repo, "new.txt").content).toBe("updated inline\n");

      // Stage, unstage, discard, and commit lifecycle
      await gitStage(repo, "new.txt");
      expect((await getGitStatus(repo)).some((c) => c.path === "new.txt" && c.staged)).toBe(true);
      await gitUnstage(repo, "new.txt");
      expect((await getGitStatus(repo)).some((c) => c.path === "new.txt" && c.untracked)).toBe(
        true,
      );
      await gitDiscard(repo, "new.txt");
      expect(fs.existsSync(path.join(repo, "new.txt"))).toBe(false);

      await gitStage(repo, "hello.txt");
      const commitOut = await gitCommit(repo, "test: update hello");
      expect(commitOut).toContain("test: update hello");
      expect((await getGitStatus(repo)).some((c) => c.path === "hello.txt")).toBe(false);
    } finally {
      fs.rmSync(path.dirname(repo), { recursive: true, force: true });
    }
  });
});

describe("real PTY manager", () => {
  test("spawns real PTY, writes stdin, resizes, captures output, and exits cleanly", async () => {
    let output = "";
    let lastSeq = 0;
    let exitCode: number | null = -1;
    let resolveDone!: () => void;
    const done = new Promise<void>((r) => {
      resolveDone = r;
    });

    const mgr = new PtyManager(
      (ev) => {
        expect(ev.seq).toBeGreaterThan(lastSeq);
        lastSeq = ev.seq;
        output += ev.data;
      },
      (ev) => {
        exitCode = ev.exitCode;
        resolveDone();
      },
    );

    const session = mgr.spawn(os.tmpdir(), "shell", 80, 24, ["/bin/sh"]);
    expect(session.running).toBe(true);

    mgr.resize(session.id, 100, 30);
    mgr.write(session.id, "echo PTY_IDE_OK && exit 0\n");

    await Promise.race([
      done,
      new Promise<never>((_, rej) =>
        setTimeout(() => rej(new Error(`PTY timed out; output=${output}`)), 6000),
      ),
    ]);

    const snap = mgr.getBuffer(session.id);
    expect(snap.buffer).toContain("PTY_IDE_OK");
    expect(snap.lastSeq).toBe(lastSeq);
    expect(output).toContain("PTY_IDE_OK");
    expect(exitCode).toBe(0);
    mgr.disposeAll();
  });
});

describe("localhost Agent Control API", () => {
  test("enforces Bearer auth and drives spawn/send/read/wait/handoff/preview/close over HTTP", async () => {
    const repo = makeTempRepo();
    let stateChanges = 0;
    let openedPreviewUrl = "";
    const mgr = new PtyManager(
      () => {},
      () => {},
    );
    const server = new IdeControlServer(
      mgr,
      {
        listRepos: async () => [await listRepoWorktrees(repo)],
        createWorktree,
        removeWorktree,
        mergeWorktree,
        onStateChanged: () => {
          stateChanges += 1;
        },
        onPreviewOpen: (u) => {
          openedPreviewUrl = u;
        },
      },
      null,
    );

    try {
      const { url, token } = await server.start();
      mgr.setExtraEnv({ MANTA_IDE_URL: url, RUSTCODE_IDE_URL: url, RUSTCODE_IDE_TOKEN: token });

      // Rejects unauthenticated requests.
      const unauth = await fetch(`${url}/v1/terminals`);
      expect(unauth.status).toBe(401);

      const authHeaders = {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      };

      // Preview URL validation (allows http, blocks file:/javascript:)
      const badPrev = await fetch(`${url}/v1/preview/open`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ url: "javascript:alert(1)" }),
      });
      expect(badPrev.status).toBe(400);
      const goodPrev = await fetch(`${url}/v1/preview/open`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ url: "http://localhost:5173/" }),
      });
      expect(goodPrev.status).toBe(200);
      expect(openedPreviewUrl).toBe("http://localhost:5173/");

      // Lists repos & worktrees.
      const wtRes = await fetch(`${url}/v1/worktrees`, { headers: authHeaders });
      expect(wtRes.status).toBe(200);
      const wtJson = (await wtRes.json()) as { repos: { name: string }[] };
      expect(wtJson.repos[0]?.name).toBe("demo-repo");

      // Merge route: validates input, merges a committed worktree branch, reports conflicts.
      const noPath = await fetch(`${url}/v1/worktrees/merge`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({}),
      });
      expect(noPath.status).toBe(400);
      const mwt = await createWorktree({ repoPath: repo, branchName: "feat/ctl-merge", baseRef: "main" });
      fs.writeFileSync(path.join(mwt, "ctl.txt"), "ctl\n");
      execFileSync("git", ["add", "-A"], { cwd: mwt });
      execFileSync("git", ["commit", "-q", "-m", "ctl work"], {
        cwd: mwt,
        env: { ...process.env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@e.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@e.com" },
      });
      const mergeRes = await fetch(`${url}/v1/worktrees/merge`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ worktreePath: mwt, strategy: "squash", message: "ctl merge", cleanup: true }),
      });
      expect(mergeRes.status).toBe(200);
      const mergeJson = (await mergeRes.json()) as { merged: boolean; cleaned: boolean; base: string };
      expect(mergeJson).toMatchObject({ merged: true, cleaned: true, base: "main" });
      expect(fs.existsSync(path.join(repo, "ctl.txt"))).toBe(true);
      expect(fs.existsSync(mwt)).toBe(false);

      // Spawns a real PTY with injected env vars, sends a command, and waits via /wait regex.
      const spawnRes = await fetch(`${url}/v1/terminals/spawn`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ worktreePath: repo, preset: "shell", command: ["/bin/sh"] }),
      });
      expect(spawnRes.status).toBe(200);
      const { session } = (await spawnRes.json()) as { session: { id: string } };
      expect(session.id).toBeTruthy();

      const waitPromise = fetch(
        `${url}/v1/terminals/${encodeURIComponent(session.id)}/wait`,
        {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ pattern: "CTL_API_OK http://127\\.0\\.0\\.1:", timeoutMs: 5000 }),
        },
      );

      const sendRes = await fetch(
        `${url}/v1/terminals/${encodeURIComponent(session.id)}/send`,
        {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ text: "echo CTL_API_OK $MANTA_IDE_URL\n" }),
        },
      );
      expect(sendRes.status).toBe(200);

      const waitRes = await waitPromise;
      expect(waitRes.status).toBe(200);
      const waitJson = (await waitRes.json()) as { matched: boolean; output: string };
      expect(waitJson.matched).toBe(true);
      expect(waitJson.output).toContain("CTL_API_OK");
      expect(waitJson.output).toContain(url);

      // Rejects handing off raw scrollback into an interactive 'shell' preset.
      const badHandoff = await fetch(`${url}/v1/terminals/handoff`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          fromSessionId: session.id,
          worktreePath: repo,
          preset: "shell",
          note: "unsafe",
        }),
      });
      expect(badHandoff.status).toBe(400);

      // Handoff writes context to a 0600 temp file and transfers cleanly to session B.
      const handoffRes = await fetch(`${url}/v1/terminals/handoff`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          fromSessionId: session.id,
          worktreePath: repo,
          preset: "shell",
          command: ["/bin/sh"],
          note: "echo HANDOFF_TARGET_OK",
        }),
      });
      expect(handoffRes.status).toBe(200);
      const handoffJson = (await handoffRes.json()) as {
        session: { id: string };
        contextFile: string;
        handedOffChars: number;
      };
      expect(handoffJson.session.id).not.toBe(session.id);
      expect(handoffJson.handedOffChars).toBeGreaterThan(20);
      expect(fs.existsSync(handoffJson.contextFile)).toBe(true);
      expect(fs.statSync(handoffJson.contextFile).mode & 0o777).toBe(0o600);
      fs.unlinkSync(handoffJson.contextFile);

      const closeRes = await fetch(
        `${url}/v1/terminals/${encodeURIComponent(session.id)}/close`,
        { method: "POST", headers: authHeaders },
      );
      expect(closeRes.status).toBe(200);
      expect(stateChanges).toBeGreaterThanOrEqual(3);
    } finally {
      server.stop();
      mgr.disposeAll();
      fs.rmSync(path.dirname(repo), { recursive: true, force: true });
    }
  });
});

describe("WorkspaceStore & HubBridge", () => {
  test("WorkspaceStore persists with 0600 permissions and recovers from corrupt JSON", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manta-store-test-"));
    const stateFile = path.join(dir, "state.json");
    try {
      const store = new WorkspaceStore(stateFile);
      expect(store.load().repoPaths).toEqual([]);
      store.save({
        repoPaths: [dir],
        hubUrl: "http://127.0.0.1:7700",
        hubToken: "secret-hub-tok",
        layout: { sidebarWidth: 300, inspectorTab: "preview" },
      });

      expect(fs.statSync(stateFile).mode & 0o777).toBe(0o600);
      const loaded = store.load();
      expect(loaded.repoPaths).toEqual([dir]);
      expect(loaded.hubToken).toBe("secret-hub-tok");
      expect(loaded.layout?.inspectorTab).toBe("preview");

      // Corrupt JSON falls back cleanly without throwing.
      fs.writeFileSync(stateFile, "{corrupt-json", "utf8");
      const recovered = store.load();
      expect(recovered.repoPaths).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("HubBridge sends Bearer auth, handles 404/200 screens, commands, chat, and help resolve", async () => {
    let seenAuth = "";
    let resolvedHelp = false;
    const srv = http.createServer((req, res) => {
      seenAuth = req.headers.authorization || "";
      if (req.url === "/api/devices") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify([
            {
              capabilities: {
                node_id: "n1",
                name: "home-pc",
                kind: "desktop",
                os: "linux",
                arch: "x86_64",
                tags: [],
                screen_width: 1920,
                screen_height: 1080,
                has_screen: true,
                has_shell: true,
              },
              online: true,
              leased_by: null,
              screen_version: 1,
            },
          ]),
        );
        return;
      }
      if (req.url === "/api/devices/missing/screen") {
        res.writeHead(404);
        res.end();
        return;
      }
      if (req.url === "/api/devices/n1/screen") {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(Buffer.from("PNGDATA"));
        return;
      }
      if (req.url === "/api/devices/n1/command" && req.method === "POST") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, output: "clicked" }));
        return;
      }
      if (req.url === "/api/devices/n1/help/resolve" && req.method === "POST") {
        resolvedHelp = true;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.url === "/api/chat" && req.method === "POST") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ sender: "agy", device: "home-pc", text: "ok", tool_events: [] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const addr = srv.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to bind mock hub");

    try {
      const hub = new HubBridge({ url: `http://127.0.0.1:${addr.port}/`, token: "tok123" });
      const devs = await hub.listDevices();
      expect(seenAuth).toBe("Bearer tok123");
      expect(devs[0]?.capabilities.name).toBe("home-pc");

      expect(await hub.getScreenDataUrl("missing")).toBeNull();
      const dataUrl = await hub.getScreenDataUrl("n1");
      expect(dataUrl).toBe(`data:image/png;base64,${Buffer.from("PNGDATA").toString("base64")}`);

      const cmdRes = await hub.sendCommand("n1", { action: "click", x: 10, y: 20, button: "left" });
      expect(cmdRes.ok).toBe(true);

      const chatRes = await hub.postChat("home-pc", "hi");
      expect(chatRes.text).toBe("ok");

      await hub.resolveHelp("n1");
      expect(resolvedHelp).toBe(true);
    } finally {
      srv.close();
    }
  });
});

describe("Workspace Search, Task Discovery & PTY Rename/Restart", () => {
  test("lists files, searches text in both Git and plain folders, and discovers project tasks", async () => {
    const repo = makeTempRepo();
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), "manta-search-plain-"));
    try {
      // Git repo search + task discovery
      fs.writeFileSync(path.join(repo, "Cargo.toml"), "[workspace]\nmembers = []\n");
      fs.writeFileSync(
        path.join(repo, "package.json"),
        JSON.stringify({ scripts: { dev: "vite", build: "tsc" } }),
      );
      fs.writeFileSync(
        path.join(repo, "manta.json"),
        JSON.stringify({ tasks: [{ name: "smoke", command: "echo SMOKE" }] }),
      );
      fs.writeFileSync(path.join(repo, "Makefile"), "check:\n\techo ok\n");

      const files = listAllWorktreeFiles(repo);
      expect(files).toContain("hello.txt");
      expect(files).toContain("Cargo.toml");

      const gitHits = await searchWorktreeText(repo, "line2");
      expect(gitHits.some((h) => h.relPath === "hello.txt" && h.line === 2)).toBe(true);

      // Untracked newly created files must also be found immediately by Ctrl+Shift+F search.
      writeWorktreeFile(repo, "신규-미추적.txt", "first\nUNTRACKED_NEEDLE\n");
      const untrackedHits = await searchWorktreeText(repo, "untracked_needle");
      expect(untrackedHits.some((h) => h.relPath === "신규-미추적.txt" && h.line === 2)).toBe(true);

      const tasks = discoverWorktreeTasks(repo);
      expect(tasks.some((t) => t.source === "manta" && t.name === "smoke")).toBe(true);
      expect(tasks.some((t) => t.source === "package.json" && t.name === "build")).toBe(true);
      expect(tasks.some((t) => t.source === "cargo" && t.name === "cargo test")).toBe(true);
      expect(tasks.some((t) => t.source === "Makefile" && t.name === "make check")).toBe(true);

      // Plain non-Git folder fallback search
      fs.writeFileSync(path.join(plain, "notes.md"), "alpha\nMANTA_FIND_ME\nomega\n");
      const plainHits = await searchWorktreeText(plain, "manta_find_me");
      expect(plainHits.length).toBe(1);
      expect(plainHits[0]?.relPath).toBe("notes.md");
      expect(plainHits[0]?.line).toBe(2);
    } finally {
      fs.rmSync(path.dirname(repo), { recursive: true, force: true });
      fs.rmSync(plain, { recursive: true, force: true });
    }
  });

  test("renames and restarts PTY sessions cleanly", () => {
    const mgr = new PtyManager(
      () => {},
      () => {},
    );
    try {
      const s1 = mgr.spawn(os.tmpdir(), "shell", 80, 24, ["/bin/sh"]);
      const renamed = mgr.rename(s1.id, "auth-agent");
      expect(renamed?.title).toBe("auth-agent");

      const s2 = mgr.restart(s1.id);
      expect(s2.id).not.toBe(s1.id);
      expect(s2.title).toBe("auth-agent");
      expect(mgr.getSession(s1.id)).toBeNull();
      expect(mgr.getSession(s2.id)?.running).toBe(true);
    } finally {
      mgr.disposeAll();
    }
  });
});

describe("Hapi Mode: MantaRemoteServer, MediaStore (display-image) & Peers", () => {
  test("serves Mobile PWA, enforces Bearer auth, streams media/PTYs, and bridges display-image & ping-peer", async () => {
    const repo = makeTempRepo();
    const imgPath = path.join(repo, "shot.png");
    const pngBytes = Buffer.from("FAKE_PNG_BYTES_12345");
    fs.writeFileSync(imgPath, pngBytes);
    fs.writeFileSync(path.join(repo, "bad.exe"), "nope");

    const mgr = new PtyManager(() => {}, () => {});
    const media = new MediaStore();
    const hub = new HubBridge({ url: "http://127.0.0.1:1", token: "" });
    const chat = new ChatManager((_thread, prompt, cb) => ({
      promise: (async () => {
        cb.onToolCall({ id: "t1", name: "git_status", status: "running", args: "{}" });
        cb.onToolCall({ id: "t1", name: "git_status", status: "completed", output: "clean" });
        cb.onTextDelta(`**Manta reply:** received \`${prompt}\``);
      })(),
      cancel: () => {},
    }));

    expect(() => media.addFile(path.join(repo, "bad.exe"))).toThrow();

    const remote = new MantaRemoteServer({
      pty: mgr,
      chat,
      media,
      hub,
      listRepos: async () => [await listRepoWorktrees(repo)],
      onStateChanged: () => {},
    });

    const ctl = new IdeControlServer(
      mgr,
      {
        listRepos: async () => [await listRepoWorktrees(repo)],
        createWorktree,
        removeWorktree,
        mergeWorktree,
        onStateChanged: () => {},
      },
      null,
      media,
    );

    try {
      const remoteSt = await remote.start(0);
      const ctlEp = await ctl.start();
      const remoteBase = `http://127.0.0.1:${remoteSt.port}`;
      const remoteAuth = { Authorization: `Bearer ${remoteSt.token}` };
      const ctlAuth = {
        Authorization: `Bearer ${ctlEp.token}`,
        "Content-Type": "application/json",
      };

      // Mobile PWA HTML is served on /
      const htmlRes = await fetch(`${remoteBase}/`);
      expect(htmlRes.status).toBe(200);
      expect(await htmlRes.text()).toContain("Manta Remote");

      // Unauthenticated API requests are blocked (401)
      expect((await fetch(`${remoteBase}/api/state`)).status).toBe(401);
      expect((await fetch(`${remoteBase}/api/media`)).status).toBe(401);

      // Agent calls `display-image` via Control API -> immediately served on Mobile Remote!
      const dispRes = await fetch(`${ctlEp.url}/v1/media/display`, {
        method: "POST",
        headers: ctlAuth,
        body: JSON.stringify({ filePath: imgPath, caption: "Live Build Preview" }),
      });
      expect(dispRes.status).toBe(200);
      const { item } = (await dispRes.json()) as { item: { id: string; caption: string } };
      expect(item.caption).toBe("Live Build Preview");

      const imgRes = await fetch(`${remoteBase}/api/media/${item.id}`, { headers: remoteAuth });
      expect(imgRes.status).toBe(200);
      expect(imgRes.headers.get("x-content-type-options")).toBe("nosniff");
      expect(Buffer.from(await imgRes.arrayBuffer()).equals(pngBytes)).toBe(true);

      // Mobile spawns a terminal, Control API lists it in /v1/peers and pings it!
      const spawnRes = await fetch(`${remoteBase}/api/terminals/spawn`, {
        method: "POST",
        headers: { ...remoteAuth, "Content-Type": "application/json" },
        body: JSON.stringify({ worktreePath: repo, preset: "shell", command: ["/bin/sh"] }),
      });
      expect(spawnRes.status).toBe(200);
      const { session } = (await spawnRes.json()) as { session: { id: string } };

      const peersRes = await fetch(`${ctlEp.url}/v1/peers`, { headers: ctlAuth });
      const { peers } = (await peersRes.json()) as { peers: Array<{ id: string }> };
      expect(peers.some((p) => p.id === session.id)).toBe(true);

      const pingRes = await fetch(`${ctlEp.url}/v1/peers/${encodeURIComponent(session.id)}/ping`, {
        method: "POST",
        headers: ctlAuth,
        body: JSON.stringify({ from: "reviewer", message: "PEER_PING_OK" }),
      });
      expect(pingRes.status).toBe(200);

      // Verify structured Web Chat threads work over Mobile Remote API too!
      const createChatRes = await fetch(`${remoteBase}/api/chat/threads`, {
        method: "POST",
        headers: { ...remoteAuth, "Content-Type": "application/json" },
        body: JSON.stringify({ worktreePath: repo, backend: "manta-agy", mode: "build" }),
      });
      expect(createChatRes.status).toBe(200);
      const { thread } = (await createChatRes.json()) as { thread: { id: string } };

      const sendChatRes = await fetch(
        `${remoteBase}/api/chat/threads/${encodeURIComponent(thread.id)}/send`,
        {
          method: "POST",
          headers: { ...remoteAuth, "Content-Type": "application/json" },
          body: JSON.stringify({ text: "hello web chat" }),
        },
      );
      expect(sendChatRes.status).toBe(200);
      await new Promise((r) => setTimeout(r, 80));

      const afterChat = chat.get(thread.id);
      expect(afterChat?.messages.length).toBe(2);
      expect(afterChat?.messages[1]?.content).toContain("hello web chat");
      expect(afterChat?.messages[1]?.toolCalls?.[0]?.status).toBe("completed");

      // Verify state endpoint shows live chat + terminal + inline media
      const stRes = await fetch(`${remoteBase}/api/state`, { headers: remoteAuth });
      const stJson = (await stRes.json()) as {
        chats: unknown[];
        terminals: unknown[];
        media: unknown[];
      };
      expect(stJson.chats.length).toBe(1);
      expect(stJson.terminals.length).toBe(1);
      expect(stJson.media.length).toBe(1);
    } finally {
      chat.disposeAll();
      remote.stop();
      ctl.stop();
      mgr.disposeAll();
      fs.rmSync(path.dirname(repo), { recursive: true, force: true });
    }
  });
});

describe("cross-platform helpers and Windows assets", () => {
  test("platform helpers resolve config/path/binary and write private files safely", () => {
    const cfg = getConfigDir("manta-ide");
    expect(cfg.endsWith("manta-ide")).toBe(true);

    const mergedPath = buildUserPath();
    expect(mergedPath.includes(path.join(".local", "bin"))).toBe(true);

    expect(resolveBinary(["nonexistent-manta-bin-xyz"])).toBe("nonexistent-manta-bin-xyz");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "manta-plat-test-"));
    try {
      const secretFile = path.join(tmpDir, "nested", "secret.json");
      safeWritePrivateFile(secretFile, '{"ok":true}');
      expect(fs.readFileSync(secretFile, "utf8")).toBe('{"ok":true}');
      if (process.platform !== "win32") {
        expect(fs.statSync(secretFile).mode & 0o777).toBe(0o600);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("bundles valid multi-size Windows .ico icon and launcher scripts", () => {
    const repoRoot = path.resolve(import.meta.dir, "..");
    const icoPath = path.join(repoRoot, "assets", "manta-icon.ico");
    const ico = fs.readFileSync(icoPath);
    // Valid ICO header: reserved=0x0000, type=0x0001 (ICO), imageCount>=4
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(4);

    for (const rel of [
      "install.ps1",
      "install.sh",
      "scripts/manta-ide.cmd",
      "scripts/manta-ctl.cmd",
      "scripts/install-win.ps1",
      "scripts/windows-installer.iss",
    ]) {
      const full = path.join(repoRoot, rel);
      expect(fs.existsSync(full)).toBe(true);
      expect(fs.readFileSync(full, "utf8").trim().length).toBeGreaterThan(20);
    }

    // Keep root PowerShell installer pure ASCII for Windows PowerShell 5.1 compatibility.
    const rootPs1 = fs.readFileSync(path.join(repoRoot, "install.ps1"), "utf8");
    expect(/^[\x00-\x7F]+$/.test(rootPs1)).toBe(true);
    expect(rootPs1).toContain("SHA256SUMS.txt");
    expect(rootPs1).toContain("Get-FileHash");

    const scoop = JSON.parse(
      fs.readFileSync(path.join(repoRoot, "bucket", "manta-ide.json"), "utf8"),
    ) as {
      license?: string;
      architecture?: { "64bit"?: { url?: string; hash?: string } };
      shortcuts?: unknown[];
    };
    expect(scoop.license).toBe("Apache-2.0");
    expect(scoop.architecture?.["64bit"]?.url).toMatch(/^https:\/\/github\.com\/givememonkblanc\/manta-ide\/releases\/download\/v/);
    expect(scoop.architecture?.["64bit"]?.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(Array.isArray(scoop.shortcuts) && scoop.shortcuts.length).toBeGreaterThan(0);
  });
});
