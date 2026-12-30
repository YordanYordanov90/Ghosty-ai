import { z } from "zod";
import { auth } from "@clerk/nextjs/server";
import { tasks } from "@trigger.dev/sdk";

import { dispatchAiJob } from "@/lib/ai-dispatch";
import { aiLimits } from "@/lib/ai-limits";
import { specAgentWirePayloadSchema } from "@/lib/spec-agent-payload";
import { hasProjectAccess } from "@/lib/project-access";
import { jsonError } from "@/lib/api-response";
import type { generateSpecTask } from "@/trigger/generate-spec";

export const runtime = "nodejs";

function unauthorized() {
  return jsonError({ status: 401, error: "Unauthorized", code: "unauthorized" });
}

function forbidden() {
  return jsonError({ status: 403, error: "Forbidden", code: "forbidden" });
}

// POST /api/ai/spec
// Triggers the generate-spec Trigger.dev task and persists a TaskRun record
// scoped to the requesting user + project so the token route can verify ownership later.
// The project is resolved server-side from `roomId` — never trust a client-supplied projectId.
export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return unauthorized();

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError({ status: 400, error: "Invalid JSON body", code: "invalid_json" });
  }

  const parsed = specAgentWirePayloadSchema.safeParse(raw);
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

  return dispatchAiJob(userId, projectId, "spec", (reservationId) =>
    tasks.trigger<typeof generateSpecTask>(
      "generate-spec",
      { ...parsed.data, projectId, reservationId },
      { idempotencyKey: reservationId, ttl: aiLimits.queueSeconds },
    ),
    { id: operation.data, payload: parsed.data },
  );
}
