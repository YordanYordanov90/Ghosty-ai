"use client";

import { Bot, Loader2, SendHorizontal } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useCreateFeed, useCreateFeedMessage, useFeedMessages, useSelf } from "@liveblocks/react";
import { useAiSubmission } from "@/hooks/use-ai-submission";
import { Button } from "@/components/ui/button";
import { DesignAgentActivity } from "@/components/editor/design-agent-activity";
import { Textarea } from "@/components/ui/textarea";
import { AI_CHAT_FEED_ID, AI_PROMPT_LENGTH } from "@/lib/ai-chat-feed-constants";
import { AI_STATUS_FEED_ID } from "@/lib/ai-status-feed-constants";
import { aiChatMessagePayloadSchema, parseAiChatMessagePayload, parseAiStatusFeedPayload } from "@/types/tasks";
import { RunTracker } from "@/components/editor/ai-run-tracker";

const STARTER_PROMPTS = [
  "Design an e-commerce backend",
  "Create a chat app architecture",
  "Build a CI/CD pipeline",
] as const;

type ChatRole = "user" | "assistant";

interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  sender?: string;
  timestamp?: number;
}

function StarterChip({
  label,
  onSelect,
}: {
  label: string;
  onSelect?: (t: string) => void;
}) {
  return (
    <button
      type="button"
      className="rounded-full bg-subtle px-3 py-2 text-left text-sm text-accent-text transition hover:bg-subtle/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onSelect?.(label)}
    >
      {label}
    </button>
  );
}

function ArchitectEmptyState({
  emptyStateDescriptionId,
  onStarterSelect,
}: {
  emptyStateDescriptionId: string;
  onStarterSelect: (text: string) => void;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-4 px-4 py-10 text-center"
      aria-describedby={emptyStateDescriptionId}
    >
      <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-surface-border bg-elevated text-ai-text shadow-[0_0_0_1px_color-mix(in_oklab,var(--accent-primary)_12%,transparent)]">
        <Bot className="size-7 stroke-[1.75]" aria-hidden />
      </div>
      <div className="space-y-2">
        <p id={emptyStateDescriptionId} className="text-sm text-muted-text">
          Describe your system or tap a starter prompt. Ghost AI will help you
          shape architecture on the canvas.
        </p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2">
        {STARTER_PROMPTS.map((label) => (
          <StarterChip
            key={label}
            label={label}
            onSelect={onStarterSelect}
          />
        ))}
      </div>
    </div>
  );
}

function ArchitectMessageList({ messages }: { messages: ChatMessage[] }) {
  return (
    <ul className="flex flex-col gap-3 px-3 py-4">
      {messages.map((m) =>
        m.role === "user" ? (
          <li key={m.id} className="flex justify-end">
            <div
              className="max-w-[85%] rounded-2xl bg-brand px-3 py-2 text-sm text-white shadow-[0_0_0_1px_color-mix(in_oklab,var(--accent-primary)_65%,transparent)]"
              role="article"
            >
              {m.sender || m.timestamp ? (
                <div className="mb-1 flex items-center justify-between gap-3 text-[11px] text-white/80">
                  <span className="min-w-0 truncate">{m.sender}</span>
                  {m.timestamp ? (
                    <span className="shrink-0 tabular-nums">
                      {new Date(m.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  ) : null}
                </div>
              ) : null}
              {m.content}
            </div>
          </li>
        ) : (
          <li key={m.id} className="flex justify-start">
            <div
              className="max-w-[85%] rounded-2xl border border-surface-border bg-elevated px-3 py-2 text-sm text-accent-text"
              role="article"
            >
              {m.sender || m.timestamp ? (
                <div className="mb-1 flex items-center justify-between gap-3 text-[11px] text-muted-text">
                  <span className="min-w-0 truncate">{m.sender}</span>
                  {m.timestamp ? (
                    <span className="shrink-0 tabular-nums">
                      {new Date(m.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  ) : null}
                </div>
              ) : null}
              {m.content}
            </div>
          </li>
        ),
      )}
    </ul>
  );
}

export function ArchitectChatPanelLocal() {
  const emptyDescId = useId();
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  const sendFromText = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const snippet =
      trimmed.length > 120 ? `${trimmed.slice(0, 117)}…` : trimmed;
    setMessages((prev) => [
      ...prev,
      { id: `user-${crypto.randomUUID()}`, role: "user", content: trimmed },
      {
        id: `assistant-${crypto.randomUUID()}`,
        role: "assistant",
        content: `Preview: "${snippet}" — open a project workspace to use Ghost AI.`,
      },
    ]);
    setDraft("");
  }, []);

  const onSend = useCallback(() => {
    sendFromText(draft);
  }, [draft, sendFromText]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key !== "Enter") return;
      if (e.shiftKey) return;
      e.preventDefault();
      sendFromText(e.currentTarget.value);
    },
    [sendFromText],
  );

  return (
    <>
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {messages.length === 0 ? (
          <ArchitectEmptyState
            emptyStateDescriptionId={emptyDescId}
            onStarterSelect={sendFromText}
          />
        ) : (
          <ArchitectMessageList messages={messages} />
        )}
      </div>

      <div className="shrink-0 border-t border-surface-border bg-base/80 p-3 backdrop-blur-sm">
        <div className="flex gap-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Ask Ghost AI…"
            rows={2}
            className="min-h-[72px] max-h-[160px] resize-none bg-elevated/60 py-2.5 text-sm text-copy-primary placeholder:text-muted-text"
            aria-label="Message Ghost AI"
          />
          <Button
            type="button"
            size="icon"
            className="mt-auto shrink-0 bg-brand text-white hover:opacity-90"
            aria-label="Send message"
            title="Send"
            onClick={onSend}
          >
            <SendHorizontal className="size-4" />
          </Button>
        </div>
        <p className="mt-2 text-[11px] text-muted-text">
          Enter to send · Shift+Enter for newline
        </p>
      </div>
    </>
  );
}

export function ArchitectChatPanelRoom({ roomId }: { roomId: string }) {
  const emptyDescId = useId();
  const [draft, setDraft] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const [submittedRunId, setRunId] = useState<string | null>(null);
  const [submittedToken, setPublicToken] = useState<string | null>(null);
  const [activePendingSince, setActivePendingSince] = useState<number | null>(null);
  const { submit, starting, blocked, notice, restored, clearOperation } = useAiSubmission("design", roomId);
  const runId = submittedRunId ?? restored?.runId ?? null;
  const publicToken = submittedToken ?? restored?.token ?? null;
  const isRunActive = starting || Boolean(runId && publicToken);
  const scrollRef = useRef<HTMLDivElement>(null);

  const pendingSince =
    activePendingSince ?? (restored && !submittedRunId ? restored.pendingSince : null);

  const createFeed = useCreateFeed();
  const createFeedMessage = useCreateFeedMessage();
  const self = useSelf();
  const { messages: statusFeedMessages } = useFeedMessages(AI_STATUS_FEED_ID);
  const { messages: chatFeedMessages } = useFeedMessages(AI_CHAT_FEED_ID);

  useEffect(() => {
    void createFeed(AI_STATUS_FEED_ID, {
      metadata: { name: "AI activity" },
    }).catch(() => {});
  }, [createFeed]);

  useEffect(() => {
    void createFeed(AI_CHAT_FEED_ID, {
      metadata: { name: "AI chat" },
    }).catch(() => {});
  }, [createFeed]);

  const latestStatusPayload = useMemo(() => {
    if (!statusFeedMessages?.length) return null;
    for (let i = statusFeedMessages.length - 1; i >= 0; i--) {
      const parsed = parseAiStatusFeedPayload(statusFeedMessages[i].data);
      if (parsed) return parsed;
    }
    return null;
  }, [statusFeedMessages]);

  const chatMessages = useMemo(() => {
    if (!chatFeedMessages?.length) return [];
    const parsed = chatFeedMessages.reduce<ChatMessage[]>((acc, m) => {
      const payload = parseAiChatMessagePayload(m.data);
      if (!payload) return acc;
      acc.push({
        id: m.id,
        role: payload.role,
        content: payload.content,
        sender: payload.sender,
        timestamp: payload.timestamp,
      });
      return acc;
    }, []);
    parsed.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    return parsed;
  }, [chatFeedMessages]);

  const messagesWithPending = useMemo(() => {
    if (!isRunActive) return chatMessages;
    return [
      ...chatMessages,
      {
        id: "pending-assistant",
        role: "assistant" as const,
        sender: "Ghost AI",
        content: "Generating canvas…",
        timestamp: pendingSince ?? undefined,
      },
    ];
  }, [chatMessages, isRunActive, pendingSince]);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messagesWithPending.length, scrollToBottom]);

  const postAssistantMessage = useCallback(
    async (content: string) => {
      const payload = aiChatMessagePayloadSchema.safeParse({
        sender: "Ghost AI",
        role: "assistant",
        content,
        timestamp: Date.now(),
      });
      if (payload.success) {
        await createFeedMessage(AI_CHAT_FEED_ID, payload.data).catch(() => {});
      }
    },
    [createFeedMessage],
  );

  const onRunSettled = useCallback(
    async (status: string, errorMsg?: string) => {
      let uncertain = false;
      if (status !== "COMPLETED") {
        const operationId = sessionStorage.getItem(`ghosty-ai:${roomId}:design`);
        if (operationId) {
          const response = await fetch(`/api/ai/operations/${operationId}`, { cache: "no-store" }).catch(() => null);
          const operation = response?.ok ? await response.json().catch(() => null) : null;
          uncertain = operation?.designApplyState === "applying";
        }
      }
      const content = uncertain
        ? "Design changes may have been applied. Review the canvas before retrying."
        : errorMsg
          ? `Something went wrong: ${errorMsg}`
          : status === "COMPLETED"
            ? "Design complete. Check the canvas for updates."
            : `Run ended with status: ${status.toLowerCase()}.`;
      await postAssistantMessage(content);
      clearOperation();
      setRunId(null);
      setPublicToken(null);
      setActivePendingSince(null);
    },
    [postAssistantMessage, clearOperation, roomId],
  );

  const sendFromText = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isRunActive || blocked) return;

      setSendError(null);
      const userPayload = aiChatMessagePayloadSchema.safeParse({
        sender: self?.info?.name ?? "Unknown",
        role: "user",
        content: trimmed,
        timestamp: Date.now(),
      });
      if (!userPayload.success) {
        setSendError("Check your message length and try again.");
        return;
      }

      // Only accepted prompts belong in the shared chat and future spec context.
      const run = await submit({ prompt: trimmed, roomId }, () => {
        setDraft("");
        void createFeedMessage(AI_CHAT_FEED_ID, userPayload.data).catch(() => {
          setSendError("Generation started, but the message couldn't be saved to chat.");
        });
      });
      if (!run) return;
      setRunId(run.runId);
      setPublicToken(run.token);
      setActivePendingSince(run.pendingSince);
    },
    [blocked, createFeedMessage, isRunActive, roomId, self?.info?.name, submit],
  );

  const onSend = useCallback(() => {
    void sendFromText(draft);
  }, [draft, sendFromText]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key !== "Enter") return;
      if (e.shiftKey) return;
      e.preventDefault();
      void sendFromText(e.currentTarget.value);
    },
    [sendFromText],
  );

  // Status strip text — only show while a run is active
  const statusLine = isRunActive
    ? (latestStatusPayload?.text ?? "Ghost AI is working…")
    : null;

  return (
    <>
      {/* RunTracker mounts only during an active run to avoid conditional hooks */}
      {runId && publicToken ? (
        <RunTracker
          runId={runId}
          publicToken={publicToken}
          onSettled={onRunSettled}
          onToken={setPublicToken}
        />
      ) : null}

      {statusLine ? (
        <div
          className="flex shrink-0 items-center gap-2 border-b border-surface-border bg-elevated/40 px-4 py-2"
          aria-live="polite"
        >
          <span
            className="size-2 shrink-0 rounded-full bg-brand shadow-[0_0_0_4px_color-mix(in_oklab,var(--accent-primary)_18%,transparent)]"
            aria-hidden
          />
          <p className="min-w-0 truncate text-xs text-muted-text">
            {statusLine}
          </p>
        </div>
      ) : null}

      <div className="shrink-0 px-3 pt-3">
        <DesignAgentActivity defaultCollapsed className="shadow-none" />
      </div>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {messagesWithPending.length === 0 ? (
          <ArchitectEmptyState
            emptyStateDescriptionId={emptyDescId}
            onStarterSelect={(t) => void sendFromText(t)}
          />
        ) : (
          <ArchitectMessageList messages={messagesWithPending} />
        )}
      </div>

      <div className="shrink-0 border-t border-surface-border bg-base/80 p-3 backdrop-blur-sm">
        <div className="flex gap-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={isRunActive ? "Ghost AI is working…" : "Ask Ghost AI…"}
            rows={2}
            className="min-h-[72px] max-h-[160px] resize-none bg-elevated/60 py-2.5 text-sm text-copy-primary placeholder:text-muted-text disabled:opacity-50"
            aria-label="Message Ghost AI"
            maxLength={AI_PROMPT_LENGTH}
            disabled={isRunActive}
          />
          <Button
            type="button"
            size="icon"
            className="mt-auto shrink-0 bg-brand text-white hover:opacity-90 disabled:opacity-50"
            aria-label={isRunActive ? "Generating…" : "Send message"}
            title={isRunActive ? "Generating…" : "Send"}
            onClick={onSend}
            disabled={isRunActive || blocked}
          >
            {isRunActive ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <SendHorizontal className="size-4" />
            )}
          </Button>
        </div>
        {notice && <p role="status" className="mt-2 text-xs text-muted-text">{notice}</p>}
        {sendError ? (
          <p className="mt-2 text-[11px] text-destructive" role="status">
            {sendError}
          </p>
        ) : null}
        <p className="mt-2 text-[11px] text-muted-text">
          Enter to send · Shift+Enter for newline
        </p>
      </div>
    </>
  );
}

