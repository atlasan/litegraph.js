# 0015: Invalid-data policy, and JSON Parse in new graphs

> **Date** 2026-12-23 · **Kind** decision · **Status** accepted (with the [node baseline plan](../../plans/2026-12-22-node-baseline.md#invalid-data)); replaces the JSON Parse part of [0012](0012-output-retention-compatibility.md) for new nodes

## Context

JSON Parse kept its last object after malformed text and said nothing, so a graph went on with stale data. [0012](0012-output-retention-compatibility.md) kept that contract for existing graphs. The accepted node baseline plan asks for explicit recovery by default, with a fallback and a strict choice, and for old graphs to change only on request.

## Decision

- **Three policies:** `recover` (default), `fallback` and `stop`. The node, the graph, the host and a setting can choose, in that order, within what the host allows.
- **Separate from `config.on_error`.** That covers exceptions in node code. `stop` stops the graph under every `on_error`, because a strict graph that carries on is not strict.
- **Missing is not invalid.** `null` and `undefined` mean the node is waiting.
- **Values are never reported,** only their type or a position. Data can be private and diagnostics can leave the machine.
- **The saved property is the marker.** A JSON Parse saved without `on_invalid` loads as `keep` and saves that. No document version is needed, and loading twice changes nothing.
- **Upgrades are explicit:** `static upgrades`, `graph.upgradeNodes()` and a node menu entry.

## Consequences

- Host code that creates `basic/jsonparse` gets the new default. `on_invalid: "keep"` restores the old behavior.
- A host that allows only some policies also overrides `keep`, so an old node then follows the host.
- Script and File keep their contracts from 0012. Each family adopts the policy when it is reviewed.
