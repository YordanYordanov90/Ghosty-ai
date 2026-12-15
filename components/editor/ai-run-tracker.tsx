"use client";

import { useEffect, useRef } from "react";
import { useRealtimeRun } from "@trigger.dev/react-hooks";
import {
  resolveTokenRefreshResponse,
  shouldAnnounceTerminalRun,
} from "@/lib/ai-run-tracking";
import type { designAgentTask } from "@/trigger/design-agent";
import type { generateSpecTask } from "@/trigger/generate-spec";

function useRunConnectionRecovery(
  error: unknown,
  kind: "design" | "spec",
  runId: string,
  onToken: (token: string) => void,
  onSettled: (status: string, errorMsg?: string) => void,
) {
  useEffect(() => {
    if (!error) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const reconnect = async () => {
      try {
        const response = await fetch(`/api/ai/${kind}/token`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ runId }),
        });
        if (cancelled) return;
        const result = response.ok ? await response.json() : null;
        if (cancelled) return;
        switch (resolveTokenRefreshResponse(response.status, result?.token)) {
          case "revoked":
            onSettled("ERROR", "Access to this generation is no longer available.");
            return;
          case "renewed":
            onToken(String(result!.token));
            break;
          default:
            break;
        }
      } catch {
        // Keep trying while the subscription is unavailable.
      }
      if (!cancelled) timer = setTimeout(reconnect, 5000);
    };
    timer = setTimeout(reconnect, 1000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [error, kind, runId, onToken, onSettled]);
}

/**
 * Mounts only while a run is active. Notifies parent when the run settles
 * (completed, failed, cancelled, etc.) so we can post a final AI message.
 * Keeping this in its own component avoids conditional hook calls in the parent.
 */
export function RunTracker({
  runId,
  publicToken,
  onSettled,
  onToken,
}: {
  runId: string;
  publicToken: string;
  onToken: (token: string) => void;
  onSettled: (status: string, errorMsg?: string) => void;
}) {
  const { run, error } = useRealtimeRun<typeof designAgentTask>(runId, {
    accessToken: publicToken,
  });

  const settledRun = useRef<string | null>(null);
  useRunConnectionRecovery(error, "design", runId, onToken, onSettled);

  useEffect(() => {
    if (!shouldAnnounceTerminalRun({
      status: run?.status,
      subscriptionError: error,
      announcedRunId: settledRun.current,
      runId,
    })) return;
    settledRun.current = runId;
    onSettled(run!.status!);
  }, [run, run?.status, error, onSettled, runId]);

  return error ? <p className="text-xs text-muted-foreground">Reconnecting to generation…</p> : null;
}

export function SpecRunTracker({
  runId,
  publicToken,
  onSettled,
  onToken,
  onStatusChange,
}: {
  runId: string;
  publicToken: string;
  onToken: (token: string) => void;
  onSettled: (status: string, errorMsg?: string, specId?: string) => void;
  onStatusChange?: (status: string) => void;
}) {
  const { run, error } = useRealtimeRun<typeof generateSpecTask>(runId, {
    accessToken: publicToken,
  });

  const settledRun = useRef<string | null>(null);
  useRunConnectionRecovery(error, "spec", runId, onToken, onSettled);

  useEffect(() => {
    if (run?.status) onStatusChange?.(run.status);
    if (!shouldAnnounceTerminalRun({
      status: run?.status,
      subscriptionError: error,
      announcedRunId: settledRun.current,
      runId,
    })) return;
    settledRun.current = runId;
    const output = run!.output;
    const specId = output && typeof output === "object" && "specId" in output && typeof output.specId === "string" ? output.specId : undefined;
    onSettled(run!.status!, undefined, specId);
  }, [run, run?.status, run?.output, error, onSettled, onStatusChange, runId]);

  return error ? <p className="text-xs text-muted-foreground">Reconnecting to generation…</p> : null;
}

