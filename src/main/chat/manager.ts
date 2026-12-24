import crypto from "node:crypto";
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
import { resolveBinary } from "../platform";
import { AcpChatClient } from "./acp-client";
import { runCliTurn } from "./cli-runner";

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

  constructor(customRunner?: CustomTurnRunner) {
    this.customRunner = customRunner;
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
    const snap = this.cloneThread(thread);
    this.emit({ type: "thread-updated", threadId: id, thread: snap });
    return snap;
  }

  setMode(threadId: string, mode: ChatMode): ChatThread | null {
    const t = this.threads.get(threadId);
    if (!t) return null;
    t.mode = mode;
    this.acpClients.get(threadId)?.setMode(mode);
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
    this.emit({ type: "thread-deleted", threadId });
  }

  disposeAll(): void {
    for (const id of Array.from(this.threads.keys())) {
      this.delete(id);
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
