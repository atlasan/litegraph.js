# Memories

Durable knowledge. **Codebase** documents are living: correct them in place whenever the code changes. **Decisions** and **research** are dated records: write them once, and replace them with a new record instead of rewriting them.

## Codebase (living)

| Document | Holds |
|---|---|
| [Codebase map](codebase/README.md) | Layout, initialization, model, execution, platform, canvas, runner, build, traps |
| [Node runtime catalog](codebase/node-runtime-catalog.md) | Node families, their dependencies and runtimes, evidence |

## Decisions

Template: [decision](../_templates/decision.md).

| Record | Status |
|---|---|
| [0001 Subgraph document format](decisions/0001-subgraph-document-format.md) | **accepted** 2026-11-20 (option B, litegraph runtime kept) |
| [0002 Execution models](decisions/0002-execution-models.md) | **accepted** 2026-11-22 (named models per document, `ancestors` default, `legacy` for old documents) |
| [0003 Event pipe](decisions/0003-event-pipe.md) | **accepted** 2026-11-22 (one listener core for hooks and typed events; `onX` stays the default callback; handler errors isolated, the first rethrown) |
| [0004 Mode 4 is BYPASS](decisions/0004-mode-4-bypass.md) | **accepted** 2026-11-23 (BYPASS = 4 as in ComfyUI, ON_REQUEST = 5; documents migrated on load by their `litegraph_version` / `litegraph_modes` markers; pass-through execution; supersedes D5) |
| [0005 Porting style](decisions/0005-porting-style.md) | **accepted** 2026-11-25 (borrowed modules ported by hand into ES6 with attribution; D3) |
| [0006 Node metadata](decisions/0006-node-metadata.md) | **accepted** 2026-11-25 (`static def` is the stored format; `defineNodeType` later as a factory producing it; D4) |
| [0007 Hook "handled" rule](decisions/0007-hook-handled-rule.md) | **accepted** 2026-11-25 (strict rule behind `LiteGraph.Hooks.StrictHandled` with one-time warnings, no removal; no `node.events`; no async hooks; D8) |
| [0008 Legacy compatibility scope](decisions/0008-legacy-compatibility-scope.md) | **accepted** 2026-11-25 (`legacy` kept with no removal date; classic-script bundle with the old global names; a compatibility charter; DEC-4) |
| [0009 Call scopes](decisions/0009-call-scopes.md) | **accepted** 2026-11-27 (hierarchical call scopes outside `legacy`; volatile and undeclared ON_REQUEST nodes memoized per scope, deterministic pure nodes by data, property and graph version; `refresh` input; flows step 4, DEC-5) |
| [0010 Dependency-free core](decisions/0010-dependency-free-core.md) | **accepted** 2026-12-02 |
| [0011 Session lifetime compatibility](decisions/0011-session-lifetime-compatibility.md) | **accepted** 2026-12-11 (NBC-4: graph-owned new default, explicit historical persistence, versioned import choice) |
| [0012 Output retention compatibility](decisions/0012-output-retention-compatibility.md) | **accepted** 2026-12-11 (NBC-5: per-node current defaults, historical hold/timing profiles, no automatic rewiring) |
| [0013 Bun-first toolchain](decisions/0013-bun-first-toolchain.md) | **accepted** 2026-12-19 (Bun runs scripts and apps, npm/Node 22 the fallback; `package-lock.json` the only lockfile; `tools/run-scripts.mjs` keeps the invoking package manager; no `packageManager`/`engines`) |
| [0014 Host phases and error policy](decisions/0014-host-phases-and-error-policy.md) | **accepted** 2026-12-30 (named host phases in core with a fixed stepper; `stop` stays the default root error policy, `isolate` and `continue` opt-in) |
| [0015 Invalid-data policy](decisions/0015-invalid-data-policy.md) | **accepted** 2026-12-23 (`recover` by default, `fallback` and `stop` by choice; new JSON Parse nodes clear stale results, saved ones keep them until upgraded) |
| [0016 Compiled execution](decisions/0016-compiled-execution.md) | **accepted** 2026-12-23 (compiled form declared per node type, an explicit plan the host steps, its own entry) |
| [0017 A library, and separate implementations](decisions/0017-library-and-separate-implementations.md) | **accepted** 2026-12-30 (each foreign system gets its own runner or compatibility layer in `apps/<name>/`; the example runner never runs foreign code) |
| [0018 When a held value shows on its output](decisions/0018-when-held-values-show.md) | **accepted** 2027-01-01 (new graphs show a value in the step that changes it, in Always mode too; saved graphs keep their timing; one rule for the default mode of each node) |

## Research

Template: [research](../_templates/research.md). Research that yields *ideas* goes to [ideas/](../ideas/README.md); research that yields *knowledge* belongs here.

| Date | Record |
|---|---|
| 2026-12-31 | [On Request everywhere, over growing graphs](research/2026-12-31-on-request-by-size.md): faster when part of a graph changes or is read; two defects in the compiled stepper, fixed since; proposals R1 to R6 |
| 2026-12-23 | [Compiling node graphs: state of the art](research/2026-12-23-graph-compilation.md): Houdini, Unreal, RNBO; closures and generated code; Bun, Porffor and Static Hermes |
| 2026-12-25 | [Running and editing other editors' nodes](research/2026-12-25-foreign-packs-and-more-formats.md): Node-RED packs run unchanged in a probe, Unreal text edits, blueprintue.com, and what changed since the survey |
| 2026-12-23 | [Node editor formats](research/2026-12-23-node-editor-formats.md): Unreal, Node-RED, n8n, React Flow, Rete and others compared by ports, links, paste support and license, with parser probes on real samples |
| 2026-12-06 | [Node behavior and authoring investigation](research/2026-12-06-node-authoring-investigation.md): all registrations, source/fixture/host coverage, lifecycle probes and compatibility ledger |
| 2026-11-23 | [Flow debugger](research/2026-11-23-flow-debugger.md): how the synchronous engine can pause and step; native debug scheduler, record and replay, generators, Worker + `Atomics.wait` compared; hybrid recommended (FLW-16) |
| 2026-11-22 | [Call scopes and pure nodes](research/2026-11-22-call-scopes-and-pure-nodes.md): when an on-request value is computed again; three options compared, scoped and versioned recommended, with tests |
| 2026-11-19 | [Upstream issue triage](research/2026-11-19-upstream-issue-triage.md): 50 upstream defects checked against this fork |
| 2026-12-20 | [ComfyUI LiteGraph feature map](research/ecosystem-study/2026-12-20-comfyui-litegraph-feature-map.md) — integration choices and workflow fidelity checks |
| 2026-11-01 → 11-19 | [Ecosystem study](research/ecosystem-study/README.md) (series): ComfyUI, LiteGraph-TSX, plugin UIs, the relationship with Comfy |
| 2026-10-30 | [Fork investigation](research/2026-10-30-fork-investigation.md): history, upstream and forks, branch choice, baseline defects |
