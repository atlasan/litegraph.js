# Native compilation, first steps

> **Date** 2026-12-23 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `d03d7e62` · **Plan** [native compilation](../plans/2026-12-23-native-compilation.md)

Built the audit suite, did steps A1 and A2, the runner part of B1, and a prototype for A4 and A5.

## Changes

- **Suite:** `tools/native/audit.mjs`, `core.mjs`, `baseline.json`; scripts `check:native` and `plan:native`.
- **A1:** `ExecutionEngine.newCallId` replaces `uuidv4` in the call ids of runs, actions, triggers and forced pulls.
- **A2:** a node's own turn no longer reads the depth setting; pulls allocate only when there is an origin; output and binding loops use no iterators; an unchanged memo keeps its value list.
- **B1, runner only:** `tools/app-root.mjs`. A compiled runner uses `LG_HOME`, else its own folder, and reads no `.env`.
- **A4 and A5 prototype:** `tools/native/graph-plan.mjs`, ten numeric node types. Not exported.
- **Golden test:** the snapshots are unchanged. The test seeds `Math.random`, and each UUID used 31 draws, so `midi_generation.json` saw other random numbers. With the draws put back all 26 snapshots pass, so the test now makes those draws itself.

## Speed

100 numeric nodes, microseconds per node, fastest of five interleaved runs on a busy machine (load about 25):

| Model | Bun before | Bun after | Node before | Node after |
|---|---|---|---|---|
| `legacy` | 12.9 | 3.2 | 8.3 | 3.3 |
| `ancestors` | 3.3 | 2.6 | 4.4 | 2.5 (noisy) |

## Verification

Every step of `bun run check`, run as separate commands on the uncommitted tree, Linux x64, Bun 1.5.0, Node 22.23.4:

| Check | Result |
|---|---|
| Lint, builds, types, package check, classic script | Pass; 16 artifacts |
| Jest | 1,987 passed, 2 todo |
| Integration (`node:test`) | 263 of 263; 8 are new |
| Browser smoke, execution parity | 46 of 46, 5 of 5 |
| Plan prototype against the engine | 120 random graph runs, 8 steps each, identical values |
| `check:native --quick` | Pass; one known gap (B3) |

## Left open

- The baseline has no timings yet: the machine was busy. Run `bun run check:native --update-baseline` when it is quiet.
- [Decision 0016](../memories/decisions/0016-compiled-execution.md) before the plan prototype becomes an API.
- Linux x64 only.
