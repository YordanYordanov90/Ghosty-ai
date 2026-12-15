import { AI_PROMPT_LENGTH } from "./ai-chat-feed-constants";
import { z } from "zod";
import { aiProjectSchema, aiTaskProjectSchema } from "./ai-project";

const designFields = { prompt: z.string().min(1).max(AI_PROMPT_LENGTH) };

export const designAgentPayloadSchema = aiProjectSchema.safeExtend(designFields);
export const designAgentTaskPayloadSchema = aiTaskProjectSchema.safeExtend(designFields);
