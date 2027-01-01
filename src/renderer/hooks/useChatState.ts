import { useCallback, useEffect, useState } from "react";

import type {
  ChatBackendId,
  ChatImageAttachment,
  ChatMode,
  ChatThread,
} from "../../shared/types";

export function useChatState(activeWorktreePath: string | null) {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadByWt, setActiveThreadByWt] = useState<Record<string, string>>({});

  useEffect(() => {
    void window.ide
      .chatList()
      .then(setThreads)
      .catch(() => {});

    return window.ide.onChatEvent((ev) => {
      if (ev.type === "thread-deleted") {
        setThreads((prev) => prev.filter((t) => t.id !== ev.threadId));
        return;
      }
      if ((ev.type === "thread-updated" || ev.type === "turn-done") && ev.thread) {
        const updated = ev.thread;
        setThreads((prev) => {
          const idx = prev.findIndex((t) => t.id === updated.id);
          if (idx >= 0) {
            const copy = prev.slice();
            copy[idx] = updated;
            return copy;
          }
          return [...prev, updated];
        });
        return;
      }
      if (ev.type === "message-delta" && ev.messageId && ev.delta) {
        setThreads((prev) =>
          prev.map((t) =>
            t.id !== ev.threadId
              ? t
              : {
                  ...t,
                  messages: t.messages.map((m) =>
                    m.id === ev.messageId ? { ...m, content: m.content + ev.delta } : m,
                  ),
                },
          ),
        );
        return;
      }
      if (ev.type === "tool-call" && ev.messageId && ev.toolCall) {
        const tc = ev.toolCall;
        setThreads((prev) =>
          prev.map((t) =>
            t.id !== ev.threadId
              ? t
              : {
                  ...t,
                  messages: t.messages.map((m) => {
                    if (m.id !== ev.messageId) return m;
                    const list = [...(m.toolCalls ?? [])];
                    const idx = list.findIndex((x) => x.id === tc.id);
                    if (idx >= 0) list[idx] = { ...list[idx], ...tc };
                    else list.push(tc);
                    return { ...m, toolCalls: list };
                  }),
                },
          ),
        );
      }
    });
  }, []);

  const activeThreadId = activeWorktreePath
    ? activeThreadByWt[activeWorktreePath] ??
      threads.filter((t) => t.worktreePath === activeWorktreePath).at(-1)?.id ??
      null
    : null;

  const selectThread = useCallback(
    (threadId: string, path = activeWorktreePath) => {
      if (!path) return;
      setActiveThreadByWt((prev) => ({ ...prev, [path]: threadId }));
    },
    [activeWorktreePath],
  );

  const createThread = useCallback(
    async (backend: ChatBackendId = "manta-native", mode: ChatMode = "build") => {
      if (!activeWorktreePath) return null;
      const created = await window.ide.chatCreate(activeWorktreePath, backend, mode);
      setThreads((prev) => (prev.some((t) => t.id === created.id) ? prev : [...prev, created]));
      setActiveThreadByWt((prev) => ({ ...prev, [activeWorktreePath]: created.id }));
      return created;
    },
    [activeWorktreePath],
  );

  const deleteThread = useCallback(async (threadId: string) => {
    await window.ide.chatDelete(threadId);
    setThreads((prev) => prev.filter((t) => t.id !== threadId));
  }, []);

  const setMode = useCallback(async (threadId: string, mode: ChatMode) => {
    await window.ide.chatSetMode(threadId, mode);
  }, []);

  const sendMessage = useCallback(
    async (
      text: string,
      images: ChatImageAttachment[],
      backend: ChatBackendId,
      mode: ChatMode,
      context?: string,
    ) => {
      if (!activeWorktreePath) return;
      let tid = activeThreadId;
      const current = threads.find((t) => t.id === tid);
      // A conversation's engine is fixed when it is created. If the user picked another engine
      // before the first message, the empty conversation must not silently keep the old one —
      // the reply would come from a different agent than the one shown in the picker.
      if (current && current.messages.length === 0 && current.backend !== backend) {
        void window.ide.chatDelete(current.id);
        tid = null;
      }
      if (!tid) {
        const created = await createThread(backend, mode);
        if (!created) return;
        tid = created.id;
      }
      await window.ide.chatSend(tid, text, images, context);
    },
    [activeWorktreePath, activeThreadId, createThread, threads],
  );

  const cancelTurn = useCallback(async (threadId: string) => {
    await window.ide.chatCancel(threadId);
  }, []);

  return {
    threads,
    activeThreadId,
    selectThread,
    createThread,
    deleteThread,
    setMode,
    sendMessage,
    cancelTurn,
  };
}
