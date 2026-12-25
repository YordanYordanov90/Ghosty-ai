# Ghosty AI

Ghosty AI helps engineers and their collaborators turn a system idea into an editable diagram and a Markdown specification. The project is the shared workspace. The diagram can evolve after a spec is generated, so a saved spec describes an earlier point in time.

## A typical design session

1. Sign in, then create a project or open one from **My Projects** or **Shared**.
2. Start with a blank canvas, import a template, or ask **AI Architect** for a first draft. Import replaces the shared diagram, including other collaborators’ work.
3. Invite teammates by email and share the project link. The invited address must be the teammate’s verified primary email. Copying a link alone grants no access.
4. Refine the design together. Move and resize shapes, label components and connections, choose colors, and use zoom, fit, undo and redo. Participants can see each other’s cursors.
5. Ask AI Architect to revise the diagram if needed. Changes apply directly to the shared canvas and can include removals. Review the result with the team.
6. Generate a spec from the current diagram and chat context. Review the Markdown in **Specs** or download it. Generate another spec after material design changes.

## Who can do what

| Action | Owner | Collaborator |
| --- | --- | --- |
| Open, edit and replace the shared diagram | Yes | Yes |
| View participants, use AI and access saved specs | Yes | Yes |
| Add or remove collaborators | Yes | No |
| Rename or delete the project | Yes | No |

Project deletion revokes workspace access immediately. Rooms and artifacts are removed as cleanup succeeds. Usage identifiers remain until the UTC quota day and cooldown have expired.

A signed-in user can create a project and becomes its owner. Sharing records an email address. The owner can copy a link for delivery. There is no separate invitation acceptance workflow.

## AI availability

A user can have one queued or running generation across projects. A project can have one generation across all collaborators. Designs and specs have separate daily allowances, reset at midnight UTC, and share a cooldown. The sidebar reports remaining capacity after submission and explains blocked requests. A rejected prompt stays out of shared chat.

A job uses one allowance for its reservation day once a worker starts it. Failed or cancelled jobs that started still count. Retries of that run share the same allowance. An expired or cancelled request that never started releases its allowance.

## Product expectations

Use these scenarios to assess changes. They describe intended outcomes. Known gaps are recorded in [architecture.md](architecture.md#known-gaps).

- **Access** — An owner sees their projects and a collaborator sees shared projects. After removal, a new attempt to open the workspace or download a spec is denied.
- **Collaboration** — Two editors can see the same template, edits and AI changes without refreshing. A delayed backup must never replace newer work or revive a deliberately cleared diagram.
- **Recovery** — Reopening a project preserves the latest shared design. A failed save or restore should be visible and distinguishable from a new project.
- **AI feedback** — Someone requesting a design or spec can tell when work is running, when it failed and what was produced. A failed request must not announce success.
- **Export** — A saved spec remains available after reload. Preview and download refer to the same artifact, even after subsequent canvas edits.

## Scope

The current product is a web workspace for owners and editors. Saved specs are individual outputs. Formal version comparison, approvals, billing, enterprise roles and native mobile apps are outside the current brief. Project archiving has no user-facing workflow.

For system boundaries and implementation references, see [architecture.md](architecture.md). For setup, see the [README](../README.md).
