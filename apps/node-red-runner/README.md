# Node-RED runner

Runs a Node-RED flow, or the Node-RED nodes of a LiteGraph file, without Node-RED's editor. It starts the Node-RED **you have installed** inside its own process, so nodes, subflows, status, credentials, context and closing behave as they do there. It is separate from [`apps/runner`](../runner/), which runs LiteGraph nodes only ([decision 0017](../../agents/memories/decisions/0017-library-and-separate-implementations.md)).

```bash
node apps/node-red-runner/index.mjs flows.json --types
```

```bash
node apps/node-red-runner/index.mjs flows.json --node-red <folder with node-red> --allow inject,function,debug
```

Debug messages, node status, warnings and errors are printed as they come; `--json` gives one object per line. Ctrl+C stops the flow and closes its nodes. `--help` lists every option.

## What may run

A Node-RED node is ordinary Node.js code: a Function or Exec node can do whatever you can.

- **Nothing runs by default.** `--allow` (or `NODE_RED_ALLOW`) names the node types; the refusal lists the ones that are missing. `*` allows all.
- Every node in the file counts, also disabled ones and those inside subflows.
- The list is about the flow. Node-RED loads the code of its own nodes, and of the packs in `--user-dir`, whatever is allowed. Name only folders you trust.
- Nothing is downloaded, telemetry and the update check are off, and Node-RED's editor and admin API are not started.
- Flows in the `--user-dir` folder are not started and nothing is saved there.
- HTTP and WebSocket nodes are reachable only with `--port`, and then from this computer unless `--host` says otherwise. The runner adds no login.

## LiteGraph files

Build a flow in the [compatibility editor](../compat/) and give the saved file to the runner. Only its Node-RED nodes run; it says how many others there are. Credentials are not in the file: give them with `--credentials`.

This needs the built library (`bun run build` or `npm run build`). A Node-RED flow file does not.

## From code

```js
import { runFlows } from './apps/node-red-runner/runner.mjs';

const runner = await runFlows(flows, { nodeRed: folder, allow: ['function', 'debug'], onEvent: console.log });
runner.send('node id or name', { payload: 4 });
await runner.stop();
```

A debug event has the message as Node-RED's text, with its `format`. Node-RED can be started once per process, so use a child process per flow file.

## Limits

- Checked with Node-RED 5.0.12 on Node 22. Other versions are untested.
- **Run it with Node.** On Bun 1.5.0, Function nodes lost their context and an error in one ended the process, so the runner refuses to start there. `--allow-bun` (or `NODE_RED_ALLOW_BUN=1`) starts it anyway.
- No page to watch a flow in.
