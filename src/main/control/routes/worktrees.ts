import type { IncomingMessage, ServerResponse } from "node:http";

import { searchWorktreeText } from "../../git/search";
import { discoverWorktreeTasks } from "../../git/tasks";
import type { ControlServerCallbacks } from "../server";
import { readJsonBody, sendJson } from "../http";

/** Handles `/v1/worktrees`, `/v1/tasks`, `/v1/search`, and `/v1/preview/*` Control API routes. */
export async function handleWorktreeAndPreviewRoutes(
  method: string,
  parsed: URL,
  req: IncomingMessage,
  res: ServerResponse,
  cb: ControlServerCallbacks,
): Promise<boolean> {
  const pathname = parsed.pathname;
  if (method === "GET" && pathname === "/v1/worktrees") {
    const repos = await cb.listRepos();
    sendJson(res, 200, { repos });
    return true;
  }

  if (method === "POST" && pathname === "/v1/worktrees") {
    const body = await readJsonBody(req);
    const repoPath = String(body.repoPath || "");
    const branchName = String(body.branchName || "");
    const baseRef = typeof body.baseRef === "string" ? body.baseRef : undefined;
    const createdPath = await cb.createWorktree({ repoPath, branchName, baseRef });
    cb.onStateChanged();
    sendJson(res, 200, { ok: true, createdPath });
    return true;
  }

  if (method === "DELETE" && pathname === "/v1/worktrees") {
    const body = await readJsonBody(req);
    await cb.removeWorktree(
      String(body.repoPath || ""),
      String(body.worktreePath || ""),
      Boolean(body.force),
      body.deleteBranch === "safe" || body.deleteBranch === "force" ? body.deleteBranch : "none",
    );
    cb.onStateChanged();
    sendJson(res, 200, { ok: true });
    return true;
  }

  // Merge a worktree branch into its base. Conflicts return 200 with `merged: false` and the
  // conflicting files; the merge is aborted so nothing changes.
  if (method === "POST" && pathname === "/v1/worktrees/merge") {
    const body = await readJsonBody(req);
    const worktreePath = String(body.worktreePath || "");
    if (!worktreePath) {
      sendJson(res, 400, { error: "Missing worktreePath" });
      return true;
    }
    const strategy = body.strategy === "squash" ? "squash" : "no-ff";
    const message = typeof body.message === "string" ? body.message : undefined;
    const result = await cb.mergeWorktree(worktreePath, strategy, message, Boolean(body.cleanup));
    cb.onStateChanged();
    sendJson(res, 200, { ok: true, ...result });
    return true;
  }

  if (method === "GET" && pathname === "/v1/tasks") {
    const wt = parsed.searchParams.get("worktreePath") || "";
    if (!wt) {
      sendJson(res, 400, { error: "Missing worktreePath query param" });
      return true;
    }
    sendJson(res, 200, { tasks: discoverWorktreeTasks(wt) });
    return true;
  }

  if (method === "GET" && pathname === "/v1/search") {
    const wt = parsed.searchParams.get("worktreePath") || "";
    const q = parsed.searchParams.get("q") || "";
    if (!wt || !q) {
      sendJson(res, 400, { error: "Missing worktreePath or q query param" });
      return true;
    }
    const matches = await searchWorktreeText(wt, q);
    sendJson(res, 200, { matches });
    return true;
  }

  if (method === "POST" && pathname === "/v1/preview/open") {
    const body = await readJsonBody(req);
    const targetUrl = String(body.url || "").trim();
    if (!/^https?:\/\/.+/.test(targetUrl)) {
      sendJson(res, 400, { error: "Preview URL must start with http:// or https://" });
      return true;
    }
    cb.onPreviewOpen?.(targetUrl);
    sendJson(res, 200, { ok: true, url: targetUrl });
    return true;
  }

  return false;
}
