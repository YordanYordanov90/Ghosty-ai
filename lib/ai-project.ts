import { z } from "zod";

// The editor sends roomId. Dispatched jobs also carry the authorized projectId.
// safeExtend retains this invariant when adding each task's fields.
const projectId = z.uuid().toLowerCase();

export const aiProjectSchema = z
  .object({ roomId: projectId, projectId: projectId.optional() })
  .refine((value) => value.projectId === undefined || value.projectId === value.roomId, {
    message: "Room and project must match",
    path: ["projectId"],
  });

export const aiTaskProjectSchema = aiProjectSchema.safeExtend({ projectId, reservationId: z.uuid() });
