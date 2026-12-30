# Node baseline phase 6: the remaining registrations

> **Date** 2026-12-23 · **Kind** execution · **Status** implemented · **Base** `LG/dev_node_baseline` @ `dd175388` · **Plan** [Node baseline and pack authoring](../plans/2026-12-22-node-baseline.md) · **Inventory** [Extended and optional packs](../plans/2026-12-22-node-baseline-inventory.md#proposed-extended-and-optional-packs)

Every bundled type outside the Essential packs now has a full definition. Mixed packs are split by what their nodes need, and the inventory says how far each pack is checked. Type ids, slots and saved defaults are unchanged.

## Changes

- **Definitions** for 205 types: description, use, typed slots and described properties. They include the five geometry types that register late, Reroute, and three types outside the bundles (two device types and the OSC client).
- **Five new packs** split from mixed ones: `litegraph/browser`, `litegraph/scripting`, `litegraph/math-tools`, `litegraph/object-tools` and `litegraph/color`. The six vector helpers moved to `litegraph/math3d`. The [guide](../../docs/guide.md#packs-and-missing-nodes) lists the types.
- **Late types** keep their pack: `LiteGraph.packs.open(id)` reopens a registered pack.
- **Evidence:** [`tools/node-inventory.json`](../../tools/node-inventory.json) marks each of these packs and unbundled types as `tested`, `controlled` (stand-ins, or one browser and GPU) or `source-only`, with what is not checked. `tools/node-inventory.mjs` fails when one has no mark.
- **Drawing check:** `tools/browser/texture-nodes-probe.mjs`, part of `check:shaders`, draws every texture and effect node except the camera node, in each number format it offers.

## Faults found and fixed

| Fault | Effect |
|---|---|
| Eleven texture nodes used a global `Shader` that the bundles do not have | Operation, Shader, Mix, Edges, LUT, Encode, Channels, Gradient, Depth Range, Kuwahara and xDoG failed at their first draw |
| Average Colour waited for a host call that nothing in this repository makes | It gave nothing with default settings |
| Average Colour filled half of its sample points | Fast mode read only the first and last rows |
| Scale/Offset and Warp read `precision` from the wrong place | The saved setting had no effect |
| Texture Shader Graph drew to a three-channel float target | WebGL error with high precision and no alpha |
| LiteGL uploaded images without a sized float format | WebGL 2 error in Canvas 2D with high precision |
| Late geometry types had no pack | Profiles and missing-node reports could not place them |
| A device sensor started when permission came after removal | The listener stayed on |

The first version of the drawing check ran both WebGL versions in one page. The nodes reused shaders from the first context, so its WebGL 2 results meant little. Each version now has its own page.

The clearer listed names hid 17 types from a search by their canvas title, such as `vec3_scale`. Search now looks at both names.

Blur, Exposition and Tone Mapping keep the number format of their input whatever `precision` says. Their descriptions now say so; the results are unchanged.

## Verification

| Check | Result |
|---|---|
| Lint, build, strict type consumers, package check, classic script | pass |
| Jest | 2,154 passed, 2 todo |
| node:test integration | 274 passed, none failed |
| Firefox smoke (`LG_BROWSER_SMOKE=require`) | 48/48, including both minimal legacy editors |
| Execution parity | 5/5 |
| `check:shaders` | pass; 156 draws each on WebGL 1 and 2, no faults |
| Inventory | 349 types, no differences for the 275 older ones |
| Search by the canvas title | finds every type as before; Vector Operation moved from second to fourth place for "Operation" |

- The stages of `check` ran separately on Node 22. This is not a clean-clone `ci:local` run, which is still needed before a merge.
- **Reruns.** Other programs kept the computer busy during the last parallel run. One Jest timing test, six runner tests and the parity check failed, most by timeout. Each of the three stages then passed when it ran alone.
- **New tests:** `tools/tests/remaining-nodes.test.mjs` checks definitions, worked examples, packs, capabilities, search by title, and that creating and removing a node opens no device, connection or process. `test/device-nodes.test.js` covers the sensors.

**Cost against phase 5:** `litegraph.mini.js` grows from 436 KB to 465 KB with gzip, almost all of it help text. Loading in Node took 602 against 640 ms of processor time at best and 793 against 758 ms at the median, on a busy computer. That shows no clear difference, and should be measured again on a quiet one.

## Exceptions

- **Source-only:** `threejs/*` (21 types) and `mysql/*` (6). No bundle contains them and no test runs them. Each has a condition for bundling or removal in the inventory.
- **Not checked on real devices or services:** cameras, microphones, audible output, MIDI devices, game controllers, sensors, WebRTC between browsers, hosted Socket.IO servers, OSC traffic, CDNs and system services.
- **Graphics:** one Firefox on one GPU. Drawing 3D meshes needs camera matrices from a host and is not checked.

## Left open

- Eight `math3d/*` types need gl-matrix loaded before the bundle. They do not register later.
- Audio nodes create an AudioContext when they are created, not when they first run.
- The two choices from [phase 5](2026-12-23-node-baseline-essential.md#left-open) remain: Number stops at 0, and the example editor offers every pack.
