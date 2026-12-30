# Other node editors: compatibility catalog

> **Updated** 2026-12-25 · **Kind** idea area · **Status** living

Which node editors, flow formats and node packs LiteGraph can exchange with, how far each one is today, and what the next step would be. Correct rows in place. Evidence: [format survey](../../memories/research/2026-12-23-node-editor-formats.md), [packs and more formats](../../memories/research/2026-12-25-foreign-packs-and-more-formats.md).

**Levels:** 1 view · 2 round trip · 3 create that host's nodes here · 4 convert to native nodes · 5 run the host's own nodes. **Size** of the next step: S, M, L, XL. **Reuse:** `adapt` with attribution, `ref` for format or design reference only. **K** marks general knowledge that was not checked.

## Supported today

Nodes of every format here can be kept from a pasted graph and placed again since 2026-12-28. "3" means more: a list of the host's nodes, without a sample first.

| Host | Level now | Can reach | Next step | Size | Reuse | Note |
|---|---|---|---|---|---|---|
| **Node-RED** | 3 | 5 | Run packs in the runner (decision CE-2) | L | adapt (Apache-2.0) | 24 of 24 flows already run in a probe. Node lists: core and seven packs |
| **Unreal** Blueprint, Material, Niagara, PCG | 1 | 4, in part | Write-back | M | ref; ueblueprint is MIT | Needs a person with UE5. Not in UE6 |
| **ComfyUI** | 3 | 5, on its own server | Queue a workflow there (X-29) | M | ref (GPL-3.0); data only | Node list from the user's `/object_info`. `ComfyInterop` opens a workflow as native nodes |
| **n8n** | 2 | 3, in part | None planned | L | ref (Sustainable Use License) | Its node definitions may not be bundled |
| **FBP JSON** (NoFlo) | 2 | 3 | Node list from the component list an FBP protocol runtime sends (X-27) | S | ref ([schema](https://github.com/flowbased/fbp/blob/master/schema/graph.json)) | NoFlo's package says MIT; nothing is copied from it. The text form `.fbp` is not read |
| **React Flow**, **Langflow** | 2 | 3 for Langflow | Palette from the templates inside nodes | M | adapt (MIT) | |
| **Flowise** | 2 | 2 | Keep, do not extend | — | Apache-2.0 | Archived 2026-08-13 |
| **Rete v1**, **Drawflow**, **BaklavaJS** | 2 | 2 | None: apps define their own nodes | — | adapt (MIT) | Rete v2 has no standard format |
| **JSON Canvas** (Obsidian) | 2 | 2 | None | — | open spec (MIT) | |

## Good next candidates

| Host | Form | Why | Size | Licence | Open point |
|---|---|---|---|---|---|
| **glTF KHR_interactivity** | JSON in glTF | Ratified standard; closest to our event and value wires. Babylon.js plays it, Unity exports it | L | open standard | Read and written ([record](../../executions/2026-12-30-khr-interactivity-format.md)); running it: cards [3D-01](../cards/3D-01-gltf-khr-interactivity.md), 3D-02 |
| **Agent Spec** | JSON, separate control and data edges | Neutral format for AI flows; its two edge kinds match ours | M | Apache-2.0 | Early; few tools found |
| **Dify** | YAML around a React Flow graph | Very widely used | M | modified Apache-2.0: ref | Needs a YAML reader outside the core |
| **InvokeAI** | JSON workflows on React Flow (K) | A second image host after ComfyUI | S | Apache-2.0 | No sample checked |

## Interesting, waiting for demand

| Host | Form | Licence | Why wait |
|---|---|---|---|
| **cables.gl** | Patch and operator code in JavaScript | MIT | Runs in the browser, so level 5 is thinkable; the patch format is not documented in what was read |
| **Rivet** | YAML project files (K) | MIT | Small user base |
| **Flyde** | Flow files with JavaScript nodes | runtime MIT | No push since 2025-07-27 |
| **Babylon Node Material** | JSON | Apache-2.0 | Shader track, 3D-08 |
| **MaterialX** | XML | Apache-2.0 | Shader track, USE-11 |
| **Godot** visual shaders | Text resource (K) | MIT | Shader track |
| **Pure Data**, **WebPd**, Max | Text patches | BSD; LGPL-3.0; proprietary | Audio-specific. Links use object order |
| **Dynamo** (Revit), Grasshopper | JSON (K); proprietary | Apache-2.0; proprietary | CAD hosts, no request yet |
| **GNU Radio** | YAML flowgraphs (K) | GPL-3.0: ref | Signal processing in Python and C++ |
| **BPMN** | XML | open standard; bpmn-js has its own licence | BUN-22 |
| **Kestra**, **NiFi**, Activepieces, Windmill | YAML or JSON pipelines (K) | Apache-2.0; Apache-2.0; MIT in part; AGPL-3.0 in part | Same place as n8n: view and documentation first |
| **Blender**, chaiNNer | Add-on JSON; own files | GPL-3.0: ref | Unstable or tied to an add-on |
| **Unity** Shader Graph and Visual Scripting | Several JSON objects in one file | proprietary | Changes by version. For Unity logic, go through KHR_interactivity |

## Outside the scope

- **Blockly and Scratch** nest blocks; they have no wires. A converter would be a code generator, not a graph importer.
- **ONNX and other model files** are results of a build. [Netron](https://github.com/lutzroeder/netron) (MIT) already shows them.
- **`.uasset` files:** possible through uasset-reader-js, not checked. The clipboard text is enough for now.

## Ideas

| ID | Idea |
|---|---|
| X-26 | Compatibility editor: one page for working with another host's graphs, and an extension other hosts can embed |
| X-27 | Palette files: one data format for the node lists of Node-RED, ComfyUI, FBP runtimes and learned Unreal nodes |
| X-28 | Pack hosts: run the unmodified nodes of a JavaScript host; Node-RED first |
| X-29 | Live connection to a running host: load, deploy and follow (Node-RED, ComfyUI) |

X-26 to X-28 are proposed in the [plan of 2026-12-25](../../plans/2026-12-25-compatibility-editor-and-packs.md). X-29 needs a security proposal first.
