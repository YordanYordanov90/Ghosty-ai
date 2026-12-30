import { and, eq } from "drizzle-orm";
import { aiUsage } from "@/drizzle/schema";
import { withUserDb } from "@/lib/db-access";
import { getCurrentUserIdentity, hasProjectAccess } from "@/lib/project-access";
import { isOperationExpired, type OperationSnapshot } from "@/lib/ai-run-tracking";

export async function loadAiOperationRow(operationId: string, userId: string, primaryEmail: string | null = null): Promise<OperationSnapshot & {
  status: (typeof aiUsage.$inferSelect)["status"];
  designApplyState: (typeof aiUsage.$inferSelect)["designApplyState"];
} | null> {
  const [operation] = await withUserDb({ userId, primaryEmail }, tx => tx.select().from(aiUsage)
    .where(and(eq(aiUsage.id, operationId), eq(aiUsage.userId, userId))).limit(1));
  if (!operation) return null;
  return {
    runId: operation.runId,
    status: operation.status,
    kind: operation.kind,
    projectId: operation.projectId,
    designApplyState: operation.designApplyState,
    expired: isOperationExpired(operation.activeUntil, operation.runId),
  };
}

export async function getAiOperationForUser(operationId: string, userId: string) {
  const identity = await getCurrentUserIdentity();
  if (!identity || identity.userId !== userId) return null;
  const operation = await loadAiOperationRow(operationId, userId, identity.primaryEmail);
  if (!operation || !await hasProjectAccess(operation.projectId)) return null;
  return operation;
}