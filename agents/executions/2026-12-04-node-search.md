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

## Step 4: query language

### Changes

- `NodeSearch.parseQuery(text, search?)` is a small scanner instead of a split on spaces. It keeps `terms` and `filters.i/o/c/s` as before and adds:
  - `phrases` (`"two words"`; an unclosed quote runs to the end while typing; `""` is dropped);
  - `exclude` (`terms`, `phrases`, `filters`) for a leading `-` followed by a letter, `#`, `"` or `_` (so `-1` and `3-4` stay words);
  - `filters.p`, `filters.t` (also `#tag`), `filters.is`, and one array per registered prefix;
  - `tokens`, each with `kind`, `prefix`, `value`, `negate`, `raw`, `start` and `end`, for the step 8 chips and Tab completion.
- Filter values can be quoted (`p:"my pack"`). Prefixes are case-insensitive. A prefix the search does not know stays a word (`http:x`), as in 0.18.
- `NodeSearch.QUERY_PREFIXES` holds the built-ins as `{describe, match(def, value, context), empty?, values?}`; `registerQueryPrefix` adds more (built-ins are protected) and `listQueryPrefixes` lists them all. An empty value is ignored while typed, except `i:` and `o:`, which then mean "has inputs / outputs".
- `is:` reads `QUERY_FLAGS` (favorite, recent, deprecated, experimental). A unique start (`is:exp`) or an alias (`favourite`, `fav`) names a flag; an unknown flag matches nothing. Favourites and recents come from the palette's settings (`LiteGraph.Palette.Favorites` / `Recent`), read at most once per definition check.
- `registerFilter` takes `lift: "<flag>"`: an `is:<flag>` in the query switches that filter off. `core.deprecated` and `core.experimental` lift on `is:deprecated` and `is:experimental`. `passesFilters(def, query?)` takes the query for this.
- Phrases match by tokens joined with spaces: the whole value, whole words (first or later), words starting the phrase, else a substring of the text. They never match by typo. Title highlighting finds `"to upper"` in *toUpperCase* too.
- Excluded words drop a definition when they match a word start or better in any field except the description (`-sum` keeps *Add*, whose description says "sum"). Excluded phrases and filters drop it on any match.
- `matchesQueryFilters` / `matchesFilters` take the parsed query (and still a bare 0.18 filters object). The filters, exclusions and asked flags are resolved once per query object (`_queryPlan`), not per definition.
- The search box passes the whole query to these, and scores phrases as well as words. Its result loop is otherwise unchanged until step 8.
- Docs (`docs/guide.md` search table), `CHANGES.md`, declarations (`NodeSearchQueryFilters`, `NodeSearchQueryToken`, `NodeSearchPrefixContext`) and the codebase map are updated.

### Results

The golden table stays at **48/54** (no ranking change; the 6 left belong to step 5).

The benchmark is unchanged: p95 3.1 ms on Node and 2.6 ms on Bun at 1,138 types. A first version resolved the filters per definition; it is now done once per query.

### Verification

| Check | Result |
|---|---|
| `test/node-search.test.js` | 10 new tests: every query without the new syntax parses as by the 0.18 parser (a copy kept in the test, 24 queries), token positions, unclosed and empty quotes, phrase adjacency and highlighting, exclusions (words, word starts, phrases, prefixes, `-i:`, descriptions ignored), `#`/`t:`, `p:`, `is:` flags with favourites, recents and lifted filters, `registerQueryPrefix` and `listQueryPrefixes`, the bare 0.18 filters object |
| `node tools/bench-search.mjs --golden` | 48/54; 0 differ from their status |
| `node tools/bench-search.mjs`, both sets (1,138 types) | Node 22.23.5: p95 3.07–3.18 ms over three runs; Bun 1.4.5: p95 2.57 ms |
| `npm run check` (Node 22.23.5) | pass: Jest 1291 tests, integration 185/185, builds, types, execution parity 5/5 |
| Browser | not exercised by hand; the search box UI changes in step 8 |

## Step 5: type compatibility

### Changes

- `NodeSearch.slotMatch(wanted, slotType, direction)` (cached as `slotGrade` per pair while `LiteGraph.isValidConnection` is the same function) grades a slot:
  - 3 exact (also event to event);
  - 2 member of a multi-type (`number,string`, `string|number`);
  - 1.5 related: other names that `isValidConnection` still accepts. The default check never does, so this grade is for hosts with their own rule (aliases, conversions). The plan's "through a value-type alias or `base`" became this, because the canvas refuses those links by default and a grade must never offer a link the canvas would refuse;
  - 1 wildcard (`*`, `""`, `0`);
  - 0 none.
  `isValidConnection` is called on every non-zero grade with the canonical types (`*` for wildcards, `LiteGraph.EVENT` for `-1`, `_event_`, `event`, `action`). This removes the two spellings that hid wildcard and event nodes: `0` vs `*` and `-1` vs `_event_`.
- `contextMatch(def, {from, type})` returns the best slot with index, name, type and grade, cached per entry and context. Slot lists come, in the order `_slotTypes` already used, from the definition, else the slot-type registry (index -1: only the type is known), else a probe instance (now also keeping names and indices).
  - A first version probed before reading the registry, to know every index. In the browser smoke run, that constructed the MIDI nodes, which ask for device access. Their asynchronous "Failed to get MIDI access" error then failed whichever smoke test was running (a different one each run). Probing stays the last resort.
  - For a registry-only type, `bestNodeSlot(node, context)` picks the slot on the inserted instance.
  - The search box goes further and never probes (`contextMatch(def, context, {probe: false})`). The step 3 cache had resolved the plain type lists eagerly, which probed too; they are now lazy. Before step 5 the box never graded with the type selects off. Now it builds a context from the dropped link and would have constructed every unknown type. A type that neither its definition nor the registry describes (`unknown: true`) is listed unranked when the type filter is off, and its slot is found on the inserted node. With the filter on it is left out, as the old registry filter did; that filter has always needed `auto_load_slot_types` or registered slot types.
  - The registry splits multi-types (`number,string` is stored as `number` and `string`), so a registry-only multi-type grades as exact. Declared `static def` slots give exact indices and grades.
- `search(text, {context, fallback})`:
  - drops nodes with no compatible slot;
  - adds `weights.context` (8) points per grade step;
  - gives each result its `slot` and `group` (`match` above 1, `generic` for wildcards);
  - with `fallback: true`, returns the other matches as group `other` when nothing connects.
  `i:` / `o:` filters accept compatible slots the same way and rank by grade when there is no context.
- Two text-ranking fixes found by `ctx-number-to-string`:
  - a word matching the path part of a type (`string` in `string/toFixed`) is weighted as the category, not the type;
  - a new tier `sameValue` (12) is awarded once when every word hits one title, type or alias. The plan's ranking section had this bonus; step 3 had not implemented it.
- The search box (`showSearchBox`):
  - builds the connection context from the type selects, or from `type_filter_in/out` when the selects are off;
  - with `do_type_filter`, keeps compatible nodes only; otherwise it ranks them first;
  - marks wildcard matches `generic_type` in the main list. The separate "generic" pass is gone. The "nothing connects" pass stays, as in the plan's `other` group;
  - on insertion, connects the slot the search found (or, with index -1, the best slot of the new node) when `isValidConnection` accepts it, else falls back to `connectByType`.
- `tools/search-golden.mjs` runs connection contexts through `search({context})`. `tools/bench-search.mjs` has a row for typing while a link from a number output is dragged.
- Docs (`docs/guide.md`, "Dragging a link"), `CHANGES.md`, declarations (`NodeSearchSlot`, `NodeSearchContext`, result `slot` / `group`) and the codebase map are updated.

### Results

The golden table is at **54/54**: the six connection-context targets pass and none remain.

| Runtime | Set | p95 (ms) |
|---|---|---|
| Node 22.23.5 | both, 1,138 | 3.0 |
| Node 22.23.5 | both, while dragging from a number output | 3.5–3.6 |
| Bun 1.4.5 | both, 1,138 | 2.7 |
| Bun 1.4.5 | both, while dragging from a number output | 3.0 |

Without the per-entry context cache, dragging measured 4.6 ms.

### Verification

| Check | Result |
|---|---|
| `test/node-search.test.js` | 9 new tests: a registry-only type (slot type without index, `bestNodeSlot` on the instance); grades (exact, member, wildcard, none, events), `isValidConnection` as the final word (a host rule gives related, a refusing check gives 0), order exact > multi > wildcard with slot and group, the input direction, event to action, no offered slot the canvas would refuse (every registered type outside the `qs/` fixtures, 7 types, both directions), fallback, `i:`/`o:` grading |
| `test/search-box-context.test.js` (new, jsdom) | inserting *Pair* (`*` then `number` inputs, slots undeclared) from a number output links the `number` input; with the type filter on, a string-only node is left out and the wildcard node is marked generic and ranks after the exact one (both fail on the step 4 search box); typing and inserting from a link constructs only the inserted node |
| `node tools/bench-search.mjs --golden` | 54/54 |
| `npm run check` (Node 22.23.5) | pass: Jest 1303 tests, integration 185/185, builds, types, browser smoke 25/25, execution parity 5/5 |
| `node tools/browser/smoke.mjs`, four more runs | 25/25 each. The probing version failed 1–3 tests in four of five runs, from the MIDI error; the step 4 commit passed twice. |
| Browser by hand | not exercised; the search box UI changes in step 8 |

The `qs/` fixtures of `test/node-search.test.js` declare `def.inputs` that their constructors never add; a definition's slots describe the class and do not build it. The search box checks the real slot before connecting, so such a mismatch falls back to `connectByType`.

## Step 6: ranking and usage

### Changes

- `NodeSearchUsage` (`LiteGraph.nodeSearch.usage`):
  - favourites and recents are the palette's settings (`LiteGraph.Palette.Favorites`, `LiteGraph.Palette.Recent`), so the palette and the search share one list. The plan's own `LiteGraph.Search.Usage` store for them would have split them;
  - frecency counts go in the hidden setting `LiteGraph.Search.Usage` (`{version: 1, types: {type: {count, score, last}}}`, at most 500 types). Each insertion adds 1 to a score that halves every `halfLife` (14 days);
  - `record(type, {now})` keeps a ring of 30 recents (the palette still shows 12);
  - also `toggleFavorite`, `count`, `frecency`, `clear({favorites})` and `snapshot(now)`, which ranking reads once per search;
  - with `LiteGraph.Search.RememberUsage` off nothing is recorded, and recents and counts stop ranking; favourites still rank.
- Ranking: `score = text + slot grade × context + rankBonus`. `rankBonus(def, rankState(...))` adds:
  - `favorite` (15);
  - `recent` (8, scaled down along the ring);
  - `frequent` (12 × (1 − e^(−f/3)): 28% after one use, 63% after three);
  - `sameCategory` (4) and `samePack` (3) when a link comes from a node (`node` option, or `context.node`);
  - registered rankers;
  - minus `deprecated` (30) and `experimental` (4).
  An empty query therefore lists favourites and recents first.
- Presets `NodeSearch.PRESETS` (setting `LiteGraph.Search.Weights`, `configure({preset})`):
  - `balanced`: the defaults;
  - `strict`: fuzzy off and no habit or source terms, close to 0.18;
  - `habit`: favourite 35, recent 25, frequent 35.
  `weights` = defaults, then the preset, then `configure({weights})` overrides (a key set to null drops its override). The fuzzy order is configure, then the preset, then `LiteGraph.Search.Fuzzy`.
- Sort modes `NodeSearch.SORT_MODES`: `relevance`, `az`, `category`, `recent`, `frequent` (setting `LiteGraph.Search.Sort`, `configure({sort})`, `search(text, {sort})`). `sortResults(results, mode, state)` does the sorting for the search and the box.
- `registerRanker(id, rank, {weight})` returns a disposer. A ranker that throws or returns a non-number adds nothing.
- The search box adds `rankBonus`, sorts by the mode in force, passes the source node, and records each insertion (both the plain one and the splice). `NodePalette` favourites, recents and `recordUse` go through the usage store. Options gains a **Forget node search history** button (`usage.clear()`).
- The plan's "wildcard-only" penalty was not added: the slot grade already ranks a wildcard match 16 points below an exact one.
- Docs (`docs/guide.md`, "Ranking and habits"), `CHANGES.md`, declarations (`NodeSearchUsage`, `NodeSearchRankState`, `NodeSearchSortMode`, the new methods and options) and the codebase map are updated.

### Results

The golden table stays at **54/54**: its catalog has no usage, so only the penalties could move it, and none did.

The workstation was under load during this step, so absolute times are higher than step 5's (3.0 ms then). The benchmark alternated runs of the step 5 commit and this step on the same machine (p95 per keystroke, both sets, 1,138 types):

| Version | p95 (ms), three alternating runs | while dragging from a number output |
|---|---|---|
| step 5 (`fe598556`) | 5.0, 4.3, 6.3 | 5.3, 5.8, 5.5 |
| step 6 | 4.2, 5.2, 4.1 | 4.9, 6.0, 4.8 |

A first version was about 15% slower than step 5, because the new `weights` and `fuzzy` getters read three settings per definition on every keystroke. `search()` now resolves them once per call (`_scoring`, kept in `_frame`).

### Verification

| Check | Result |
|---|---|
| `test/node-search.test.js` | 12 new tests: recents ring and counts; frecency halving and `halfLife`; favourites, recents and frequency lifting equal text matches, shared with the palette; last month's habit below this week's; `RememberUsage` off; `clear()` with and without favourites; each sort mode from the option, `configure` and the setting; presets (`strict` drops typos and habits, `habit` lets a favourite beat a closer word match, overrides and `null`); `registerRanker` (points, failure, disposer); source category bonus and penalties; empty query lists favourites and recents first |
| `test/search-box-context.test.js` | inserting from the box records the type; a favourite leads the box when the text ties |
| `node tools/bench-search.mjs --golden` | 54/54 |
| `npm run check` (Node 22.23.5) | pass: Jest 1315 tests, integration 185/185, builds, types, browser smoke 25/25, execution parity 5/5 |
| Browser by hand | not exercised; the search box UI changes in step 8 |

## Step 7: providers

### Changes

- `registerSearchProvider({id, kind, title, items(ctx), create | insert, enabled})` returns a disposer; `listSearchProviders()` lists them.
  - `items({graph, query, context})` returns plain items: `{id, title, type?, description?, aliases?, tags?, keywords?, category?, inputs?, outputs?}`.
  - `providerDefinition` turns each item into a frozen search definition. That definition is the item's node type definition (slots, flags, pack, source) overlaid with the item's text and slots, plus `kind`, `provider` and `_searchKey` (`provider:item`), and it is cached per item object.
  - The search entry cache and the usage store are keyed by `_searchKey`, so a preset and its node type never share an entry or a frecency.
  - An item whose node type is not registered is left out. A provider that throws is skipped with a warning.
- `search(text, {providers, graph})`:
  - runs provider items through the same steps as node types (definition filters, query filters, text, slot grade, `rankBonus`, sort);
  - is off by default, so palette and API callers keep receiving node types only;
  - gives every result `kind` and `id`; provider results also carry `provider` and `item`.
- `resolveItem(key, ctx)` finds an item by key.
- `insertItem(keyOrEntry, {graph, pos, transact, record})`:
  - uses the provider's `insert`, else its `create` plus `graph.add`;
  - is one undo step unless `transact: false`;
  - records usage under the item key.
- Built-in `presets` provider (`NodeSearch.presetsProvider()`):
  - reads `LiteGraph.searchbox_extras` live (the Editor's `defaults.js` replaces the object);
  - an extra's description is the title, and its node type gives description, slots and flags;
  - `data.inputs` / `data.outputs` become the item's slots;
  - `NodeSearch.applyPresetData` applies `data`; the search box and the provider share it, instead of the box's inline copy.
- Built-in `subgraphs` provider:
  - lists the subgraph definitions of the graph's document, typed `graph/subgraph`, with the definition's interface as slots;
  - inserts them linked (`graph.insertDefinition(id, {linked: true})`), the same as "Insert subgraph → name";
  - leaves out component definitions, which are node types already;
  - leaves out definitions that contain the open graph directly or through nesting (`_enclosingDefinitions`), so a definition is never offered inside itself.
- The search box:
  - lists provider items in the one sorted list, instead of the extras loop. That loop listed matching extras first, by substring on the description;
  - keeps the 0.18 row for presets: the description is the name, the class is `searchbox_extra`, and `onSearchBoxSelection` receives the description;
  - shows other providers' items with their title as the label, the key as the name, and the class `search_provider_<kind>`;
  - on Enter, inserts a provider item through `insertItem` inside its own transaction, then connects the offered slot as for nodes;
  - records the item key.
- `registerSearchboxExtra` documentation corrected: it had a copied `@return` and a TODO about titles.
- Docs (`docs/guide.md`, "Presets, subgraphs and other kinds of results"), `CHANGES.md`, declarations (`NodeSearchProvider`, `NodeSearchItem`, `NodeSearchProviderEntry`, result `kind` / `id` / `provider` / `item`) and the codebase map are updated.

### Deviations and limits

- The plan's step 7 acceptance said "existing `registerSearchboxExtra` callers behave the same". Registration, selection, the `data` applied and the `onSearchBoxSelection` argument are unchanged. The **order** changed: extras are ranked with node types instead of listed first, and they match the full query language (typos, initials) instead of a substring of the description or title.
- Splicing a node into a link (`splice_link`) needs a node outside the graph. A provider with only `insert` (subgraphs) cannot provide one, so the box reports that the node could not be created; presets splice as before.
- Pack templates (the plan's "later") are not a provider yet.

### Results

All 54 golden ranking cases still pass. The provider tests cover preset data, linked subgraphs, provider failures and usage tracking.

### Verification

| Check | Result |
|---|---|
| `node tools/bench-search.mjs --golden` | 54/54 passed |
| `npm run check` stages (Node 22.23.5) | Lint, builds, strict types, package and classic script checks passed. Jest 1,327/1,327, integration 185/185, Firefox smoke 25/25, browser and Node execution parity 5/5. |

## Step 8: search box

### Changes

- `src/searchbox.js` (new, in `build.py` after `nodesearch.js`): `NodeSearchBox`.
  - `LGraphCanvas.showSearchBox(event, options)` is now a wrapper: it opens `LGraphCanvas.SearchBox ?? NodeSearchBox` and returns the dialog element, as before (`canvas.search_box`, `close(restoreFocus)`).
  - When a context menu calls it with the menu as `this`, it uses `LGraphCanvas.active_canvas`.
  - `SearchBox` defaults to `null`, not to the class: `lgraphcanvas.js` comes before `searchbox.js` in the concatenated bundle, so a static field naming the class would fail there.
- Layout:
  - an input with the connection chips;
  - a `role=listbox` result list (rows `role=option`, `aria-selected`, `aria-activedescendant` on the `role=combobox` input);
  - a details pane (description, usage, slots, pack, source, tags);
  - a footer with the count, a sort select (writes `LiteGraph.Search.Sort`) and key hints.
- Rows show:
  - the icon (a short string icon only);
  - the title with `<mark>` over the matched ranges;
  - the category path;
  - slot chips coloured by type, with the connecting slot marked and always shown, and listed first when only registry types are known;
  - badges (provider kind, `any`, deprecated, experimental, pack);
  - a favourite star.
- The 0.18 classes and `data-type` (the name `onSearchBoxSelection` receives) are kept.
- Results come from `nodeSearch.search` with `providers`, `probe: false`, `node` (source bonus) and `accept` (the canvas `filter`). The box's own ranking loop is gone. `search()` gained:
  - several contexts: splicing needs an input and an output, and `slots` gives one per context;
  - `contextMode: "rank"`: incompatible nodes stay, last, which is what the box did with type filtering off;
  - `generic: false` (`show_general_after_typefiltered`);
  - `probe` and `accept`;
  - `knownSlots(def)`.
  With a context the results keep score order. Forcing typed matches above generic ones broke `ctx-number-to-string` (*toString* takes `*`).
- Connection chips:
  - the dragged link's type is a chip (`takes number` / `gives string`); removing it searches everything;
  - with `do_type_filter` and the setting `LiteGraph.Search.TypeSelects`, the two legacy `<select>`s come back instead.
- Browse mode (empty query, no link): Favourites, Recent (8) and top-level Categories with counts. → or Enter enters a category (`c:path `, with its sub-categories listed first), and ← goes up.
- Keys:
  - ↑/↓, PageUp/PageDown, Ctrl+Home/End move;
  - Enter adds and closes. It searches first if the text changed, so Enter right after typing needs no wait;
  - Shift+Enter adds and keeps the box open, and the next node goes 40 px below the last;
  - Alt+1…9 adds that row;
  - Tab completes a prefix value or name, or enters the selected category, and moves the focus when there is nothing to complete;
  - Ctrl+D toggles the favourite;
  - Esc closes.
- `c:`, `s:`, `p:` and `t:` now list their values (`listQueryPrefixes`), for completion.
- Insertion keeps the one-step history mechanics (`beforeChange` + transaction + `onGraphChanged`), the splice path, preset `data`, and provider items. It connects the offered slot; with index -1 or no result (a host's `onSearchBox` names) it uses the best slot on the instance, then `connectByType`.
- The box stays inside the viewport. It is clamped again after each render, because the first clamp ran with no rows.
- Settings: `LiteGraph.Search.Limit` (100; `LGraphCanvas.search_limit` wins when not -1), `.Debounce` (60 ms, was 250), `.ShowDetails`, `.ShowSlots`, `.GroupBy` (headers by category or pack), `.TypeSelects`.
- CSS: a `NODE SEARCH BOX` block in `css/litegraph.css` using the `--lg-panel-*` variables with fallbacks, and a phone rule that hides details, slots and hints below 600 px.
- `tools/browser/smoke.mjs` matches rows by `data-type`, since a row's text is no longer the bare type.
- Docs (`docs/guide.md` key table and settings), `CHANGES.md` (Added, and the visible changes under Changed), declarations (`NodeSearchBox`, `NodeSearchBoxOptions`, `LGraphCanvas.SearchBox`, the new `search()` options, `knownSlots`) and the codebase map are updated.

### Found while checking in the browser

- `editor_build.html` loads the bundle and some `src/` modules. `LiteGraph.nodeSearch` can then be an instance of the other copy of `NodeSearch`, so `instanceof` failed and the box searched nothing (the smoke test timed out on "search results"). The box and `NodeSearch._instance` / `score` now check for the methods instead (duck typing). The first gate run of this step had passed the smoke test, which suggests that the module load order decides which copy wins.
- A first layout let three-input rows squeeze the title to nothing and wrapped the count. Fixed with flex limits and three slots per side.
- The plan's Home/End became Ctrl+Home/End, so that Home/End still move the caret in the input.

### Results

All 54 golden ranking cases still pass. The rewritten box uses the shared search with probing disabled. Click, Enter and link splicing reuse the provider item from the displayed row, including when the item depends on the query or connection context. The preset callback still receives the description, and the palette filters out provider keys before limiting its Recent list.

### Verification

| Check | Result |
|---|---|
| `npm run check` (Node 22.23.5) | Passed lint, builds, strict types, package and classic script checks. Jest 1,348/1,348, integration 185/185, browser and Node execution parity 5/5. |
| Firefox smoke in `editor_build.html` | 27/27 passed, including double-click insertion, Shift link release with one-step undo, Shift+Right category browsing, and layout at a 390 px viewport. |
| `node tools/bench-search.mjs --golden` | 54/54 passed. |

## Step 9: shared palette search

- The Nodes palette sends its eligible node types to `NodeSearch.search` and uses the same `groupResults` as the canvas search box. This keeps the search sort within each group and orders groups by their first match. Category grouping uses the top-level category and pack grouping uses the pack ID.
- A query is flat by default. Empty-query browsing still offers Recent and the pack/category tree. Presets and linked subgraph definitions remain available through the canvas search box. The palette continues to insert registered node types by double-click or drag and drop.
- Both views read `LiteGraph.Search.Sort` and `LiteGraph.Search.GroupBy`. The guide documents the settings and the palette API, including `searchGroups` for ranked sections and `groups` for the browse tree.

### Results

`node tools/bench-search.mjs --golden` passed all 54 cases. The benchmark ran on Node 22.23.5 with 380 keystroke samples per set. It measures the search service without rendering or grouping.

| Set | Types | p50 per keystroke | p95 per keystroke |
|---|---:|---:|---:|
| Built-in catalog | 138 | 0.28 ms | 0.84 ms |
| Synthetic | 1,000 | 1.82 ms | 4.24 ms |
| Combined | 1,138 | 2.18 ms | 5.06 ms |
| Combined, from a number output | 1,138 | 2.97 ms | 5.36 ms |

### Verification

- `npm run check` passed on the working tree.
- `npm run ci:local -- LG/dev_node_search` passed on implementation commit `0c648206`.

```text
Local-CI: pass 0c64820 node22.23.5 jest 1349/1349 int 185/185 browser 28/28 execution parity 5/5 snapshot ok
```

### Final review fixes

- The search box uses viewport positioning at every canvas zoom. Its dimensions and controls stay independent of the canvas transform. Firefox smoke covers 100%, 150% and 250% canvas zoom, including typing enough text to populate the results and opening near the right edge.
- The footer saves the chosen sort and clears a conflicting host override so the displayed and effective orders agree. The regression test checks actual row order and a subsequent shared setting change.

The working-tree gate and all 54 golden ranking cases passed. Clean-clone CI passed on fix commit `a213f32e`.

```text
Local-CI: pass a213f32 node22.23.5 jest 1350/1350 int 185/185 browser 29/29 execution parity 5/5 snapshot ok
```
