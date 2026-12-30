// Only known transient failures are eligible for a worker retry.
export function isTransientAiError(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 3) return false;
  const detail = error as { status?: unknown; statusCode?: unknown; code?: unknown; name?: unknown; cause?: unknown };
  const status = detail.statusCode ?? detail.status;
  if (typeof status === "number" && (status === 429 || status >= 500)) return true;
  if (typeof detail.code === "string" && (
    ["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ECONNREFUSED", "40001", "40P01"].includes(detail.code)
    || detail.code.startsWith("08")
  )) return true;
  if (["BlobServiceNotAvailable", "BlobServiceRateLimited", "BlobServiceNotAvailableError", "BlobServiceRateLimitedError"].includes(String(detail.name))) return true;
  return isTransientAiError(detail.cause, depth + 1);
}
