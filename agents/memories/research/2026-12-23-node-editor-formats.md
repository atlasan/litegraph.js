# Node editor formats: what can be read and written

> **Date** 2026-12-23 · **Kind** research · **Status** final · **Base** `LG/dev` @ `d03d7e62`

**Question:** which other node-based editors can exchange graphs with LiteGraph by paste or file, what does each format carry, and what may we reuse?

**Method:** official docs, upstream source and licenses read on 2026-12-23; throwaway parsers run on real samples. Rows marked **K** are from general knowledge and were not checked against a source here. Not done: nothing was pasted into a running Unreal, Node-RED, n8n or any other host. Inferences are marked **[I]**.

## Findings

### 1. Formats differ mostly in whether they describe their own ports

| Host | Exchange form | Ports in the data? | Links | Paste | License of the reference |
|---|---|---|---|---|---|
| **Unreal** Blueprint, Material, PCG, Niagara | Text blocks: `Begin Object … CustomProperties Pin (…) … End Object` | **Yes**: every pin with id, name, type, direction, default | On both pins: `LinkedTo=(NodeName PinId,)` | yes, both ways | Engine proprietary. Reference: [ueblueprint](https://github.com/barsdeveloper/ueblueprint), MIT |
| **Node-RED** | Flat JSON array; `z` = parent tab or subflow | Outputs by count (`wires[port][]`); **inputs not stated** | Target node ids | yes, both ways | [Apache-2.0](https://github.com/node-red/node-red) |
| **n8n** | JSON `nodes` + `connections`, keyed by node **name** | No; `type` + `typeVersion` name an external definition | `{node, type, index}` | yes ([docs](https://docs.n8n.io/build/manage-workflows/export-and-import)) | [Sustainable Use License](https://github.com/n8n-io/n8n/blob/master/LICENSE.md): design reference only |
| **React Flow / xyflow** | [`toObject()`](https://github.com/xyflow/xyflow/blob/main/packages/react/src/types/instance.ts): `nodes`, `edges`, `viewport` | Usually no (optional `handles`); edges name handles | `source`, `target`, `sourceHandle`, `targetHandle` | app-specific | MIT |
| **Langflow** (on React Flow) | `data.nodes`, `data.edges` | Template inside each node; handle ids are encoded objects | as React Flow | app-specific | [MIT](https://github.com/langflow-ai/langflow) |
| **Rete v2** | **None**: [the app must write its own](https://retejs.org/docs/guides/import-export) | App-specific | `source`, `target` + ports | app-specific | MIT |
| **Rete v1** | `{id, nodes: {id: {name, data, inputs, outputs, position}}}` ([typings in 1.4.4](https://registry.npmjs.org/rete/-/rete-1.4.4.tgz)) | Keys only, no types | On both ends | no | MIT |
| **Drawflow** | `drawflow.<module>.data.<id>` | `input_n` / `output_n`; carries raw `html` | On both ends | no | [MIT](https://github.com/jerosoler/Drawflow) |
| **BaklavaJS** | `graph`, `graphTemplates` | Yes: `inputs`, `outputs` per node | `connections` between interface ids | app-specific | [MIT](https://github.com/newcat/baklavajs) |
| **JSON Canvas** (Obsidian) | [Spec 1.0](https://github.com/obsidianmd/jsoncanvas/blob/main/spec/1.0.md): nodes and edges | None; edges attach to sides | node to node | K | MIT |
| **glTF KHR_interactivity** | JSON in a glTF file ([spec](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_interactivity/Specification.adoc)) | Via `declarations` | flow and value sockets | no | Open standard; card [3D-01](../../ideas/cards/3D-01-gltf-khr-interactivity.md) |
| **Babylon** Node Material | [`serialize()`](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Materials/Node/nodeMaterialBlock.ts) JSON | Yes | per input | no | Apache-2.0; idea 3D-08 |
| **MaterialX** | XML | Via node definitions | by name | no | [Apache-2.0](https://github.com/AcademySoftwareFoundation/MaterialX); idea USE-11 |
| **Blender** | No text clipboard (**K**); the [Tree Clipper](https://github.com/Algebraic-UG/tree_clipper) add-on writes JSON or `TreeClipper::<base64>` | Yes | — | add-on | GPL-3.0: format reference only |
| **Unity** Shader Graph | [Several JSON objects in one file](https://github.com/Unity-Technologies/Graphics/pull/222), changes by version | Yes | by object id | JSON text | Proprietary |
| **Nuke**, **Max**, **Pure Data** | Text: [`.nk`](https://www.nukepedia.com/tools/python/nodegraph/copy-paste-with-input-tracking/), [`begin_max5_patcher`](https://docs.cycling74.com/max5/vignettes/core/sharing_patches.html), `.pd` | No | order or index based (**K**) | yes | Pd is open source, others proprietary |
| **Mermaid**, **DOT** | Text diagrams | None | node to node | — | Write targets for documentation |

**Consequence:** Unreal can be imported with no node catalog at all, because each pasted node is its own definition. Node-RED, n8n and React Flow need a catalog, or the ports have to be inferred from the wires, in which case unconnected ports are unknown and must be reported as such.

### 2. Many wires into one input is normal elsewhere

| Host | Evidence |
|---|---|
| Unreal | A shared exec input with several links appears in the ueblueprint fixtures. No data input had more than one. |
| Node-RED | 22 of 113 official example files have it. |
| Langflow | 1 port across 11 starter projects. |
| n8n | The schema lists targets per output, so it is allowed. |
| KHR_interactivity | The spec says an input flow socket connects to "one or more" output flow sockets. |

LiteGraph allows one ([audit finding 1](../../audits/2026-12-23-graph-io-seams.md)). This is the main structural mismatch, and it affects 3D-01 as well.

### 3. Reading these formats is tractable

| Probe | Sample | Result |
|---|---|---|
| ~20-line Unreal text reader (nested objects, quote- and parenthesis-aware pins) | 175 text blobs, 204 nodes, 947 pins from the ueblueprint tests @ `750c821` | Every line classified; `UserDefinedPin` lines were skipped, not modelled. All links whose other end was present were reciprocal. 30 of 66 links pointed to nodes outside the copied text, which is normal for a partial copy. |
| Node-RED JSON | 113 of 115 example paths (the other two are not JSON and belong to its unit tests) | 937 nodes, 498 wires, 41 types |
| Langflow JSON | 11 starter projects (12 requested, one download failed) | 73 nodes, 50 edges, only two React Flow node types (`genericNode`, `noteNode`); **the real type is inside `data`** |

The last row matters: a generic React Flow importer shows boxes, but each product built on it needs a small profile saying where its type, title and ports live.

These probes show that structure can be read. They do not show that a host accepts what we write.

### 4. Unreal: useful now, limited future

- On 2026-11-20 Epic announced that **Unreal Engine 6 will not include Blueprints**; Verse and Scene Graph replace them, and Epic expects AI to help convert UE5 projects ([Epic](https://www.unrealengine.com/news/an-update-on-blueprints-and-the-path-to-ue6), seen through search excerpts only; [Game Developer, 2026-11-23](https://www.gamedeveloper.com/programming/unreal-engine-6-to-remove-blueprints-and-actor-gameplay-framework-from-the-beginning), read).
- The ueblueprint author stopped feature work for this reason (its README).
- **[I]** UE4 and UE5 Blueprints remain a large body of graphs to read, document and convert, and a non-Unreal home for them gains value. A large hand-made `ue/*` node family does not.
- Pasting into Unreal can drop nodes silently. The [Kismo](https://github.com/crussong/kismo-ue) plugin compares the number of `Begin Object` blocks with the nodes that arrive. Our export check should do the same.

### 5. Pasted graphs carry secrets and code

- **Node-RED:** its exporter can include a `credentials` object. `function` nodes hold JavaScript and `template` nodes hold HTML.
- **n8n:** credential names and ids, webhook ids.
- **Langflow:** template values can hold API keys **[I]**.
- **Drawflow:** `html` per node.

Import must never evaluate or render any of it. Export must remove known secret fields by default.

## Consequences for this fork

- Two hosts prove the design from opposite sides: **Unreal** (text, self-describing pins) and **Node-RED** (JSON, inferred ports, both directions open and testable).
- A converter can keep the original node data beside the visible node, so same-host export returns what was not edited.
- Code may be adapted only from the MIT and Apache-2.0 references above. Unreal, n8n, Unity, Tree Clipper and the ComfyUI frontend are format or design references.
- The proposal is the [multi-format interop plan](../../plans/2026-12-23-multi-format-interop.md).
