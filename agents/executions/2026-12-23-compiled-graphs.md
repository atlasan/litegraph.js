# Compiled graphs: the public entry

> **Date** 2026-12-23 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `d03d7e62` · **Plan** [native compilation](../plans/2026-12-23-native-compilation.md) A3 to A5

The user accepted [decision 0015](../memories/decisions/0015-compiled-execution.md). The prototype became the entry `@litegraph/litegraph/compile` ([guide](../../docs/guide.md#compiled-graphs)).

## Changes

- **Entry:** `src/compile/plan.js` (`compileGraph`, `createCompiledStepper`) and `src/compile/forms.js` (built-in forms), built to `litegraph.compile.js` and `.cjs` with their own declarations. It holds no core.
- **Core seams:** `LGraph._beginStep` (the timing part of `step`) and `LiteGraph._builtin_execute` (the `onExecute` a built-in type was registered with, so a replaced one is not compiled).
- **Node modes:** the prototype accepted only ALWAYS nodes, but most pure nodes start as ON_REQUEST, so it would have refused nearly every new graph. The plan now follows the engine's pull order, and handles BYPASS and NEVER.
- **Subgraphs** compile, also with a wired `enabled` input.
- **Display nodes** (Watch and others) update on `flush()`. Watch alone blocked 10 of the repository's graphs.
- **Removed:** the prototype `tools/native/graph-plan.mjs` and its test. `check:native` now measures the public entry, and judges the machine's load before its own builds.

## Results

| Check | Result |
|---|---|
| Random graphs against the engine, 6 steps each | 2,100 of 2,100 identical: 700 graphs under each of `ancestors`, `step` and `legacy`; the test runs 60 of each |
| Repository graphs that load in Node | 19 of 57 compile |

Nanoseconds per node, 100 numeric nodes, best case, Linux x64:

| | Bun | Node |
|---|---|---|
| Engine | 972 | 1,347 |
| Stepper (checks for edits every step) | 56 | 146 |
| Plan alone | 14 | 27 |

Every step of `bun run check`, run as separate commands on the uncommitted tree, Bun 1.5.0, Node 22.23.4: lint, builds, types and the package check (18 artifacts) pass; Jest 1,987 passed, 2 todo; integration 269 of 269; browser smoke 46 of 46; execution parity 5 of 5; `check:native --quick` passes with one known gap (B3).

## Left open

- **Events (A6):** they block 25 of the 38 refused graphs.
- **Not compiled:** `math/noise`, `math/spikes`, `math3d/operation`, `math3d/mat4`, `logic/sequence`, most String and Objects nodes, promoted subgraph widgets.
- **Runner:** it still steps graphs on the engine.
- Linux x64 only.
