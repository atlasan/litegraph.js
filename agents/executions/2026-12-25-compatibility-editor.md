# Compatibility editor: build Node-RED flows here

> **Date** 2026-12-25 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `864f7f50` · **Plan** [compatibility editor and foreign packs](../plans/2026-12-25-compatibility-editor-and-packs.md), steps C1 to C3

A page and an embeddable component to build flows of another editor from its own node list. Node-RED is the first: a flow made here loads and runs in a real Node-RED. Nothing of Node-RED runs in LiteGraph; steps C5 and C6 wait for decision CE-2.

## Changes

- **C1, node lists:** `tools/palette.mjs` (`lg palette node-red`) reads installed packs or a running Node-RED. `apps/compat/palettes/node-red-core.json` holds the 42 nodes and 6 configuration nodes of Node-RED 4.1.18.
- **C2, editor:** `InteropWorkbench` (`src/extensions/interop_workbench.js`, in the interop bundle) and the page `apps/compat/`.
- **C3, create and export:** `Interop.addPalette`, `paletteTypes`, `paletteType`, `onChange`, `create`, and `Interop.write(…, {complete: true})`. A format takes part with the hooks `create` and `changed`.
- **Local CI:** the optional step `--nodered`.

The plan said 43 visible core nodes. One of them is `unknown`, which Node-RED uses to show a missing type; the list leaves it out.

## Found on the way

- Node-RED marks some names with `_DEFAULT_`, which its editor replaces. The list stores an empty name instead.
- Some titles are translation keys. The list then uses the type name.
- `setProperty` inside `graph.transact` does not by itself record an undo step. The workbench reports the change, as the property panels do.
- `node:vm` does not contain a pack's code: the test leaves it on purpose. The separate process with Node's permission model does refuse files, processes and the environment. Network access is not blocked.

## Verification

| Check | Result |
|---|---|
| Real Node-RED 4.1.18 (`experiments/foreign-packs/author-flows.mjs`, `check-authored.cjs`) | 48 of 48 types made; the flows come back unchanged; the wired flow gives 2 of 2 expected answers |
| `test/interop-workbench.test.js`, `tools/tests/palette.test.mjs` | 15 Jest and 5 integration tests |
| Browser smoke, Firefox | create by click and by drop, wire, rename, export |
| Page by hand in Chromium, wide and phone width | pass, no console errors |
| The steps of `npm run check`, run in parallel | lint, 20 builds, types, 2347 Jest tests in 131 suites, 322 integration tests, package check, classic script, browser smoke 54 of 54 on Firefox 162, execution parity 5 of 5 |
| The code of the `--nodered` CI step, on a copy of the files | pass; skipped when the packages are absent. A whole `ci:local` run needs a commit and was not done |

## Left open

- The Node-RED editor itself was not opened with an exported file; its runtime was.
- Settings show their stored form. Node-RED's own dialogs, such as the rule list of Switch, are JSON here.
- A Node-RED that needs a login cannot be asked for its list.
- C4 (Unreal write-back) needs a person with UE5. C5 and C6 need CE-2.
