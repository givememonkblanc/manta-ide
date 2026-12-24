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
    );
    cb.onStateChanged();
    sendJson(res, 200, { ok: true });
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
