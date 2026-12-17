import { logger, schedules, schemaTask } from "@trigger.dev/sdk";
import { z } from "zod";
import { cleanupProject, sweepProjectDeletions } from "@/lib/project-deletion";

export const cleanupProjectTask = schemaTask({
  id: "cleanup-project",
  schema: z.object({ projectId: z.uuid() }),
  retry: { maxAttempts: 3, factor: 2, minTimeoutInMs: 1000, maxTimeoutInMs: 10000 },
  run: async ({ projectId }) => cleanupProject(projectId),
});

export const sweepProjectDeletionsTask = schedules.task({
  id: "sweep-project-deletions",
  cron: "*/5 * * * *",
  run: async () => {
    const result = await sweepProjectDeletions();
    logger.info("project_deletion_sweep", result);
    return result;
  },
});
