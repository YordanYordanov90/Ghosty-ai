import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { getAiOperationForUser } from "@/lib/ai-operation";
import { jsonError, jsonOk, NO_STORE_HEADERS } from "@/lib/api-response";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ operationId: string }> }) {
  const { userId } = await auth();
  const id = z.uuid().safeParse((await context.params).operationId);
  if (!userId || !id.success) return jsonError({ status: 403, error: "Forbidden", code: "forbidden" });
  const operation = await getAiOperationForUser(id.data, userId);
  if (!operation) {
    return jsonError({ status: 404, error: "Operation unavailable", code: "not_found" });
  }
  return jsonOk(operation, { headers: NO_STORE_HEADERS });
}
