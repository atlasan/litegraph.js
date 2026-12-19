# Working in this repository

Short operational notes for contributors and coding agents. Keep this file referential: architecture and plans live in the documents it links to.

## Where things are

| Need | Go to |
|---|---|
| Start: install, entries, first graph, apps | [docs/getting-started.md](docs/getting-started.md), [docs/architecture.md](docs/architecture.md) |
| Use the library: guide, callbacks, generated API | [docs/](docs/guide.md) |
| Setup, validation gate, package contracts | [docs/development.md](docs/development.md) |
| The agent workspace: memories, plans, executions, audits, ideas | [agents/](agents/README.md) |
| Current work, waves, open decisions, branch model | [agents/plans/roadmap.md](agents/plans/roadmap.md) |
| Codebase map | [agents/memories/codebase](agents/memories/codebase/README.md) |
| Ideas (not planned work) | [agents/ideas](agents/ideas/README.md) |
| Changes per version | [CHANGES.md](CHANGES.md) |
| What stays compatible, and how compatibility changes are made | [docs/compatibility.md](docs/compatibility.md) |

## Workflow

- **Git:** leave changes uncommitted unless the user explicitly requests a commit. Validate working-tree changes with `bun run check` (or `npm run check`).
- **Branches:**
  - `LG/dev` is the progressive integration branch.
  - Parallel work runs on temporary `LG/dev_<topic>` branches cut from it and merged back; it gets a named track on the roadmap, not a wave number.
  - Waves (`LG/wave<N>_<topic>`) are milestones with a build and verification pass.
  - `master` changes only through reviewed PRs.
- **Environment:** Bun is the default toolchain; npm with Node 22 (through nvm, `nvm use` reads `.nvmrc`) stays a fully supported fallback ([decision 0013](agents/memories/decisions/0013-bun-first-toolchain.md)).
  - Install with `bun install --frozen-lockfile --ignore-scripts` (or `npm ci --ignore-scripts`). Bun reads `package-lock.json`; there is no `bun.lock`.
  - Write commands Bun-first with the npm form beside them. Inside `package.json` scripts, don't write `npm run`: chain through `tools/run-scripts.mjs`, so each run stays on the package manager that started it.
  - `bun run test` runs the Jest script; `bun test` is Bun's own test runner, a different thing. Jest, the node:test integration tests and the package check run on Node either way.
  - A new worktree has no `node_modules`. See [development](docs/development.md#setup).
- **Gate:** run `bun run check` (or `npm run check`) before every commit that touches code. It runs lint, all 12 builds, strict type consumers, Jest, the node:test integration tests and the package check.
- **CI is local:** GitHub CI is kept but switched off ([development](docs/development.md#local-ci), roadmap D10).
  - Before a merge into `LG/dev` or a PR to `master`, commit, then run `bun run ci:local <ref>` (or `npm run ci:local -- <ref>`): a clean clone of the commit, several refs in parallel. Releases add `--full` (audit, packed install, ComfyUI probes, Bun).
  - Proof: put the run's one-line summary (`Local-CI: pass <sha> ...`, in `.lg/ci/runs/<run>/summary.txt`) in the execution record or the merge commit, and `report.md` in the PR body. `--note` adds it as a local git note.
  - Posting a report (`--post`), pushing notes, and the GitHub switch (`bun run ci:github on|off`, a repository setting) are the user's: ask first, and never switch GitHub CI on yourself.
  - Don't add other workflows, don't wait on or poll GitHub checks, and don't turn on the app's PR Auto-fix.
- **Generated output:** `bun run build` writes an ignored package under `.lg/local-build/`. Leave the tracked `build/` and `build_node/` bundles alone during routine work. Refresh them with `bun run build:milestone` only at an agreed milestone, and verify them with `bun run check:fresh`. See [Milestone builds](docs/development.md#milestone-builds).
- **New `src/` modules:**
  - Add them to the file lists in `build.py`, in dependency order.
  - Declare new public exports in `src/litegraph.d.cts`, or `src/litegraph.node.d.cts` for the Node bundle. `check:types` fails when the declared exports and the runtime exports differ.
- **Docs:** update `docs/`, the [roadmap](agents/plans/roadmap.md) and `CHANGES.md` together with the change that makes them true. `docs/` holds only the generated API (`docs/api/`) and the reference pages.
  - When the VisualScripting knowledge base is also open in the workspace, consult its catalog for changes to graph semantics, authoring, interchange or workflow examples. Follow its `AGENTS.md` to update affected records, verify examples against this checkout and regenerate the relevant print editions.

## Records

Keep [agents/](agents/README.md) records focused on Atlasan. Record repository decisions, implementation findings and reproducible verification using repository-relative links and portable commands. Keep personal context, private chats or pages, workstation paths, setup workarounds and raw local logs outside the worktree. Add or update a record when it provides durable project information.

Name tools and records for the behavior they cover. Use that name consistently in commands, filenames, headings, the roadmap and the codebase map.

| Record | Where | Template |
|---|---|---|
| Plan or proposal | `agents/plans/YYYY-MM-DD-topic.md` | [plan](agents/_templates/plan.md) |
| What was done, with its checks (one per wave or run) | `agents/executions/YYYY-MM-DD-topic.md` | [execution](agents/_templates/execution.md) |
| Review at a commit | `agents/audits/YYYY-MM-DD-topic.md` | [audit](agents/_templates/audit.md) |
| Research, findings | `agents/memories/research/YYYY-MM-DD-topic.md` | [research](agents/_templates/research.md) |
| Architectural decision | `agents/memories/decisions/NNNN-topic.md` | [decision](agents/_templates/decision.md) |
| Idea | a row in `agents/ideas/catalog.md`; a card when it needs a sketch | [idea card](agents/_templates/idea-card.md) |

- **Name and header:** name records with the date they were written. Start each one with `> **Date** … · **Kind** … · **Status** … · **Base** branch @ commit`.
- **Index:** add a row to the folder's `README.md` in the same commit.
- **Living documents:** the roadmap, the codebase map and the catalog are corrected in place. Dated records are not rewritten; a newer record supersedes them.
- **After code changes:** if a change makes the [codebase map](agents/memories/codebase/README.md) wrong, fix the map in the same change.

The full conventions are in [agents/README.md](agents/README.md).

## Rules

- **Provenance:**
  - Adapt code only from the MIT standalone `Comfy-Org/litegraph.js` at or before `ea0e1a8`, with attribution.
  - The ComfyUI frontend (GPL-3.0, with ambiguous `src/lib/litegraph` changes after the merge) is a design reference only.
  - Check the license of every plugin before reusing anything; see the license tables in the ecosystem study.
- **Dependencies:** keep core independent of third-party packages. Review security fixes promptly and confirm young patches once. For modernization, review compatibility and wait the 14-day grace period. See [decision 0010](agents/memories/decisions/0010-dependency-free-core.md).
- **Runner security:** `apps/runner` executes pushed graphs. Keep the Origin/Host checks, the recursive node-type denylist (`nodePolicy.js`) and the script lockdown (`LiteGraph.allow_scripts` is off unless `RUNNER_ALLOW_SYS=1`).
- **Modes 4 and 5:** mode 4 is BYPASS (as in ComfyUI) and 5 is ON_REQUEST since mode numbering 2 ([decision 0004](agents/memories/decisions/0004-mode-4-bypass.md)). Use the constants, never the numbers. Documents from before are renumbered on load by `LGraph.migrateModes`; `tools/migrate-modes.mjs` rewrites files.

## Gotchas

- `apps/editor/index.html` loads `src/` modules **without** the extensions, except `src/extensions/reroutes.js` (Reroute editing). Use `apps/editor/editor_build.html` (served at `/editor/...`) to exercise the extensions, commands and key bindings in a browser (`bun run editor`, port 8000).
- **Undo history:** the first saved change on a fresh graph becomes the first history entry; there is no empty baseline. Tests that check "one undo step" need an earlier change first.
- **Edit paths:** use `graph.transact(label, fn)` for anything a user should undo in one step. `beforeChange`/`afterChange` are hooks only; the pointer paths call them asymmetrically.
- **`LGraphCanvas.active_canvas`** is set by pointer down and by keydown. Prefer `this` (the canvas instance) in new code.
- **Node classes:** registered node classes often do **not** extend `LGraphNode`, because registration copies its methods. `x instanceof LGraphNode` is therefore unreliable; use `LGraphCanvas.isNodeItem(x)`.
- **Widgets:** per-type behaviour lives in `src/widgets.js`. Add new types with `LiteGraph.registerWidgetType`; don't add cases to the canvas.
- **New pointer interactions:** assign `this.pointer.onDragStart` / `onDrag` / `onDragEnd` / `finally` at pointer down, as `_dragRerouteGesture` does. The canvas then skips its legacy move handling for that gesture.
- **jsdom tests:**
  - jsdom has no 2D context: stub `HTMLCanvasElement.prototype.getContext` (see `test/canvas-lifecycle.test.js`).
  - `innerText` is not supported.
  - Spy on `LGraphCanvas.prototype.draw` before constructing a rendering canvas.
- **Host header:** Node's `fetch` silently drops a custom `Host` header; use `http.request` to test Host checks.
- **Jest** ignores `.claude/`, where agent worktrees live. Without that, their test copies run twice.
