# Getting started

This page takes you from install to a running graph, in the browser and in Node.js. The [guide](guide.md) covers each feature in depth, and [architecture](architecture.md) explains how the pieces fit together.

## Install

Install from this fork's Git tag. The installed package name remains `@litegraph/litegraph` for imports.

```sh
npm install --ignore-scripts 'git+https://github.com/atlasan/litegraph.js.git#v0.18.3-rc.5'
```

For a local release tarball, use `npm install --ignore-scripts ./litegraph-litegraph-0.18.3-rc.5.tgz`.

For a minimal installation from that tarball:

```sh
npm install --ignore-scripts --omit=optional ./litegraph-litegraph-0.18.3-rc.5.tgz
```

Import `@litegraph/litegraph/core` to register, execute, save and reopen graphs using only LiteGraph and host APIs. The same install flag works with the Git URL above.

The library has no required dependencies. Node types that talk to the outside world rely on optional packages, which npm installs by default:

| Package | Used by |
|---|---|
| `socket.io`, `socket.io-client`, `ws`, `osc-js` | network nodes |
| `ps-list`, `diskusage`, `node-os-utils`, `node-windows`, `chalk` | system nodes in the Node bundle |
| `node-fetch` | only before Node.js 18 |

If you install with `--omit=optional`, a node that needs one of these packages reports its name and the install command.

## Entries

| Import | Contents |
|---|---|
| `@litegraph/litegraph` | Classes, canvas and the node catalog (ESM and CommonJS) |
| `@litegraph/litegraph/core` | Classes and canvas, without the node catalog |
| `@litegraph/litegraph/headless` | Loads and runs saved graphs without a canvas, DOM or editor: the graph classes and the compute nodes (basic, events, math, math3d, string, list, logic, objects), ESM and CommonJS |
| `@litegraph/litegraph/compile` | Runs the parts of a graph that only compute [compiled](guide.md#compiled-graphs), several times faster; loaded beside one of the entries above |
| `@litegraph/litegraph/node` | Adds the Node.js-only nodes and the optional editor and extensions (CommonJS) |
| `@litegraph/litegraph/build/<file>`, `/build_node/<file>` | One of the 14 distribution bundles, by its path |
| `@litegraph/litegraph/css/litegraph.css` | Canvas, menu and panel styles |

The bundles initialize themselves when imported.

## In the browser

```html
<link rel="stylesheet" href="node_modules/@litegraph/litegraph/css/litegraph.css">
<canvas id="graph" width="1024" height="720"></canvas>
<script type="module">
    import { LiteGraph, LGraph, LGraphCanvas } from "./node_modules/@litegraph/litegraph/build/litegraph.js";

    const graph = new LGraph();
    new LGraphCanvas("#graph", graph);
    const value = LiteGraph.createNode("basic/const");
    const watch = LiteGraph.createNode("basic/watch");
    value.pos = [100, 100];
    watch.pos = [350, 100];
    graph.add(value);
    graph.add(watch);
    value.connect(0, watch, 0);
    graph.start();
</script>
```

The bundles are ES modules, so load them with `type="module"` (a classic `<script src>` will not work).

## In Node.js

```js
const { LiteGraph, LGraph } = require("@litegraph/litegraph");

const graph = new LGraph();
const value = LiteGraph.createNode("basic/const");
const watch = LiteGraph.createNode("basic/watch");
graph.add(value);
graph.add(watch);
value.connect(0, watch, 0);
graph.runStep();
console.log(watch.value); // the const's value
```

To run a saved document, call `graph.configure(JSON.parse(text))`, then `await graph.whenReady()`, then `graph.start()` or `graph.runStep()`. The examples in `headless/examples/` load documents this way.

### Without a canvas

`@litegraph/litegraph/headless` runs saved graphs in Node, Bun or a worker. It contains no canvas, widget, menu, panel or link-drawing code: `LiteGraph.LGraphCanvas` is `null` and widgets stay plain value objects that still save their values. The host drives time:

```js
import { LGraph } from "@litegraph/litegraph/headless";
const graph = new LGraph();
const { ok, report } = graph.configureValidated(JSON.parse(text), { source: "saved.json" });
let now = 0;
graph.setClock({ now: () => now }); // milliseconds; the graph never reads the wall clock
for (let i = 0; i < 12; i++) { now += 125; graph.step(); } // dt from the clock
```

[`tools/fixtures/headless/run.mjs`](../tools/fixtures/headless/run.mjs) is the complete version: it prints every node output per step. Types come from the entry itself; for other types use `import type` from `@litegraph/litegraph`. Every bundle shares one `LiteGraph`, so if a canvas bundle is loaded in the same realm, its canvas classes are visible there too.

## Save and load

- `graph.serialize()` returns the document and `graph.configure(data)` loads it.
- Subgraphs are saved in ComfyUI's `definitions.subgraphs` form (`LiteGraph.subgraph_format = "definitions"`). Use `"inline"` if older builds of this library must read the file.
- ComfyUI workflows go through the interop extension (`src/extensions/comfy_interop.js`).

## The apps in this repository

```sh
bun install --frozen-lockfile --ignore-scripts   # or: npm ci --ignore-scripts
bun run build             # optional for the snapshot, required to run the current source bundles
bun run editor:bun        # editor:  http://127.0.0.1:8000/editor/editor_build.html (also /apps/editor/...)
bun run graphrunner:bun   # runner:  http://127.0.0.1:3000/
bun run start             # both, with restarts on Node (nodemon)
```

With npm and Node 22: `npm ci --ignore-scripts`, `npm run build`, `npm run editor`, `npm run graphrunner`, `npm start`. Every `bun run <script>` works as `npm run <script>`; see [development](development.md#setup).

Or use [the launcher](#the-launcher): `./lg.sh start`, `./lg.sh open editor`.

- **Apps:** the editor, tester and runner live in `apps/editor`, `apps/tester` and `apps/runner`; their old URLs and the old `headless/graphrunner/server/index.js` path keep working.
- **Editor:** `/` and `/editor/editor_build.html` open the full editor with extensions, undo and redo, and property bindings. Choose **Legacy editor** for the restored original editor, upstream runtime and 0.4 workflow format. `/editor/index.html` loads `src/` directly.
- **Editor restarts.** `bun run editor` and `npm run editor` poll only `apps/editor/server.js` and `tools/local-build.mjs`, so they work even when Linux runs out of file watches (`ENOSPC`). Refresh the page after editing static files. For bundled source changes, run `bun run build` (or `npm run build`) first.
- **Minimal editors:** open `/editor/editor_legacy_minimal.html` to open, edit and run an upstream workflow with a small toolbar. Open `/editor/editor_embed.html` for a host page with an editable canvas and manual Step control.
- **Runner:** runs each graph in its own worker.
  - It only accepts its own page (Origin and Host checks).
  - It refuses dangerous node types; the refusal names the setting that allows them, for example `RUNNER_ALLOW_TYPES=@host-read`.
  - It runs LiteGraph nodes only. Nodes of other editors, such as Node-RED or ComfyUI, are always refused by name.
  - Script evaluation stays off unless `RUNNER_ALLOW_SCRIPTS=1`.

## The launcher

`lg.sh` (Linux, macOS, WSL, Git Bash) and `lg.bat` (Windows) start, stop and open the apps from one place. They run `tools/lg/lg.mjs` on Bun when it is installed, else on Node.js; `LG_RUNTIME=bun` or `LG_RUNTIME=node` picks one. Without either, they print where to get them. On a fresh clone run `./lg.sh setup` first (`lg setup` on Windows): it checks Bun, Node, Python and the dependencies and offers to install what is missing ([setup command](development.md#the-setup-command)).

```sh
./lg.sh               # a menu (on a terminal): start, stop, open, status, logs, info
./lg.sh start         # editor and runner in the background
./lg.sh open editor   # opens http://127.0.0.1:8000/editor/editor_build.html, starting the editor if needed
./lg.sh status        # state, URL, pid, runtime and uptime of each server
./lg.sh stop          # stops what lg started
```

On Windows use `lg` (or `.\lg.bat` in PowerShell) with the same commands; `bun run lg <command>` (or `npm run lg -- <command>`) works everywhere.

| Command | What it does |
|---|---|
| `setup [--check\|--yes\|--json]` | Checks and fixes the setup; alias `doctor` |
| `start [app\|all]`, `stop [app\|all]`, `restart [app\|all]` | Servers run in the background; `stop` only stops what `lg` started |
| `status [--json]` | `running`, `starting`, `stopped`, or `other process` when something lg did not start holds the port |
| `open <editor\|tester\|runner\|docs>` | Opens the page; `tester` and `docs` are served by the editor server (`/apps/tester/`, `/docs/`) |
| `logs <app> [-n N]` | The last lines of a server's log |
| `convert <file> [options]` | Graph files of [other node editors](guide.md#convert-files-on-the-command-line) to LiteGraph files and back |
| `palette node-red <folder or address>` | The [node list](guide.md#create-nodes-of-another-editor) of Node-RED packs, for the compatibility editor |
| `info [--json]` | Versions, runtimes found, the runtime the apps use, ports, URLs, runner opt-ins |

- **Runtime of the apps:** the launcher's own (Bun under `lg.sh` when Bun is installed); `--runtime node|bun` or `LG_RUNTIME` overrides it. `bun run editor:bun` and `bun run graphrunner:bun` run the servers on Bun in the foreground. `editor`, `graphrunner` and `start` run them on Node under nodemon, with either `bun run` or `npm run`.
- **Ports:** 8000 (editor) and 3000 (runner); change them with `LG_EDITOR_PORT` / `LG_RUNNER_PORT` or `.lg/config.json` (`{"ports": {"editor": 8001}}`). A busy port is refused with the setting that changes it.
- **State:** `.lg/` (git-ignored) holds `run/<app>.json` (pid, port, runtime) and `logs/<app>.log`; `LG_STATE_DIR` moves it.
- **Terminals:** colours follow `NO_COLOR`, `FORCE_COLOR` and `--no-color`, and switch off without a TTY. Without a TTY the menu prints help and status instead of waiting for input. `--no-browser` (or `LG_NO_BROWSER=1`) prints URLs instead of opening a browser.
- **Runner security** is unchanged on both runtimes: the Origin and Host checks, the node-type denylist (`RUNNER_ALLOW_TYPES`) and the script lockdown apply as with `bun run graphrunner:bun` or `npm run graphrunner`; the launcher adds no opt-in. Bun has no permission model of its own.
- **Node-only node types** (`runtime = "node"`) also run on Bun; a type that declares `"bun"` runs only on Bun (`LGraphNode.runtimeMatches`).

## Next steps

- **Building nodes:** [Build a node pack](node-packs.md) is a tutorial. The [guide](guide.md) covers widgets, events and callbacks, subgraphs and function nodes, components, packs and extensions.
- **Callbacks:** [callbacks](callbacks.md) lists the hooks and their priorities.
- **Settings:** [settings](settings.md) lists every setting, its values and its tooltip.
- **Contributing:** [development](development.md) covers the setup and the `bun run check` gate (or `npm run check`).

The editor includes [explained essentials examples and a starter workflow tool](examples.md) for exploring whole node sections and packs.
