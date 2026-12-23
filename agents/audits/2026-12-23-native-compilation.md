# Native compilation

> **Date** 2026-12-23 · **Kind** audit · **Status** final · **Base** `LG/dev` @ `d03d7e62`

What "compiling litegraph to native code" can mean, and what each meaning gives. Read and run by an agent session on Linux x64 (4-core i5-1145G7, load 5 to 14) with Bun 1.5.0 and Node 22.23.4. `bun run check:native` ([how it works](../../docs/development.md#native-compilation-audit)) repeats the checks and the main ratios. The follow-up is the [plan](../plans/2026-12-23-native-compilation.md).

## Four different things

| Meaning | What is compiled | What it gives | State here |
|---|---|---|---|
| **Package** (`bun build --compile`) | Nothing: the JavaScript is bundled with the Bun runtime and its JIT | One file, no install | Assessed in the [Bun track](../plans/2026-12-19-bun-track.md) and card [BUN-15](../ideas/cards/BUN-15-single-executables.md) |
| **Compile the engine** (`bun compile`, new in Bun 1.5) | The litegraph library and app, to machine code at build time | Fast start, less memory, smaller file | Works unmodified (below) |
| **Compile the graph** | One saved graph, to closures or source, without the engine's per-node work | Throughput | Nothing generic exists. The shader nodes do it for GLSL; ideas X-06 and USE-08 |
| **Rewrite the engine** in C, Rust or C# | A second implementation | A host without JavaScript | Only the old `csharp/` port (open decision D13) |

`bun compile` is short for `bun build --compile --aot`. It is a real ahead-of-time compiler: the executable has no JIT, and strings passed to `new Function` are interpreted. Bun calls it experimental. It builds only for the platform it runs on ([docs](https://bun.com/docs/compiler/aot), [release notes](https://bun.com/blog/bun-v1.5)). Bun 1.5 was released on 2026-12-18, so the two-week rule clears it on 2027-01-01.

## Measurements

**Startup:** load the headless entry, load `tools/fixtures/headless/clock-graph.json`, run 12 steps, exit. Median of 12 interleaved runs. Every variant printed the golden lines.

| Variant | Time | Peak memory | File |
|---|---|---|---|
| Node | 232 ms | 116 MB | — |
| `bun run` | 88 ms | 49 MB | — |
| `bun build --compile` | 81 ms | 46 MB | 162 MB |
| `bun compile` | **26 ms** | 36 MB | 85 MB |
| `bun compile --trim` | 27 ms | 34 MB | 68 MB |
| `bun compile --no-compile-runtime` (needs the same `bun`) | 29 ms | 37 MB | 9.8 MB |

**Throughput:** 100 numeric nodes, nanoseconds per node per step, median of three rounds. All variants gave the same checksum. A run at load 14 gave slower absolute numbers and the same order between groups.

| Variant | Node | `bun run` | `bun compile` |
|---|---|---|---|
| Engine, `ancestors` model | 2315 | 1589 | **3510** |
| Engine, `legacy` model | — | 5514 | 7156 |
| Graph → closures | 28 | 10 | 23 |
| Graph → JavaScript | 20 | 5.9 | 7.3 |
| Graph → TypeScript | — | — | 7.5 |

The same graph as C (`cc -O2`) takes 7.4 ns.

The compiled graphs skip hooks, execution state, link data and error paths, so they show the ceiling, not what a full implementation will reach. These nodes do almost no work of their own; a graph dominated by heavy nodes gains little.

## Findings

| # | Severity | Finding | Evidence | Since |
|---|---|---|---|---|
| 1 | info | The headless entry compiles with `bun compile` unmodified in about 2 s and gives the golden output, also with `--trim`, `--no-compile-function-source` and `--disallow-code-generation-from-strings` | `tools/fixtures/headless/` | — |
| 2 | high | Compiling the engine makes steps about 2× **slower** than Bun's JIT. The engine is untyped and looks slots, links, properties and rules up by name. `--explain` lists 3,917 slow places, 915 of them in loops | throughput table | open |
| 3 | high | The cost is in the engine's work around each node, not in the language: the same graph as closures is about 150× faster on Bun, and as JavaScript about as fast as C | throughput table; `src/lgraph.js:1003`, `src/lgraphnode.js:1194` | Reduced the same day; open |
| 4 | medium | Under the `legacy` model every node run builds a random UUID for its call id. That takes about half of the step time in a CPU profile (3.3 µs per id; a counter takes 0.06 µs). Old documents run under this model | `src/lgraphnode.js:1201`, `src/litegraph.js:2013` | Fixed the same day ([record](../executions/2026-12-23-native-compilation.md)) |
| 5 | medium | The runner compiles, but only starts with an absolute `WORKFLOWS_DIR`: its default folder is inside the read-only executable (BUN-23) | `apps/runner/server/config.js:9`, `apps/runner/server/routes.js:6` | Fixed the same day |
| 6 | info | With that variable, `graphRunner.js` and the LiteGraph bundle as extra entry points, and `public` as an asset, the compiled runner (96 MB) opened, started and stopped a graph over its WebSocket. It refused a foreign Host (403), a foreign Origin (401) and `sys/runCommand` | manual run | — |
| 7 | medium | Card BUN-15 proposes `--disallow-code-generation-from-strings` for the runner. The runner then stops at load: Express uses `depd`, which calls `new Function` | `node_modules/depd/index.js:425` | open |
| 8 | low | `wrapFunctionAsNode` reads parameter names from the function's source text and builds a constructor with `new Function`, whatever `allow_scripts` says. In a binary built without function source the node silently has no inputs; with code generation disabled the call throws `EvalError` | `src/litegraph.js:1706`, `src/litegraph.js:2349`; run both ways | open |
| 9 | low | Nodes that load modules by a run-time name (`LibraryManager`, node packs) work in an executable only if the module was embedded, or with `--aot-allow-code-from-disk` | `src/librarymanager.js:262` | open, from reading |

## Not checked

macOS, Windows and arm64 builds; graphs with events, subgraphs or heavy nodes; long runs; WebAssembly output; the runner's test suite against the binary. The browser editor is out of scope: `bun compile` produces a process, not browser code.

## Verdict

Use `bun compile` for **deployment**: a runner or command-line graph that starts in tens of milliseconds and needs no install. It does not make graphs run faster. For **speed**, compile the graph, and start with closures: they get most of the gain, need no build step and no code strings, and so also work in browsers with a strict content policy and under the script lockdown. Generated source then becomes the input for `bun compile` when someone wants one graph as one small native program (20 MB here). C, WebAssembly and an engine rewrite have no measured advantage for numeric graphs.
