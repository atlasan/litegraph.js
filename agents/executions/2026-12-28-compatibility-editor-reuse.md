# Compatibility editor: reuse nodes, more lists, safer copies

> **Date** 2026-12-28 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `8ce391dc` · **Plan** [compatibility editor and foreign packs](../plans/2026-12-25-compatibility-editor-and-packs.md), "Keep as reusable node" of step C4, and more of C1 to C3

The second slice of the compatibility editor. Nodes of every format can now be kept and placed again, so building is no longer limited to Node-RED. Foreign nodes still do not run here (CE-2 is open).

## Changes

- **Keep nodes:** `Interop.keep` makes a palette entry with a `sample` from any nodes; `Interop.create` places it. The workbench stores entries through its `kept` option.
- **Node lists:** seven more Node-RED packs and small starters for JSON Canvas and React Flow in `apps/compat/palettes/`, with an index. The workbench has the option `packs` and offers the list a graph needs.
- **Look:** a colour strip, a mark for missing settings, a caption on configuration nodes, a minimum width of 110. Setting `LiteGraph.Interop.HostLook` (on).
- **Copy and export:** setting `LiteGraph.Interop.CopyAsHost` (off; on in the page), `copyInteropText`, `verify` on `Interop.write`, warnings `secrets-included` and `not-verified`.
- **Node-RED files:** a node without a tab joins the tab it is wired to.
- **Page:** draft, kept nodes and chosen lists survive a reload; **New** is one undo step.

## Found on the way

- Node-RED calls a required setting wrong only when it is an empty text; an absent one is fine, and `${NAME}` comes from the environment. A reference must be set unless the pack marks it `required: false` or checks it in code. Our check now follows this.
- A `type` such as `link in[]` is a list of nodes, not one node.
- Email's setting `token` has a harmless default. A value equal to the list's default no longer counts as a credential.
- Home Assistant makes up a webhook address each time its editor starts. A generated list would have given everyone the same one, so the generator reads a pack twice and leaves such defaults empty.
- Dashboard's `ui_base` node does not start when created without its theme. It is known to the list but not offered (`hidden`).
- The page did not restore its draft at first: `configureValidated` takes an object, not text. The browser check now reloads the page.

## Verification

| Check | Result |
|---|---|
| Real Node-RED 4.1.18 with the seven packs (`experiments/foreign-packs/author-flows.mjs`, `check-authored.cjs`) | 48 of 48 core nodes made. Of 64 pack types all are known and 33 start; each of the other 31 lacks a setting we warned about or needs a login. Flows come back unchanged. The wired flow, and the same flow built from kept nodes, give 4 of 4 expected answers |
| `test/interop-workbench.test.js` | every writable format: write and read again, keep and place, no credential in a kept node; every entry of every node list |
| Browser smoke, Firefox 162 | 54 of 54; the compatibility step now also reloads the page, keeps two wired nodes, places them, and turns on a list |
| Page by hand in Chromium, 1280 and 700 wide | pass, no console errors. The system clipboard was not tried by hand |
| The steps of `npm run check`, run in parallel | lint, 20 builds, types, 2398 Jest tests in 131 suites, 323 integration tests, package check, classic script, execution parity 5 of 5. A whole `ci:local` run needs a commit and was not done |

## Left open

- Nothing was pasted into the Node-RED editor itself, n8n, Langflow or another host. `verify` uses our own reader; only the Node-RED runtime was a second opinion.
- 31 of the 64 pack types refuse to start until a server or an entity is chosen. That was expected and is reported, but those nodes were not tried with real services.
- Dashboard 1 is listed; the newer FlowFuse dashboard is not.
- A password typed into a setting is part of the draft in the browser.
- Unreal write-back needs a person with UE5. C5 and C6 need CE-2.
