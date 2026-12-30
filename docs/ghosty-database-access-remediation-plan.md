# Ghosty-ai database access remediation plan

Proposed on 24 December 2026. Scope covers Ghosty-ai only. Keep the [product permissions](product.md) and [backend checks](architecture.md) in place throughout. Review and approve the proposed database role and policy design before implementing it.

## 1. Reconcile the schema before deploying current code

The Neon audit found four public tables on each of production and development. Both lacked `ai_usage` and `projects.deleting_at`. RLS was off on all four tables. The deployed application version and its actual database target remain unconfirmed.

- [ ] Match each web and Trigger deployment to its commit, Neon branch, database and role without recording credentials. If the targets differ, repeat the catalog check there before planning a migration.
- [ ] Compare each database's Drizzle migration ledger, columns, indexes and constraints with [the migration history](../drizzle/migrations/) and [schema](../drizzle/schema.ts). Check 0003–0006 for AI usage and its backfill, 0007 for deletion and 0008 for canvas revision. The audit did not establish whether the revision column exists.
- [ ] Rehearse on an isolated Neon branch from each distinct starting schema. Verify a restore point. If the ledger matches the applied SQL, run `npm run db:migrate` with the isolated target. If they disagree, stop and review a corrective migration. Avoid schema push, manual ledger edits and replaying existing migrations.
- [ ] Compare pre/post row counts and existing project relationships. Verify migration reruns have no pending work. Exercise listing, canvas revision checks, AI reservation and deletion with synthetic data. Apply the rehearsed sequence to development first.

**Exit condition** — Both a fresh database and an upgraded copy match the schema and pass integration tests. Record the exact pending migrations for production separately.

## 2. Require a verified collaborator identity

[Project access](../lib/project-access.ts) and the [editor list](../app/editor/page.tsx) both fall back to the first email. Neither checks verification. This is a missing application safeguard. Whether an unverified address can currently sign in depends on Clerk settings.

- [ ] Check Clerk settings and the installed SDK's [email verification field](https://clerk.com/docs/reference/backend/types/backend-email-address). Add tests before changing the resolver.
- [ ] Resolve identity once in `getCurrentUserIdentity`. Keep the authenticated Clerk ID for ownership. Supply a normalized email only when the primary address is verified. Otherwise return a null email. Remove the first-address fallback and reuse the resolver in the editor list.
- [ ] Keep invitations tied to normalized email and management tied to owner ID. Explain the verification requirement in the sharing flow and update the product and architecture docs.

**Exit condition** — An owner without email retains access. An unverified, missing or secondary-only match grants no shared listing or workspace access. A verified primary match restores access on a fresh request. Test the resolver as well as [permission rules](../tests/project-access.test.ts).

## 3. Prove isolation through real request paths

Use a migrated disposable database, separate Clerk test sessions and synthetic projects A and B with different owners. Invite an editor to A only. Keep external writes in isolated test services. Run the same suite before and after RLS.

| Scenario | Required outcome |
| --- | --- |
| Signed out or unrelated user with a valid project link | No project data, room token, file, mutation or AI dispatch |
| Owner A and verified editor A | Both can edit A and read its specs. Only the owner can rename, delete or change membership. Neither can access B. |
| Project A with a spec ID from B | Preview and download denied before Blob access |
| Another member's operation or run ID | Recovery and run token denied even within A |
| Removed editor or project marked for deletion | Fresh requests fail across workspace, canvas, specs, AI and room authorization |
| Already connected editor during removal | Measure existing room access separately and document any delay before revocation |

- [ ] Cover both browser journeys and direct handler requests. Assert response contents, unchanged rows and absence of external side effects on denial. Include successful controls so blanket failures cannot pass.
- [ ] Run `npm run lint`, `npx tsc --noEmit`, `npm test` and `npm run build`. Set `AI_TEST_DATABASE_URL` only to a disposable database. Record skipped tests and complete the relevant [release checks](release-verification.md).

**Exit condition** — All access cases pass against development, with a recorded result for each identity and endpoint. Resolve any unauthorized access before rollout.

## 4. Add PostgreSQL RLS as a second layer

- [ ] Separate migration ownership from restricted web and worker roles. Verify effective grants, inherited memberships and absence of superuser or BYPASSRLS privileges. Check actual runtime credentials. [PostgreSQL documents which roles bypass RLS](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).
- [ ] In [the database layer](../lib/db.ts), bind server-derived Clerk ID and verified email using transaction-local settings. Pass the same transaction through protected queries, including existing locking paths. Missing context must deny access. Test pooled connection reuse after commit and rollback.
- [ ] Add reviewed Drizzle SQL migrations with explicit grants, row filters and write checks. Resolve circular membership lookups before rollout. Test a narrowly scoped membership function with a fixed search path and restricted execution if needed.

| Table | Policy and service boundary |
| --- | --- |
| projects | Members read active projects. Bind creation to the owner ID. Restrict collaborator updates to canvas fields through a narrow write path. Reserve rename, ownership protection and soft deletion for owner-authorized operations. |
| project_collaborators | Members list participants. Only owners add or remove them. Prevent recursive policy evaluation. |
| project_specs | Active members read. Authorized workers index generated artifacts and cleanup handles deletion. |
| task_runs | Require requester identity and active membership for user reads. Limit registration to authorized dispatch and worker paths. |
| ai_usage | Restrict user recovery to the requester and active membership. Preserve project-wide quota checks across users, per-user totals across projects and retention after deletion through restricted service operations. |

- [ ] Test direct SQL as each runtime role with deliberately unfiltered queries, forbidden writes, missing context and user switches. Confirm concurrent AI limits, worker retries, deletion cleanup and orphan pruning still work. Verify enabled policies in the catalog and test whether forced RLS is needed for any owner path.

**Exit condition** — All five tables enforce the intended boundaries under actual runtime roles. Repeat phase 3. Keep Clerk and route authorization in place for Blob, Liveblocks and Trigger access.

## 5. Release and recovery

- [ ] Rehearse the full deployment and rollback in development. Confirm production restore capability and target identity. Apply compatible schema migrations first, then deploy verified identity handling and context-aware web and worker code. Drain older workers before enforcing policies.
- [ ] Switch to restricted roles and activate tested policies in a coordinated release. Smoke-test with controlled accounts. Monitor permission errors, unexpected empty lists, canvas saves, AI denials and cleanup failures.
- [ ] Stop rollout for unauthorized reads, failed legitimate access or quota regressions. Contain affected routes and pause affected jobs. Restore the last tested compatible code, grants and policies together. Keep additive schema changes and existing data. Rehearse any data recovery on a separate branch before considering a production restore.
- [ ] Record deployment versions, migration status, policy coverage, test results and remaining exceptions in the release record. Never include secrets or customer content.
