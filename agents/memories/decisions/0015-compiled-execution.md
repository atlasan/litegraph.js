# 0015: Compiled execution of graphs

> **Date** 2026-12-23 · **Kind** decision · **Status** accepted 2026-12-23 · **Base** `LG/dev` @ `d03d7e62`

## Context

The engine spends microseconds per node on work around the node. The same numeric graph as pre-resolved closures runs over 100 times faster ([audit](../../audits/2026-12-23-native-compilation.md)). A prototype, `tools/native/graph-plan.mjs`, gives the engine's exact values on 120 random graphs. Before it became an API, three things needed the user's decision. The [state-of-the-art note](../research/2026-12-23-graph-compilation.md) has the evidence.

## Options

**Where a node type's compiled form lives**

| Option | For | Against |
|---|---|---|
| A. `def.compile.<target>` on the node type (`closure`, `js`, later `glsl`) | One place, works for third-party nodes, matches host contract G | Node authors write the behaviour twice |
| B. A separate table per target, as in the prototype | Core nodes stay untouched | Third-party nodes need a registration call; easy to forget |
| C. Derive it from `onExecute` source | Nothing to write | Needs function source and code strings, breaks under the script lockdown |

**How it is used**

| Option | For | Against |
|---|---|---|
| D. Explicit: `compileGraph(graph)` returns a plan the host steps | Nothing changes for others; visible | The host drives it |
| E. Automatic when a graph is eligible | Free speed | Execution state, hooks and link values change silently |

**Where it ships**

| Option | For | Against |
|---|---|---|
| F. Its own entry, `@litegraph/litegraph/compile` | Core stays small | One more bundle and declaration file |
| G. In core | Simple | Every page pays for it |

## Decision

The user accepted **A, D and F.** A graph with an ineligible node is refused as a whole, with every blocking node and reason, and keeps running on the engine. Compiled runs do not report execution state, call hooks or fill link data; `flush()` writes the values back on request. Every compiled form must pass the differential test against its `onExecute`.

## Consequences

- Speed becomes available to hosts without risk to existing documents.
- Each compiled node type is a second implementation to keep equal. Unreal removed its Blueprint-to-C++ path in 5.0, so the differential test is a condition, not an extra.
- Built-in types keep their forms in the compile entry, not in the core classes, so the core stays small; a form applies only while the type still runs its built-in `onExecute`.
- Events and async nodes stay on the engine at first. Subgraphs compile.
- The JavaScript exporter (X-24) and shader generation (host contract G) use the same declaration.
