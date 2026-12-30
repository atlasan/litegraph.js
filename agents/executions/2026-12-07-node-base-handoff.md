# Node base unification handoff

> **Date** 2026-12-07 · **Kind** execution · **Status** checkpoint · **Base** `LG/dev_node_base` @ `921b9047` · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

The track establishes a common way to author and review nodes while preserving saved workflows. Each pass keeps persisted identities, ports, properties and execution modes where they already work. The runtime changes address demonstrated failures in routing, stale outputs, editing, resource lifetime or rendering. The [coverage matrix](../memories/research/node-authoring-2026-12-06/coverage.md) describes the original inventory. The [runtime catalog](../memories/codebase/node-runtime-catalog.md) describes the resulting implementation and its verification limits.

## What landed and why

| Part | Changes and rationale |
|---|---|
| Authoring investigation | Recorded registration and fixture coverage, behavioral probes and worked examples so future nodes can follow the same input, property, action, persistence and resource contracts. [Investigation](../memories/research/2026-12-06-node-authoring-investigation.md) |
| Shared API, Basics and Watch | Guarded slot reads and made widget and dialog edits use accepted values. File rejects old completions, owns its status and asks for a re-drop after reopening. Script checks permission at compile and execution time. Console keeps action payloads opt-in. Watch uses bounded, getter-free inspection, updates while stopped on connection changes and preserves the legacy Tree migration. [Shared API](2026-12-06-node-base.md) · [Basics lifecycle](2026-12-06-basics-lifecycle.md) · [File persistence](2026-12-06-file-persistence-and-status.md) · [Watch](2026-12-07-watch-authoring.md) |
| Flow, computation and data | Reviewed Events, Logic, Math, Math3D, Geometry, Strings and Objects. Routing and outputs now reflect the current invocation or input. Timing, loop bounds, scalar/vector handling, geometry revisions and object ownership have focused regression coverage. [Category records](README.md) |
| Browser and host nodes | Reviewed Graphics, Color, Input, MIDI, Audio, Network, HTML and Interface. Fixed ownership of subscriptions, media and sockets, publication order, saved fallbacks, canvas edits and DOM lifetimes. [Category records](README.md) |
| WebGL Textures and FX | Fixed native file drops, output freshness, saved Color fallback and texture pool lifetime. Texture and FX passes use temporary storage when an input aliases the destination. Texture reuse keeps the current output identity and FX keeps its existing copy behavior. [Textures](2026-12-07-webgl-textures-authoring.md) · [FX](2026-12-07-webgl-fx-authoring.md) |

## What remains

| Work | Where to resume |
|---|---|
| WebGL shader graphs | Review `src/nodes/glshaders.js` next. Verify saved shader graphs, dynamic socket identity, uniform updates, compilation diagnostics and host material templates under WebGL 1 and 2. |
| Remaining packaged families | Review Libraries, LiteGraph introspection, Node process/system and the graph-specific contracts in `src/subgraph.js`. Classify source-only families and host-specific recipes separately using the registration matrix. |
| Shared edit and hydration policy | Measure actual host observers before changing property notification timing or the precedence of restored properties, widgets and bindings. The current fixes preserve the shared setter and correct the affected editor paths. [Lifecycle plan](../plans/2026-12-06-node-base-lifecycle.md#risks-and-open-questions) |
| Async and saved-value policy | File owns its status through the existing protocol. Broader async call-scope rules, a persistent host file asset resolver, File last-success retention and Script error-output defaults need separate compatibility decisions. Existing Console output remains the default. |
| Acceptance coverage | Exercise physical MIDI and controllers, microphone/camera access, audible audio playback, external services and browser WebRTC signaling. Verify geometry draws with the actual host camera, WebGL context restoration, and the WebGLStudio and nunuStudio host suites. Extend coverage for other GPU nodes beyond the measured texture and FX fixtures. |
| Integration | Once a merge is requested, run the repository's clean-clone gate against the intended integration ref. The track is a checkpoint and has its own category audits and execution records. [Repository workflow](../../docs/development.md#local-ci) |

## Verification

Each code commit passed `npm run check` on its cumulative snapshot before it was committed. The gate also ran lint, the 12 local builds, strict type consumers, and the package and classic-script checks.

| Part | Commit | Verification |
|---|---|---|
| Authoring investigation | `c19e52f4` | Research and documentation checkpoint |
| Shared API, Basics and Watch | `cc523800` | 1,257 Jest tests, 46 snapshots, 185 integration tests, 34/34 Firefox smoke checks, 5/5 browser and Node parity cases |
| Flow, computation and data | `3a7fcd82` | 1,322 Jest tests, 46 snapshots, 185 integration tests, 34/34 Firefox smoke checks, 5/5 browser and Node parity cases |
| Browser and host nodes | `ff7b82fe` | 1,368 Jest tests, 46 snapshots, 187 integration tests, 34/34 Firefox smoke checks, 5/5 browser and Node parity cases |
| WebGL Textures and FX | `47716746` | 1,368 Jest tests, 46 snapshots, 194 integration tests, 34/34 Firefox smoke checks, 5/5 browser and Node parity cases |

The category records describe focused browser probes, including restored Watch interactions and WebGL readback in both context versions.
