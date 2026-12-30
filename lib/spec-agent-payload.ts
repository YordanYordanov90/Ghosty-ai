import { z } from "zod";
import { aiProjectSchema, aiTaskProjectSchema } from "./ai-project";

/** Permissive chat message — `role` covers user/assistant/system; content is bounded. */
export const specChatMessageSchema = z
  .object({
    role: z.enum(["user", "assistant", "system"]),
    content: z.string().min(1).max(20_000),
  })
  .strict();

/**
 * Permissive node snapshot used as LLM context. We don't try to enforce the full
 * React Flow shape — the canvas snapshot is fed to the model verbatim, so we keep
 * fields the prompt actually needs (id, label, shape, position).
 */
export const specCanvasNodeSchema = z
  .object({
    id: z.string().min(1).max(200),
    position: z
      .object({ x: z.number(), y: z.number() })
      .partial()
      .optional(),
    data: z
      .object({
        label: z.string().max(2000).optional(),
        shape: z.string().max(80).optional(),
        color: z.string().max(40).optional(),
        textColor: z.string().max(40).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export const specCanvasEdgeSchema = z
  .object({
    id: z.string().min(1).max(200),
    source: z.string().min(1).max(200),
    target: z.string().min(1).max(200),
    data: z
      .object({
        label: z.string().max(2000).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const specFields = {
  chatHistory: z.array(specChatMessageSchema).max(200).default([]),
  nodes: z.array(specCanvasNodeSchema).max(500).default([]),
  edges: z.array(specCanvasEdgeSchema).max(1000).default([]),
};

export const specAgentWirePayloadSchema = aiProjectSchema.safeExtend(specFields);
export const specAgentTaskPayloadSchema = aiTaskProjectSchema.safeExtend(specFields);
export type SpecAgentTaskPayload = z.infer<typeof specAgentTaskPayloadSchema>;
