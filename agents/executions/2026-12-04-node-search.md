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

## Step 3: index and matcher

### Changes

- **Search entry** (`src/nodesearch.js`, `NodeSearch.entryFor`): one entry per definition holding the values of each field:
  - the title;
  - the type and its last segment;
  - aliases, tags and keywords;
  - the category, the pack id and the description.

  Each value keeps its normalized text (lower case, accents removed), tokens (split on punctuation and camelCase), token start offsets, initials and letter bit masks.
- **Invalidation** needs no hooks. An entry is rebuilt when its definition object changes: registration, `refreshNodeDefinition`, pack attribution and `declareNodeSearch` all replace the object. Slot types are cached per entry and resolved again when `LiteGraph.slot_types_version` changes (`registerNodeAndSlotType` bumps it). `invalidate()` clears the cache by hand.
- **Tiers:**

  | Tier | Score |
  |---|---|
  | exact value | 100 |
  | first word | 80 |
  | whole word | 65 |
  | value prefix | 60 |
  | word prefix | 50 |
  | initials (prefix of the initials) | 48 (40) |
  | substring | 25 |
  | one edit (two edits) | 22 (18) |
  | letters in order | up to 15 |

  - A word in query order inside one value adds 10.
  - Each score is multiplied by the field weight: title 1, type 0.9, aliases 0.85, tags 0.8, keywords 0.7, category 0.5, pack 0.4, description 0.25.
  - Initials apply to titles, types and aliases only. Typo and subsequence matching apply to titles, types, aliases and keywords, and only when no strict match reaches the fuzzy ceiling.
  - Letter masks reject a value before computing edit distance.
  - A subsequence whose letters are spread too thin (density < 0.4) is dropped.
- **API:**
  - `configure({fuzzy, weights})` and the `fuzzy` getter; the new setting `LiteGraph.Search.Fuzzy` (`typo` / `subsequence` / `off`);
  - `scoreDefinition` returns `{score, ranges}` (title ranges for highlighting), and `search()` results carry `ranges`;
  - `matchesQueryFilters` uses the cached slot types;
  - `NodeSearch.WEIGHTS` / `TIERS`, plus the static helpers `normalize`, `tokenize`, `editDistance` and `letterMask`;
  - the static `score` and `matchesFilters` remain, and `score` goes through `LiteGraph.nodeSearch`.
- **Canvas:** `showSearchBox` filters with `matchesQueryFilters`, so it uses the cache and does no probing while typing. Its result loop is unchanged until step 8.
- **Metadata fixes** found by the golden cases:
  - *Average* loses the keyword `smooth`, which outranked *Smoothstep*; it gets `mean` and `filter` instead;
  - *Trigonometry* gains the keyword `trig`.
- **Golden fixture:** the case `initials-ctn` became `initials-mtn`. `ctn` was *Cast to Number*, the description, and initials are deliberately not matched there.
- Declarations (`NodeSearch` members, `NodeSearchResult`, `NodeSearchValue`), `docs/guide.md` (node search) and `CHANGES.md` (Changed: the ranking differs from 0.18).

### Results

The golden table is at **48/54**. All 11 step 3 targets pass; the 6 left are the connection-context cases of step 5.

The benchmark (`node tools/bench-search.mjs`, times per keystroke) compared with the step 1 baseline:

| Runtime | Set | p50 (ms) | p95 (ms) | max (ms) | Cold first query (ms) |
|---|---|---|---|---|---|
| Node 22.23.5 | built-in, 138 | 0.29 (was 0.13) | 0.75 (0.42) | 3.43 | 6.19 (1.11) |
| Node 22.23.5 | both, 1,138 | 2.04 (1.46) | **3.12** (1.86) | 3.81 | 2.53 (1.67) |
| Bun 1.4.5 | both, 1,138 | 1.81 (1.60) | **2.69** (1.89) | 4.27 | 2.11 (1.79) |

The target is p95 under 5 ms at 1,000 types. The first version without letter masks or the fuzzy ceiling measured p95 8.7 ms on Node. The cold cost is building the entries once.

### Verification

| Check | Result |
|---|---|
| `test/node-search.test.js` | 9 new tests: normalize and tokenize, edit distance, the tier order, typo thresholds and fuzzy levels, initials and fuzzy not applied to descriptions plus title ranges, word-order bonus, `configure` and the setting, entry invalidation (refresh, unregister, `declareNodeSearch`), slot cache with no probing while typing |
| `node tools/bench-search.mjs --golden` | 48/54; 0 differ from their status |
| `npm run check` (Node 22.23.5) | pass: Jest 67 suites / 1281 tests, integration 185/185, builds, types, browser smoke, execution parity 5/5 |
| Browser | not exercised by hand; the search box UI is unchanged until step 8 |

### Found for later steps

- The Nodes palette already keeps favourites and recent types (`LiteGraph.palette.toggleFavorite` / `recent()`, settings `LiteGraph.Palette.Favorites` and `LiteGraph.Palette.Recent`). Step 6's usage store should build on them rather than add a second store.

## Left open

- Steps 4–9 of the plan.
