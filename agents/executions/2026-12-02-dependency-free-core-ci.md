# Dependency-free core release checks

> **Date** 2026-12-02 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `6332609f`

The 0.18.1 dependency-free core changes passed full local CI in a clean clone. Run `LG_BROWSER_SMOKE=require bun tools/ci/ci.mjs 6332609f --full` to reproduce the check. The generated report is in `.lg/ci/runs/6332609-20261202T202858Z/report.md`.

```text
Local-CI: pass 6332609 node22.23.4 jest 1211/1211 int 185/185 browser 25/25 execution parity 5/5 snapshot ok audit 0 pack bun 11/11, node 11/11 comfy 79/79 bun 185/185
```

The packed install omitted optional dependencies and contained only LiteGraph. Both ESM and CommonJS consumers on Bun and Node registered custom nodes, delivered a value, saved and reopened the graph, and continued executing after a missing Dagre integration reported its installation command. Firefox was required for this Linux run.

See [decision 0010](../memories/decisions/0010-dependency-free-core.md) for the compatibility and dependency maintenance policy.
