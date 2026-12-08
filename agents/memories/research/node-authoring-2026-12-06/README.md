# Node-authoring investigation evidence

> **Date** 2026-12-06 · **Kind** research evidence · **Status** final (bounded investigation) · **Base** `LG/dev_node_base` @ `921b9047` plus existing node-base work

[Investigation](../2026-12-06-node-authoring-investigation.md) · [Proposal](../../../plans/2026-12-06-node-authoring.md)

| Artifact | Purpose |
|---|---|
| [Coverage matrix](coverage.md) | All literal types/sites, dynamic recipes, replacements, source-only/unregistered implementations, host boundaries and fixture leads |
| [Inventory](inventory.json) | Machine-readable current registry, construction, capabilities, execution metadata, ports/properties and exact test/example references |
| [Inventory instrument](inventory.mjs) | AST source scan plus existing reference-harness construction; uses existing espree development dependency |
| [Characterization instrument](characterize.mjs) / [observations](characterize.json) | Source-level edit, hydration, request order, permission, console, display, removal and status probes |
| [Worked examples](examples.mjs) / [result](examples-result.json) | Five new-node sketches with deterministic connected-graph/assertion harness |

From repository root, Node 22:

```sh
npm run build
node agents/memories/research/node-authoring-2026-12-06/inventory.mjs
node agents/memories/research/node-authoring-2026-12-06/characterize.mjs
node agents/memories/research/node-authoring-2026-12-06/examples.mjs
```

The first two instruments update their adjacent JSON. The example harness prints its result. These are research instruments, not shipped node packs or additions to the test gate. Inventory source indexing, stubbed construction, connected deterministic checks and real browser/host checks are distinct. See the investigation's method and run record before drawing coverage conclusions. The human coverage matrix is reviewed separately when registrations change.
