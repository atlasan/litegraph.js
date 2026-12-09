# Host seams: palette graph filter, seedable ids, replacement warnings

> **Date** 2026-12-09 · **Kind** execution · **Status** final · **Base** `LG/dev_host_seams` from `LG/dev` @ `902994ee` · **Plan** [Host runtime contract](../plans/2026-12-07-host-runtime-contract.md) D4, C6, C5

The run implemented the three small seams the nunuStudio integration had worked around. Each is additive: existing callers see no change.

| Item | Change | Host workaround it removes |
|---|---|---|
| D4 | `LiteGraph.palette.list`, `groups` and `searchGroups` take `graph` and keep the types whose `filter` equals the graph's; `acceptsInGraph(type, graph)` (`src/palette.js`) | nunuStudio's `GraphNodePalette.accepts` |
| C6 | `LiteGraph.setIdSource(fn)`; `uuidv4()` takes ids from it, falling back to random UUIDs (`src/litegraph.js`) | the Proving Ground generator's rewrite of build-generated ids |
| C5 | An automatic replacement that drops links logs a `graph/load` warning with the node path and slots (`src/lgraph.js`). `configured {replaced}` already listed them. | none; nunuStudio now shows them in its diagnostics bar |

Docs: `docs/guide.md` (palette, replacements, reproducible ids), `CHANGES.md`, `src/litegraph.d.cts`.

## Verification

| Check | Result |
|---|---|
| `npm run check` in the topic worktree | pass: 1,530 Jest tests in 88 suites, 46 snapshots, 194 integration tests, browser smoke 38/38 (Firefox 162), execution parity 5/5 |
| New tests | `test/host-seams.test.js` (palette filter, id source); `test/packs.test.js` (replacement warning) |
| nunuStudio with this build | see [nunuStudio's integration audit](https://github.com/atlasan/nunuStudio_LiteGraph/blob/nunu_litegraph/source/lib/litegraph/INTEGRATION-AUDIT.md), N19 |

## Left open

- Merge `LG/dev_host_seams` into `LG/dev` after `npm run ci:local` on the commit.
- The search box still lists filtered types in ordinary graphs; aligning it with the canvas menu changes behavior and needs its own decision.
- Replacements inside a subgraph are reported on that subgraph's `configured` event only; C4 can collect them for the root.
