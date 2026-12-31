# Experiment: node packs of other editors

**Questions:** can the nodes of a Node-RED pack run inside a LiteGraph graph without changes? Can their palette be generated? Can Unreal text be edited and still be read?

**Result (2026-12-25):**

- **Running:** 24 of 24 small flows give the same messages in the same order as the real Node-RED runtime (4.1.18). The node files are unmodified. The adapter is `run-litegraph.mjs`, about 200 lines.
- **Loading:** all 44 node files tried (core and five community packs) load and register 62 types. Loading a type does not prove that it runs correctly.
- **Palette:** every visible node of those packs declares its number of inputs and outputs, so the palette can be generated.
- **Unreal:** 156 of 156 moves, 4 of 4 removed wires and 163 of 163 copied nodes read back correctly. The check uses our own reader. **Nothing was pasted into Unreal.**

What follows from it is in the [research record](../../agents/memories/research/2026-12-25-foreign-packs-and-more-formats.md) and the [plan](../../agents/plans/2026-12-25-compatibility-editor-and-packs.md).

## Files

| File | Purpose |
|---|---|
| `flows.cjs` | The 24 flows and the messages sent to them |
| `run-node-red.cjs` | Runs them in the real runtime; writes `work/node-red.json` |
| `run-litegraph.mjs` | Runs them in LiteGraph with the same node files, and compares |
| `node-red-palette.cjs` | What each pack declares: ports, fields, credentials, and the `RED` calls it makes |
| `author-flows.mjs` | Builds flows in LiteGraph from the generated node list: every core type, a wired flow, the same flow from kept nodes, and every type of the other lists |
| `check-authored.cjs` | Has the real Node-RED load and run those flows; also the optional local-CI step `--nodered` |
| `unreal-edit.mjs` | Moves, unwires and copies nodes in Unreal text and reads it again |

## Run it

The third-party packages go into the git-ignored `work/`. Install scripts stay off. From this folder, with Node 22:

```bash
mkdir -p work && cd work && echo '{"private":true}' > package.json && npm i --ignore-scripts --legacy-peer-deps node-red@4.1.18 node-red-node-random@0.4.1 node-red-contrib-moment@5.0.0 node-red-contrib-influxdb@0.7.0 node-red-contrib-cron-plus@3.2.0 node-red-node-email@5.5.3
```

```bash
node run-node-red.cjs && node run-litegraph.mjs && node node-red-palette.cjs
```

Flows built in LiteGraph, given to Node-RED (needs `bun run build` or `npm run build` first):

```bash
node author-flows.mjs && node check-authored.cjs
```

The checker uses the packs its Node-RED finds in `work/`. Packs in another folder with a `package.json` are given as the second argument: `node check-authored.cjs work <folder>`. It compares the nodes Node-RED refuses to start with the settings LiteGraph reported as missing.

The Unreal samples are the tests of [ueblueprint](https://github.com/barsdeveloper/ueblueprint) (MIT) at `750c821`. Clone it outside this repository, because Jest would run its `*.spec.js` files, and pass the folder that contains it:

```bash
node unreal-edit.mjs <folder with ueblueprint>
```

## Limits

- The packages run with the full rights of the process. Use only packs you trust.
- The flows were written for this check. They cover 20 core node types and two community types; nothing that needs a network, a broker, a file, an account or a dashboard.
- Status, close, subflows, environment variables, stored context and credentials are stubs in the adapter.
