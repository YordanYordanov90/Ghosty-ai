# Ghosty AI

**Real-time collaborative system design workspace powered by AI.**

Ghosty AI lets engineers describe a system in plain English. An AI agent maps the description into a shared visual canvas, collaborators refine the architecture together in real time, and the app converts the final graph into a Markdown technical specification that can be reviewed and downloaded.

---

## Table of Contents

- [Overview](#overview)
- [Tech Stack](#tech-stack)
- [Features](#features)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Local Setup](#local-setup)
- [Environment Variables](#environment-variables)
- [Database](#database)
- [Running Locally](#running-locally)
- [Background Workers (Trigger.dev)](#background-workers-triggerdev)
- [API Reference](#api-reference)
- [Architecture Notes](#architecture-notes)
- [Development Workflow](#development-workflow)

---

## Overview

### The Problem

System design is expensive. Whiteboarding sessions are ephemeral, architecture diagrams live in Figma files nobody updates, and converting a diagram into a written spec is manual work.

### The Solution

Ghosty AI turns a natural language description into a shared, editable system design canvas. Multiple engineers can work on the same canvas simultaneously. When the design is ready, one click produces a Markdown spec tied to the project.

### Core User Flow

1. Sign in
2. Create or open a project
3. Type a prompt — the AI generates nodes and edges on the canvas
4. Collaborators join, refine shapes, labels, and connections in real time
5. Import a starter system template as a base when needed
6. Generate a Markdown spec from the final graph
7. Download or review the spec in-app

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router) |
| Language | TypeScript 5 (strict mode) |
| Styling | Tailwind CSS v4 + shadcn/ui |
| Auth | Clerk (`@clerk/nextjs`) |
| Real-time | Liveblocks (`@liveblocks/react`, `@liveblocks/react-flow`) |
| Canvas | React Flow (`@xyflow/react`) |
| Database | Neon Postgres via Drizzle ORM |
| File Storage | Vercel Blob (private store) |
| Background Jobs | Trigger.dev v4 |
| AI / LLM | Vercel AI SDK + OpenAI (`gpt-4o`) |
| Deployment | Vercel |

---

## Features

### Authentication & Projects
- Clerk-powered sign-in / sign-up with dark-themed marketing panel
- Route protection via Clerk middleware (`proxy.ts`); all editor routes are private by default
- Project CRUD (create, rename, delete) with Drizzle-backed persistence
- Collaborator invite and access management (owner + collaborator roles by email)

### Collaborative Canvas
- Shared real-time canvas over Liveblocks — nodes, edges, and presence synced across all connected clients
- Six draggable shape types: rectangle, diamond, circle, pill, cylinder, hexagon
- Inline label editing on nodes and edges (double-click to edit, Escape to cancel)
- Node resize handles, color swatches (fill + text color pairs)
- Smooth-step edge routing with arrowheads and inline edge labels
- Live cursors and presence avatars for all connected collaborators
- Undo / redo wired to Liveblocks history
- Keyboard shortcuts: `+`/`-` zoom, `Ctrl+Z` undo, `Ctrl+Shift+Z` / `Ctrl+Y` redo

### Starter Templates
- Curated library of system design templates (monolith, microservices, event-driven, serverless, and more)
- SVG previews in the import modal; loading a template replaces the current canvas state

### Canvas Autosave
- Debounced autosave (1.5 s) persists canvas JSON to Vercel Blob (`canvas/{projectId}.json`, private)
- Blob URL stored in `projects.canvas_json_path` via Drizzle
- On workspace load: canvas is restored from Blob when the Liveblocks room is empty

### AI Architecture Generation
- Type a prompt in the AI Architect panel → Trigger.dev job calls OpenAI → nodes and edges are written directly into the Liveblocks room
- All connected collaborators see the AI drawing the canvas in real time
- AI presence cursor and "thinking" badge visible to other participants during generation
- Status feed (`ai-status-feed`) gates the input panel while a job is active
- Chat history persisted in room-scoped Liveblocks feed (`ai-chat`)

### Spec Generation
- Sends canvas snapshot + chat history to a Trigger.dev job → OpenAI generates a Markdown spec
- Spec stored in Vercel Blob (`specs/{projectId}/{specId}.md`, private) and indexed in `project_specs` table
- In-app spec list with creation timestamps; click to preview rendered Markdown
- Download via authenticated route (`GET /api/projects/[projectId]/specs/[specId]/download`)

---

## Project Structure

```
ghosty-ai/
├── app/
│   ├── api/                  # Route handlers (projects, canvas, AI, Liveblocks auth)
│   ├── editor/               # Editor hub + per-project workspace
│   ├── sign-in/              # Clerk sign-in route
│   ├── sign-up/              # Clerk sign-up route
│   └── page.tsx              # Home (public sign-up landing)
├── components/
│   ├── auth/                 # Auth layout shells + marketing panel
│   ├── editor/               # All editor UI (nav, sidebar, canvas, AI panel, dialogs)
│   └── ui/                   # shadcn/ui primitives (do not hand-edit)
├── docs/                     # Product brief and system architecture
├── drizzle/
│   ├── schema.ts             # Drizzle table definitions
│   └── migrations/           # Generated SQL migration files (tracked in git)
├── hooks/                    # Custom React hooks
├── lib/                      # Shared utilities, DB client, Liveblocks client, auth helpers
├── trigger/                  # Trigger.dev task definitions (design-agent, generate-spec)
├── types/                    # TypeScript type definitions
├── drizzle.config.ts
├── liveblocks.config.ts      # Typed Presence, Storage, UserMeta
├── proxy.ts                  # Clerk middleware (route protection)
└── trigger.config.ts         # Trigger.dev project config
```

---

## Prerequisites

- Node.js 20+
- npm 10+
- A [Neon](https://neon.tech) Postgres database
- A [Clerk](https://clerk.com) application (development keys)
- A [Liveblocks](https://liveblocks.io) project
- A [Vercel Blob](https://vercel.com/storage/blob) store (private)
- A [Trigger.dev](https://trigger.dev) project
- An [OpenAI](https://platform.openai.com) API key

---

## Local Setup

```powershell
# 1. Clone the repo
git clone https://github.com/your-org/ghosty-ai.git
cd ghosty-ai

# 2. Install dependencies
npm install

# 3. Copy the example env file and fill in your keys
Copy-Item .env.example .env.local
```

---

## Environment Variables

Edit `.env.local` with the web service settings. Keep the two development database credentials separate and out of Git.

- Next.js reads the web login's `DATABASE_URL` from `.env.development.local`. Clear any inherited shell `DATABASE_URL` before starting the app.
- `npm run trigger:dev` explicitly loads `.env.trigger.development.local`. Set the worker login's `DATABASE_URL` there and supply `TRIGGER_PROJECT_REF` and other worker settings there or through the worker environment. The explicit file replaces automatic discovery of shared env files. Running the bare Trigger CLI can load the web login.
- Use the migration account only for administrative commands in a separate shell. Keep `AI_TEST_DATABASE_URL` pointed at a disposable database. Do not run fixture tests on Neon development.

| Variable | Description | Where to get it |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key | [Clerk Dashboard → API Keys](https://dashboard.clerk.com) |
| `CLERK_SECRET_KEY` | Clerk secret key | Clerk Dashboard → API Keys |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FORCE_REDIRECT_URL` | Post sign-in redirect | Set to `/editor` |
| `NEXT_PUBLIC_CLERK_SIGN_UP_FORCE_REDIRECT_URL` | Post sign-up redirect | Set to `/editor` |
| `DATABASE_URL` | Separate Neon connection string per runtime | [Neon Console](https://console.neon.tech) |
| `NEXT_PUBLIC_LIVEBLOCKS_PUBLIC_KEY` | Liveblocks public key | [Liveblocks Dashboard](https://liveblocks.io/dashboard) |
| `LIVEBLOCKS_SECRET_KEY` | Liveblocks secret key | Liveblocks Dashboard → API Keys |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob token | Vercel Dashboard → Storage → Blob |
| `TRIGGER_SECRET_KEY` | Trigger.dev secret key | [Trigger.dev Cloud](https://cloud.trigger.dev) → Project → API Keys |
| `TRIGGER_PROJECT_REF` | Trigger.dev project reference | Trigger.dev Cloud → Project settings |
| `OPENAI_API_KEY` | OpenAI API key | [OpenAI Platform](https://platform.openai.com/api-keys) |

Optional server settings `AI_DAILY_DESIGNS`, `AI_DAILY_SPECS` and `AI_COOLDOWN_SECONDS` default to 20, 10 and 10 respectively. Zero disables the corresponding generation type or removes the cooldown.

See [Background Workers](#background-workers-triggerdev) for separate worker configuration.

---

## Database

Ghosty AI uses Drizzle ORM with Neon Postgres. Migration files are tracked in git under `drizzle/migrations/`.

```powershell
# Generate a new migration after schema changes
npm run db:generate

# Apply all pending migrations
npm run db:migrate

# Open Drizzle Studio (local DB browser)
npm run db:studio
```

> Use `npm run db:migrate` on PostgreSQL 16+ with a migration account that can create roles and bypass RLS. Schema push cannot install the [role grants and policies](docs/architecture.md#database-row-security).

### Schema Overview

| Table | Purpose |
|---|---|
| `projects` | Project metadata, owner, status, canvas blob URL |
| `project_collaborators` | Email-based collaborator access per project |
| `ai_usage` | Daily usage and active reservations shared by web and workers |
| `task_runs` | Trigger.dev run ownership records (design + spec jobs) |
| `project_specs` | Generated spec metadata and Vercel Blob path |

---

## Running Locally

```powershell
# Start the Next.js dev server (webpack mode)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The home page renders the Clerk sign-up form. After sign-in you are redirected to `/editor`.

---

## Background Workers (Trigger.dev)

AI generation tasks run as durable background jobs on Trigger.dev, not in the Next.js process.

```powershell
# Start the Trigger.dev dev worker (connects to cloud, runs tasks locally)
npm run trigger:dev

# Deploy tasks to production
npm run trigger:deploy
```

### Tasks

| Task ID | File | Purpose |
|---|---|---|
| `design-agent` | `trigger/design-agent.ts` | Generates canvas nodes + edges from a user prompt |
| `generate-spec` | `trigger/generate-spec.ts` | Converts canvas snapshot into a Markdown spec |
| `dispatch-smoke` | `trigger/dispatch-smoke.ts` | No-op task for live dispatch/idempotency verification |

> Configure `OPENAI_API_KEY` and `LIVEBLOCKS_SECRET_KEY` in Trigger.dev. Point the worker and web `DATABASE_URL` values at the same database using their [respective role grants](docs/architecture.md#database-row-security). Spec generation also needs `BLOB_READ_WRITE_TOKEN`.

For rollout, apply all pending migrations through `0009` first. Pause new AI submissions and drain existing jobs, then release the web app and all workers together before resuming submissions. Earlier payloads and canvas saves lack the required operation IDs and revisions. Deploy the project cleanup and scheduled sweep tasks with the workers.

For concurrency tests, set `AI_TEST_DATABASE_URL` to a separate disposable PostgreSQL database with the migrations applied and run `npm test`. Without it the database tests are skipped. Dispatch recovery is covered in `tests/ai-dispatch.integration.test.ts` and `tests/ai-usage.integration.test.ts`. Operation restore and run-tracking policies are covered in `tests/ai-run-tracking.test.ts` and `tests/ai-operation.integration.test.ts`.

To verify live Trigger.dev idempotency after deploying `dispatch-smoke`, set `AI_TEST_TRIGGER_LIVE=1` with real `TRIGGER_SECRET_KEY`, `TRIGGER_PROJECT_REF`, and the same `AI_TEST_DATABASE_URL`, then run `npm test`. The live test is skipped when those variables are absent.

To verify live Blob spec recovery, set `AI_TEST_BLOB_LIVE=1` with a real `BLOB_READ_WRITE_TOKEN` and `AI_TEST_DATABASE_URL`, then run `npm test`.

To audit saved canvases against the proposed graph schema, run `npm run canvas:audit` with read access to the intended database and private Blob store. The audit reports counts and does not modify data.

Optional `AI_INPUT_USD_PER_MILLION` and `AI_OUTPUT_USD_PER_MILLION` configure estimated generation costs in worker logs.

---

## API Reference

A member is the owner or a collaborator. The editor loads shared projects separately on the server.

### Projects

| Method | Route | Auth | Description |
|---|---|---|---|
| `GET` | `/api/projects` | Signed in | List owned projects |
| `POST` | `/api/projects` | Signed in | Create a project |
| `PATCH` | `/api/projects/[projectId]` | Owner | Rename / update a project |
| `DELETE` | `/api/projects/[projectId]` | Owner | Delete a project |
| `GET` | `/api/projects/[projectId]/collaborators` | Member | List collaborators |
| `POST` | `/api/projects/[projectId]/collaborators` | Owner | Add collaborator by email |
| `DELETE` | `/api/projects/[projectId]/collaborators` | Owner | Remove collaborator |

### Canvas

| Method | Route | Auth | Description |
|---|---|---|---|
| `GET` | `/api/projects/[projectId]/canvas` | Member | Load saved canvas JSON |
| `PUT` | `/api/projects/[projectId]/canvas` | Member | Save canvas JSON to Vercel Blob |

### Specs

| Method | Route | Auth | Description |
|---|---|---|---|
| `GET` | `/api/projects/[projectId]/specs` | Member | List generated specs |
| `GET` | `/api/projects/[projectId]/specs/[specId]` | Member | Get spec Markdown content |
| `GET` | `/api/projects/[projectId]/specs/[specId]/download` | Member | Download spec as `.md` |

### AI

| Method | Route | Auth | Description |
|---|---|---|---|
| `POST` | `/api/ai/design` | Member | Trigger a design generation job |
| `POST` | `/api/ai/design/token` | Run requester with membership | Get a scoped Trigger.dev public token for a design run |
| `POST` | `/api/ai/spec` | Member | Trigger a spec generation job |
| `POST` | `/api/ai/spec/token` | Run requester with membership | Get a scoped Trigger.dev public token for a spec run |

### Liveblocks

| Method | Route | Auth | Description |
|---|---|---|---|
| `POST` | `/api/liveblocks-auth` | Member | Issue a Liveblocks session token for the requesting user |

---

## Architecture Notes

Read the [product brief](docs/product.md) for user journeys and roles, and the [architecture guide](docs/architecture.md) for runtime boundaries, data ownership and known gaps.

## Development Workflow

Follow [AGENTS.md](AGENTS.md). Keep product decisions in the brief, system decisions in the architecture guide and executable contracts in code. The former spec-driven workflow in `archive/context/` is historical.

### Pull request checks

GitHub Actions workflow [`.github/workflows/quality.yml`](.github/workflows/quality.yml) runs on pull requests and on pushes to `development` and `main`. The `verify` job performs `npm ci`, `npm run db:migrate`, lint, TypeScript, `npm test` (with a service PostgreSQL instance and `AI_TEST_DATABASE_URL`), and `npm run build` using dummy third-party credentials only.

On GitHub, enable branch protection for `main` (and `development` if used) and require the **Quality checks / verify** status check before merge. No production API keys belong in CI.

Before a release, run `./scripts/ci-verify.sh` (or GitHub **Quality checks / verify**) and complete [docs/release-verification.md](docs/release-verification.md).

Run `npm test`, `npm run lint`, `npx tsc --noEmit` and `npm run build`. Check affected [product scenarios](docs/product.md#product-expectations) in a non-production environment.
