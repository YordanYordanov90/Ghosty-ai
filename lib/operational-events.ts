/**
 * Structured operational logs for the Next.js process. Payloads must not include
 * prompts, canvas graphs, generated documents, or credentials.
 */
const FORBIDDEN_PAYLOAD_KEYS = new Set([
  "prompt",
  "message",
  "nodes",
  "edges",
  "canvas",
  "markdown",
  "spec",
  "content",
  "text",
  "chatHistory",
  "summary",
  "actions",
  "authorization",
  "cookie",
  "secret",
  "token",
  "apiKey",
  "password",
]);

export function sanitizeOperationalPayload(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (FORBIDDEN_PAYLOAD_KEYS.has(key)) continue;
    if (value !== undefined) safe[key] = value;
  }
  return safe;
}

export function logOperationalEvent(
  event: string,
  payload: Record<string, unknown> = {},
) {
  console.info(event, sanitizeOperationalPayload(payload));
}

export function logOperationalError(
  event: string,
  payload: Record<string, unknown> = {},
) {
  console.error(event, sanitizeOperationalPayload(payload));
}