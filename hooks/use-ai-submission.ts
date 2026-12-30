"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AiKind } from "@/lib/ai-limits";
import { resolveOperationRecovery, type OperationSnapshot } from "@/lib/ai-run-tracking";

type Run = { runId: string; token: string; pendingSince: number };

async function getRunToken(kind: AiKind, runId: string): Promise<Run> {
  const response = await fetch(`/api/ai/${kind}/token`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ runId }),
  });
  const result = await response.json();
  if (!response.ok || !result?.token) throw new Error("Tracking unavailable");
  return { runId, token: String(result.token), pendingSince: Date.now() };
}

function forgetOperation(key: string) {
  sessionStorage.removeItem(key);
  sessionStorage.removeItem(`${key}:accepted`);
}

export function useAiSubmission(kind: AiKind, projectId?: string) {
  const key = projectId ? `ghosty-ai:${projectId}:${kind}` : null;
  const pending = useRef(false);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [restored, setRestored] = useState<Run | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const clearOperation = useCallback(() => {
    if (key) forgetOperation(key);
    setRestored(null);
  }, [key]);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout>;
    const id = sessionStorage.getItem(key);
    if (!id) return;
    const recover = async () => {
      try {
        const response = await fetch(`/api/ai/operations/${id}`, { cache: "no-store" });
        if (cancelled) return;
        const result = response.ok ? (await response.json() as OperationSnapshot) : null;
        switch (resolveOperationRecovery(response.status, result, { projectId: projectId!, kind })) {
          case "clear":
            forgetOperation(key);
            return;
          case "retry_later":
            throw new Error("Recovery unavailable");
          case "wait_for_run":
            retry = setTimeout(recover, 3000);
            return;
          case "track":
            if (!result?.runId) return;
            const run = await getRunToken(kind, result.runId);
            if (!cancelled) setRestored(run);
            return;
        }
      } catch {
        if (!cancelled) retry = setTimeout(recover, 5000);
      }
    };
    void recover();
    return () => { cancelled = true; clearTimeout(retry); };
  }, [key, kind, projectId]);

  const submit = useCallback(async (body: object, accepted?: () => void) => {
    if (pending.current || blocked || !key) return;
    pending.current = true;
    setStarting(true);
    setNotice(null);
    const id = sessionStorage.getItem(key) ?? crypto.randomUUID();
    sessionStorage.setItem(key, id);
    try {
      const response = await fetch(`/api/ai/${kind}`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-ai-operation-id": id }, body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => null);
      const delay = Number(response.ok ? result?.cooldownSeconds : response.headers.get("Retry-After"));
      if (delay > 0 && delay <= 86400) {
        setBlocked(true);
        timer.current = setTimeout(() => { setBlocked(false); setNotice(null); }, delay * 1000);
      }
      if (!response.ok || !result?.runId) {
        if (result?.code === "operation_conflict") {
          const previous = await fetch(`/api/ai/operations/${id}`, { cache: "no-store" });
          const operation = previous.ok ? await previous.json() : null;
          if (!previous.ok || operation?.expired) {
            forgetOperation(key);
            setNotice("The previous request expired. Submit again to start a new generation.");
            return;
          }
          if (operation?.runId) {
            setNotice("Tracking your previous generation.");
            return await getRunToken(kind, operation.runId);
          }
          setNotice("The previous request is still being confirmed. Try again shortly.");
          return;
        }
        if (response.status < 500 || result?.code === "trigger_rejected") forgetOperation(key);
        setNotice(result?.error ?? "Couldn't start generation. Try again shortly.");
        return;
      }
      // An idempotent retry can confirm the same dispatch after tracking fails.
      const acceptedKey = `${key}:accepted`;
      if (accepted && sessionStorage.getItem(acceptedKey) !== id) {
        accepted();
        sessionStorage.setItem(acceptedKey, id);
      }
      const run = await getRunToken(kind, result.runId);
      if (typeof result.remaining === "number") setNotice(`${result.remaining} ${kind} generations left today · Resets at midnight UTC`);
      return run;
    } catch {
      setNotice("Could not confirm tracking. Retry to recover this request.");
    } finally {
      pending.current = false;
      setStarting(false);
    }
  }, [blocked, key, kind]);

  return { submit, starting, blocked, notice, restored, clearOperation };
}
