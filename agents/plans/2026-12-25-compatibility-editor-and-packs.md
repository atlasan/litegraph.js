# Compatibility editor and foreign node packs

> **Date** 2026-12-25 · **Kind** plan · **Status** in progress: C1 to C3, C8 and the reuse half of C4 done, decisions CE-1 to CE-5 made, C5, C6 and C9 done, C7 to do · **Base** `LG/dev` @ `864f7f50`

An editor page for working with other hosts' graphs, and packs that go further step by step: show a host's nodes, create them here, run them, convert them. It continues milestones I4 and I5 of the [interop plan](2026-12-23-multi-format-interop.md) and adds one level that plan left out: running foreign nodes.

Evidence: [research](../memories/research/2026-12-25-foreign-packs-and-more-formats.md), [probes](../../experiments/foreign-packs/README.md), [host catalog](../ideas/landscape/node-editor-ecosystems.md). Ideas: X-05, X-26 to X-29.

## How far is it?

| Goal | State | Distance |
|---|---|---|
| Paste a Node-RED flow, edit it, send it back | Works | — |
| Build a Node-RED flow here from its own palette | Palette can be generated | **M** |
| Run Node-RED packs inside LiteGraph | Works in a probe: 24 of 24 flows equal | **L** to make it safe and complete |
| Paste an Unreal Blueprint, also from blueprintue.com by hand | Works for the clipboard text | — |
| Copy an edited Blueprint back into Unreal | Text edits work in a probe | **M**, plus a person with UE5 |
| Run a Blueprint here | Only generic nodes can be converted | **L**, and never complete |

## Levels

Levels 1 to 4 stay as decided. **Level 5, run,** is new: the host's own, unmodified node code does the work. It is off unless a host is attached. A document keeps its `interop/<format>` nodes at every level, so going up a level never changes what is saved.

## Design

### 1. Palette files

One JSON format for a host's list of nodes: `{format, version, source, license, types: [{type, title, category, color, inputs, outputs, fields}]}`.

- Made by a command, `lg palette <format> <folder or address>`. This is the only place where a pack's own declaration code runs.
- The editor loads only data. Choosing a palette entry creates an ordinary `interop/<format>` node with the right ports and default fields.
- Unknown field kinds appear as JSON, so nothing is hidden or lost.
- Unreal fills the same format by learning: "Keep as reusable node" on a pasted node.

### 2. Compatibility editor

| Option | For | Against |
|---|---|---|
| A. A mode inside `editor_build.html` | One editor | Adds host tools to every user's screen |
| **B. An extension plus a thin page, `apps/compat/`** | Anyone can embed the extension; the page stays small; the normal editor does not change | One more page to check |
| C. A separate product | Full freedom | A second editor to maintain |

**Recommendation: B.** The screen:

- **Top:** the host (Node-RED, Unreal, …), its level, and Paste, Open, Copy as, Export.
- **Left:** the host's palette.
- **Middle:** the normal canvas.
- **Right:** three tabs. *Node* has the fields, *Original* the source text of the selected node, *Report* what was kept, inferred, changed or dropped.

It uses the existing `Interop` API, panels, search and settings. Everything is a setting, as elsewhere.

### 3. Running foreign packs

| Option | Gives | Costs |
|---|---|---|
| **A. Pack host in our runner** | Foreign and native nodes in one graph; no second server | We keep the adapter in step with Node-RED |
| B. Connect to a real Node-RED | Exact behaviour, every pack, dashboards | Network access, login, two sources of truth; native nodes cannot take part |
| C. Convert to native nodes | No foreign code at all | Only shared concepts |

**Recommendation: A first, B later as its own proposal, C as already planned.**

- `Interop.registerHost(format, host)` attaches a host; without one, foreign nodes never run.
- The Node-RED host is a separate module for Node.js. It is not in the core, the editor bundles or the package's dependencies: the user installs the packs.
- It runs only in the runner, never in the browser.
- Refused by default. `RUNNER_ALLOW_FOREIGN=node-red:function,node-red:change` allows single types. The refusal names the setting.
- **First change:** `nodePolicy.js` must check the foreign type inside a node. Today it sees only `interop/node-red`.
- An allowed pack still has the rights of the process. Untrusted graphs wait for the process runner (BUN-01).

## Steps

Each step is useful alone. Sizes are relative.

| # | Step | Size | Acceptance check |
|---|---|---|---|
| **C1** | Palette format, `lg palette node-red`, a ready palette of the Node-RED core nodes with attribution | M | All 43 visible core nodes get the declared ports; the editor runs no pack code |
| **C2** | Compatibility editor: extension and page, for the formats that exist | M | Browser check: paste, edit, report, copy back; the normal editor and its draw time are unchanged |
| **C3** | Create Node-RED nodes from the palette and export them | S | A flow built here from nothing loads and runs in a real Node-RED, automatically, as an optional CI check like the ComfyUI one |
| **C4** | Unreal write-back and "Keep as reusable node" | M | Unedited text returns byte for byte; edits on both pins read back. **By hand: paste into UE5 and count the nodes** |
| **C5** | Runner policy checks foreign types | S | A denied foreign type is refused by name, also inside subgraphs |
| **C6** | Node-RED pack host in the runner: the probe's adapter plus status, close, subflows, credentials and context | L | The 24 flows, then a wider set, equal the real runtime on 4.1 and 5.0; stopping leaves no timer or listener behind |
| **C7** | Convert to native nodes (step 8 of the interop plan) | L | As stated there |
| **C8** | ComfyUI palette from `/object_info` | M | Both forms of choice lists are read; the exported workflow passes the existing schema check |
| **C9** | New formats: FBP JSON ([done](../executions/2026-12-30-fbp-format.md)) and KHR_interactivity ([done](../executions/2026-12-30-khr-interactivity-format.md), without running it) | S / L | Round trip on real samples |

```text
C1 ─► C2 ─► C3        first slice: build a Node-RED flow here
C4                    independent; needs UE5 at the end
C5 ─► C6              independent of the editor
C1 ─► C8        C7, C9 any time
```

**First slice: C1, C2, C3.** At its end a user picks Node-RED, builds a flow from Node-RED's own palette, and a real Node-RED accepts it.

## Scope

- **In:** palettes, the editor page, creating and exporting host nodes, running Node-RED packs in the runner, conversion.
- **Out:** Node-RED dialogs and dashboards, bundled third-party packs, fetching from blueprintue.com, live connections (X-29), running engine functions of Unreal or the Python nodes of ComfyUI, `.uasset` files.

## Risks

- **The adapter drifts from Node-RED.** The comparison with the real runtime is the guard. It runs per Node-RED version.
- **24 small flows are not the ecosystem.** Packs that use more of `RED` will fail; they must fail by name and leave the graph running.
- **Unreal may refuse or silently drop what we write.** It stays "experimental" until tried in UE5.
- **Licences.** Palettes carry their source and licence. n8n and ComfyUI definitions are read from the user's own installation, never shipped.

## Decisions needed

| # | Question | Recommendation |
|---|---|---|
| CE-1 | What comes first: building Node-RED flows here (C1–C3), running packs (C5, C6), or Unreal write-back (C4)? | C1–C3. C4 next if someone can test in UE5 |
| CE-2 | May foreign node code run in our runner? This changes "never" in the interop plan to "only when allowed by name" | Yes, as option A with the refusal by default |
| CE-3 | Editor as extension plus page, or inside the normal editor? | Extension plus page |
| CE-4 | Flowise is archived: keep, or remove the format? | Keep as it is, stop extending |
| CE-5 | Which new format after that? | KHR_interactivity if 3D is the goal, FBP JSON as the small one |

## History

- 2026-12-25: proposed, with probes. No library code changed.
- 2026-12-25: CE-1 decided: Node-RED flows first. C1, C2 and C3 done ([record](../executions/2026-12-25-compatibility-editor.md)), as an extension plus a page (CE-3, as recommended). CE-2, CE-4 and CE-5 are open; no foreign node runs.
- 2026-12-28: "Keep as reusable node" (C4) done for every format, not only Unreal; seven more Node-RED lists, the host look and checked copies ([record](../executions/2026-12-28-compatibility-editor-reuse.md)). Unreal write-back still needs a person with UE5.
- 2026-12-28: C8 done, with more than planned: ComfyUI is a format of the interop module, and its nodes are created from `/object_info` ([record](../executions/2026-12-28-comfyui-format.md)).
- 2026-12-30: decided by the user. **CE-2:** every foreign system gets its own runner or compatibility layer ([decision 0017](../memories/decisions/0017-library-and-separate-implementations.md)). This replaces option A of section 3: C5 makes `apps/runner` refuse foreign types by name, without an allow setting, and C6 becomes a separate Node-RED app. **CE-4:** Flowise is kept and not extended. **CE-5:** both formats, FBP JSON first, then KHR_interactivity after FLW-05/06.
- 2026-12-30: C6 done as `apps/node-red-runner` ([record](../executions/2026-12-30-node-red-runner.md)). It starts the installed Node-RED runtime instead of the probe's adapter: exact behaviour, nothing to keep in step. Checked on 5.0 only.
- 2026-12-30: C5 done ([record](../executions/2026-12-30-decisions-and-foreign-node-refusal.md)).
