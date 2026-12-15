import { z } from "zod";

export type AiKind = "design" | "spec";

const daily = z.coerce.number().int().min(0).max(10000);
const optionalSetting = (value: string | undefined) => value?.trim() ? value : undefined;

export const aiLimits = {
  design: daily.default(20).parse(optionalSetting(process.env.AI_DAILY_DESIGNS)),
  spec: daily.default(10).parse(optionalSetting(process.env.AI_DAILY_SPECS)),
  cooldownSeconds: z.coerce.number().int().min(0).max(3600).default(10)
    .parse(optionalSetting(process.env.AI_COOLDOWN_SECONDS)),
  queueSeconds: 300,
  maxRunSeconds: 3600,
};

export function utcDayStart(now: number) {
  return Math.floor(now / 86_400_000) * 86_400_000;
}

export function checkAiLimits(
  kind: AiKind,
  now: number,
  usage: { busy: boolean; used: number; lastRequest: number | null },
  limits = aiLimits,
) {
  const reset = utcDayStart(now) + 86_400_000;
  if (usage.used >= limits[kind]) {
    return {
      code: "daily_limit", status: 429, retryAfter: Math.ceil((reset - now) / 1000),
      error: limits[kind] === 0
        ? "Generation is currently disabled."
        : `Daily ${kind} limit reached. Try again after midnight UTC.`,
    };
  }
  if (usage.busy) {
    return {
      code: "ai_busy", status: 409, retryAfter: 5,
      error: "You or a teammate already have a generation in progress. Wait for it to finish.",
    };
  }
  if (usage.lastRequest !== null) {
    const retryAfter = Math.ceil((usage.lastRequest + limits.cooldownSeconds * 1000 - now) / 1000);
    if (retryAfter > 0) {
      return {
        code: "ai_cooldown", status: 429, retryAfter,
        error: `Please wait ${retryAfter} seconds before generating again.`,
      };
    }
  }
  return null;
}
