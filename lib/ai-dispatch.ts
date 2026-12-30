import { createHash } from "node:crypto";
import { aiLimits, type AiKind } from "./ai-limits";
import { recordAiRun, rejectAiDispatch, releaseAiUsage, reserveAiUsage } from "./ai-usage";
import { jsonError, jsonOk, NO_STORE_HEADERS } from "./api-response";
import { logOperationalEvent } from "./operational-events";

function isDefiniteRejection(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const response = error as { status?: unknown; statusCode?: unknown };
  return [400, 401, 403, 404, 422].includes(Number(response.statusCode ?? response.status));
}

export async function dispatchAiJob(
  userId: string, projectId: string, kind: AiKind,
  trigger: (reservationId: string) => Promise<{ id: string }>,
  operation?: { id: string; payload: unknown },
) {
  let reservation;
  try {
    reservation = await reserveAiUsage(userId, projectId, kind, operation && {
      id: operation.id, hash: createHash("sha256").update(JSON.stringify(operation.payload)).digest("hex"),
    });
  } catch {
    return jsonError({ status: 503, code: "usage_unavailable", error: "Cannot check AI availability. Try again shortly." });
  }
  if ("unavailable" in reservation) return jsonError({ status: 403, code: "forbidden", error: "Project unavailable." });
  if ("conflict" in reservation) return jsonError({ status: 409, code: "operation_conflict", error: "This operation belongs to a different request." });
  if ("expired" in reservation) return jsonError({ status: 409, code: "operation_expired", error: "This request expired before it could be confirmed." });
  if ("denial" in reservation && reservation.denial) {
    const { retryAfter, ...reason } = reservation.denial;
    logOperationalEvent("ai_request_denied", { kind, code: reason.code, projectId });
    return jsonError({ ...reason, headers: { ...NO_STORE_HEADERS, "Retry-After": String(retryAfter) } });
  }
  let runId = "runId" in reservation ? reservation.runId : null;
  if (!runId) {
    try {
      runId = (await trigger(reservation.reservationId)).id;
    } catch (error) {
      // A rejection on a retry cannot disprove acceptance of an earlier request.
      if (!("runId" in reservation) && isDefiniteRejection(error)) {
        const released = await rejectAiDispatch(reservation.reservationId).catch(() => false);
        if (released) return jsonError({
          status: 503, code: "trigger_rejected", error: "Generation was rejected before starting. Try again shortly.",
        });
      }
      if (!operation) await releaseAiUsage(reservation.reservationId).catch(() => {});
      // A transport failure can occur after acceptance. Keep the reservation
      // and retry with the same Trigger idempotency key.
      return jsonError({ status: 503, code: "dispatch_uncertain", error: "Could not confirm generation. Retry to recover this request." });
    }
  }
  try {
    await recordAiRun(reservation.reservationId, runId, projectId, userId);
  } catch {
    return jsonError({ status: 503, code: "tracking_failed", error: "Generation may have started. Retry to recover tracking." });
  }
  return jsonOk({
    runId, ...(operation ? { operationId: reservation.reservationId } : {}), remaining: "remaining" in reservation ? reservation.remaining : null,
    cooldownSeconds: aiLimits.cooldownSeconds,
  }, { status: 202, headers: NO_STORE_HEADERS });
}
