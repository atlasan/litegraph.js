# Node-base compatibility review evidence

> **Date** 2026-12-08 · **Kind** audit evidence · **Status** final (bounded) · **Base** `LG/dev` @ `46e86409`

[Audit](../../../audits/2026-12-08-node-base-compatibility.md) · [Proposal](../../../plans/2026-12-08-node-base-compatibility.md) · [Comparison observations](comparison.json)

- `snapshot.mjs` accepts a checkout/snapshot root and output JSON path. It reads a **fresh** `.lg/local-build/build/litegraph_nodejs.full.js`, loads gl-matrix and uses the existing reference harness to construct the catalog. Construction stand-ins do not prove host operation. The snapshot includes default ports, optional-port menus, modes, sizes, connection coordinates, widgets and reflection leads.
- `behavior.mjs` accepts a root containing `src/`. It prints bounded JSON for a fake WebSocket packet, class/helper availability, a loaded historical Script C output, File setter scheduling and Text layout. It uses no real endpoint or hardware. Node-local changes affect only disposable instances.
- `comparison.json` stores the reviewed deltas and bounded observations rather than full local logs or nondeterministic UUIDs. Own-prototype member differences require following inheritance before classifying a removed API.

Reproduce from repository root with Node 22 and existing development dependencies:

```sh
review_root=$(mktemp -d)
mkdir "$review_root/before" "$review_root/after"
git archive c19e52f4 src vendor package.json build.py README.md LICENSE css | tar -x -C "$review_root/before"
git archive 46e86409 src vendor package.json build.py README.md LICENSE css | tar -x -C "$review_root/after"
ln -s "$PWD/node_modules" "$review_root/before/node_modules"
ln -s "$PWD/node_modules" "$review_root/after/node_modules"
python3 "$review_root/before/build.py" --no-minify --no-prettify
python3 "$review_root/after/build.py" --no-minify --no-prettify
node agents/executions/evidence/2026-12-08-node-base-compatibility/snapshot.mjs "$review_root/before" "$review_root/before.json"
node agents/executions/evidence/2026-12-08-node-base-compatibility/snapshot.mjs "$review_root/after" "$review_root/after.json"
node agents/executions/evidence/2026-12-08-node-base-compatibility/behavior.mjs "$review_root/before"
node agents/executions/evidence/2026-12-08-node-base-compatibility/behavior.mjs "$review_root/after"
```

Build/package copying needs the small supporting README/LICENSE/css files as well as sources. The fast snapshot build is not the minified 12-artifact validation gate. Do not compare stale local bundles after a branch switch or source merge.

Focused source checks used:

```sh
npm test -- --runInBand test/node-base-contracts.test.js test/basics-lifecycle.test.js test/events-authoring.test.js test/logic-authoring.test.js test/math-authoring.test.js test/math3d-authoring.test.js test/geometry-authoring.test.js test/strings-authoring.test.js test/objects-authoring.test.js test/interface-nodes.test.js test/input-authoring.test.js test/network-authoring.test.js test/audio-authoring.test.js test/midi-authoring.test.js test/graphics-authoring.test.js test/watch-tree.test.js
```

Result: 16 suites, 148 tests passed. This checks current correctness assertions; only the comparative probes establish before/after observations. Historical full integration CI remains in its dated execution record.
