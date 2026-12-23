# Built-in node runtime and dependency map

> **Updated** 2026-12-23 · **Kind** reference · **Status** living · **Base** `LG/dev` @ `40e2ac96` (committed compatibility source)

This is a family-level maintenance map, not a claim that every node has been executed. Registration, construction, readiness, execution, and resource cleanup are separate checks.

## Evidence per pack

[`tools/node-inventory.json`](../../../tools/node-inventory.json) records `evidence` for every non-Essential pack and unbundled type: `tested`, `controlled` (stand-ins, or one browser and GPU) or `source-only` (`threejs/*`, `mysql/*`). Its notes name what is not checked. The table below gives the runtime needs of each family. Packs follow needs, not id prefixes: see [the split packs](../../../docs/guide.md#packs-and-missing-nodes).

## Entry points

[`build.py`](../../../build.py) defines the bundle lists. Core contains graph classes and subgraph support; main adds the standard catalog. The Node entry adds `nodejs_network.js`, `process.js`, and `nodejs_sys.js`. Importing the Node entry does not make the browser-dependent members of the standard catalog usable in Node.

Current investigation: Node 22.23.4 observes 247 main types and 265 Node-full types without gl-matrix, and 273 Node-full types with it preloaded. All 273 construct with the reference harness's browser/audio/context stand-ins. Five additional geometry types register only when global LiteGL `GL` is available (also retried on `litegl:ready`). Counts vary by load environment and are not behavioral coverage. The [complete registration matrix](../research/node-authoring-2026-12-06/coverage.md) accounts for 317 distinct literal IDs at 321 sites, including 30 source-only types and nine editor demo IDs, plus dynamic recipes, replacements and the unregistered UDP class. See the [investigation](../research/2026-12-06-node-authoring-investigation.md) for source inspection, deterministic probes and host limits; `npm run docs:nodes` generates the local per-pack reference.

`src/nodes/threejs.js` declares library requirements but is not in the standard build lists (`jquery.js` was removed in Wave 4e; `jquery/select` maps to `html/dom_selector`). Source-file existence does not establish packaged availability.

## Standard catalog

| Families / source | Runtime and dependencies | Evidence / limits |
| --- | --- | --- |
| `graph/*`, data nodes in `basic/*`, `events/*` ([base](../../../src/nodes/base.js), [events](../../../src/nodes/events.js), [subgraph](../../../src/subgraph.js)) | Core data/event operations can run in browser or Node. Individual basic nodes use DOM, downloads, alerts, files, fetch, or user scripts. | Connected execution and nested data/event fixtures pass. The entire basic category is not side-effect-free. |
| `math/*`, `string/*`, `logic/*`, `color/*` ([math](../../../src/nodes/math.js), [strings](../../../src/nodes/strings.js), [logic](../../../src/nodes/logic.js)) | Ordinary arithmetic/string/boolean operations need no external libraries. Formula and loop nodes execute user-controlled logic. | Focused core and tester fixtures pass; generic scenarios do not prove every contract. In-page testing cannot terminate a synchronous loop. |
| `math3d/*`, `geometry/*` ([math3d](../../../src/nodes/math3d.js), [geometry](../../../src/nodes/geometry.js)) | Some split/join operations are plain JavaScript; matrix/quaternion paths require gl-matrix globals; some geometry paths use LiteGL. | Tester loads `editor/js/libs/gl-matrix-min.js`. Runner warns when absent. Pure-node runner checks do not validate 3D/GPU behavior. |
| `widget/*`, `graphics/*`, `input/gamepad` ([interface](../../../src/nodes/interface.js), [graphics](../../../src/nodes/graphics.js), [input](../../../src/nodes/input.js)) | Canvas/DOM/image/video/gamepad APIs; webcam paths need media-device permission and devices. | Slider/toggle/text and canvas interactions have browser evidence. Hardware/media paths remain unverified. |
| `texture/*`, `shader::*`, `fx/*` ([textures](../../../src/nodes/gltextures.js), [shaders](../../../src/nodes/glshaders.js), [effects](../../../src/nodes/glfx.js)) | WebGL context, LiteGL, related globals/assets; some paths use camera/video. | `check:shaders` draws every texture and effect node in Firefox with WebGL 1 and 2, on one GPU. The camera and other GPUs are not covered. |
| `audio/*` ([audio](../../../src/nodes/audio.js)) | Web Audio/AudioContext, assets, and sometimes media-input permissions. Constructors can acquire audio resources. | Device/audio lifecycle and output remain unverified. |
| `midi/*` ([midi](../../../src/nodes/midi.js)) | I/O requires Web MIDI/devices; file/player paths have parser/synth dependencies. Pure event transforms have narrower requirements. | Registration is not a device or playback test. |
| `network/*` ([network](../../../src/nodes/network.js), [Socket.IO](../../../src/nodes/libraries/socketio.js)) | WebSocket, XMLHttpRequest/fetch, WebRTC, Socket.IO and endpoints; host API availability differs. | Named server-side loopback paths below are covered; external services and browser WebRTC remain unverified. |
| `html/*` ([html](../../../src/nodes/html.js)) | DOM; overlay nodes also need an attached graph canvas. | HTML/JSON overlay disposal, reinsertion, visibility and scaling have fixtures/browser evidence. Other DOM actions need node-specific checks. |
| `objects/*`, `libraries/*`, `litegraph/*`, and the `tree` display of `basic/watch` ([objects](../../../src/nodes/objects.js), [libraries](../../../src/nodes/libraries.js), [watch](../../../src/nodes/watch.js), [introspection](../../../src/nodes/litegraph_nodes.js)) | Supplied objects, namespaces, host graph/editor state and dynamic libraries; some paths invoke arbitrary callbacks or manipulate DOM. | Library callback/Promise ownership, search invalidation/empty success, registration aliases and accepted selector edits have fixtures. Introspection live references, callback phases and recursive-step guards are tested. Arbitrary supplied objects/modules are not covered. |

## Node base contracts

`src/lgraphnode.js` owns guarded slot readers, property normalization/veto and linked/local/property precedence; `test/node-base-contracts.test.js` covers invalid indices, detached nodes, strict boolean connection predicates, wired undefined and saved fallback restoration. The Basics pack in `src/nodes/base.js` supplies actionable descriptions/usage and explicit Length/Not classes. The same suite covers number options, persistent/nonpersistent array edits and save/load, stale outputs and shallow comparison complements. See the [authoring contracts](../../../docs/guide.md#node-authoring-contracts) and [remaining stages](../../plans/2026-12-06-node-base.md); async/browser behaviors have not been comprehensively verified by these checks.

The [Basics lifecycle checks](../../../test/basics-lifecycle.test.js) exercise Script permission, widget edit acceptance, File supersession and dropped Blob decoding, Watch display inspection, Console payloads and browser-action disposal. Watch text display behavior lives in `base.js` and the tree extension in `watch.js` owns its viewer per instance. See the [implementation record](../../executions/2026-12-06-basics-lifecycle.md).

File stores drop identity as `properties.dropped_file` with an empty `url`. Its bytes and request state live on the instance. Its constructor opts out of automatic per-turn status and publishes its own messages through the existing execution-state protocol. [File persistence and status record](../../executions/2026-12-06-file-persistence-and-status.md)

The Events pass includes the 13 `events/*` registrations and `basic/data_store` in `src/nodes/events.js`. [Events audit](../../audits/2026-12-06-events-authoring.md) [Events regression tests](../../../test/events-authoring.test.js)

The Logic pass covers all 10 `logic/*` registrations in `src/nodes/logic.js`. It distinguishes data and execution ports for selectors and boolean operations, and guards malformed loop ranges and invocations. [Logic audit](../../audits/2026-12-06-logic-authoring.md) [Logic regressions](../../../test/logic-authoring.test.js)

The Math pass covers 24 `math/*` registrations in `src/nodes/math.js`. The Math3D pass covers 21 types in `src/nodes/math3d.js`, six of them vector helpers that need no gl-matrix. Eight need gl-matrix loaded before the bundle; they do not register later. The two Euler input nodes support both the bundled gl-matrix and LiteGL signatures while preserving their host rotation order. Quaternion-to-Euler still needs a host `quat.toEuler` helper. [Math3D audit](../../audits/2026-12-06-math3d-authoring.md) [Math3D regressions](../../../test/math3d-authoring.test.js) [Math audit](../../audits/2026-12-06-math-authoring.md) [Math regressions](../../../test/math-authoring.test.js)

The Geometry pass covers seven eagerly registered types and five deferred LiteGL types in `src/nodes/geometry.js`. Plain gl-matrix is sufficient for the tested instance and transform math. Mesh conversion has a CPU-buffer fixture and late registration is covered separately. [Geometry audit](../../audits/2026-12-06-geometry-authoring.md) [Geometry tests](../../../test/geometry-authoring.test.js)

The Strings pass covers all eight `string/*` registrations in `src/nodes/strings.js`. They use named classes with the original ports and saved defaults. [Strings audit](../../audits/2026-12-07-strings-authoring.md) [Strings tests](../../../test/strings-authoring.test.js)

The Objects pass covers all ten `objects/*` registrations in `src/nodes/objects.js`. Evaluate honours the script gate, Method Widget discards disconnected receivers, and JSON Editor+ uses own-data paths. Set Property still mutates its source and Merge retains a shared result. [Objects audit](../../audits/2026-12-07-objects-authoring.md) [Objects tests](../../../test/objects-authoring.test.js)

The Graphics pass covers the ten `graphics/*` registrations in `src/nodes/graphics.js`. Image and Video release replaced media, Webcam owns its pending permission request and capture tracks, and Draw Image and Draw Rectangle preserve shared context settings. Fade, Crop and Canvas reuse their output canvases. [Graphics audit](../../audits/2026-12-07-graphics-authoring.md) [Graphics tests](../../../test/graphics-authoring.test.js)

Palette is the only `color/*` registration and has its own pack, `litegraph/color`, in `src/nodes/graphics.js`. It evaluates RGB stops without browser APIs. `Color` is a fresh array and the legacy `Hex` slot publishes CSS rgba text. [Color audit](../../audits/2026-12-07-color-authoring.md) [Color tests](../../../test/color-authoring.test.js)

Gamepad is the only `input/*` registration. It polls the host Gamepad API per scheduled step, publishes neutral data when the API or device is unavailable and derives button edges from successive samples. It preserves the numeric hat masks and per-node stick buffers. [Input audit](../../audits/2026-12-07-input-authoring.md) [Input tests](../../../test/input-authoring.test.js)

The MIDI pass covers all 12 `midi/*` registrations in `src/nodes/midi.js`. Device input shares and releases host port subscriptions. Message generation and transformation preserve channel information, and MIDI File discards superseded loads. File parsing and synthesis require host libraries. [MIDI audit](../../audits/2026-12-07-midi-authoring.md) [MIDI tests](../../../test/midi-authoring.test.js)

The Audio pass covers 15 active `audio/*` registrations in `src/nodes/audio.js`. Native routes are tracked by graph link and shared native endpoint pair. Sources own their load and capture lifecycle. Audio Script is gated by `LiteGraph.allow_scripts` and uses passthrough while disabled. WaveShaper remains unregistered. [Audio audit](../../audits/2026-12-07-audio-authoring.md) [Audio tests](../../../test/audio-authoring.test.js)

The Network pass covers the nine `network/*` registrations and the separately loaded `browser/network/osc_client`. Browser clients own their current connection or request. The Node listeners use `BaseServer` for retries, endpoint rebinding and asynchronous teardown. [Network audit](../../audits/2026-12-07-network-authoring.md) [Network tests](../../../test/network-authoring.test.js)

The HTML pass covers all 12 `html/*` registrations in `src/nodes/html.js`. Overlays preserve unchanged DOM content. Json View escapes display data, while explicit markup nodes render trusted HTML. Event handles keep their existing shape and the listener node owns cleanup. [HTML audit](../../audits/2026-12-07-html-authoring.md) [HTML tests](../../../test/html-lifecycle.test.js)

The Interface pass covers the ten `widget/*` registrations of 2026-12-07 in `src/nodes/interface.js`; `widget/color` (2026-12-19) was added after it. Number, Knob and H.Slider use saved properties and canvas pointer gestures. Bound controls read incoming widget values separately from local settings. [Interface audit](../../audits/2026-12-07-interface-authoring.md) [Interface tests](../../../test/interface-nodes.test.js)

The Watch pack contributes the Tree display for `basic/watch` and the automatic `watch/value` replacement. Tree samples bounded snapshots, tracks expansion for the editor session and requests redraw after interaction. [Watch audit](../../audits/2026-12-07-watch-authoring.md) [Watch tests](../../../test/watch-tree.test.js)

The WebGL Textures pass covers 40 registrations in `gltextures.js`. Texture opens browser file drops with a per-node reader; the GPU texture stays transient and the saved workflow retains the existing name field. Downsample retains its published pool allocation through the next render and releases scratch allocations even if rendering fails. [WebGL Textures audit](../../audits/2026-12-07-webgl-textures-authoring.md) [WebGL guard and regression tests](../../../tools/tests/webgl-guard.test.mjs)

The WebGL FX pass covers the four active registrations in `glfx.js` and the shared target callers in `gltextures.js`. A render destination that aliases a sampler uses a temporary texture and copies back after the shader finishes. Texture nodes keep borrowed reuse targets out of their owned copy cache. [WebGL FX audit](../../audits/2026-12-07-webgl-fx-authoring.md)

The ShaderGraph integration preserves dynamic Uniform/socket identities and legacy Step links while fixing signature/stage/cubemap code generation. `LGShaderContext.dispose` and the shader node's configure/remove cleanup own programs/targets; inputs remain borrowed. `vendor/litegl.js` owns context generations/reserved-cache recovery and original-context, idempotent Shader/Texture/FBO disposal. Older host-provided LiteGL is supported by a catalog cleanup/caching adapter. See [shader contracts](../../../tools/tests/shader-graph.test.mjs), [LiteGL ownership tests](../../../tools/tests/litegl.test.mjs), `npm run check:shaders`, [public GPU contract](../../../docs/guide.md#shader-graphs-and-gpu-ownership) and [actual host/N18 acceptance](../../executions/2026-12-10-shader-integration.md). Normal-context pixels, native restoration, codegen-only hosts and external devices are separate checks.

## Node-only additions

Source: [network nodes](../../../src/nodes/nodejs_only/nodejs_network.js), [process info](../../../src/nodes/nodejs_only/process.js), [system nodes](../../../src/nodes/nodejs_only/nodejs_sys.js).

| Types | Required modules / platform | Evidence and outstanding work |
| --- | --- | --- |
| `sys/processInfo` (was `server/process/NodeProcessInfo`) | Node `os` | Now awaits `os` before reading it, exposes an object output and refreshes it during execution. Real Node fixture validates output shape. |
| `sys/info` | `os`, native `diskusage`, `node-os-utils` | Controlled stale-observation fixtures pass; native bindings are not built by `npm ci --ignore-scripts`, so full native system-info operation remains unverified. |
| `sys/processList` | `ps-list` | Controlled overlap/empty-result/removal fixtures pass; platform-specific enumeration remains unverified. |
| `sys/runCommand`, `sys/processControl` | `child_process` | Controlled direct-child ownership, linked false/zero, publish-before-event, actual-close replacement and detach cases pass. No live command-control actions or process-tree/forced-kill guarantee. |
| `sys/fileRead`, `sys/fileWrite`, `sys/fileDelete`, `sys/fileExists`, `sys/fileList` | `fs` | File-read uses a disposable fixture. That does not establish coverage of all mutations. |
| `sys/log` | `fs`, `chalk` | Controlled structured formatting, cyclic values, full file-write payload and event publication pass. No real log file was written. |
| `sys/serviceManager`, `sys/serviceList` | Manager: Windows `node-windows`, Linux `node-linux-systemd`; List: built-in `child_process`, optional Windows adapter | Platform selection precedes dependency loading; binding follows readiness. Controlled adapters verify ordering/failure without controlling services. `node-linux-systemd` is registered but absent from package dependencies. Unsupported platforms reject readiness; macOS is not a supported systemd adapter target. Live adapter APIs/actions remain unverified. |
| `network/server/websocket` (was `server/network/websocketserver`) | `ws` | Loopback connections, stop/restart, cleanup and immediate port reuse after worker acknowledgment pass. |
| `network/server/socketio` (was `nodejs/network/SocketIO_server`) | `socket.io` | Distinct client/server constructor registration covered; broader behavior remains unverified. |
| `network/server/osc_bridge`, `network/server/osc` (were `nodejs/network/osc_bridge`, `nodejs/network/OSC_server`) | `osc-js`; bridge also declares `ws` | Constructor/BridgePlugin availability covered; OSC traffic remains unverified. |
| `network/server/udp` (was `nodejs/network/UDP_server`) | `dgram` | Loopback reception, configured host binding and socket cleanup covered. |

## Readiness interpretation

Nodes declaring `runtime` reject incompatible environments through `ready` before loading dependencies; fixtures verify this for process-info and service nodes with browser globals. Undeclared legacy browser dependencies can still throw during construction, causing `createNode` to return null or throw under its configured error policy. Awaiting readiness cannot recover a constructor that never returned a node.

Reproduce the actual constructor/execution path before adding runtime support. Supply real APIs rather than stubs that only make readiness green. Next catalog work: per-node capability metadata, constructor-side resource review, and focused fixtures for the unverified rows above. Hardware/native/external-service checks remain distinct from deterministic core and loopback checks.

## Network host compatibility

`src/nodes/network.js` retains Promise-returning `handleOffer`/`handleAnswer` adapters over `applyDescription`; identical queued descriptions are shared, error/owner checks stay on the common path, and ICE gathering still owns output publication. Channel binding tracks the previously bound channel independently of the public `dataChannel` field so legacy host assignment followed by `setupDataChannel()` releases the former channel.

`network/websocket.registerObjectDecoder` stores trusted per-node converters in a module-private WeakMap. Only type-1 own-marker payloads use them; there is no constructor-namespace lookup or saved callback configuration. Exact host registrations override built-ins; failures or async results use original data with a once-per-registration diagnostic. Stop retains registrations; removal clears them; clone/load does not restore them. `test/network-compatibility.test.js` covers old calls, queued completion, stale success/error, channel ownership, fallback, isolation, disposal and data-before-event ordering. `tools/types/consumer.mts` / `.cts` exercise the type-only catalog interfaces. Native external peers, TURN and hosted services remain outside those deterministic fixtures.

## Gamepad metadata and lifecycle compatibility

`src/nodes/input.js` keeps historical host metadata on the registered Gamepad constructor independently from its native sampling tables. `buttons` is the old 13-entry label list ending in home, not a 17-entry native-index lookup; `mapping_array`/`mapping` cover the first 12 names. `zero` is a host-visible neutral Float32Array, never a shared mutable runtime axis buffer. Hat constants keep their historical bits. Catalog consumers can use the type-only `GamepadInputConstructor`; no constructor runtime export is added. `test/input-authoring.test.js` checks exact table meanings, native sampling isolation and saved optional output/link identity. Physical controllers remain an external acceptance check.

The [result/session ledger](../../plans/2026-12-10-node-base-result-session-ledger.md) and [phase guide](../../../docs/guide.md#results-and-resource-phases) distinguish held values, current-source results, readiness, configure, Start, Stop and removal. Current defaults are characterized, not newly approved historical policy. The [follow-up execution](../../executions/2026-12-10-node-base-follow-up.md) identifies the earlier parallel shader snapshot and host limits; the later [integration](../../executions/2026-12-10-shader-integration.md) verifies native recovery and actual N18 migration; source tests, native GPU probes and patched/unpatched host acceptance are separate evidence.


## Remaining-family closure

The [closure record](../../executions/2026-12-11-node-base-closure.md) and [audit](../../audits/2026-12-11-node-base-closure.md) complete the packaged-family review. `src/subgraph.js` uses an internal resource-only detach seam for shader/Sys owners: ordinary Stop remains distinct, disabled descendants are visited, async cleanup is tracked, and saved graph interfaces remain intact. Existing authoring, linked/function/definition, editing and promotion suites remain the primary graph-contract coverage; native WebGL verifies containing-subgraph resource disposal and reinsertion. Sys constructor ports/types/defaults are frozen separately at the pre-review dev commit.

Published component/source and host revisions are linked in the [checkpoint ledger](../../executions/2026-12-11-node-base-publication.md).

## Versioned session/output semantics

`src/lgraph.js` owns `litegraph_compatibility` marker validation/adoption and resource-only owner disposal; `src/lgraphnode.js` preserves effective per-node profiles. `src/graphloader.js` keeps the namespaced marker while dropping runtime resolver/default fields. Network implements legacy Stop persistence; Logic/Objects/Image implement bounded historical holds. Image owns its retained completed frame until execution/removal. See decisions [0011](../decisions/0011-session-lifetime-compatibility.md), [0012](../decisions/0012-output-retention-compatibility.md) and the [guide](../../../docs/guide.md#versioned-session-and-retention-policies-0183-rc0). The migration tool is dry-run by default; known historical examples have metadata-only adoption with byte fingerprints.

The Node Sys Log formatter in `src/nodes/nodejs_only/nodejs_sys.js` guards ancestor cycles before native serialization; `tools/tests/sys-compatibility.test.mjs` preserves shared-reference and `toJSON` formatting on Node/Bun.

Kept configuration and full clear share `LGraph._retireNodes()` in `src/lgraph.js`; retirement clears node ownership/indexes while tracked cleanup remains observable. `test/kept-configure.test.js` covers identity reuse, preserved graph-level state, descendants, failure, refusal and pending-start cancellation.
