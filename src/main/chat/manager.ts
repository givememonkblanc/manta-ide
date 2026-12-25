import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type {
  ChatBackendId,
  ChatImageAttachment,
  ChatMessage,
  ChatMode,
  ChatStreamEvent,
  ChatThread,
  ChatToolCall,
  SharedMediaItem,
} from "../../shared/types";
import { resolveBinary, safeWritePrivateFile } from "../platform";
import { AcpChatClient } from "./acp-client";
import { runCliTurn } from "./cli-runner";

/** Bounds on what is written to disk: chat history must not grow without limit. */
const MAX_SAVED_THREADS = 50;
const MAX_SAVED_MESSAGES = 500;
const MAX_SAVED_IMAGE_CHARS = 200_000;
const MAX_SAVED_TOOL_OUTPUT = 4_000;

export type CustomTurnRunner = (
  thread: ChatThread,
  prompt: string,
  cb: { onTextDelta: (d: string) => void; onToolCall: (tc: ChatToolCall) => void },
) => { promise: Promise<void>; cancel: () => void };

function resolveMantaBin(): string {
  return resolveBinary(["manta", "rustcode"]);
}

/**
 * Manages modern web-style structured AI chat threads across Desktop Manta IDE & Mobile Remote PWA.
 */
export class ChatManager {
  private readonly threads = new Map<string, ChatThread>();
  private readonly acpClients = new Map<string, AcpChatClient>();
  private readonly activeCancels = new Map<string, () => void>();
  private readonly listeners = new Set<(ev: ChatStreamEvent) => void>();
  private extraEnv: Record<string, string> = {};
  private customRunner?: CustomTurnRunner;

  /**
   * `storePath` is the file history is saved to and loaded from; omit it to keep chats in memory only.
   */
  constructor(
    customRunner?: CustomTurnRunner,
    private readonly storePath?: string,
  ) {
    this.customRunner = customRunner;
    if (storePath) this.load(storePath);
  }

  private load(file: string): void {
    let raw: { threads?: unknown };
    try {
      raw = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return; // missing or corrupt: start empty
    }
    if (!Array.isArray(raw.threads)) return;
    for (const item of raw.threads as ChatThread[]) {
      if (!item || typeof item.id !== "string" || typeof item.worktreePath !== "string") continue;
      if (!fs.existsSync(item.worktreePath)) continue; // its worktree is gone
      const messages: ChatMessage[] = (Array.isArray(item.messages) ? item.messages : []).map((m) => {
        if (!m.streaming) return { ...m, streaming: false };
        // A reply that was being written when the app stopped: close it off with an explanation.
        // (A note in the text, not `error`: the UI treats `error` as a login problem.)
        return {
          ...m,
          streaming: false,
          content: `${m.content ? `${m.content}\n\n` : ""}*Interrupted — the app was closed while this reply was being written.*`,
        };
      });
      this.threads.set(item.id, {
        id: item.id,
        worktreePath: item.worktreePath,
        title: item.title || "Chat",
        backend: item.backend || "manta-native",
        mode: item.mode || "build",
        busy: false,
        createdAt: item.createdAt || 0,
        messages,
        // The agent process is new, so it does not remember this conversation.
        restored: true,
      });
    }
  }

  /** Writes history to disk. Called after structural changes and finished turns, never per token. */
  private persist(): void {
    if (!this.storePath) return;
    try {
      const threads = Array.from(this.threads.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, MAX_SAVED_THREADS)
        .map((t) => ({
          id: t.id,
          worktreePath: t.worktreePath,
          title: t.title,
          backend: t.backend,
          mode: t.mode,
          createdAt: t.createdAt,
          messages: t.messages.slice(-MAX_SAVED_MESSAGES).map((m) => ({
            ...m,
            streaming: m.streaming,
            // Big inline images would bloat the file; keep small ones only.
            images: m.images?.filter((im) => im.dataUrl.length <= MAX_SAVED_IMAGE_CHARS),
            toolCalls: m.toolCalls?.map((tc) => ({
              ...tc,
              output: tc.output && tc.output.length > MAX_SAVED_TOOL_OUTPUT ? `${tc.output.slice(0, MAX_SAVED_TOOL_OUTPUT)}…` : tc.output,
            })),
          })),
        }));
      // Write-then-rename so a crash mid-write cannot leave a truncated history file.
      const tmp = `${this.storePath}.tmp`;
      safeWritePrivateFile(tmp, JSON.stringify({ version: 1, threads }));
      fs.renameSync(tmp, this.storePath);
    } catch {
      // Losing history must never break chatting.
    }
  }

  setExtraEnv(env: Record<string, string>): void {
    this.extraEnv = { ...env };
  }

  onEvent(cb: (ev: ChatStreamEvent) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(ev: ChatStreamEvent): void {
    for (const l of this.listeners) l(ev);
  }

  list(worktreePath?: string): ChatThread[] {
    const all = Array.from(this.threads.values());
    const filtered = worktreePath
      ? all.filter((t) => path.resolve(t.worktreePath) === path.resolve(worktreePath))
      : all;
    return filtered.map((t) => this.cloneThread(t));
  }

  get(threadId: string): ChatThread | null {
    const t = this.threads.get(threadId);
    return t ? this.cloneThread(t) : null;
  }

  create(
    worktreePath: string,
    backend: ChatBackendId = "manta-native",
    mode: ChatMode = "build",
    title?: string,
  ): ChatThread {
    const id = `chat_${crypto.randomBytes(5).toString("hex")}`;
    const count = this.list(worktreePath).length + 1;
    const thread: ChatThread = {
      id,
      worktreePath: path.resolve(worktreePath),
      title: title?.trim() || `Chat ${count}`,
      backend,
      mode,
      busy: false,
      createdAt: Date.now(),
      messages: [],
    };
    this.threads.set(id, thread);
    this.persist();
    const snap = this.cloneThread(thread);
    this.emit({ type: "thread-updated", threadId: id, thread: snap });
    return snap;
  }

  setMode(threadId: string, mode: ChatMode): ChatThread | null {
    const t = this.threads.get(threadId);
    if (!t) return null;
    t.mode = mode;
    this.acpClients.get(threadId)?.setMode(mode);
    this.persist();
    const snap = this.cloneThread(t);
    this.emit({ type: "thread-updated", threadId, thread: snap });
    return snap;
  }

  attachMediaToActiveThread(item: SharedMediaItem, dataUrl: string): void {
    // Attach agent-emitted `display-image` inline to the currently busy thread (or most recent thread).
    const all = Array.from(this.threads.values());
    const target = all.find((t) => t.busy) ?? all[all.length - 1];
    if (!target) return;
    const lastAssistant = [...target.messages].reverse().find((m) => m.role === "assistant");
    const attachment: ChatImageAttachment = {
      id: item.id,
      fileName: item.fileName,
      caption: item.caption,
      dataUrl,
    };
    if (lastAssistant) {
      lastAssistant.images = [...(lastAssistant.images ?? []), attachment];
    } else {
      target.messages.push({
        id: `msg_${crypto.randomBytes(4).toString("hex")}`,
        role: "assistant",
        content: item.caption || item.fileName,
        createdAt: Date.now(),
        images: [attachment],
      });
    }
    this.emit({ type: "thread-updated", threadId: target.id, thread: this.cloneThread(target) });
  }

  async send(
    threadId: string,
    text: string,
    images: ChatImageAttachment[] = [],
  ): Promise<ChatThread> {
    const thread = this.threads.get(threadId);
    if (!thread) throw new Error(`Unknown chat thread: ${threadId}`);
    if (thread.busy) throw new Error("This chat thread is already generating a response.");

    const cleanText = text.trim();
    if (!cleanText && images.length === 0) {
      throw new Error("Message cannot be empty.");
    }

    // Auto-title the thread from the first user prompt.
    if (thread.messages.length === 0 && cleanText) {
      thread.title = cleanText.slice(0, 36) + (cleanText.length > 36 ? "…" : "");
    }

    const userMsg: ChatMessage = {
      id: `msg_${crypto.randomBytes(4).toString("hex")}`,
      role: "user",
      content: cleanText,
      createdAt: Date.now(),
      images: images.length > 0 ? images : undefined,
    };
    const assistantMsg: ChatMessage = {
      id: `msg_${crypto.randomBytes(4).toString("hex")}`,
      role: "assistant",
      content: "",
      createdAt: Date.now(),
      streaming: true,
      toolCalls: [],
    };
    thread.messages.push(userMsg, assistantMsg);
    thread.busy = true;
    this.persist(); // the prompt is saved right away, so a crash mid-turn does not lose it
    this.emit({ type: "thread-updated", threadId, thread: this.cloneThread(thread) });

    const onTextDelta = (delta: string) => {
      assistantMsg.content += delta;
      this.emit({ type: "message-delta", threadId, messageId: assistantMsg.id, delta });
    };

    const onToolCall = (tc: ChatToolCall) => {
      const list = assistantMsg.toolCalls ?? [];
      const existing = list.findIndex((x) => x.id === tc.id);
      if (existing >= 0) {
        list[existing] = {
          ...list[existing],
          ...tc,
          args: tc.args ?? list[existing].args,
          output: tc.output ?? list[existing].output,
        };
      } else {
        list.push(tc);
      }
      assistantMsg.toolCalls = list;
      this.emit({ type: "tool-call", threadId, messageId: assistantMsg.id, toolCall: tc });
    };

    try {
      const promptWithMode =
        thread.mode === "plan"
          ? `[PLAN MODE — read-only analysis, do not edit files]\n${cleanText}`
          : cleanText;

      if (this.customRunner) {
        const handle = this.customRunner(thread, promptWithMode, { onTextDelta, onToolCall });
        this.activeCancels.set(threadId, handle.cancel);
        await handle.promise;
      } else if (thread.backend === "manta-agy" || thread.backend === "manta-native") {
        let client = this.acpClients.get(threadId);
        if (!client || !client.isAlive()) {
          const cmd =
            thread.backend === "manta-agy" ? resolveBinary(["agy"]) : resolveMantaBin();
          const directAgy = thread.backend === "manta-agy";
          const args = directAgy ? ["acp"] : ["--backend", "native", "acp"];
          const env = directAgy ? this.extraEnv : { ...this.extraEnv, MANTA_REMORA_CLIENT: "ide" };
          client = new AcpChatClient(cmd, args, thread.worktreePath, thread.mode, env, directAgy);
          this.acpClients.set(threadId, client);
        }
        this.activeCancels.set(threadId, () => client?.cancel());
        await client.prompt(thread.worktreePath, promptWithMode, { onTextDelta, onToolCall });
      } else {
        // manta-codex via CLI turn runner
        const bin = resolveMantaBin();
        const cliArgs = ["--backend", "codex", "--cwd", thread.worktreePath, "-p", promptWithMode];
        if (thread.mode === "build") cliArgs.push("--auto");
        else cliArgs.push("--plan");
        const handle = runCliTurn(bin, cliArgs, thread.worktreePath, this.extraEnv, {
          onTextDelta,
          onToolCall,
        });
        this.activeCancels.set(threadId, handle.cancel);
        await handle.promise;
      }
    } catch (err) {
      assistantMsg.error = err instanceof Error ? err.message : String(err);
      if (!assistantMsg.content) {
        assistantMsg.content = `Error: ${assistantMsg.error}`;
      }
    } finally {
      this.activeCancels.delete(threadId);
      assistantMsg.streaming = false;
      thread.busy = false;
      thread.restored = false; // it has talked to the live agent since
      this.persist();
      const snap = this.cloneThread(thread);
      this.emit({ type: "turn-done", threadId, thread: snap });
    }

    return this.cloneThread(thread);
  }

  cancel(threadId: string): void {
    this.activeCancels.get(threadId)?.();
  }

  delete(threadId: string): void {
    this.cancel(threadId);
    this.acpClients.get(threadId)?.dispose();
    this.acpClients.delete(threadId);
    this.threads.delete(threadId);
    this.persist();
    this.emit({ type: "thread-deleted", threadId });
  }

  /** On shutdown: stop agent processes but keep the history, which is restored on the next start. */
  disposeAll(): void {
    for (const id of Array.from(this.threads.keys())) {
      this.cancel(id);
      this.acpClients.get(id)?.dispose();
      this.acpClients.delete(id);
    }
  }

  private cloneThread(t: ChatThread): ChatThread {
    return {
      ...t,
      messages: t.messages.map((m) => ({
        ...m,
        toolCalls: m.toolCalls ? m.toolCalls.map((tc) => ({ ...tc })) : undefined,
        images: m.images ? m.images.map((im) => ({ ...im })) : undefined,
      })),
    };
  }
}
