# Node lists

| File | From | Licence |
|---|---|---|
| `node-red-core.json` | [`@node-red/nodes`](https://github.com/node-red/node-red) 4.1.18: names, ports, default settings and the first sentence of each help text | Apache-2.0, copyright OpenJS Foundation and other contributors |
| `dashboard.json` | [`node-red-dashboard`](https://github.com/node-red/node-red-dashboard) 3.6.6, the same data | Apache-2.0 |
| `home-assistant.json` | [`node-red-contrib-home-assistant-websocket`](https://github.com/zachowj/node-red-contrib-home-assistant-websocket) 0.89.1 | MIT |
| `influxdb.json` | [`node-red-contrib-influxdb`](https://www.npmjs.com/package/node-red-contrib-influxdb) 0.7.0 | Apache-2.0 |
| `cron-plus.json` | [`node-red-contrib-cron-plus`](https://github.com/Steve-Mcl/node-red-contrib-cron-plus) 3.2.0 | MIT |
| `moment.json` | [`node-red-contrib-moment`](https://www.npmjs.com/package/node-red-contrib-moment) 5.0.0 | Apache-2.0 |
| `node-email.json` | [`node-red-node-email`](https://github.com/node-red/node-red-nodes) 5.5.3 | Apache-2.0 |
| `node-random.json` | [`node-red-node-random`](https://github.com/node-red/node-red-nodes) 0.4.1 | Apache-2.0 |
| `json-canvas.json`, `react-flow.json`, `comfyui.json` | Written here by hand: the node types every such file can have; for ComfyUI only its notes and its reroute, because the rest comes from the user's own server | MIT, as this repository |
| `khr-interactivity.json` | Made by `khrInteractivityPalette()` in this repository: operation names and sockets of the [KHR_interactivity specification](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_interactivity/Specification.adoc), without its texts. A test compares them | MIT |
| `index.json` | Written here: the lists the page offers, which are on at first (`on`), and the types they know (`types`) | MIT |

The names, sources, versions and licences are also inside each generated file. No code of a pack is included, and the page never runs one.

The Node-RED lists are generated, not edited by hand. To renew it, install the package without its scripts in a folder of its own, then:

```bash
node tools/palette.mjs node-red <folder>/node_modules/@node-red/nodes -o apps/compat/palettes/node-red-core.json --force
```

For the Dashboard add `--hide ui_base`: that pack makes the node itself, and one made without its theme does not start. A test compares `types` in `index.json` with each list.

[Guide](../../../docs/guide.md#create-nodes-of-another-editor)
