"use client";

import { Download, FileText, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFeedMessages } from "@liveblocks/react";
import { useAiSubmission } from "@/hooks/use-ai-submission";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AI_CHAT_FEED_ID } from "@/lib/ai-chat-feed-constants";
import { cn } from "@/lib/utils";
import { parseAiChatMessagePayload } from "@/types/tasks";
import { SpecPreviewDialog, formatSpecCreatedAt } from "@/components/editor/spec-preview-dialog";
import { SpecGenerationStatus, type SpecRunPhase } from "@/components/editor/spec-generation-status";
import type { ProjectSpecListItem } from "@/types/specs";
import { SpecRunTracker } from "@/components/editor/ai-run-tracker";
import {
  effectiveSpecRunPhase,
  mapRunStatusToSpecPhase,
  shouldConfirmExpectedSpec,
  statusToUserMessage,
} from "@/lib/ai-run-tracking";
import type { CanvasEdge, CanvasNode } from "@/types/canvas";
import {
  shouldPollSpecsListDuringRun,
  shouldRunSpecsTabBackgroundWork,
} from "@/lib/ai-sidebar-interactions";

interface SpecChatMessage {
  role: "user" | "assistant";
  content: string;
}

export function SpecsTab({
  projectId,
  chatHistory = [],
  nodes = [],
  edges = [],
  sidebarOpen = true,
  isActive = true,
}: {
  projectId?: string;
  chatHistory?: SpecChatMessage[];
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
  sidebarOpen?: boolean;
  isActive?: boolean;
}) {
  const [items, setItems] = useState<ProjectSpecListItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const { submit, starting, blocked, notice, restored, clearOperation } = useAiSubmission("spec", projectId);
  const [submittedRunId, setRunId] = useState<string | null>(null);
  const [submittedToken, setPublicToken] = useState<string | null>(null);
  const runId = submittedRunId ?? restored?.runId ?? null;
  const publicToken = submittedToken ?? restored?.token ?? null;
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [runPhase, setRunPhase] = useState<SpecRunPhase>("idle");
  const visibleRunPhase = useMemo(
    () => effectiveSpecRunPhase(runPhase, restored?.runId, submittedRunId),
    [restored?.runId, runPhase, submittedRunId],
  );
  const [showCompleted, setShowCompleted] = useState(false);
  const [postCompletionUntil, setPostCompletionUntil] = useState<number | null>(null);
  const expectedSpecIdRef = useRef<string | null>(null);

  const [selected, setSelected] = useState<ProjectSpecListItem | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewContent, setPreviewContent] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Trigger a refetch by bumping the counter — keeps fetch logic in the effect
  // so setState calls happen during the synchronization step, not synchronously
  // inside another effect.
  const refreshList = useCallback(() => {
    setRefreshCounter((c) => c + 1);
  }, []);

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    let cancelled = false;
    (async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const res = await fetch(`/api/projects/${projectId}/specs`, {
          method: "GET",
          signal: controller.signal,
        });
        if (cancelled) return;
        if (!res.ok) {
          const detail = await res.json().catch(() => null);
          const msg =
            typeof detail?.error === "string" ? detail.error : "Failed to load specs.";
          setLoadError(msg);
          setItems([]);
          return;
        }
        const json = (await res.json().catch(() => null)) as
          | { specs?: ProjectSpecListItem[] }
          | null;
        if (cancelled) return;
        setItems(Array.isArray(json?.specs) ? json.specs : []);
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === "AbortError")) {
          return;
        }
        setLoadError("Failed to load specs.");
        setItems([]);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [projectId, refreshCounter]);

  useEffect(() => {
    if (!shouldRunSpecsTabBackgroundWork({ projectId, sidebarOpen, isActive })) {
      return;
    }
    const t = window.setTimeout(() => refreshList(), 0);
    return () => window.clearTimeout(t);
  }, [isActive, projectId, refreshList, sidebarOpen]);

  useEffect(() => {
    if (!showCompleted) return;
    const t = window.setTimeout(() => setShowCompleted(false), 2000);
    return () => window.clearTimeout(t);
  }, [showCompleted]);

  useEffect(() => {
    if (
      !shouldRunSpecsTabBackgroundWork({ projectId, sidebarOpen, isActive }) ||
      !shouldPollSpecsListDuringRun(visibleRunPhase)
    ) {
      return;
    }

    const interval = window.setInterval(() => {
      if (runPhase === "finalizing" && postCompletionUntil !== null) {
        if (Date.now() > postCompletionUntil) {
          setPostCompletionUntil(null);
          setRunPhase("idle");
          return;
        }
      }
      refreshList();
    }, 2500);

    return () => window.clearInterval(interval);
  }, [
    isActive,
    postCompletionUntil,
    projectId,
    refreshList,
    runPhase,
    visibleRunPhase,
    sidebarOpen,
  ]);

  useEffect(() => {
    if (!items.length) return;
    const head = items[0];
    if (!head) return;

    if (runPhase !== "finalizing") return;
    if (runId !== null) return;

    if (!shouldConfirmExpectedSpec(expectedSpecIdRef.current, items.map(item => item.id))) return;

    setPostCompletionUntil(null);
    setRunPhase("idle");
    setShowCompleted(true);
  }, [items, runId, runPhase]);

  const openPreview = useCallback(
    async (spec: ProjectSpecListItem) => {
      if (!projectId) return;
      setSelected(spec);
      setPreviewOpen(true);
      setPreviewContent(null);
      setPreviewError(null);
      setPreviewLoading(true);
      try {
        const res = await fetch(`/api/projects/${projectId}/specs/${spec.id}`, { method: "GET" });
        if (!res.ok) {
          const detail = await res.json().catch(() => null);
          const msg = typeof detail?.error === "string" ? detail.error : "Failed to load spec preview.";
          setPreviewError(msg);
          return;
        }
        const text = await res.text();
        setPreviewContent(text);
      } catch {
        setPreviewError("Failed to load spec preview.");
      } finally {
        setPreviewLoading(false);
      }
    },
    [projectId],
  );

  const isGenerating = starting || Boolean(runId && publicToken);

  const onSpecRunSettled = useCallback(
    async (status: string, errorMsg?: string, specId?: string) => {
      clearOperation();
      setRunId(null);
      setPublicToken(null);

      if (errorMsg) {
        setRunPhase("failed");
        setGenerateError(errorMsg);
        return;
      }

      if (status === "COMPLETED" && !specId) {
        setRunPhase("failed");
        setGenerateError("The saved specification could not be confirmed.");
        return;
      }

      if (status === "COMPLETED" && specId) {
        expectedSpecIdRef.current = specId;
        setGenerateError(null);
        setRunPhase("finalizing");
        setPostCompletionUntil(Date.now() + 10_000);
        refreshList();
        return;
      }

      const msg = statusToUserMessage(status);
      if (msg) {
        setRunPhase("failed");
        setGenerateError(msg);
        return;
      }

      setRunPhase("idle");
    },
    [refreshList, clearOperation],
  );

  const onSpecRunStatusChange = useCallback((status: string) => {
    const phase = mapRunStatusToSpecPhase(status);
    if (phase) setRunPhase(phase);
  }, []);

  const generateSpec = useCallback(async () => {
    if (!projectId || isGenerating || blocked) return;

    setGenerateError(null);
    setRunPhase("starting");
    setShowCompleted(false);
    setPostCompletionUntil(null);
    expectedSpecIdRef.current = null;

    const run = await submit({ roomId: projectId, chatHistory, nodes, edges });
    if (!run) {
      setRunPhase("idle");
      return;
    }
    setRunId(run.runId);
    setPublicToken(run.token);
  }, [blocked, chatHistory, edges, isGenerating, nodes, projectId, submit]);

  const closePreview = useCallback(() => {
    setPreviewOpen(false);
    setSelected(null);
    setPreviewContent(null);
    setPreviewError(null);
    setPreviewLoading(false);
  }, []);

  return (
    <div className="mt-0 flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-4 pb-4 pt-2 outline-none">
      {runId && publicToken ? (
        <SpecRunTracker
          runId={runId}
          publicToken={publicToken}
          onSettled={onSpecRunSettled}
          onToken={setPublicToken}
          onStatusChange={onSpecRunStatusChange}
        />
      ) : null}

      <Button
        type="button"
        className="w-full bg-brand text-white hover:opacity-90 disabled:opacity-50"
        disabled={!projectId || isGenerating || blocked}
        aria-disabled={!projectId || isGenerating || blocked}
        title={
          projectId
            ? "Generate a Markdown spec from the current canvas and chat"
            : "Open a project workspace to generate specs"
        }
        onClick={() => void generateSpec()}
      >
        {isGenerating ? (
          <>
            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
            Generating Spec…
          </>
        ) : (
          "Generate Spec"
        )}
      </Button>

      <SpecGenerationStatus visible={Boolean(projectId)} phase={visibleRunPhase} completed={showCompleted} />

      {notice && <p role="status" className="text-xs text-muted-text">{notice}</p>}
      {generateError ? (
        <div className="rounded-xl border border-surface-border/70 bg-base/40 px-3 py-2 text-xs text-destructive">
          {generateError}
        </div>
      ) : null}

      {!projectId ? (
        <div className="rounded-2xl border border-surface-border bg-elevated p-4 text-sm text-muted-text">
          Open a project workspace to view specs.
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-surface-border bg-elevated">
          <div className="flex items-center justify-between gap-3 border-b border-surface-border px-3 py-2">
            <p className="text-xs font-medium text-muted-text">Specs</p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-muted-text hover:text-primary-text"
              onClick={refreshList}
              disabled={isLoading}
            >
              Refresh
            </Button>
          </div>

          <ScrollArea className="h-full">
            <div className="flex flex-col gap-1 p-2">
              {isLoading ? (
                <div className="flex items-center gap-2 rounded-xl px-3 py-3 text-xs text-muted-text">
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  Loading specs…
                </div>
              ) : loadError ? (
                <div className="rounded-xl border border-surface-border/70 bg-base/40 px-3 py-3 text-xs text-destructive">
                  {loadError}
                </div>
              ) : items.length === 0 ? (
                <div className="rounded-xl border border-surface-border/70 bg-base/40 px-3 py-3 text-xs text-muted-text">
                  No specs yet.
                </div>
              ) : (
                items.map((spec) => (
                  <div
                    key={spec.id}
                    className="flex items-center gap-2 rounded-xl border border-transparent bg-base/30 px-2.5 py-2 hover:border-surface-border hover:bg-base/40"
                  >
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      onClick={() => void openPreview(spec)}
                    >
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-surface-border bg-elevated text-ai-text">
                        <FileText className="size-4" aria-hidden />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-primary-text">
                          {spec.filename}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-text">
                          {formatSpecCreatedAt(spec.createdAt)}
                        </p>
                      </div>
                    </button>

                    <a
                      href={`/api/projects/${projectId}/specs/${spec.id}/download`}
                      className={cn(
                        "inline-flex size-8 items-center justify-center rounded-lg border border-surface-border bg-elevated text-muted-text transition hover:text-primary-text",
                      )}
                      aria-label={`Download ${spec.filename}`}
                      title="Download"
                    >
                      <Download className="size-4" aria-hidden />
                    </a>
                  </div>
                ))
              )}
            </div>
          </ScrollArea>
        </div>
      )}

      <SpecPreviewDialog open={previewOpen} onClose={closePreview} projectId={projectId}
        selected={selected} content={previewContent} loading={previewLoading} error={previewError} />
    </div>
  );
}

export function SpecsTabRoom({
  projectId,
  nodes,
  edges,
  sidebarOpen,
  isActive,
}: {
  projectId: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  sidebarOpen: boolean;
  isActive: boolean;
}) {
  const { messages: chatFeedMessages } = useFeedMessages(AI_CHAT_FEED_ID);

  const chatHistory = useMemo(() => {
    if (!chatFeedMessages?.length) return [];
    return chatFeedMessages.reduce<SpecChatMessage[]>((acc, m) => {
      const payload = parseAiChatMessagePayload(m.data);
      if (payload) {
        acc.push({ role: payload.role, content: payload.content });
      }
      return acc;
    }, []);
  }, [chatFeedMessages]);

  return (
    <SpecsTab
      projectId={projectId}
      chatHistory={chatHistory}
      nodes={nodes}
      edges={edges}
      sidebarOpen={sidebarOpen}
      isActive={isActive}
    />
  );
}

