# Basic nodes first in search

> **Date** 2026-12-26 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `8ce391dc`

Editor feedback: a search should favour basic primitives and common nodes. *num* in Category order listed Length first, before Const Number.

## Cause

Ranking used only text, slots and habits. Length matched *num* through its alias "number of characters" (51 points) and Const Number through its title (50). For *number*, every math node scored 80 through the tag of its pack, above Const Number (65).

## Changes

- Definition field `common`, 0 to 1: `1` for a primitive, `0.25` for an everyday node. `LiteGraph.declareNodeSearch(types, { common })` sets it; subclasses and presets do not inherit it.
- `NodeSearch` adds `common` × `weights.common` (20) × the share of the words that match the node's title, type name, aliases or keywords. Tags of a pack do not count. The points stop below an exact title. Equal scores list the more common node first.
- By title and by category, primitives lead the names that contain the words. Recently and most inserted keep following the user's habits.
- Setting `LiteGraph.Search.CommonFirst` (on). The `strict` preset sets the weight to 0.
- Primitives: Const Number, Boolean, String, Object and Array, Variable, Watch, Number, Toggle. The everyday nodes are declared at the end of each file in `src/nodes/`.

20 points is less than a favourite plus habits (up to 35), so a node someone uses often can still come first.

## Verification

| Check | Result |
|---|---|
| `node tools/bench-search.mjs --golden` | 65 of 65 cases pass |
| Lint, build and the affected Jest suites, on `LG/dev` with the Alt + drag fix | pass, 273 tests in 11 suites |
| Local CI | in the [closure record](2026-12-30-open-work-closure.md) |
| `node tools/bench-search.mjs`, before and after | Median per keystroke 17.1–17.7 ms before, 18.5 ms after at 1,220 types, on a busy machine: within its noise |
