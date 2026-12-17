import { AI_MODEL_ID, generationUsage } from "@/lib/ai-observability";
import { resumeDesignApply } from "@/lib/design-apply-policy";
import { beginDesignApply, claimAiUsage, confirmDesignApply, finishAiUsage, getDesignApplyState } from "@/lib/ai-usage";
import { isTransientAiError } from "@/lib/ai-retry";
import { createOpenAI } from "@ai-sdk/openai";
import { AbortTaskRunError, logger, metadata, schemaTask } from "@trigger.dev/sdk";
import { LiveblocksError } from "@liveblocks/node";
import { mutateFlow } from "@liveblocks/react-flow/node";
import { generateText, type LanguageModel } from "ai";
import { designAgentTaskPayloadSchema } from "@/lib/design-agent-payload";
import {
  applyDesignAgentActions,
  designAgentPlanSchema,
  type DesignAgentPlan,
} from "@/lib/design-agent-schema";
import { designAgentPresenceUserId } from "@/lib/design-agent-constants";
import { AI_STATUS_FEED_ID } from "@/lib/ai-status-feed-constants";
import { normalizeDesignAgentPlanJson } from "@/lib/design-agent-plan-normalize";
import { getLiveblocks } from "@/lib/liveblocks";
import { postDesignAgentFeedMessage } from "@/lib/liveblocks-design-agent";
import type { CanvasEdge, CanvasNode } from "@/types/canvas";

export { designAgentTaskPayloadSchema };

const SYSTEM_PROMPT = `You are Ghosty AI Architect. Convert the user's request into a concise plan of canvas mutations for a collaborative system-design canvas.

Rules:
- Use only these node shapes: rectangle, diamond, circle, pill, cylinder, hexagon.
- Colors: reference palette by colorIndex 0–7 only (0 neutral, 1 blue, 2 purple, 3 orange, 4 red, 5 pink, 6 green, 7 teal). Prefer varied indices for distinct components.
- Layout: left-to-right or top-down flow. Minimum spacing ~280px horizontally and ~140px vertically between node positions (node position is top-left).
- Default dimensions are chosen if omitted on addNode; you may set width (80–480) and height (48–400) when helpful.
- Prefer rectangle for services/modules, diamond for decisions, cylinder for data stores.
- Use short labels (≤ 80 chars). Connect nodes with addEdge after nodes exist.
- If the user asks to modify the existing diagram, prefer update/move/delete actions referencing existing node ids from the canvas snapshot.
- Keep action count reasonable (≤ 40). Return a helpful summary string for collaborators.

Canvas snapshot format: nodes and edges arrays use the same ids as on the canvas.`;

/** OpenAI structured-json mode rejects Zod discriminated unions; we ask for raw JSON then validate. */
const JSON_SHAPE_INSTRUCTION = `

Respond with exactly one JSON object (no markdown code fences, no prose before or after). Shape:
{
  "summary": string,
  "actions": Action[]
}
Each Action MUST have a "type" field using EXACTLY one of these camelCase string values (no snake_case, no abbreviations):
  "addNode" | "moveNode" | "resizeNode" | "updateNodeData" | "deleteNode" | "addEdge" | "deleteEdge"

Fields per type (only include fields for that type):
- { "type": "addNode", "id": string, "label": string, "shape": "rectangle"|"diamond"|"circle"|"pill"|"cylinder"|"hexagon", "x": number, "y": number, "width"?: number, "height"?: number, "colorIndex"?: 0-7 }
- { "type": "moveNode", "id": string, "x": number, "y": number }
- { "type": "resizeNode", "id": string, "width": number, "height": number }
- { "type": "updateNodeData", "id": string, "label"?: string, "shape"?: string, "colorIndex"?: 0-7 }
- { "type": "deleteNode", "id": string }
- { "type": "addEdge", "id": string, "source": string, "target": string, "label"?: string }
- { "type": "deleteEdge", "id": string }

CRITICAL: The "type" field must be exactly one of the seven camelCase strings above. Do not use any other value.
`;

class InvalidDesignPlanError extends Error {}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)```$/m.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) {
    throw new Error("Model output did not contain a JSON object");
  }
  try {
    const parsed: unknown = JSON.parse(candidate.slice(start, end + 1));
    return normalizeDesignAgentPlanJson(parsed);
  } catch {
    throw new Error("Model output was not valid JSON");
  }
}

async function generateDesignPlan(
  model: LanguageModel,
  userPayloadJson: string,
  repairHint?: string,
): Promise<DesignAgentPlan> {
  const repair =
    repairHint !== undefined
      ? `\nPrevious attempt failed validation: ${repairHint}\nReturn corrected JSON only. Ensure every action "type" is one of: "addNode","moveNode","resizeNode","updateNodeData","deleteNode","addEdge","deleteEdge" — exact camelCase, no other values.`
      : "";

  const { text, usage } = await generateText({
    model,
    system: SYSTEM_PROMPT + JSON_SHAPE_INSTRUCTION + repair,
    prompt: userPayloadJson,
    temperature: 0.2,
    maxOutputTokens: 8192,
  });

  logger.info("ai_generation_usage", { kind: "design", ...generationUsage(usage) });
  let raw: unknown;
  try {
    raw = extractJsonObject(text);
  } catch {
    throw new InvalidDesignPlanError("Response was not a JSON object.");
  }
  const parsed = designAgentPlanSchema.safeParse(raw);
  if (!parsed.success) {
    throw new InvalidDesignPlanError(
      parsed.error.issues
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("; "),
    );
  }
  return parsed.data;
}

async function generateDesignPlanWithRetry(
  model: LanguageModel,
  userPayloadJson: string,
): Promise<DesignAgentPlan> {
  let lastErr: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await generateDesignPlan(model, userPayloadJson, lastErr);
    } catch (e) {
      if (!(e instanceof InvalidDesignPlanError) || attempt === 1) throw e;
      lastErr = e.message;
    }
  }
  throw new Error("design plan generation exhausted retries");
}

async function snapshotCanvasJson(roomId: string) {
  const liveblocks = getLiveblocks();
  try {
    const doc = (await liveblocks.getStorageDocument(roomId, "json")) as Record<
      string,
      unknown
    >;
    const flow = doc.flow as
      | {
          nodes?: Record<string, CanvasNode>;
          edges?: Record<string, CanvasEdge>;
        }
      | undefined;
    if (!flow?.nodes && !flow?.edges) {
      return { nodes: [] as CanvasNode[], edges: [] as CanvasEdge[] };
    }
    const nodes = flow.nodes ? Object.values(flow.nodes) : [];
    const edges = flow.edges ? Object.values(flow.edges) : [];
    return { nodes, edges };
  } catch (err) {
    logger.warn("design-agent: could not read storage snapshot", { roomId });
    throw err;
  }
}

async function pulseAiPresence(
  liveblocks: ReturnType<typeof getLiveblocks>,
  roomId: string,
  aiUserId: string,
  thinking: boolean,
  cursor: { x: number; y: number },
) {
  await liveblocks.setPresence(roomId, {
    userId: aiUserId,
    data: { cursor, thinking },
    userInfo: {
      name: "Ghosty AI",
      color: "#6457f9",
    },
    ttl: 180,
  });
}

async function clearAiPresence(
  liveblocks: ReturnType<typeof getLiveblocks>,
  roomId: string,
  aiUserId: string,
) {
  await liveblocks.setPresence(roomId, {
    userId: aiUserId,
    data: { cursor: null, thinking: false },
    userInfo: {
      name: "Ghosty AI",
      color: "#6457f9",
    },
    ttl: 2,
  });
}

async function ensureAiStatusFeed(
  liveblocks: ReturnType<typeof getLiveblocks>,
  roomId: string,
) {
  try {
    await liveblocks.getFeed({ roomId, feedId: AI_STATUS_FEED_ID });
    return;
  } catch {
    /* feed missing — create */
  }
  try {
    await liveblocks.createFeed({
      roomId,
      feedId: AI_STATUS_FEED_ID,
      metadata: { name: "AI Status" },
    });
  } catch (err) {
    if (err instanceof LiveblocksError && err.status === 409) return;
    throw err;
  }
}

async function postAiStatusMessage(
  liveblocks: ReturnType<typeof getLiveblocks>,
  roomId: string,
  data: { runId: string; phase: "start" | "processing" | "complete" | "error"; message: string },
) {
  await ensureAiStatusFeed(liveblocks, roomId);
  const mappedPhase =
    data.phase === "complete" || data.phase === "error" ? data.phase : "active";
  await liveblocks.createFeedMessage({
    roomId,
    feedId: AI_STATUS_FEED_ID,
    data: {
      runId: data.runId,
      phase: mappedPhase,
      taskKind: "design",
      text: data.message,
      ts: Date.now(),
    },
  });
}

export const designAgentTask = schemaTask({
  id: "design-agent",
  schema: designAgentTaskPayloadSchema,
  retry: { maxAttempts: 3, factor: 2, minTimeoutInMs: 1000, maxTimeoutInMs: 10000 },
  onComplete: ({ payload, ctx, result }) => finishAiUsage(payload.reservationId, ctx.run.id, result.ok ? "completed" : "failed"),
  onCancel: ({ payload, ctx }) => finishAiUsage(payload.reservationId, ctx.run.id, "cancelled"),
  run: async (job, { ctx }) => {
    const startedAt = Date.now();
    const runId = ctx.run.id;
    if (!await claimAiUsage(job.reservationId, job.projectId, "design", runId)) {
      throw new AbortTaskRunError("Generation reservation is invalid or expired.");
    }
    const aiUserId = designAgentPresenceUserId(runId);
    const liveblocks = getLiveblocks();
    const room = job.projectId;

    const setStatus = async (
      phase: "start" | "processing" | "complete" | "error",
      message: string,
    ) => {
      metadata.set("phase", phase);
      metadata.set("lastMessage", message);
      metadata.set("runId", runId);
      await Promise.allSettled([
        postDesignAgentFeedMessage(liveblocks, room, { runId, phase, message }).catch(() => {
          logger.error("design-agent activity feed failed", { runId });
        }),
        postAiStatusMessage(liveblocks, room, { runId, phase, message }).catch(() => {
          logger.error("design-agent status feed failed", { runId });
        }),
      ]);
    };

    await setStatus("start", "Starting AI Architect…");
    let applying = false;
    try {
      const previous = await getDesignApplyState(job.reservationId, runId);
      switch (resumeDesignApply(previous)) {
        case "already_applied":
          await setStatus("complete", "Design update complete.");
          return { ok: true as const, runId, summary: "Design update complete.", actionCount: 0 };
        case "uncertain":
          applying = true;
          throw new Error("Design application is uncertain");
        default:
          break;
      }
      await pulseAiPresence(liveblocks, room, aiUserId, true, {
        x: 320,
        y: 220,
      });
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) {
        await setStatus("error", "Design generation is unavailable.");
        throw new AbortTaskRunError("Design generation is unavailable.");
      }

      await setStatus("processing", "Reading canvas and interpreting your prompt…");
      await pulseAiPresence(liveblocks, room, aiUserId, true, {
        x: 420,
        y: 280,
      });

      const snapshot = await snapshotCanvasJson(room);
      const snapshotBrief = {
        nodes: snapshot.nodes.map((n) => ({
          id: n.id,
          label: n.data?.label,
          shape: n.data?.shape,
          x: n.position?.x,
          y: n.position?.y,
        })),
        edges: snapshot.edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
        })),
      };

      const openai = createOpenAI({ apiKey });
      const model = openai(AI_MODEL_ID);

      await pulseAiPresence(liveblocks, room, aiUserId, true, {
        x: 380,
        y: 360,
      });

      const userPayloadJson = JSON.stringify({
        userPrompt: job.prompt,
        projectId: job.projectId,
        canvas: snapshotBrief,
      });

      const plan = await generateDesignPlanWithRetry(model, userPayloadJson);

      await setStatus("processing", "Applying changes to the shared canvas…");

      await beginDesignApply(job.reservationId, runId);
      applying = true;
      await mutateFlow<CanvasNode, CanvasEdge>(
        { client: liveblocks, roomId: room },
        async (flow) => {
          applyDesignAgentActions(flow, plan.actions);
        },
      );

      await confirmDesignApply(job.reservationId, runId);
      applying = false;
      await setStatus("complete", plan.summary || "Design update complete.");
      logger.info("ai_generation_finished", { kind: "design", runId, durationMs: Date.now() - startedAt, outcome: "completed" });
      logger.info("design-agent completed", {
        runId,
        actionCount: plan.actions.length,
      });

      return {
        ok: true as const,
        runId,
        summary: plan.summary,
        actionCount: plan.actions.length,
      };
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      logger.warn("ai_generation_attempt_failed", { kind: "design", runId, durationMs });
      if (!isTransientAiError(err)) {
        logger.info("ai_generation_finished", { kind: "design", runId, durationMs, outcome: "failed" });
      }
      if (applying) {
        logger.error("design-agent application could not be confirmed", { runId });
        await setStatus("error", "Design changes may have been applied. Review the canvas before retrying.");
        throw new AbortTaskRunError("Design application could not be confirmed.");
      }
      if (isTransientAiError(err)) {
        logger.warn("design-agent encountered a temporary failure", { runId });
        throw err;
      }
      logger.error("design-agent failed", { runId });
      await setStatus("error", "Design generation failed. Please try again.");
      throw new AbortTaskRunError("Design generation failed. Please try again.");
    } finally {
      try {
        await clearAiPresence(liveblocks, room, aiUserId);
      } catch {
        logger.warn("design-agent: failed to clear AI presence", { runId });
      }
    }
  },
});
