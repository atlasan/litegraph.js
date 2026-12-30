# Native compilation: fast graphs and native executables

> **Date** 2026-12-23 · **Kind** plan · **Status** in progress · **Base** `LG/dev` @ `d03d7e62`

Two outcomes, on separate tracks: **graphs that run much faster**, by compiling the graph, and **litegraph as a native program**, by compiling the app with `bun compile`. The [audit](../audits/2026-12-23-native-compilation.md) shows they are different problems: compiling the engine improves startup and memory but slows each step.

## Context

- Bun 1.5 added `bun compile`, a true ahead-of-time compiler. The [Bun track](2026-12-19-bun-track.md) covered only `bun build --compile`, which packages JavaScript with the runtime. Its phases 2 to 5 stand; this plan updates how phases 3 to 5 build.
- The [state-of-the-art note](../memories/research/2026-12-23-graph-compilation.md) compares other graph tools and compilers.
- The [headless entry](../executions/2026-12-22-headless-entry.md) is the right input for both tracks: no canvas or DOM, and a golden fixture on a host clock.
- Related ideas: X-06 and USE-08 (exporters, code generation), BUN-15, BUN-23, BUN-24, and section G (codegen) of the [host runtime contract](2026-12-07-host-runtime-contract.md). New: X-25, X-24, BUN-28.
- Constraints: the core has no dependencies and no Bun API ([decision 0010](../memories/decisions/0010-dependency-free-core.md)); new behaviour is opt-in and costs nothing when off; the runner's security controls hold in every artifact.

## Scope

- In: engine hot-path fixes, an opt-in compiled execution plan, a JavaScript exporter, compiled runner and graph executables.
- Out: a C, Rust or WebAssembly engine; shader code generation (host contract G); browser editor packaging. C and WebAssembly output wait for a graph where JavaScript is measurably the limit.

## How progress is tracked

- The status column below is the only place for progress. `bun run plan:native` prints it with the next step. Statuses: done (with a link to its record), in progress, proposed, needs decision, deferred. A test in the gate checks the statuses and links.
- `bun run check:native` audits the current build ([how it works](../../docs/development.md#native-compilation-audit)): behaviour, runner security, known gaps, compiler findings, sizes and speed against `tools/native/baseline.json`.
- **Routine:** run it after changes to the engine step path, the headless entry or the runner, before a release, and with `--upstream` when Bun has a new version. A failure is fixed, or the baseline is updated with a reason in the record. When a gap closes, its step moves on.

## Track A: speed

| # | Step | Acceptance check | Status |
|---|---|---|---|
| A1 | **Cheap call ids.** A process counter replaces the random UUID per run. Document and node ids keep `uuidv4` | Tests pass; `legacy` steps cost at least a third less | done ([record](../executions/2026-12-23-native-compilation.md)) |
| A2 | **Trim the engine step:** no setting lookup, iterators or empty lists per node turn | Golden snapshots unchanged; numbers before and after | done ([record](../executions/2026-12-23-native-compilation.md)) |
| A3 | **Compile contract:** [decision 0016](../memories/decisions/0016-compiled-execution.md) says where the compiled form lives, how it is used and where it ships | The user accepts it | done ([record](../executions/2026-12-23-compiled-graphs.md)) |
| A4 | **Compiled plan** (X-25): the entry `@litegraph/litegraph/compile` with math, vector, logic, constant, control and Watch nodes and subgraphs | `tools/tests/compile-entry.test.mjs`: random graphs give the engine's exact values; at least 20× faster | done ([record](../executions/2026-12-23-compiled-graphs.md)) |
| A5 | **Refusal and staleness.** Every blocking node with its reason; an edit makes the plan stale; `createCompiledStepper` falls back to the engine and recompiles by itself | Tests per reason and kind of edit | done ([record](../executions/2026-12-23-compiled-graphs.md)) |
| A6 | **Mixed graphs:** compile the pure regions, leave events and async nodes on the engine | A graph with a timer or a button runs its numeric part compiled, with the engine's values | done ([record](../executions/2026-12-23-mixed-graphs.md)) |

## Track B: native programs

| # | Step | Acceptance check | Status |
|---|---|---|---|
| B1 | **Portable roots** (BUN-23). Done for the runner: `LG_HOME`, else beside the executable. The launcher and the editor server remain | `check:native`: the compiled runner starts without `WORKFLOWS_DIR` | in progress |
| B2 | **Compiled runner** (BUN-15, BUN-28): a `compile:runner` script; the `--no-aot` build stays available | The runner's integration and security tests pass against both binaries; today `check:native` covers a short version | proposed |
| B3 | **Script lockdown in the binary.** Express cannot load with code generation disabled: serve with `Bun.serve` in the binary (BUN-26), or keep only the library lockdown | `check:native`: the gap closes, or the record says why not | proposed |
| B4 | **JavaScript exporter** (X-24): an eligible graph becomes one readable module with no litegraph import. | The differential test of A4 on the emitted module | proposed |
| B5 | **`lg compile <graph.json>`:** emit the module, wrap it in a small command-line host, run `bun compile --trim` | The headless fixture graph as one executable prints the golden lines | proposed |
| B6 | **Releases** (BUN-24). `bun compile` cannot cross-compile, so each platform needs its own machine; `--no-aot` still builds for every target | Linux in local CI; macOS and Windows by hand until there are machines | deferred |

Order: B4 and B5 build on A4. B1 to B3 stand alone. Track A is done; its gain reaches the runner once B2 uses the stepper.

## Risks and open questions

- **`bun compile` is experimental.** Keep `--no-aot` working, and do not require Bun 1.5 before 2027-01-01.
- **Two ways to run a graph can disagree.** The differential test in A4 is the main safeguard and comes with the first compiled node type.
- **Long-running compute:** a compiled runner steps about 2× slower, since it does not use A4 yet. Prefer the `--no-aot` build where throughput matters more than startup.
- JavaScriptCore's license notice still needs checking before any executable is published (Bun track phase 5).

## History

- 2026-12-23: proposed after the audit.
- 2026-12-23: the user asked for tracked progress, a repeatable audit and to continue. Speed track started; A1 and A2 done.
- 2026-12-23: the user accepted decision 0016; A3 to A5 done, A6 no longer deferred: events are the main reason real graphs are refused.
- 2026-12-23: A6 done at the user's request.
