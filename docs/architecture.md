# Ghosty AI architecture

This document describes the repository implementation. [Product expectations](product.md) define the user outcomes. [AGENTS.md](../AGENTS.md) governs changes. Historical specs in `archive/context/` are background material only.

## Runtime boundaries

The Next.js App Router application serves pages and Node.js route handlers. The browser edits shared state directly through Liveblocks. Trigger.dev runs the two AI tasks separately from the web deployment. PostgreSQL holds relationships and artifact references.

```mermaid
flowchart LR
  UI["Browser · React Flow"] -->|Pages and API| Web["Next.js · Vercel"]
  Web -->|Identity| Clerk
  Web -->|Room session| LB["Liveblocks"]
  UI <-->|Graph, presence and feeds| LB
  Web -->|Metadata and access| DB["PostgreSQL · Drizzle"]
  Web -->|Save canvas and read artifacts| Blob["Private Vercel Blob"]
  Web -->|Dispatch| Jobs["Trigger.dev tasks"]
  UI -->|Read run status| Jobs
  Jobs -->|Generation| OpenAI
  Jobs -->|Design edits and status| LB
  Jobs -->|Markdown| Blob
  Jobs -->|Spec index| DB
```

## Sources of truth

| Concern | Authoritative code and responsibility |
| --- | --- |
| Identity and membership | `proxy.ts`, `lib/project-access.ts` and the role rules in `lib/project-permissions.ts`. Clerk user IDs identify owners. Both editor listings and workspace access match invitations against the normalized, verified primary email from Clerk. Secondary addresses never grant access. |
| Metadata | `drizzle/schema.ts` defines projects, collaborators, task runs, AI usage and specs. `lib/db.ts` uses a Node.js pg pool. `drizzle.config.ts` selects `drizzle/migrations/` for migration history. |
| Live diagram | The Liveblocks room keyed by project UUID owns the active graph. `liveblocks.config.ts` and `types/canvas.ts` describe collaborative and graph types. `components/editor/starter-templates.ts` supplies static graphs. |
| Presentation | `components/editor/workspace-layout.tsx` composes the editor. `app/globals.css` defines theme tokens and `NODE_COLORS` in `types/canvas.ts` pairs node and text colors. |
| Recovery and exports | Private Blob stores a replaceable canvas snapshot and separate Markdown files. `projects.canvasJsonPath` and `projectSpecs.filePath` reference them. |
| AI contracts | `lib/ai-project.ts` binds room and project UUIDs for the design and spec payload schemas. `lib/design-agent-schema.ts` defines permitted design actions. Task code owns model selection and generation prompts. |

## Protected paths and data flow

### Project access

`app/editor/page.tsx` uses `lib/editor-projects-data.ts` for the owned and shared lists. The projects GET handler lists owned projects only. The workspace page checks the project UUID and membership before rendering. Project and AI handlers perform their own authentication so fetch callers can receive JSON errors. The proxy alone does not establish membership.

The owner controls rename, deletion and membership changes. Members can obtain a room session through `app/api/liveblocks-auth/route.ts`. The handler checks membership before granting full access to that project room. Spec preview and download check membership and match both project and spec IDs before reading private content.

### Database row security

Migration [0009](../drizzle/migrations/0009_project_rls.sql) enables and forces RLS on the five application tables. Drizzle tracks enablement in the schema. The migration owns the policies, grants and membership function. Use migrations for schema changes. The membership function runs as the migration owner with a fixed search path so the collaborator lookup cannot recurse through the project policy.

[Database access](../lib/db-access.ts) selects a role inside each transaction. User ID and normalized verified email come from server-side Clerk identity. They expire with the transaction. Never accept these settings from request data. The database trusts the backend to establish identity. Keep application authorization in place, including the checks before Blob, Liveblocks and Trigger calls.

| Role | Scope |
| --- | --- |
| `ghosty_web` | Active member reads, own project creation, canvas updates and owner-controlled invites. Usage and run reads require both membership and requester identity. |
| `ghosty_manage` | Owner-only rename and deletion marking. Repeated deletion can find the owner's pending project. |
| `ghosty_dispatch` | Trusted AI dispatch after the handler checks membership. Cross-project usage accounting, active project IDs, reservations and run recording. |
| `ghosty_worker` | Trusted background jobs. Read projects and artifacts, index specs, update usage, record runs and clean up pending deletions and expired orphan usage. |

RLS hides inaccessible rows. Collaborator listing returns 404 for an invisible project. Owner-only mutations return 403 for unavailable or unauthorized projects. These responses avoid distinguishing unknown IDs from inaccessible projects.

Use PostgreSQL 16 or newer. The migration login requires role creation and RLS bypass for the membership function. Each role is a cluster-wide, non-login role. The migration grants the applying account permission to switch roles for verification. A separate web login needs SET permission on web, manage and dispatch. A separate Trigger login needs SET permission on worker. Use non-inheriting, non-owner logins without BYPASSRLS or role administration. Never grant these roles to browser clients. An owner connection with BYPASSRLS can still read outside these wrappers. ESLint guards against direct application imports of the pool. Tests and administrative scripts use the raw pool for fixtures and audits.

On Neon development, `ghosty_dev_web` can switch to `ghosty_web`, `ghosty_manage` and `ghosty_dispatch`. Only `ghosty_dev_worker` of the two runtime logins can switch to `ghosty_worker`. Neither inherits table privileges. The credentials are development-specific and provisioned outside migrations. See [local setup](../README.md) for environment files.

### Collaborative editing and recovery

`components/editor/canvas/workspace-canvas.tsx` binds React Flow to Liveblocks. Template import removes existing edges and nodes before adding the template. Presence and room feeds are separate from the graph snapshot.

`hooks/use-canvas-autosave.ts` debounces changes for 1.5 seconds. The canvas PUT handler checks the project revision and compares the submitted graph with Liveblocks under a project lock. It stores the shared graph in `canvas/{projectId}.json` and advances the revision. Empty rooms offer explicit recovery after rechecking live storage. This protects deliberate clears from automatic restoration. `parseCanvasSnapshot` enforces the graph schema on autosave and recovery reads. Run `npm run canvas:audit` against existing Blob saves before release if legacy data might predate enforcement.

### AI generation

1. `components/editor/ai-workspace-sidebar.tsx` submits to the design or spec handler under `app/api/ai/`. Each derives the project ID from the normalized room UUID, checks access and reserves capacity using the client operation ID. The reservation binds the requester, project, task kind and request hash. The API and worker can each record the run in `task_runs`. A requester can recover an operation through the authorized operations endpoint.
2. The shared token handler in `lib/ai-run-token.ts` checks the requesting user against the run record and rechecks membership. It issues a read token for that run. The sidebar tracks progress through Trigger.dev and room feeds.
3. Both worker schemas require a reservation ID and matching room and project UUIDs. Workers use the project ID for Liveblocks. `trigger/design-agent.ts` reads a room snapshot and sends a summary and prompt to OpenAI. It extracts, normalizes and validates a JSON action plan, with one additional generation attempt on failure. `applyDesignAgentActions` in `lib/design-agent-schema.ts` applies actions through the worker’s Liveblocks mutation.
4. `trigger/generate-spec.ts` uses the submitted graph and chat snapshot. It checks for nonempty Markdown, writes `specs/{projectId}/{specId}.md`, then inserts the spec row. Later diagram edits do not rewrite that file.

### AI usage and concurrency

`lib/ai-limits.ts` defines the server policy. `lib/ai-dispatch.ts` dispatches only after `lib/ai-usage.ts` reserves capacity in PostgreSQL. Transaction-scoped advisory locks serialize decisions by user, then project. The database clock defines the UTC accounting day. Responses use HTTP 409 for occupied slots and 429 for daily limits or cooldowns, with `Retry-After` in seconds.

Pending reservations expire with the queue timeout. A worker must claim an unexpired reservation for the same project and task kind before contacting the model. A retry can renew only the same run. Completion and cancellation hooks release the slot. The maximum runtime plus a minute bounds recovery after a missing hook. An uncertain dispatch retains its reservation so the same idempotency key can recover the run.

The `ai_usage` table retains identifiers, timestamps, request hashes and operation state independently of project deletion. It contains no prompts or diagram data. A scheduled sweep removes records for deleted projects once their UTC accounting day, cooldown and active slot have expired. Generation counts do not cap token spend. Worker events include token counts and an estimated cost when the optional per-million-token rates are configured.

### Operational monitoring

Structured logs support production triage without storing user content in log streams.

| Event | Emitter | Fields (representative) |
| --- | --- | --- |
| `ai_request_denied` | `lib/ai-dispatch.ts` | `kind`, `code`, `projectId` |
| `canvas_snapshot_invalid` | canvas API route | `projectId`, `phase` (`save` / `load`) |
| `canvas_snapshot_save_failed` | canvas API route | `projectId` |
| `project_cleanup_failed` | `lib/project-deletion.ts` | `projectId` |
| `project_cleanup_dispatch_failed` | project DELETE handler | `projectId`, `phase` |
| `ai_generation_usage` | Trigger workers | `kind`, `runId`, token counts, optional `estimatedCostUsd` |
| `ai_generation_finished` | Trigger workers | `kind`, `runId`, `durationMs`, `outcome` |
| `ai_generation_attempt_failed` | Trigger workers | `kind`, `runId`, `durationMs` |
| `project_deletion_sweep` | `sweep-project-deletions` schedule | `scanned`, `waiting`, `failed` |

Web handlers sanitize payloads through `lib/operational-events.ts`. Workers use Trigger.dev `logger` with the same field contract. Do not log prompts, chat text, canvas graphs, generated Markdown or secrets. See [release verification](release-verification.md#operational-log-review).

Pull request quality gates and release rehearsal steps live in [release-verification.md](release-verification.md) and [README](../README.md#pull-request-checks).

## Known gaps

These are observations and suggested checks, not approved changes to the architecture.

- **Job outcomes** — Operation IDs support recovery after a failed run-record insert or lost response. Workers retry known transient failures. Design operations record application before and after the Liveblocks mutation. An unconfirmed application stops replay and asks the user to review the canvas. Specs use a stable path and recover an uploaded artifact. Realtime subscriptions request a fresh authorized token on connection loss. Live-service interruption tests remain outstanding.
- **Recovery** — `parseCanvasSnapshot` and `canvas-recovery-policy` enforce backup shape and manual restore rules; run `npm run canvas:audit` before release if legacy Blob data may predate validation. Live two-editor browser verification remains outstanding.
- **Deletion** — Owner DELETE sets `deletingAt`, revokes the Liveblocks room and dispatches `cleanup-project`. Cleanup waits for active worker slots, deletes canvas and spec Blob paths (including operation Markdown), then removes the project row. `sweep-project-deletions` retries partial failures and later prunes orphaned `ai_usage` after the UTC day, cooldown and active window. Live Trigger and Blob outage rehearsals remain outstanding.

## Verification and release

Use `npm run lint`, `npx tsc --noEmit` and `npm run build` with the environment described in the [README](../README.md). Run `npm test` for the isolated permission and AI identity regression suite. Exercise the [product scenarios](product.md#product-expectations) with isolated users, rooms and storage. Check worker changes separately because the web build does not deploy Trigger.dev tasks. Keep service credentials in the corresponding server or worker environment.
