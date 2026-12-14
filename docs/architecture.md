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
| Identity and membership | `proxy.ts`, `lib/project-access.ts` and the owner checks in project handlers. Clerk user IDs identify owners. Collaborators match by normalized email. |
| Metadata | `drizzle/schema.ts` defines projects, collaborators, task runs and specs. `lib/db.ts` uses a Node.js pg pool. `drizzle.config.ts` selects `drizzle/migrations/` for migration history. |
| Live diagram | The Liveblocks room keyed by project UUID owns the active graph. `liveblocks.config.ts` and `types/canvas.ts` describe collaborative and graph types. `components/editor/starter-templates.ts` supplies static graphs. |
| Presentation | `components/editor/workspace-layout.tsx` composes the editor. `app/globals.css` defines theme tokens and `NODE_COLORS` in `types/canvas.ts` pairs node and text colors. |
| Recovery and exports | Private Blob stores a replaceable canvas snapshot and separate Markdown files. `projects.canvasJsonPath` and `projectSpecs.filePath` reference them. |
| AI contracts | `lib/design-agent-payload.ts` and `lib/spec-agent-payload.ts` validate job inputs. `lib/design-agent-schema.ts` defines permitted design actions. Task code owns model selection and generation prompts. |

## Protected paths and data flow

### Project access

`app/editor/page.tsx` uses `lib/editor-projects-data.ts` for the owned and shared lists. The projects GET handler lists owned projects only. The workspace page checks the project UUID and membership before rendering. Project and AI handlers perform their own authentication so fetch callers can receive JSON errors. The proxy alone does not establish membership.

The owner controls rename, deletion and membership changes. Members can obtain a room session through `app/api/liveblocks-auth/route.ts`. The handler checks membership before granting full access to that project room. Spec preview and download check membership and match both project and spec IDs before reading private content.

### Collaborative editing and recovery

`components/editor/canvas/workspace-canvas.tsx` binds React Flow to Liveblocks. Template import removes existing edges and nodes before adding the template. Presence and room feeds are separate from the graph snapshot.

`hooks/use-canvas-autosave.ts` debounces browser changes for 1.5 seconds. The canvas PUT handler overwrites `canvas/{projectId}.json` and records its URL. On mount, an initially empty room triggers a GET for recovery. A populated room skips recovery.

### AI generation

1. `components/editor/ai-workspace-sidebar.tsx` submits to the design or spec handler under `app/api/ai/`. Each validates input, checks project access, triggers a job and attempts to record the requesting user, project and run ID in `task_runs`.
2. The corresponding token handler checks the requesting user against the run record and rechecks membership. It issues a read token for that run. The sidebar tracks progress through Trigger.dev and room feeds.
3. `trigger/design-agent.ts` reads a room snapshot and sends a summary and prompt to OpenAI. It extracts, normalizes and validates a JSON action plan, with one additional generation attempt on failure. `applyDesignAgentActions` in `lib/design-agent-schema.ts` applies actions through the worker’s Liveblocks mutation.
4. `trigger/generate-spec.ts` uses the submitted graph and chat snapshot. It checks for nonempty Markdown, writes `specs/{projectId}/{specId}.md`, then inserts the spec row. Later diagram edits do not rewrite that file.

## Known gaps

These are observations and suggested checks, not approved changes to the architecture.

- **Room identity** — Design authorization and room selection resolve IDs separately. Require one authorized project UUID throughout the request and worker. Test that inconsistent references cannot dispatch or mutate a room.
- **Job outcomes** — A failed run-record insert can still yield HTTP 202. Workers can return a failure value while the sidebar interprets completion as success. Test dispatch, token exchange and worker failure together. No per-user AI budget or project concurrency limit is evident in the handlers.
- **Recovery** — The canvas API validates arrays but accepts unknown elements. Read failures can look like empty state. Writes lack revision checks and the restore effect checks emptiness only before fetching. Test concurrent saves, deliberate clears and edits during recovery.
- **Deletion** — The owner route attempts Blob cleanup before database deletion. PostgreSQL cascades related rows. Blob errors are swallowed and the route does not delete the Liveblocks room. Decide retention and retry behavior before promising complete erasure.

## Verification and release

Use `npm run lint`, `npx tsc --noEmit` and `npm run build` with the environment described in the [README](../README.md). There is no project test script. Exercise the [product scenarios](product.md#product-expectations) with isolated users, rooms and storage. Check worker changes separately because the web build does not deploy Trigger.dev tasks. Keep service credentials in the corresponding server or worker environment.
