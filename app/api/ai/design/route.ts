import { z } from "zod";
import { auth } from "@clerk/nextjs/server";
import { tasks } from "@trigger.dev/sdk";

import { dispatchAiJob } from "@/lib/ai-dispatch";
import { aiLimits } from "@/lib/ai-limits";
import { designAgentPayloadSchema } from "@/lib/design-agent-payload";
import { hasProjectAccess } from "@/lib/project-access";
import { jsonError } from "@/lib/api-response";
import type { designAgentTask } from "@/trigger/design-agent";

export const runtime = "nodejs";

function unauthorized() {
  return jsonError({ status: 401, error: "Unauthorized", code: "unauthorized" });
}

function forbidden() {
  return jsonError({ status: 403, error: "Forbidden", code: "forbidden" });
}

// POST /api/ai/design
// Triggers the design-agent Trigger.dev task and persists a TaskRun record
// scoped to the requesting user + project so the token route can verify ownership later.
export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return unauthorized();

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError({
      status: 400,
      error: "Invalid JSON body",
      code: "invalid_json",
    });
  }

  const parsed = designAgentPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError({
      status: 400,
      error: "Invalid body",
      code: "invalid_body",
      issues: parsed.error.flatten(),
    });
  }

  const operation = z.uuid().safeParse(request.headers.get("x-ai-operation-id"));
  if (!operation.success) return jsonError({ status: 400, code: "invalid_operation", error: "Invalid operation ID" });
  const projectId = parsed.data.roomId;
  const accessible = await hasProjectAccess(projectId);
  if (!accessible) return forbidden();

  return dispatchAiJob(userId, projectId, "design", (reservationId) =>
    tasks.trigger<typeof designAgentTask>(
      "design-agent",
      { ...parsed.data, projectId, reservationId },
      { idempotencyKey: reservationId, ttl: aiLimits.queueSeconds },
    ),
    { id: operation.data, payload: parsed.data },
  );
}
