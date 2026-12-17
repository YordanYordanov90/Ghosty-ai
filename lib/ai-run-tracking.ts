import type { AiKind } from "@/lib/ai-limits";

export const TERMINAL_RUN_STATUSES = [
  "COMPLETED",
  "FAILED",
  "CANCELED",
  "TIMED_OUT",
  "CRASHED",
  "SYSTEM_FAILURE",
  "EXPIRED",
] as const;

export type TerminalRunStatus = (typeof TERMINAL_RUN_STATUSES)[number];

export function isTerminalRunStatus(status: string | undefined): status is TerminalRunStatus {
  return typeof status === "string" && (TERMINAL_RUN_STATUSES as readonly string[]).includes(status);
}

/** A subscription error means the job may still be healthy; wait for renewal before settling. */
export function shouldAnnounceTerminalRun(input: {
  status: string | undefined;
  subscriptionError: unknown;
  announcedRunId: string | null;
  runId: string;
}) {
  if (input.subscriptionError) return false;
  if (!isTerminalRunStatus(input.status)) return false;
  return input.announcedRunId !== input.runId;
}

export type OperationSnapshot = {
  projectId: string;
  kind: AiKind;
  runId: string | null;
  expired: boolean;
};

export type OperationRecoveryAction = "clear" | "wait_for_run" | "track" | "retry_later";

export function resolveOperationRecovery(
  httpStatus: number,
  snapshot: OperationSnapshot | null,
  expected: { projectId: string; kind: AiKind },
): OperationRecoveryAction {
  if (httpStatus === 404 || httpStatus === 403) return "clear";
  if (httpStatus !== 200 || !snapshot) return "retry_later";
  if (snapshot.projectId !== expected.projectId || snapshot.kind !== expected.kind || snapshot.expired) {
    return "clear";
  }
  if (!snapshot.runId) return "wait_for_run";
  return "track";
}

export type TokenRefreshResult = "renewed" | "revoked" | "retry";

export function resolveTokenRefreshResponse(status: number, token: unknown): TokenRefreshResult {
  if (status === 401 || status === 403) return "revoked";
  if (status === 200 && typeof token === "string" && token.length > 0) return "renewed";
  return "retry";
}

export function shouldConfirmExpectedSpec(expectedSpecId: string | null, specIds: string[]) {
  return Boolean(expectedSpecId && specIds.includes(expectedSpecId));
}

export function statusToUserMessage(status: string) {
  switch (status) {
    case "FAILED":
      return "Spec generation failed. Try again.";
    case "CANCELED":
      return "Generation was canceled.";
    case "TIMED_OUT":
      return "Generation timed out. Try again.";
    case "SYSTEM_FAILURE":
    case "EXPIRED":
    case "CRASHED":
      return "Something went wrong. Try again.";
    case "ERROR":
      return "An error occurred. Try again.";
    case "DEQUEUED":
      return null;
    default:
      return null;
  }
}

export function mapRunStatusToSpecPhase(status: string): "queued" | "executing" | "finalizing" | null {
  if (status === "QUEUED") return "queued";
  if (status === "EXECUTING") return "executing";
  if (status === "DEQUEUED") return "finalizing";
  return null;
}

export type SpecRunPhase = "idle" | "starting" | "queued" | "executing" | "finalizing" | "failed";

export function effectiveSpecRunPhase(
  runPhase: SpecRunPhase,
  restoredRunId: string | undefined,
  submittedRunId: string | null,
): SpecRunPhase {
  if (restoredRunId && !submittedRunId && runPhase === "idle") {
    return "executing";
  }
  return runPhase;
}

export function isOperationExpired(activeUntil: Date, runId: string | null, now = Date.now()) {
  return !runId && activeUntil.getTime() <= now;
}