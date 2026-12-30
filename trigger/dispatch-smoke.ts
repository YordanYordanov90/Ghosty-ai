import { task } from "@trigger.dev/sdk";

/** No-op task for verifying Trigger.dev idempotency during dispatch recovery tests. */
export const dispatchSmokeTask = task({
  id: "dispatch-smoke",
  run: async () => ({ ok: true as const }),
});