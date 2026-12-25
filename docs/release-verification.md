# Release verification

Use this checklist before promoting a stabilization release to production. Run automated checks in CI or locally with [`scripts/ci-verify.sh`](../scripts/ci-verify.sh) (same steps as [`.github/workflows/quality.yml`](../.github/workflows/quality.yml)). Exercise live scenarios in an isolated environment with separate Clerk users, Liveblocks rooms, Blob storage and Trigger.dev project.

## Automated gate (required)

| Step | Command | Notes |
| --- | --- | --- |
| Install | `npm ci` | Clean tree only |
| Migrate | `npm run db:migrate` | Requires `DATABASE_URL` or CI Postgres service |
| Lint | `npm run lint` | |
| Types | `npx tsc --noEmit` | |
| Tests | `npm test` | Set `AI_TEST_DATABASE_URL` to a disposable migrated database |
| Build | `npm run build` | Dummy credentials in CI workflow env are sufficient |

One-shot local rehearsal (disposable Postgres required):

```bash
export DATABASE_URL='postgresql://…'
./scripts/ci-verify.sh
```

Optional live suites (skip in CI): `AI_TEST_TRIGGER_LIVE=1`, `AI_TEST_BLOB_LIVE=1`, and `npm run canvas:audit` against staging storage.

### Automated gate — last run (15 December 2026, local)

| Step | Result |
| --- | --- |
| `npm ci` | Pass |
| `npm run db:migrate` | Not run — no `DATABASE_URL` in agent environment |
| `npm run lint` | Pass (1 existing `no-img-element` warning) |
| `npx tsc --noEmit` | Pass |
| `npm test` without DB | **50 passed**, 17 integration suites skipped |
| `npm test` with migrated disposable DB | **Required before release** — run `./scripts/ci-verify.sh` |
| `npm run build` (CI-style dummy credentials) | Pass |

Journey regression file guard: [`tests/release-journey-coverage.test.ts`](../tests/release-journey-coverage.test.ts) ensures each product scenario still has mapped automated tests.

## Product scenarios (manual)

Record pass/fail and date in the table below. Scenarios match [product expectations](product.md#product-expectations). Automated tests listed are necessary but not sufficient; complete staging sign-off in the **Staging** column.

| Scenario | What to verify | Automated regression | Staging (15 Dec 2026) |
| --- | --- | --- | --- |
| Access | Owner lists owned projects; collaborator lists shared; removed user denied on workspace and spec download | `project-access.test.ts`, `project-deletion.integration.test.ts` | Pending |
| Collaboration | Two browsers see template import, edits and AI changes without refresh | `canvas-save.integration.test.ts`, `canvas-template-import.test.ts` | Pending — two browsers |
| Recovery | Reopen shows latest design; failed save/restore shows retry affordances; empty room restore respects collaborator edits | `canvas-recovery.test.ts`, `canvas-save.integration.test.ts` | Pending |
| AI feedback | Running, failed and completed states are distinct; failed run never reports success; spec success matches saved ID | `ai-run-tracking.test.ts`, `ai-operation.integration.test.ts`, `design-apply.integration.test.ts` | Pending — live Trigger |
| Export | Spec preview and download match after reload and after further canvas edits | `spec-artifact.integration.test.ts` | Pending |
| Quota | Daily limit and cooldown return clear sidebar messages; 409 when slot occupied | `ai-limits.test.ts`, `ai-usage.integration.test.ts` | Pending |
| Deletion | Owner DELETE hides project immediately; cleanup removes Blob artifacts; sweep clears pending rows | `project-deletion.test.ts`, `project-deletion.integration.test.ts` | Pending — live Blob sweep |

## Coordinated rollout

Rehearse on staging before production. Checked items below were verified from the repository on **15 December 2026**; runtime steps still require your staging/production credentials.

1. **Migrations** — Drizzle journal includes `0000` through `0009` (`0009_project_rls`). Verify the target and restore point. Apply in order with `npm run db:migrate`. Check [runtime role grants](architecture.md#database-row-security) and verify all five tables enforce RLS under the intended web and worker logins. Run the integration suite only on disposable data.
2. **Pause AI** — Stop new submissions (comms or maintenance). No feature flag in app; use process discipline.
3. **Drain jobs** — Wait for in-flight Trigger.dev runs to finish or cancel from the dashboard.
4. **Deploy workers** — `npm run trigger:deploy` publishes tasks under `trigger/`:
   - `design-agent`
   - `generate-spec`
   - `cleanup-project`
   - `sweep-project-deletions` (cron `*/5 * * * *`)
   - `dispatch-smoke` (optional live idempotency test task)
5. **Shared database** — Web `DATABASE_URL` and worker `DATABASE_URL` must match.
6. **Deploy web** — Vercel (or host) production promotion after migrations and workers are aligned.
7. **Resume AI** — Spot-check one design and one spec; review operational logs (below).
8. **Rollback** — Redeploy previous web build and previous Trigger.dev deployment together; do not leave workers on a schema the web app cannot use.

## Operational log review

Confirm production logs include structured events and omit prompts, canvas JSON, Markdown specs and secrets.

| Event | Source | Purpose |
| --- | --- | --- |
| `ai_request_denied` | Web API | Quota, cooldown or slot denial |
| `canvas_snapshot_invalid` | Web API | Rejected or corrupt saved canvas |
| `canvas_snapshot_save_failed` | Web API | Unexpected autosave failure |
| `project_cleanup_failed` | Web / sweep | Blob or DB error during deletion |
| `project_cleanup_dispatch_failed` | Web API | Room revoke or cleanup trigger failure |
| `ai_generation_usage` | Workers | Token counts and optional cost estimate |
| `ai_generation_finished` | Workers | Latency and completed/failed outcome |
| `ai_generation_attempt_failed` | Workers | Retryable attempt before final outcome |
| `project_deletion_sweep` | Worker schedule | Pending deletions scanned, waiting, failed |