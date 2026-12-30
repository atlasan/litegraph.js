# Node-RED runner

> **Date** 2026-12-30 · **Kind** execution · **Status** final · **Base** `wt/roadmaps-state-review-53bd75` @ `16919c75` · **Plan** [compatibility editor and packs](../plans/2026-12-25-compatibility-editor-and-packs.md), C6 · **Decision** [0017](../memories/decisions/0017-library-and-separate-implementations.md)

[`apps/node-red-runner`](../../apps/node-red-runner/README.md) runs Node-RED flows, and the Node-RED nodes of a LiteGraph file, as an app of its own.

## Changed from the plan

The plan was the probe's adapter (`experiments/foreign-packs/run-litegraph.mjs`) with status, close, subflows, credentials and context added. The app starts the installed Node-RED runtime instead.

| | Adapter | Installed runtime |
|---|---|---|
| Behaviour | Rebuilt here, followed by hand at each version | Node-RED's own |
| Needs an installed Node-RED | Yes, for the nodes and `@node-red/util` | Yes |
| LiteGraph nodes in the same flow | Possible with more work | No |

## Fixed on the way

The Node-RED format read nodes without `x` and `y` as configuration nodes and lost their wires when writing. They keep them now and are arranged in columns. Found by running a LiteGraph file end to end.

## Settled while building

| Question | Choice | Why |
|---|---|---|
| Where flows come from | An in-memory storage given to Node-RED | Flows of a user folder would otherwise start without being checked, and be overwritten |
| What is allowed | Types by name, none by default; disabled nodes count | One rule that can be read from the file |
| Which Node-RED | `--node-red`, `NODE_RED_DIR` or `./node_modules`; never searched for elsewhere | The user names the code that runs |
| Downloads, telemetry, editor, admin API | Off, with no option | Not needed to run a flow |

## Verification

| Check | Result |
|---|---|
| `tools/tests/node-red-runner.test.mjs` with Node-RED 5.0.12 | 7 pass, 4 of them live: messages, status, catch, complete, link call, close; subflow environment, encrypted credentials, context kept over two runs; HTTP; missing types and modules, and a user folder left as it was. Each run must end by itself, also with an interval left running in a Function node |
| Probe flows against plain Node-RED 5.0.12 | 22 of 22 equal. The other 2 of the 24 need packs that are not installed here |
| Node-RED 4.1, Bun, packs from a user folder | not tried |
| Nodes that need a broker or an account | not tried |
| Local CI | See the merge commit. It skips the live tests, which need an installed Node-RED (`--nodered`) |
