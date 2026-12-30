import { and, eq, gt, gte, isNull, or, sql } from "drizzle-orm";
import { aiUsage, projects, taskRuns } from "@/drizzle/schema";
import { withDispatchDb, withWorkerDb, type Transaction } from "./db-access";
import { aiLimits, checkAiLimits, utcDayStart, type AiKind } from "./ai-limits";

// All instances acquire these transaction-scoped locks in the same order.
// Separate namespaces keep a project hash from colliding with a user hash.
async function lockUsage(tx: Transaction, userId: string, projectId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(1, hashtext(${userId}))`);
  await tx.execute(sql`select pg_advisory_xact_lock(2, hashtext(${projectId}))`);
  const clock = await tx.execute<{ now: string }>(
    sql`select floor(extract(epoch from clock_timestamp()) * 1000) as now`,
  );
  return Number(clock.rows[0].now);
}

export async function reserveAiUsage(userId: string, projectId: string, kind: AiKind, operation?: { id: string; hash: string }) {
  return withDispatchDb(async (tx) => {
    const now = await lockUsage(tx, userId, projectId);
    const [project] = await tx.select({ id: projects.id }).from(projects)
      .where(and(eq(projects.id, projectId), isNull(projects.deletingAt))).limit(1);
    if (!project) return { unavailable: true } as const;
    if (operation) {
      const [existing] = await tx.select().from(aiUsage).where(eq(aiUsage.id, operation.id));
      if (existing) {
        if (existing.userId !== userId || existing.projectId !== projectId || existing.kind !== kind || existing.requestHash !== operation.hash) {
          return { conflict: true } as const;
        }
        if (!existing.runId && existing.activeUntil.getTime() <= now) return { expired: true } as const;
        return { reservationId: existing.id, runId: existing.runId, remaining: null } as const;
      }
    }
    const start = utcDayStart(now);
    const since = new Date(Math.min(start, now - aiLimits.cooldownSeconds * 1000));
    const active = gt(aiUsage.activeUntil, new Date(now));
    const rows = await tx.select().from(aiUsage).where(or(
      and(eq(aiUsage.userId, userId), or(gte(aiUsage.reservedAt, since), active)),
      and(eq(aiUsage.projectId, projectId), active),
    ));

    // Unclaimed reservations hold capacity only until their queue deadline.
    const mine = rows.filter(row => row.userId === userId && (row.startedAt || row.activeUntil.getTime() > now));
    const used = mine.filter(row => row.kind === kind && row.reservedAt.getTime() >= start).length;
    const denial = checkAiLimits(kind, now, {
      busy: rows.some(row => row.activeUntil.getTime() > now),
      used,
      lastRequest: mine.length ? Math.max(...mine.map(row => row.reservedAt.getTime())) : null,
    });
    if (denial) return { denial } as const;

    const [reservation] = await tx.insert(aiUsage).values({
      ...(operation ? { id: operation.id, requestHash: operation.hash } : {}),
      userId, projectId, kind, reservedAt: new Date(now),
      activeUntil: new Date(now + aiLimits.queueSeconds * 1000),
    }).returning({ id: aiUsage.id });
    return { reservationId: reservation.id, remaining: aiLimits[kind] - used - 1 } as const;
  });
}

export async function claimAiUsage(
  reservationId: string, projectId: string, kind: AiKind, runId: string,
) {
  return withWorkerDb(async (tx) => {
    const [row] = await tx.select({ userId: aiUsage.userId }).from(aiUsage)
      .where(eq(aiUsage.id, reservationId));
    if (!row) return false;
    const now = await lockUsage(tx, row.userId, projectId);
    const claimed = await tx.update(aiUsage).set({
      runId, status: "running", startedAt: sql`coalesce(${aiUsage.startedAt}, clock_timestamp())`,
      activeUntil: new Date(now + (aiLimits.maxRunSeconds + 60) * 1000),
    }).where(and(
      eq(aiUsage.id, reservationId), eq(aiUsage.kind, kind), eq(aiUsage.projectId, projectId),
      gt(aiUsage.activeUntil, new Date(now)), or(isNull(aiUsage.runId), eq(aiUsage.runId, runId)),
      sql`exists (select 1 from ${projects} where ${projects.id} = ${projectId} and ${projects.deletingAt} is null)`,
    )).returning({ id: aiUsage.id });
    if (!claimed.length) return false;
    await tx.insert(taskRuns).values({ runId, projectId, ownerId: row.userId }).onConflictDoNothing();
    return true;
  });
}

export async function releaseAiUsage(reservationId: string, runId?: string) {
  // A dispatch timeout may race a successful start. Never release another run's slot.
  await withDispatchDb(tx => tx.update(aiUsage).set({ activeUntil: sql`date_trunc('milliseconds', clock_timestamp())` }).where(and(
    eq(aiUsage.id, reservationId),
    or(isNull(aiUsage.runId), runId ? eq(aiUsage.runId, runId) : undefined),
  )));
}

// The API and worker may record the run in either order.
export async function recordAiRun(reservationId: string, runId: string, projectId: string, userId: string) {
  await withDispatchDb(async tx => {
    const updated = await tx.update(aiUsage).set({ runId }).where(and(
      eq(aiUsage.id, reservationId), eq(aiUsage.userId, userId), eq(aiUsage.projectId, projectId),
      or(isNull(aiUsage.runId), eq(aiUsage.runId, runId)),
    )).returning({ id: aiUsage.id });
    if (!updated.length) throw new Error("Run does not match operation");
    await tx.insert(taskRuns).values({ runId, projectId, ownerId: userId }).onConflictDoNothing();
  });
}

export async function finishAiUsage(reservationId: string, runId: string, status: "completed" | "failed" | "cancelled") {
  await withWorkerDb(tx => tx.update(aiUsage).set({ status, activeUntil: sql`date_trunc('milliseconds', clock_timestamp())` })
    .where(and(eq(aiUsage.id, reservationId), eq(aiUsage.runId, runId))));
}

export async function getDesignApplyState(reservationId: string, runId: string) {
  const [row] = await withWorkerDb(tx => tx.select({ state: aiUsage.designApplyState }).from(aiUsage)
    .where(and(eq(aiUsage.id, reservationId), eq(aiUsage.runId, runId))).limit(1));
  if (!row) throw new Error("Design operation unavailable");
  return row.state;
}

export async function beginDesignApply(reservationId: string, runId: string) {
  const rows = await withWorkerDb(tx => tx.update(aiUsage).set({ designApplyState: "applying" })
    .where(and(eq(aiUsage.id, reservationId), eq(aiUsage.runId, runId),
      eq(aiUsage.kind, "design"), isNull(aiUsage.designApplyState)))
    .returning({ id: aiUsage.id }));
  if (!rows.length) throw new Error("Design application already started");
}

export async function confirmDesignApply(reservationId: string, runId: string) {
  const rows = await withWorkerDb(tx => tx.update(aiUsage).set({ designApplyState: "applied" })
    .where(and(eq(aiUsage.id, reservationId), eq(aiUsage.runId, runId),
      eq(aiUsage.designApplyState, "applying"))).returning({ id: aiUsage.id }));
  if (!rows.length) throw new Error("Design application could not be confirmed");
}

export async function rejectAiDispatch(reservationId: string) {
  const rows = await withDispatchDb(tx => tx.update(aiUsage).set({
    status: "failed", activeUntil: sql`date_trunc('milliseconds', clock_timestamp())`,
  }).where(and(eq(aiUsage.id, reservationId), isNull(aiUsage.runId), isNull(aiUsage.startedAt)))
    .returning({ id: aiUsage.id }));
  return rows.length === 1;
}
