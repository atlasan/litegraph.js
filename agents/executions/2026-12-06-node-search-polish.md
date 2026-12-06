# Node search polish

> **Date** 2026-12-06 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `24a8972f` · **Plan** [node search](../plans/2026-12-04-node-search.md)

A finishing pass on the node search track after its merge ([PR #12](https://github.com/atlasan/litegraph.js/pull/12)). Using the search box in `editor_build.html` showed that connection search found almost nothing with the editor's type filter: a dragged number output offered 5 test nodes and none of the math nodes. The built-in nodes declare their slots only in their constructors, and the editor turns on `auto_load_slot_types` after the bundle has registered them, so they never reach the slot-type registry. Since step 8 the box also never constructed a node to learn its slots. An independent code review of `src/searchbox.js`, `src/nodesearch.js` and the palette found 18 further issues. This pass fixes those that hold, tightens a noisy matching tier and polishes the box layout.

## Changes

**Learning undeclared slots** (`src/nodesearch.js`, `src/searchbox.js`, `src/palette.js`, `src/litegraph.js`):

- `probe` accepts `"safe"` in `search`, `contextMatch`, `matchesQueryFilters` and `knownSlots`. `NodeSearch.mayProbe(def, probe)` allows a safe probe when every capability the definition declares is in `PROBE_SAFE_CAPABILITIES` (`browser`, `dom`, `webgl`). Audio, MIDI, network and custom capabilities are never constructed in safe mode: audio nodes create an `AudioContext` in their constructor.
- The setting `LiteGraph.Search.ProbeSlots` (`safe` default, `all`, `off`), read through `NodeSearch.probeSetting()`, applies to the search box (results, row chips, details) and the palette. Probes stay cached per class.
- In the editor, a dragged number output now offers 85 typed matches. The first such search took 61 ms, because it probes about 200 types once; later searches take 6 ms.

**Matching** (`src/nodesearch.js`):

- The subsequence tier uses the tightest window (`_tightestSubsequence`). Terms of up to 4 letters need a density of 0.6 instead of 0.4. As a result, `add` no longer matches *Delay*, *Destination* or *DynamicsCompressor* through a·u·d·io d·elay.
- Title ranges map back to the title as written (`_offsetMap`, `_toOriginalRanges`) when NFKD changes the length: Hangul, kana with voicing marks, ligatures. A range ending inside a decomposed letter takes the whole letter.
- `is:favorite` and `is:recent` use `_searchKey` for provider items.
- The same-pack bonus compares pack ids. `packOf` returns a new object per call, so the old identity check never matched.
- A provider whose `items()` is not iterable is skipped.
- `packTitle(pack)` resolves manifest titles for group labels, badges and details.
- `listSearchProviders()` reports `detachable`.
- `usage.subscribe(listener)` notifies after `record`, `toggleFavorite` and `clear`.

**Search box** (`src/searchbox.js`, `css/litegraph.css`):

- Keys:
  - Keys are ignored while an IME composes (input and dialog).
  - ← leaves a category only when the text is exactly what entering it wrote (`_enteredCategory`).
  - A debounced refresh that finds the text unchanged keeps the list and selection (Ctrl+C, CapsLock).
  - Enter and Alt+digit flush a pending search (`_flush`).
  - Alt+digit reads `e.code`, so it works with Option on macOS.
  - Ctrl+D falls back to the first row.
- Pointer:
  - A mousedown outside controls keeps the focus in the input.
  - The details pane follows the hovered row and returns to the selection on leave.
  - In browse mode, starring a row redraws the list and keeps that row selected.
- Insertion:
  - With Shift+Enter, only the first node connects to `node_to`.
  - Splicing lists only detachable providers.
  - Without an event, the insert position uses CSS pixels (`getBoundingClientRect`).
- Layout:
  - The box keeps an anchor and clamps from it on every render.
  - The default row is outlined (`lg-sb-default`).
  - Multi-type slot chips read `number+2`, and chips are ellipsised at 3.2 to 7 em.
  - The box is 640 px wide.
  - The sort select keeps its width, and the hints use `<kbd>` with the full list in the title.

**Editor palette** (`src/litegraph-editor.js`): the panel re-renders through `usage.subscribe`, coalesced with `_renderSoon`, so stars and recents set in the canvas box show at once.

**Docs:** `docs/guide.md` (row content, keys, `ProbeSlots`, Shift+Enter with inputs, `probe: "safe"`, `subscribe`), `CHANGES.md` (Added, Changed, Fixed), declarations, the codebase map and the roadmap.

## Review findings not taken

- **Palette render per keystroke without debounce (review #17).** Rendering about 260 rows is cheap, and the browser smoke test reads rows synchronously after `input`.
- **Browse category counts leave out provider items and hidden types (review #16).** Left open: counting them needs a search per category.

## Verification

| Check | Result |
|---|---|
| New tests | 16 in `test/node-search.test.js`, `test/search-box.test.js` and `test/search-box-context.test.js`: probe modes (safe builds once and caches, never for an `audio` capability, `off` builds only the inserted node, `mayProbe`), subsequence density and window, title range mapping, `is:` keys, the same-pack bonus, a non-iterable provider, IME, ← in a typed `c:`, selection kept on Ctrl+C, Ctrl+D on the first row, Alt+digit by code, mousedown focus, hover details, browse star, Shift+Enter with `node_to`, splice providers. All 16 fail on `24a8972f` and pass here. |
| `node tools/bench-search.mjs --golden` | 54/54 |
| `node tools/bench-search.mjs` (Node 22.23.4), twice against `24a8972f` in a worktree | No measurable change. Synthetic 1,000 types: p50 3.3–3.7 ms against 3.3 ms at `24a8972f`, p95 5.1–8.4 ms against 6.2–7.5 ms. This machine is slower than for the step 9 figures. |
| `npm run check` (Node 22.23.4) | pass: Jest 71 suites / 1,372 tests, integration 185/185, browser smoke 38/38 (Firefox 161), execution parity 5/5, lint, builds, types |
| `npm run ci:local -- 89d61036` (clean clone of the implementation commit) | pass, see below |
| Browser: `editor_build.html` at 1280×800 | Browse, typed query, drag from *Const Number* → Search (85 typed results, offered slot bold, hover details), `clamp` + Enter (linked `basic/const[0] → math/clamp[0]`), ← in `c:mat` keeps the text, footer click keeps focus and Esc closes, ↓↓ + Ctrl+C keeps row 1, Ctrl+D stars it and the open palette follows. |

```text
Local-CI: pass 89d6103 node22.23.4 jest 1372/1372 int 185/185 browser 38/38 execution parity 5/5 snapshot ok
```

Note: `editor_build.html` loads `build/litegraph.js` from `.lg/local-build/` first. A local build older than the source (here, from before the search merge) mixes an old `NodeSearch` with the new `src/searchbox.js`, and the box throws in browse mode. Run `npm run build` before checking the editor by hand.

## Left open

- Built-in nodes declare no slots in `static def`; declaring them would make connection search independent of probing.
- Browse counts versus `c:` results (review #16).
