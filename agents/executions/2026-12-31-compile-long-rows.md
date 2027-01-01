# Compiling long rows of On Request nodes

> **Date** 2026-12-31 · **Kind** execution · **Status** final · **Base** `wt/litegraph-performance-ad122c` @ `9d7575fe` · **Plan** [R1 of the On Request trial](../memories/research/2026-12-31-on-request-by-size.md)

The compiled stepper froze on a long row of On Request nodes that a node without a compiled form reads, and overflowed the call stack on a longer one. Both are fixed. No mode, default or result changes.

## Changes

- **`src/compile/mixed.js`:** after each node that had to leave, all others were checked again, each by walking its whole row. A leaving node is now passed on to its neighbours once (`spread`). Nodes nobody reads were searched in the same slow way (`findIdle`), and that is fixed too.
- **`mixed.js` and `plan.js`:** five functions called themselves once per node in a row. They now keep a stack of their own.

| Row of On Request nodes | First step before | After |
|---|---|---|
| 1000, read by a node on the engine | 34 s | 0.05 s |
| 10,000, the same | call stack overflow | 0.4 s |
| 10,000, read by nobody | 89 s (whole test) | 0.4 s (whole test) |

Node.js 22, single runs on a machine in use.

## Verification

| Check | Result |
|---|---|
| `bun run check` | Pass: 2,606 Jest tests, 354 integration tests (5 skipped), 55 Firefox smoke scenarios, 5 of 5 browser and Node.js parity cases |
| `bun run bench:bytes` | Pass: no allocation budget exceeded |
| Old against new code on 2799 random graphs with mixed modes, events and feedback | The same nodes compiled and the same steps in every region |
| Four new tests on rows of 10,000 nodes | Pass; they count lookups per node instead of time. Three ran on the old code too and failed there |

The local CI on a clean clone, before the merge into `LG/dev` (2027-01-01):

`Local-CI: pass 6a0ee18 node22.23.4 jest 2606/2608 int 354/359 browser 55/55 execution parity 5/5 snapshot ok pack bun 11/11, node 11/11 bun 354/359 perf 38/38`

The reason shown for a node on the engine can differ where two are true: in 9 of the 2799 graphs one node now says "a node on the engine reads it on request" instead of "runs on request, with state, on data from the engine".

## Left open

- **Bypassed nodes in a row are slow in the engine itself**, compiled stepper or not: 1.6 s a step for 2000, 5.7 s for 4000, because each pulls the whole row before it. Proposal R6 of the [trial](../memories/research/2026-12-31-on-request-by-size.md).
- One reader without a compiled form still keeps its whole On Request row on the engine (R3).
