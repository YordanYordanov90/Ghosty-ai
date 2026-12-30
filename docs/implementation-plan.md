# Ghosty AI stabilization plan

Reviewed on 15 December 2026 against the local working tree. Changes remain uncommitted and undeployed.

**Implementation is in progress.** Recovery, retry protection, canvas revision checks, deletion cleanup, component separation, CI and operational events are implemented locally. Live-service interruption tests, existing canvas audits and release verification remain open.

Checked tasks indicate locally implemented and verified work. Open tasks may contain implemented steps awaiting verification. See the [product brief](product.md) and [architecture guide](architecture.md).

| Phase | Progress | Status |
| --- | --- | --- |
| 1. Authorization and regression testing | 3/3 | Implemented |
| 2. AI usage protection | 3/3 | Implemented |
| 3. AI generation reliability | 3/3 | Verified locally; browser and live Trigger reconnect tests remain manual |
| 4. Canvas and data integrity | 3/3 | Verified locally; production Blob audit and live two-editor checks remain manual |
| 5. Maintainability and simplification | 3/3 | Interaction policy tests added; two-editor canvas checks remain manual |
| 6. Production readiness | 2/3 | CI script + journey test map; staging sign-off table open |

## Phase 1 — Authorization and regression testing

- [x] **1.1 Establish automated tests.** Run credential-free tests with `npm test` using Node and the existing TypeScript tooling. Cover owners, collaborators, unrelated users and removed collaborators in [permission tests](../tests/project-access.test.ts).
- [x] **1.2 Bind AI jobs to the authorized project.** Both APIs and workers validate matching UUIDs through the [shared schema](../lib/ai-project.ts). [Regression tests](../tests/ai-project.test.ts) cover valid editor requests, malformed room names and conflicting IDs.
- [x] **1.3 Centralize project permissions.** Use [project access checks](../lib/project-access.ts) and [role rules](../lib/project-permissions.ts) for member and owner actions. The [run token handler](../lib/ai-run-token.ts) checks both the requester and current membership.

## Phase 2 — AI usage protection

- [x] **2.1 Define shared limits.** [Server defaults](../lib/ai-limits.ts) allow 20 designs and 10 specs per user per UTC day, one active job per user and project, and a 10-second cooldown. The [prompt limit](../lib/ai-chat-feed-constants.ts) is 10,000 characters.
- [x] **2.2 Enforce limits before dispatch.** [PostgreSQL reservations](../lib/ai-usage.ts) serialize concurrent requests. Worker claims, expiry and release protect the allowance during failures. [Integration tests](../tests/ai-usage.integration.test.ts) exercise competing users, competing projects, failed dispatch and abandoned reservations.
- [x] **2.3 Explain availability in both AI tabs.** The [submission hook](../hooks/use-ai-submission.ts) prevents repeated submissions while a request is pending, reports remaining capacity after acceptance and honors retry delays. Rejected prompts stay out of shared chat.

## Phase 3 — AI generation reliability

- [x] **3.1 Make dispatch recoverable.** A user must be able to find the original job after a timeout or partial database failure.
  - [x] Reserve usage before dispatch, pass the reservation ID as the Trigger.dev idempotency key and report tracking failures explicitly in [dispatch](../lib/ai-dispatch.ts).
  - [x] Persist a stable operation ID before dispatch and reuse it across retries of the same submission. Decide how to extend the existing reservation and run records before adding another table.
  - [x] Track pending, running, completed, failed and cancelled operations. Reconcile a missing run ID whether the worker or the API records it first. Preserve ownership and membership checks during recovery.
  - [x] Verify lost responses and duplicate submissions with PostgreSQL, then cover dispatch rejection and failed run-record inserts. [`ai-dispatch.integration.test.ts`](../tests/ai-dispatch.integration.test.ts) and [`ai-usage.integration.test.ts`](../tests/ai-usage.integration.test.ts) cover simulated dispatch, worker-first reconciliation and failed run-record repair. Optional live Trigger idempotency uses [`dispatch-smoke`](../trigger/dispatch-smoke.ts) when `AI_TEST_TRIGGER_LIVE=1` and real Trigger credentials are set.

- [x] **3.2 Make worker retries safe.** Repeating a generation must preserve collaborators’ edits and produce at most one saved spec.
  - [x] Make [design](../trigger/design-agent.ts) and [spec](../trigger/generate-spec.ts) workers throw on failure. Use guarded retries for known transient failures. Attempt design presence cleanup in `finally`.
  - [x] Distinguish temporary errors from permanent failures. Keep provider details out of user messages and sensitive content out of logs.
  - [x] Use a stable spec identity per operation. [`spec-artifact.integration.test.ts`](../tests/spec-artifact.integration.test.ts) covers stable operation IDs, index repair and simulated upload loss. Optional live Blob recovery uses [`spec-artifact.live.test.ts`](../tests/spec-artifact.live.test.ts) when `AI_TEST_BLOB_LIVE=1` and a real `BLOB_READ_WRITE_TOKEN` are set.
  - [x] Verify the application marker with Liveblocks. [`design-apply-policy.ts`](../lib/design-apply-policy.ts) gates worker replay; [`design-apply.integration.test.ts`](../tests/design-apply.integration.test.ts) covers applying, uncertain and applied states. Liveblocks interruption after collaborator edits remains a manual isolated-service check.
  - [x] Verify bounded retries for proven safe cases. [`ai-retry.test.ts`](../tests/ai-retry.test.ts) covers transient provider, database and Blob failures versus permanent `AbortTaskRunError` and client errors. Trigger.dev attempt limits remain platform-enforced in worker config.

- [x] **3.3 Restore tracking across interruptions.** Both tabs should resume the same generation after a connection loss or reload.
  - [x] Share submission and token exchange. Both [sidebar trackers](../components/editor/ai-workspace-sidebar.tsx) wait for terminal run statuses during normal operation.
  - [x] Verify shared connection recovery and distinguish a lost subscription from a failed job. [`ai-run-tracking.ts`](../lib/ai-run-tracking.ts) centralizes settlement, token renewal and operation recovery; [`ai-run-tracker.tsx`](../components/editor/ai-run-tracker.tsx) and [`use-ai-submission.ts`](../hooks/use-ai-submission.ts) consume it. Reload restores runs through [`ai-operation.ts`](../lib/ai-operation.ts).
  - [x] Confirm the exact saved spec ID before announcing success. A different collaborator’s new spec must never satisfy that check.
  - [x] Test delayed, queued, executing, cancelled, expired and failed runs, token renewal, revoked access and reconnection. [`ai-run-tracking.test.ts`](../tests/ai-run-tracking.test.ts) and [`ai-operation.integration.test.ts`](../tests/ai-operation.integration.test.ts) cover the matrix at the policy layer. End-to-end browser reload and websocket interruption remain manual checks.

## Phase 4 — Canvas and data integrity

- [x] **4.1 Validate canvas snapshots.** [`parseCanvasSnapshot`](../lib/canvas-snapshot-schema.ts) validates nodes, edges, references and the 2 MiB payload limit. Autosave and canvas GET enforce it; invalid writes return `canvas_invalid`. [`canvas-snapshot.test.ts`](../tests/canvas-snapshot.test.ts) covers starter templates, rejection cases and graphs built through [`applyDesignAgentActions`](../lib/design-agent-schema.ts); [`canvas-save.integration.test.ts`](../tests/canvas-save.integration.test.ts) covers invalid shared state. Run `npm run canvas:audit` against production Blob storage before release to confirm no legacy saves violate the contract.
- [x] **4.2 Protect autosave and recovery.** Liveblocks stays authoritative in [`saveCanvasSnapshot`](../lib/canvas-save.ts) through revision checks and [`sameCanvasContent`](../lib/canvas-compare.ts). [`canvas-recovery-policy.ts`](../lib/canvas-recovery-policy.ts) and [`use-canvas-recovery.ts`](../hooks/use-canvas-recovery.ts) recheck an empty room, skip empty Blob backups and abort when the graph changes mid-probe; the canvas shows retry/restore/dismiss affordances. [`canvas-recovery.test.ts`](../tests/canvas-recovery.test.ts) covers intentional clears, collaborator edits during probe and invalid payloads; [`canvas-save.integration.test.ts`](../tests/canvas-save.integration.test.ts) covers concurrent saves, stale revisions, Liveblocks lag, Blob outages and reversed winner order. Two simultaneous browsers remain a manual check.
- [x] **4.3 Make project deletion recoverable.** [`beginProjectDeletion`](../lib/project-deletion.ts) is owner-only and idempotent; access checks hide `deletingAt` projects and AI reservation blocks immediately. Cleanup revokes the room, returns [`waiting`](../lib/project-deletion.ts) while a started worker slot is active, then deletes Blob paths from [`listProjectArtifactPaths`](../lib/project-artifact-paths.ts) before removing the project row. [`sweep-project-deletions`](../trigger/project-cleanup.ts) retries failed cleanups and prunes `ai_usage` only after the UTC accounting day, cooldown and active slot expire. [`project-deletion.test.ts`](../tests/project-deletion.test.ts) covers artifact paths; [`project-deletion.integration.test.ts`](../tests/project-deletion.integration.test.ts) covers owner denial, repeat DELETE, Blob outage retention, active workers, sweep failure counts and usage retention. Live Liveblocks and Trigger outages remain manual checks.

## Phase 5 — Maintainability and simplification

- [x] **5.1 Split the AI sidebar.** Chat, spec browsing, preview, status and tracking live in dedicated modules ([`ai-architect-panel`](../components/editor/ai-architect-panel.tsx), [`ai-specs-panel`](../components/editor/ai-specs-panel.tsx), [`spec-preview-dialog`](../components/editor/spec-preview-dialog.tsx), [`spec-generation-status`](../components/editor/spec-generation-status.tsx), [`ai-run-tracker`](../components/editor/ai-run-tracker.tsx)). Tab and sidebar gating for spec refresh is centralized in [`ai-sidebar-interactions`](../lib/ai-sidebar-interactions.ts) with [`ai-sidebar-interactions.test.ts`](../tests/ai-sidebar-interactions.test.ts). Drafts stay in each panel via local state; `keepMounted` preserves architect input across tab switches.
- [x] **5.2 Split the collaborative canvas.** Recovery hooks, editing mutations, presentation chrome and viewport controls are isolated ([`use-canvas-recovery`](../hooks/use-canvas-recovery.ts), [`use-canvas-editing`](../hooks/use-canvas-editing.ts), [`canvas-presentation`](../components/editor/canvas/canvas-presentation.tsx), [`canvas-status-banners`](../components/editor/canvas/canvas-status-banners.tsx), [`canvas-viewport-controls`](../components/editor/canvas/canvas-viewport-controls.tsx)). Template import changes are shared in [`canvas-template-import`](../lib/canvas-template-import.ts); keyboard bindings in [`canvas-keyboard-shortcuts`](../lib/canvas-keyboard-shortcuts.ts) with matching tests. Simultaneous-browser checks for cursors, shortcuts and undo/redo remain manual.
- [x] **5.3 Review obsolete code and files.** Removed unused `@ai-sdk/google` and `framer-motion` dependencies. Deleted accidental empty root files `next` and `gosty-ai@0.1.0`. Canvas snapshot validation remains centralized in [`canvas-snapshot-schema`](../lib/canvas-snapshot-schema.ts); migration history unchanged through `0008`.

## Phase 6 — Production readiness

- [x] **6.1 Add pull request checks.** A [workflow](../.github/workflows/quality.yml) runs `npm ci`, migrate, lint, TypeScript, tests with service Postgres and a dummy-credential build. [README](../README.md#pull-request-checks) documents requiring the `verify` job in branch protection. Confirm the workflow is green on a PR and that a failing step blocks merge.
- [x] **6.2 Add operational monitoring.** Web events use [operational-events](../lib/operational-events.ts) (`ai_request_denied`, canvas snapshot errors, cleanup failures). Workers emit `ai_generation_*` usage/latency/outcome events and `project_deletion_sweep` with `waiting` counts. [`operational-events.test.ts`](../tests/operational-events.test.ts) guards payload sanitization and event wiring. Architecture and [release verification](release-verification.md#operational-log-review) list the contract.
- [ ] **6.3 Verify the complete user journey.** Automated regression mapping lives in [`release-journey-coverage.test.ts`](../tests/release-journey-coverage.test.ts); staging sign-off is tracked in [release-verification.md](release-verification.md#product-scenarios-manual). Complete the **Staging** column with isolated accounts, two-browser checks, live Trigger, Blob and Clerk.

## Verification and release

15 December 2026 local gate: `npm ci`, lint, `npx tsc --noEmit`, **50 passed** / 17 skipped (`npm test` without `AI_TEST_DATABASE_URL`), and `npm run build` with dummy credentials. Use [`scripts/ci-verify.sh`](../scripts/ci-verify.sh) for full CI parity when `DATABASE_URL` is available. Staging scenario table and rollout inventory are in [release-verification.md](release-verification.md).

- [ ] Run lint, TypeScript, **all** tests with `AI_TEST_DATABASE_URL` on migrated disposable Postgres, and production build — `./scripts/ci-verify.sh` or GitHub **Quality checks / verify**.
- [x] Rehearse coordinated rollout from repo: migrations `0000`–`0008` documented; Trigger tasks and sweep cron listed in [release-verification.md](release-verification.md#coordinated-rollout). Execute on staging with real credentials.
- [ ] Production release: pause AI submissions, drain jobs, deploy web + `trigger:deploy`, resume and spot-check logs — follow [release-verification.md](release-verification.md#coordinated-rollout) on the target environment.
