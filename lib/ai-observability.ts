import { z } from "zod";

export const AI_MODEL_ID = "gpt-4o";

// Rates are optional deployment configuration and are expressed in USD per million tokens.
const rate = z.coerce.number().finite().nonnegative();
function configuredRate(value: string | undefined) {
  return value?.trim() ? rate.parse(value) : undefined;
}
const inputRate = configuredRate(process.env.AI_INPUT_USD_PER_MILLION);
const outputRate = configuredRate(process.env.AI_OUTPUT_USD_PER_MILLION);

export function generationUsage(usage: { inputTokens?: number; outputTokens?: number }) {
  const { inputTokens, outputTokens } = usage;
  const estimatedCostUsd = inputRate !== undefined && outputRate !== undefined
    && inputTokens !== undefined && outputTokens !== undefined
    ? (inputTokens * inputRate + outputTokens * outputRate) / 1_000_000
    : null;
  return { model: AI_MODEL_ID, inputTokens, outputTokens, estimatedCostUsd };
}
