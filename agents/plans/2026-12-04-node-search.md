# Node search: index, smart ranking, connection context and a structured search box

> **Date** 2026-12-04 · **Kind** plan · **Status** accepted · **Base** `LG/dev` @ `8702d990`

Make adding a node fast and predictable. One renderer-independent search service indexes every addable thing (node types, presets, subgraph definitions), matches it forgivingly (prefixes, initials, typos, aliases, tags), ranks it by text, connection context and the user's own habits, and returns structured results. The search box and the Nodes palette both draw from that service. Every weight, default and behaviour can be tuned through settings or the API. This is worth doing now because search is the most-used authoring path, and today its logic is split between `NodeSearch` and roughly 400 lines inside `LGraphCanvas.showSearchBox`.

## Context

**What exists** ([codebase map](../memories/codebase/README.md), Wave 2a):

- [`src/nodesearch.js`](../../src/nodesearch.js) `NodeSearch` (`LiteGraph.nodeSearch`):
  - query parsing for words plus `i:` `o:` `c:` `s:`;
  - a fixed tier score: exact 100, title prefix 60, word 50, word prefix 40, alias 35, substring 20, description 8;
  - definition filters (`registerFilter`), with deprecated and experimental filters behind settings;
  - `search()`, used by the Nodes palette ([`src/palette.js`](../../src/palette.js)).
- [`LGraphCanvas.showSearchBox`](../../src/lgraphcanvas.js), which:
  - builds the DOM by hand and has its own result loop (`inner_test_filter`);
  - reuses only `parseQuery`, `matchesFilters` and `score`;
  - filters slot types through two `<select>`s fed by `registered_slot_in/out_types`, which are filled only as nodes are created or with `auto_load_slot_types`;
  - adds "generic" (`*`) and "not in filter" fallbacks;
  - matches `searchbox_extras` with a separate substring test;
  - picks the slot to connect after insertion by guessing again.
- Node definitions (`describeNodeType`, [decision 0006](../memories/decisions/0006-node-metadata.md)) carry `title`, `description`, `usage`, `category`, `search_aliases`, `capabilities`, `pack`, `source`, `icon`, flags, and optional `inputs` / `outputs`. They have no `tags` or `keywords`.
- `LiteGraph.isValidConnection` handles wildcards, `,` and `|` multi-types, and EVENT→ACTION. The value-type registry ([`src/valuetypes.js`](../../src/valuetypes.js)) has `aliases` and `base` that search does not use.

**Gaps:**

1. There are two ranking paths, and the search box and the palette disagree.
2. No typo tolerance, initials (`mtn` → *Math To Number*) or camelCase/segment splitting beyond `/:_-`.
3. Type filtering ignores `isValidConnection`. It needs registry lists that may be empty, cannot rank exact type matches above wildcard matches, and does not say which slot will be connected.
4. There are no tags, pack filter, negation, quoted phrases or sort modes.
5. Nothing is remembered: no recent nodes, favourites or frequency.
6. Rows show only a title, with no category path, slot signature, badges, description preview or match highlight.
7. The weights, debounce (250 ms), limit (`LGraphCanvas.search_limit`) and grouping cannot be tuned.
8. Each keystroke calls `getNodeDefinition` for every type, and the `_slotTypes` probe may construct nodes.
9. Accessibility is partial: there is no listbox/option ARIA, and only arrows and Enter work.

**Related:** ideas USE-07 (recent-nodes palette, promoted by this plan), CFY-53 (i18n of names and search, out of scope but kept in mind), USE-06 / FLW-23 (node reference). The ComfyUI study ([§3](../memories/research/ecosystem-study/2026-11-01-comfyui-core-frontend.md#3-search-is-a-metadata-and-interaction-system)) is a design reference only: strict before wildcard type matches, favourites, provenance badges, listbox semantics. No code is ported.

## Design

### 1. Search index (`src/nodesearch.js`, core, no DOM)

`NodeSearchIndex` holds one entry per searchable item. It is built lazily and rebuilt when its `version` changes, which happens on register, unregister, `refreshNodeDefinition`, pack changes and provider changes. Each entry holds:

| Field | Content |
|---|---|
| `id`, `kind` | `node`, `preset` (searchbox extra), `subgraph`, or a provider's kind |
| `fields` | normalized text per field: `title`, `type` (segments), `aliases`, `tags`, `category` (path segments), `pack`, `description` |
| `tokens` | words split on spaces, `/ : _ -`, camelCase and digit boundaries; accent-folded and lower-cased |
| `initials` | first letters of the title words and of the type segments |
| `inputs` / `outputs` | normalized slot types (split on `,` and `|`), resolved once from the declared slots, the registry, or one cached probe at index time instead of per keystroke |
| `flags` | deprecated, experimental, hidden, favourite (live from the usage store) |

New definition metadata (additive, through `static def` and the classic statics):
- `tags: string[]`;
- `keywords: string[]`, extra searchable words that are not shown;
- pack-level `tags`, inherited by the pack's types;
- derived tags: `pure`, `event`, `exec`, and the execution `models`.

### 2. Matching (forgiving, tiered)

Each query word is scored against every field. The best tier wins and is multiplied by the field weight:

| Tier | Example (query → title) | Default |
|---|---|---|
| exact | `add` → *Add* | 100 |
| prefix | `mul` → *Multiply* | 70 |
| word / segment prefix | `vec` → *Make Vec3* | 55 |
| initials | `mtn` → *Math To Number* | 50 |
| substring | `tiply` → *Multiply* | 25 |
| subsequence (fuzzy) | `mltpy` → *Multiply* | 15 × density |
| typo (Damerau-Levenshtein ≤ 1 at length ≥ 4, ≤ 2 at length ≥ 8) | `multipy` → *Multiply* | 20 |

Field weights: title 1.0, type 0.9, aliases 0.85, tags 0.8, keywords 0.7, category 0.5, pack 0.4, description 0.25.

Every query word must match somewhere (AND). Bonuses apply when all words hit the same field, and when the words appear in order. The matcher returns **match ranges** for highlighting. We write it ourselves (small, no dependency); see the open questions.

### 3. Query language (backwards compatible)

| Syntax | Meaning |
|---|---|
| `word` | text match (above) |
| `"two words"` | phrase |
| `-word`, `-c:math` | negation |
| `i:number` `o:string` | has a compatible input / output (§4); `i:` alone = has inputs |
| `c:math` / `c:math/trig` | category or a sub-category (existing) |
| `s:core` | source (existing) |
| `p:pack` | pack id or name |
| `#tag` / `t:tag` | tag |
| `is:favorite` `is:recent` `is:deprecated` `is:experimental` | flags (the last two also lift the hiding filters) |

`registerQueryPrefix(prefix, {describe, match})` lets extensions add prefixes. The parser keeps the token positions so the UI can show tokens as chips and complete them with Tab.

### 4. Type compatibility and slot choice

`NodeSearch.slotMatch(wantedType, slotType, direction)` returns a grade:

- **exact** (3): the same type;
- **member** (2): one member of a multi-type;
- **related** (1.5): through a value-type alias or `base`;
- **wildcard** (1): `*` or an empty type;
- **none** (0).

`LiteGraph.isValidConnection` has the final word, so the grades never allow a link the canvas would refuse. A node result in a connection context carries `slot: {index, name, grade}`, the best compatible slot. Insertion connects exactly that slot, which replaces the canvas's slot guessing. The "generic" and "not in filter" fallbacks become **result groups**, ranked below the exact matches, instead of separate passes.

### 5. Ranking

```
score = text × w.text
      + context (slot grade, same category/pack as the source node) × w.context
      + usage (frecency: count × exp(-age / halfLife), favourite bonus) × w.usage
      − penalties (deprecated, experimental, wildcard-only)
```

- Ties break by title, then type.
- Sort modes: `relevance` (default), `az`, `category`, `recent`, `frequent`.
- `registerRanker(id, fn)` adds a term, for example a host's "popular in this project".
- Presets (`weights`): `balanced` (default), `strict` (no fuzzy or typo), `habit` (usage weighs more).

### 6. Usage store

The usage store records recents (a ring of 30), counts with timestamps, and favourites:

- it is persisted through the settings store (`LiteGraph.Search.Usage`, hidden JSON);
- `LiteGraph.nodeSearch.usage.record(type)` is called on every insertion, `toggleFavorite(type)` from the result row (☆) or `Ctrl+D`;
- `clear()` is available from the options panel.

### 7. Providers

`registerSearchProvider({id, kind, items(), insert(item, ctx)})` puts more kinds of items in the same index and ranking:

- `searchbox_extras` (presets) become the built-in `presets` provider. They keep `registerSearchboxExtra` and gain title, tags and real ranking.
- Subgraph definitions and blueprints get a `subgraphs` provider.
- Pack templates can be added later.

### 8. Results structure

`search(query, ctx)` returns `{items, groups, total, query, timing}`:
- each item: `{id, kind, type, def, score, ranges, slot, group}`;
- `groups`: *Recent / Favourites* (empty query), *Best matches*, *Compatible (generic)*, *By category* (when grouping is on), *Other types* (no compatible slot).

When the query is empty, the result is a browsable tree: favourites, recents, then categories, with drill-down.

### 9. Search box UI (`src/searchbox.js`, new DOM module)

`showSearchBox` becomes a thin wrapper that keeps its signature, options (`type_filter_in/out`, `node_from/to`, `slot_from`, `show_*`), `onSearchBox`, `onSearchBoxSelection` and `LGraphCanvas.search_limit`.

**Layout:**
- an input with the filter chips;
- the result list (`role=listbox`, rows `role=option`, `aria-selected`);
- an optional detail pane with description, usage, slot list and pack/source;
- a footer with the count, sort mode and hints.

**Rows:**
- icon, then the title with the match highlighted;
- the category breadcrumb;
- the slot signature as type-coloured chips, with the slot that will connect marked;
- badges: pack, deprecated, experimental, preset, subgraph;
- a favourite star.

**Keys:**
- ↑ / ↓, PageUp / PageDown, Home / End;
- Enter adds the node; Shift+Enter adds it and keeps the box open;
- Tab completes a prefix or category;
- Ctrl+D toggles the favourite;
- Alt+1…9 picks a row directly;
- → / ← enter and leave a category in browse mode;
- Esc closes the box.

**Behaviour:**
- the debounce is a setting and defaults to about 60 ms; the index makes that cheap;
- the box stays inside the viewport;
- each insertion is one `graph.transact` step (node, connection, position).

The `<select>` type filters become chips (`i:` / `o:`), prefilled from the connection context. Settings can bring back the selects.

### 10. Tunables

New settings (Settings tab), each with an API equivalent on `LiteGraph.nodeSearch.configure({...})`:

| Setting | Default |
|---|---|
| `LiteGraph.Search.Fuzzy` | `typo` (`off` / `subsequence` / `typo`) |
| `LiteGraph.Search.Weights` | `balanced` |
| `LiteGraph.Search.Sort` | `relevance` |
| `LiteGraph.Search.GroupBy` | `none` (`none` / `category` / `pack`) |
| `LiteGraph.Search.Limit` | 100 |
| `LiteGraph.Search.Debounce` | 60 ms |
| `LiteGraph.Search.ShowDetails` | true |
| `LiteGraph.Search.ShowSlots` | true |
| `LiteGraph.Search.RememberUsage` | true |
| `LiteGraph.Search.ShowDeprecated` / `ShowExperimental` | existing |

`search_filter_enabled` and `search_show_all_on_open` stay in place and map onto the new settings.

## Scope

**In:**
- the index, the matcher, the query language, type compatibility, ranking, the usage store, providers (presets, subgraphs);
- the search box rewrite and the palette on the same service;
- settings, tests, a benchmark, `docs/guide.md`, `CHANGES.md`, the `.d.cts` declarations and the codebase map.

**Out:**
- i18n (CFY-53; the index keeps the fields separate so translated titles can be added later);
- a docked node-library side panel (it can be built on §8 later);
- remote or semantic (embedding) search;
- searching commands or graph contents.

## Steps

Track branch `LG/dev_node_search`, cut from `LG/dev`. Each step ends green on `npm run check`.

| # | Step | Acceptance check |
|---|---|---|
| 1 | **Baseline.** Golden ranking fixture: about 40 queries over the built-in catalog, each with its expected top 3, including connection contexts. A benchmark script (`tools/bench-search.mjs`) with 1,000 synthetic types. Record the current results. | Fixture test runs, and its current failures are listed in the execution record; the benchmark prints p50/p95 per keystroke. |
| 2 | **Metadata.** `tags`, `keywords`, pack tags and derived tags in `describeNodeType`; tag the built-in families. | `node-definitions.test.js` covers the new fields; `check:types` passes. |
| 3 | **Index and matcher.** `NodeSearchIndex`, tokenizer, initials, fuzzy and typo tiers, field weights, match ranges, versioned invalidation; `score()` kept as a wrapper. | Unit tests for each tier and each invalidation trigger; benchmark p95 < 5 ms at 1,000 types; no probe construction while typing. |
| 4 | **Query language.** Phrases, negation, `p:`, `#`/`t:`, `is:`, `registerQueryPrefix`, token positions. | Parser tests, including that every old query parses the same way. |
| 5 | **Type compatibility.** `slotMatch` grades, `isValidConnection` as the guard, `slot` on each result, groups instead of fallback passes. | Tests: number output → exact before multi-type before `*`; EVENT→ACTION; no result offers a slot the canvas would refuse. |
| 6 | **Ranking and usage.** Context, frecency and favourite terms; presets; sort modes; `registerRanker`; usage store in settings. | Golden fixture reaches its targets; tests for decay, favourites, `clear()` and each sort mode. |
| 7 | **Providers.** Presets provider (extras with real ranking), subgraph definitions provider, `registerSearchProvider` with a disposer. | Existing `registerSearchboxExtra` callers behave the same; a subgraph definition shows up and inserts. |
| 8 | **Search box.** `src/searchbox.js` with structured rows, detail pane, chips, keys, ARIA, one-step insert connecting `result.slot`; `showSearchBox` as a wrapper; `build.py` and declarations updated. | jsdom tests: keyboard-only insert, Shift+Enter multi-add, one undo step, `onSearchBox` / `onSearchBoxSelection` still honoured; browser smoke in `editor_build.html` (link-release search, double-click search, Shift+→). |
| 9 | **Palette, docs, record.** Palette on `search()` groups and sort; `docs/guide.md` search section; `CHANGES.md`; codebase map; execution record with the benchmark and fixture results. | `npm run check`, `npm run ci:local -- <ref>` before the merge into `LG/dev`. |

Steps 2–4 are core-only and can be reviewed before any UI work. Step 8 depends on steps 3–6.

## Compatibility

Following [compatibility](../../docs/compatibility.md):

- These stay supported: `NodeSearch.parseQuery`, `matchesFilters`, `score`, `search()`, `registerFilter`; the `showSearchBox` options and callbacks; `searchbox_extras`; `LGraphCanvas.search_limit`; the CSS class `litesearchbox`.
- New result fields are additive.
- Changing the default ranking is a visible behaviour change, so `CHANGES.md` notes it. The `strict` preset stays close to today's ranking.

## Risks and open questions

- **Fuzzy noise:** typo and subsequence matches can flood short queries. They are therefore off below 3–4 characters, ranked under every prefix tier, and capped per query. The golden fixture guards this.
- **Probe cost at index time:** probing all undeclared types once may be slow, or have side effects, for heavy nodes. The probe can be skipped per type (`def.inputs: []`), and the index records which types were probed.
- **Usage storage:** settings store (portable with exported settings) or per-browser `localStorage`? *Recommendation:* the settings store, with `RememberUsage` to turn it off.
- **Own matcher or a library (for example Fuse.js, Apache-2.0)?** *Recommendation:* our own. It is about 200 lines, with no dependency, and it needs to handle tiers, initials and match ranges the way we want.
- **The legacy `<select>` type filters:** remove them from the default UI, or keep them visible? *Recommendation:* replace them with chips by default and keep them behind a setting.
- **Default grouping:** a flat list sorted by relevance, or grouped by category? *Recommendation:* flat by relevance, with categories in browse mode (empty query).

## History

- 2026-12-04: proposed.
- 2026-12-04: accepted by the user with the recommendations for the open questions (settings store for usage, own matcher, chips replace the type selects with the selects behind a setting, flat relevance list with category browsing). Step 1 done ([record](../executions/2026-12-04-node-search.md)).
