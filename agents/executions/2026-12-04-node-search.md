# Node search track

> **Date** 2026-12-04 · **Kind** execution · **Status** in progress · **Base** `LG/dev_node_search` @ `8702d990` · **Plan** [node search](../plans/2026-12-04-node-search.md)

This record follows the track step by step. Step 1 sets the baseline: a fixed set of 54 search cases, each stating what a user expects, plus a benchmark. Both run against the search as it is before any change, so later steps can show what they improve.

## Step 1: baseline

### Changes

- `test/fixtures/node-search-golden.json`: 54 cases over the built-in catalog (12 `src/nodes` modules, 138 types). They cover exact, prefix, camelCase and word matches, initials, typos, aliases, description matches, ambiguous names, word order, category filters and connection contexts. Each case has an expectation (`first`, `top` with `within`, `order`, or `absent`) and a status. A `target` case also names the plan step meant to fix it.
- `tools/search-golden.mjs`: shared harness with `loadGolden`, `loadCatalog`, `runCase` and `evaluate`. `runCase` is the one place that turns a case into a search call. Today it turns a connection context into an `i:` / `o:` filter, which is what the search box's slot-type `<select>` does.
- `test/node-search-golden.test.js`: one Jest test per case. A `target` case runs as `test.failing`, so the suite stays green and reports when a change fixes it; that case is then switched to `pass`. A further test checks that the cases are consistent with the catalog.
- `tools/bench-search.mjs`: the benchmark. It times each keystroke over 9 typed queries (380 keystrokes per set, 5 rounds) and reports the cold first pass separately. It runs on three sets: the built-in catalog, 1,000 deterministic synthetic types (20% without declared slots, so they are probed), and both together. `--golden` prints the case table; `--json` gives machine-readable output.

### Golden baseline: 37 of 54 pass

The 17 `target` cases:

| Step | Cases | What fails today |
|---|---|---|
| 3 (matcher) | `initials-tuc`, `initials-jp`, `initials-ctn` | No initials matching: no results at all. |
| 3 | `typo-clmap`, `typo-trigonometri`, `typo-smothstep`, `typo-concatinate`, `typo-normalise` | No typo tolerance: one wrong letter gives no results. |
| 3 | `prefix-trig` | *TriggerEvent* (type `events/trigger`) ties with *Trigonometry* on title prefix and wins alphabetically. |
| 3 | `segments-xyz` | `xyz` is a whole segment of `vec3-to-xyz`, but *XYZW->Vec4* (prefix of a word) ranks above it. Title words split only on spaces, so `Vec3->XYZ` is a single word. |
| 3 | `word-order-xyz-to-vec3` | Words in query order earn no bonus; the two types tie and sort by title. |
| 5 (types) | `ctx-number-offers-watch`, `ctx-number-watch`, `ctx-number-to-string`, `ctx-number-exact-first`, `ctx-vec3-exact-first` | Dragging a `number` output with `i:number` excludes every wildcard-input node (*Watch*, *toString*, *Console*). A wildcard input's slot type is `0` after normalization, not `*`, so it never matches a typed filter. |
| 5 | `ctx-event-delay` | An event input appears as `-1` from the probe but as `_event_` in the slot-type registry. `i:-1` finds nothing once the registry lists the type, and `i:event` never matches. |

Some cases already pass, and they guard against regressions:

- camelCase queries pass through substring matching: `upper`, `upper case`, `to upper`, `for each`, `json parse`.
- `ctx-boolean-not` passes only because the wildcard *not* (`basic/not`) is excluded. It must still pass once step 5 shows wildcard nodes, ranked lower.

### Benchmark baseline

`node tools/bench-search.mjs`, Linux workstation. The times are per keystroke; the cold columns are the first pass over the 9 queries.

| Runtime | Set | Types | Cold first / total (ms) | p50 (ms) | p95 (ms) | max (ms) |
|---|---|---|---|---|---|---|
| Node 22.23.5 | built-in | 138 | 1.11 / 21.17 | 0.126 | 0.415 | 2.93 |
| Node 22.23.5 | synthetic | 1,000 | 2.15 / 20.52 | 1.331 | 1.771 | 2.29 |
| Node 22.23.5 | both | 1,138 | 1.67 / 11.98 | 1.464 | 1.858 | 2.02 |
| Bun 1.4.5 | built-in | 138 | 1.23 / 15.25 | 0.147 | 0.285 | 3.05 |
| Bun 1.4.5 | synthetic | 1,000 | 2.58 / 23.95 | 1.434 | 1.800 | 2.70 |
| Bun 1.4.5 | both | 1,138 | 1.79 / 12.38 | 1.598 | 1.889 | 3.02 |

`NodeSearch.search` is already under the 5 ms p95 target at about 1,000 types; step 3 must stay within it while adding fuzzy and typo tiers. The cold cost (probing undeclared types) is the main thing for the index to remove. The canvas's own result loop in `showSearchBox` is not measured: it needs a DOM and calls `getNodeDefinition` and its own filters per type. Step 8 replaces that loop with `search()`.

### Verification

| Check | Result |
|---|---|
| `npm test -- test/node-search-golden.test.js` | 55/55 (37 pass + 17 `test.failing` + consistency) |
| `node tools/bench-search.mjs --golden` | 37/54 pass; 0 differ from their status |
| `npm run check` (Node 22.23.5) | pass: Jest 67 suites / 1268 tests, integration 185/185, builds, types, browser smoke, execution parity 5/5 |

## Step 2: search metadata

### Changes

- `describeNodeType` gains two fields.
  - **`tags`:** the type's own (`static def.tags`, `static tags`), then its pack's, then derived ones, lower-cased, trimmed and deduplicated.
  - **`keywords`:** own synonyms, never shown.
- `LiteGraph.deriveNodeTags(def, execution)` gives the derived tags:
  - `pure`, or `volatile` instead of it;
  - `ticks`, `loop` and `branches` from the execution declaration;
  - `event` when a declared slot type is `EVENT` / `ACTION` / `_event_`.
- Pack manifests normalize `tags`, and the pack's types inherit them. Types are attributed to their pack before their definition is built, so no extra refresh is needed.
- `LiteGraph.declareNodeSearch(types, {tags, keywords})` appends to registered types and refreshes their definitions. This was not in the plan. It is needed for `wrapFunctionAsNode` types (`src/nodes/strings.js`), which have no class to carry the statics, and it lets hosts tag another pack's nodes.
- `getNodeSearchText` includes the tags and keywords.
- **Built-in catalog:**
  - every built-in pack has tags (for example `litegraph/math`: `math`, `number`; `litegraph/strings`: `text`, `string`);
  - 35 nodes have synonyms (`static keywords`, or `declareNodeSearch` for the string functions), for example *Lerp*: `mix`, `interpolate`, `blend`; *Operation*: `add`, `subtract`, `multiply`, …;
  - *Watch*, *Console*, *Alert* and *Log Event* are tagged `debug`.
- Declarations: `NodeDefinition.tags` / `keywords`, `PackManifest.tags`, `declareNodeSearch`, `deriveNodeTags`. Docs: `docs/guide.md` (node definitions) and `CHANGES.md` (Unreleased).

### Deviation from the plan

The plan listed `exec` and the execution `models` among the derived tags. Both are left out:
- exec slots are a per-model rule, not a property of the type;
- model names would tag almost every declared node.

### Verification

| Check | Result |
|---|---|
| `test/node-definitions.test.js` | 4 new tests: merge order and case, pack inheritance, derived tags, `declareNodeSearch`, built-in tags and keywords |
| `node tools/bench-search.mjs --golden` | 37/54, unchanged: `NodeSearch.score` does not read the new fields yet (step 3) |
| `npm run check` (Node 22.23.5) | pass: Jest 67 suites / 1272 tests, integration 185/185, builds, types, browser smoke, execution parity 5/5 |

## Left open

- Steps 3–9 of the plan.
