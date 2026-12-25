# Running and editing other editors' nodes: Node-RED, Unreal and the next hosts

> **Date** 2026-12-25 · **Kind** research · **Status** final · **Base** `LG/dev` @ `864f7f50`

**Question:** after view and round trip ([format survey](2026-12-23-node-editor-formats.md)), how far is it to offer, run and convert the nodes of other editors, and which hosts are worth adding next?

**Method:** probes in [`experiments/foreign-packs/`](../../../experiments/foreign-packs/README.md) with real Node-RED 4.1.18 packages; the interop module on Unreal text from the ueblueprint tests; official pages, repositories and licence files read on 2026-12-25. Rows marked **S** come from search extracts, **K** from general knowledge. Inferences are marked **[I]**. Not done: no paste into Unreal, n8n or ComfyUI, and no test of Node-RED nodes that need a network, broker, account or dashboard.

## 1. Node-RED: close, including running its nodes

| Question | Result |
|---|---|
| Do unmodified node files run in a LiteGraph graph? | **Yes.** 24 of 24 small flows gave the same messages in the same order as the real runtime. 22 node types are covered, two of them from community packs |
| How much adapter does it take? | About 200 lines, using Node-RED's own `@node-red/util` (Apache-2.0) |
| Do packs load? | 44 of 44 files, 62 types. Loading is not proof of correct behaviour |
| Can the palette be generated? | **Yes.** All 43 visible core nodes declare their inputs and outputs; so did the 27 nodes of six community packs. The Home Assistant pack needs more browser globals than the probe's stub and was not read |
| Can their settings be edited here? | Mostly. 266 of 295 core fields have a plain text, number or boolean default. The rest (rule lists, for example) need a JSON field or an editor of their own. The original dialogs use jQuery and Node-RED's editor and do not carry over **[I]** |
| Can a running Node-RED supply all this? | **Yes.** `GET /nodes` returned the palette definitions, and `POST /flows` accepted a flow. With `disableEditor: true` the server leaves the definitions out |

**What the adapter must do, found by the differences in the first runs:**

- Deliver asynchronously, and copy a message for every delivery after the first.
- Turn the `links` of a Link Out node into wires. The runtime does this before it starts, not the node.
- Route errors to Catch nodes, keeping an earlier `error` as `_error`.
- Give every wire into the same input its own slot. The [interop module](../../../src/extensions/interop_core.js) already does this.

**Missing for real use:** status, close and redeploy, subflows, environment variables, stored context, credentials, `httpNode` routes, and dashboards.

**Version:** Node-RED 5.0 (2026-06-09) needs Node.js 22.9 or later ([release](https://nodered.org/blog/2026/06/09/version-5-0-released), S). No change to the node API was found in search extracts. The probe used 4.1.18; 5.x is untested.

### Security

- A Node-RED pack is ordinary Node.js code: the `exec`, `file` and network nodes are part of the core. Running one gives it all rights of the process. `node:vm` and worker threads do not contain it.
- **The runner's policy would not see these nodes.** [`nodePolicy.js`](../../../apps/runner/nodePolicy.js) checks `node.type`, and every foreign node has the same type (`interop/node-red`). This is harmless while they do not run. It must check the foreign type before they can.
- The editor half of a pack is code too. Reading a palette means running it, so do that once in a tool and give the editor plain data.

## 2. Unreal Blueprint: reading works, writing is near, running is not a goal

| Question | Result |
|---|---|
| Paste a Blueprint here | **Works today** (level 1). All 164 complete samples were read; the 41 refused ones are cut-off fragments or objects that are not graph nodes, from five test files |
| Edit and copy back | The text can be edited in place: 156 of 156 moves, 4 of 4 removed wires (few samples had a wire) and 163 of 163 copied nodes read back correctly **with our reader**. Unreal itself is untested |
| Create new Unreal nodes here | "Learn from paste" is workable: a pasted node with a new name and new ids is a valid second node for our reader |
| Run a Blueprint here | Only its generic part (branch, sequence, delay, print, variables, math). The rest calls engine functions: 35 function calls in the samples name 23 different functions |

Epic's removal of Blueprints from Unreal Engine 6 stands ([gamedev.net](https://gamedev.net/news/unreal-engine-6-wont-include-blueprints-or-actor-gameplay-framework-r7329/), S). No public converter to Verse was found. UE4 and UE5 graphs keep their value for reading, documenting and moving.

### blueprintue.com

- **By hand it already fits:** the site's text is the clipboard text of Unreal, so copying it and pasting here should work. No paste from the live site was tried.
- **By link it does not:** the site refused scripted requests (403), and its home page names no API or raw text address. A link importer is not proposed.
- The [self-hosted edition](https://github.com/blueprintue/blueprintue-self-hosted-edition) (MIT) has upload and render routes that need an account key. "Publish to blueprintUE" would be a separate, networked feature.
- Its viewer had a CSS injection through a pin's colour ([CVE-2026-154348](https://junglewise.com/threats/cve-2026-154348-blueprintue-self-hosted-edition-1-0-0-before-4-3-13-contains-a), S). Our reader turns colours into numbers first, so the same trick does not apply to comment colours.
- [uasset-reader-js](https://github.com/blueprintue/uasset-reader-js) (MIT) reads `.uasset` files. Whether it yields whole graphs was not checked.

## 3. One idea covers every host's palette

Node-RED, ComfyUI and flow-based runtimes can all list their nodes as data:

| Host | Where the list comes from | Ports typed? |
|---|---|---|
| Node-RED | Pack files, or `GET /nodes` | No, only counts |
| ComfyUI | `/object_info` ([migration notes](https://docs.comfy.org/custom-nodes/v3_migration), S); two spellings of choice lists exist | Yes |
| NoFlo and other FBP runtimes | `component:component` messages of the [FBP protocol](https://flowbased.github.io/fbp-protocol/) (S) | Yes |
| Unreal | Each pasted node | Yes |

A single **palette file** format (type, title, category, ports, fields, licence) can therefore serve all of them. This is a concrete form of idea X-05.

## 4. Changes since the survey of 2026-12-23

- **Flowise is archived** (2026-08-13, [notice](https://github.com/FlowiseAI/Flowise/discussions/6727)). We read and write its format. Existing files and two community forks remain (S), so keep it but do not extend it.
- **KHR_interactivity is ratified**, by Khronos's own [extension list](https://github.com/KhronosGroup/glTF/blob/main/extensions/README.md). Its July press release still says "submitted".
- **No neutral exchange format** between these tools turned up. The converters found go one way into a single product. The nearest standards are KHR_interactivity for scene logic and [Agent Spec](https://github.com/oracle/agent-spec) for AI flows.

The full host list is the [ecosystem catalog](../../ideas/landscape/node-editor-ecosystems.md).

## Consequences for this fork

- Running foreign nodes is feasible for hosts written in JavaScript. The accepted plan excludes it at levels 1 to 3, which stays right as a default. It becomes a fifth, explicit level.
- Documents need not change: an `interop/node-red` node can stay what it is, and an attached host makes it run **[I]**. The probe used a node class of its own.
- Node-RED can be checked automatically against the real host, unlike Unreal.
- Proposal: [compatibility editor and foreign packs](../../plans/2026-12-25-compatibility-editor-and-packs.md).
