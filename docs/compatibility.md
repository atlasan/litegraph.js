# Compatibility charter

What this library stays compatible with, how far, and how a change that touches compatibility is made. The scope is set by [decision 0008](../agents/memories/decisions/0008-legacy-compatibility-scope.md); the execution side by [decision 0002](../agents/memories/decisions/0002-execution-models.md) and the mode numbers by [decision 0004](../agents/memories/decisions/0004-mode-4-bypass.md).

## Targets

| Target | What is kept | How it is checked |
|---|---|---|
| **This library's API** (`@litegraph/litegraph`, ESM and CJS entries) | Every exported name and documented behaviour within a minor version; changes go through deprecation (below) | `check:types` (strict consumers, export parity), `check:build`, Jest and the integration tests |
| **Bun and Node.js** | Bun is the preferred app and script runner; Node.js 22 remains supported. Public ESM and CJS entries, graph execution, the editor, runner and launcher work on both, within each node's declared runtime and platform requirements. | `bun run check` covers the Node-based gate; `bun run check:bun` covers native Bun integration and the launcher. Local CI `--bun` uses per-file isolation and fails on errors. [Runtime checks](development.md#setup) |
| **Saved documents of this library** | Every document saved by an earlier version loads. Version markers (`litegraph_version`, `litegraph_modes`, `config.execution`) decide how it is read, and migrations run on load (`LGraph.migrateModes`, node-type replacement mappings) | The examples test, the migration tests, `tools/migrate-modes.mjs --check`, and a document with one node of every type as 0.18.3-rc.4 saved it (`tools/tests/node-documents.test.mjs`) |
| **The original LiteGraph API** (jagenjo's, up to 0.4-era projects) | The [legacy editor](getting-started.md#the-apps-in-this-repository) uses the upstream 0.4 workflow runtime. For embedded hosts, the [classic browser script](development.md#classic-browser-script) exposes the legacy globals verified against WebGLStudio, the `onX` callback properties, and old execution behaviour through the `legacy` execution model. Old behaviour beyond that (quirks, bugs since fixed) is **not** reproduced | The browser editor check, `legacy` golden snapshots, `npm run check:classic`, and WebGLStudio’s downstream fixtures |
| **ComfyUI workflows** (schema 0.4 and version 1) | As foreign nodes through the [interop module](guide.md#graphs-of-other-node-editors), or as the graph itself through the `comfy_interop` extension: subgraph definitions (`definitions.subgraphs`), reroutes, mode numbers 0–4, groups. ComfyUI's backend semantics (prompt execution, Python node types) are out of scope | The ComfyUI probes in the git-ignored, local `experiments/comfy-interop/`, run by `npm run ci:local -- <ref> --comfy` (skipped when absent), and the interop Jest tests |
| **nunuStudio** | ESM integration on three.js r187. Supports the earlier `LiteGraphScript` object, scene UUID bindings, and host-driven execution. | A prototype-format project fixture covers edit, Play and Stop, save/reopen, and export. See the [current dev and N18 compatibility verification](../agents/executions/2026-12-10-shader-integration.md), [earlier host verification](../agents/executions/2026-11-27-nunustudio-litegraph.md) and [editor integration plan](../agents/plans/2026-11-27-legacy-projects-and-editor-integration.md). |
| **WebGLStudio** | Full compatibility with the legacy host is the goal, including the globals, callbacks and execution behaviour its existing projects depend on. Export to the bundled runtime is a separate planned contract for the supported subset. | The browser comparison verifies the same saved fixtures with both builds, including graph editing, logic and FX execution, material shader compilation and round-trip, and standalone playback from an offline ZIP. Existing project coverage expands as shareable fixtures become available. [Editor integration plan](../agents/plans/2026-11-27-legacy-projects-and-editor-integration.md). |
| **Other legacy hosts** | The original-API target above applies. | Add host fixtures as integrations are evaluated. |

For source references and opt-in comparisons with downstream projects and forks, see the [ecosystem guide](ecosystem.md#optional-checks).

The ESM and CommonJS `./core` entries support custom graph execution and persistence with zero third-party runtime dependencies. Optional integrations load on demand. See [decision 0010](../agents/memories/decisions/0010-dependency-free-core.md).

## Package baseline

On Linux, `f5c5437` passed full local CI. A separate comparison with `v0.18.0-dev.2` found all 17 package export paths and all previous runtime export names across the 12 bundles. The existing `./core` entry keeps its ESM, CommonJS and TypeScript contract, including canvas exports. Headless support was added as a separate entry, `./headless` (Unreleased). [CI baseline and remaining coverage](../agents/plans/roadmap.md#integration-baseline)

## Built-in nodes

- **Saved nodes** keep their type, slots, wires, values, size and results. Every type of 0.18.3-rc.4 is checked: a graph with all 275 loads, saves without a loss, and saves the same again. With and without a browser, and with every pack switched off.
- **Changed behavior is offered, not applied.** A saved JSON Parse keeps its last result after bad text until you choose **Upgrade** in the node menu or call `graph.upgradeNodes()`. Applying upgrades twice changes nothing more.
- **Going back:** 0.18.3-rc.4 opened a graph with all types saved by this version and kept every node, value and wire. It resets the size of a JSON editor node, which this version no longer does. Types added since then show as missing there and keep their data.
- **Browser and Node.js:** the 140 types whose result follows from their inputs give the same results in Firefox and Node.js. The last digits of functions such as `sin` may differ between engines.
- **One version per page or process.** All bundles share one global `LiteGraph`. Loading this version after an older one stops with an error that names the older version.

## What is not verified

A check that did not run is not evidence of support. The [inventory](../tools/node-inventory.json) has the details per pack.

| What | Checked with | Not checked |
|---|---|---|
| `litegraph/gltextures`, `litegraph/glshaders`, `litegraph/glfx` | Drawing in WebGL 1 and 2, on one Firefox and one GPU | Other browsers and GPUs, a camera as texture |
| `litegraph/geometry` | Geometry data | Drawing, which needs camera matrices from the host |
| `litegraph/graphics` | Images and canvases | A real camera, video playback |
| `litegraph/audio` | A stand-in for Web Audio | Audible output, a real microphone |
| `litegraph/midi`, `litegraph/input` | Stand-ins | Real MIDI devices, synthesizers and game controllers |
| `litegraph/browser` | Stand-ins | A real download and alert dialog |
| `litegraph/network`, `litegraph/socketio`, `litegraph/libraries` | Servers on the same computer, or stand-ins | WebRTC between browsers, TURN, hosted Socket.IO servers, the library CDN |
| `litegraph/nodejs-network`, `litegraph/nodejs-sys` | WebSocket and UDP on the same computer; stand-ins for services and system facts | OSC traffic, real services and process lists |
| Device sensors and the OSC client, in no bundle | Stand-ins | Real sensors, OSC traffic |
| `threejs/*`, `mysql/*`, in no bundle | Nothing | Everything |

Browser checks run in Firefox on Linux. Chrome, Safari, Edge, mobile browsers, Windows and macOS are not part of the checks.

## Rules for changes

1. **Deprecate, don't break.** A name or behaviour being replaced keeps working, logs once per process when used, and is listed in `CHANGES.md` with its replacement. Removal needs its own decision; `legacy` and the deprecated execution flags have **no removal date** (decision 0008).
2. **Prefer a setting to a switch.** When a stricter or different behaviour is wanted, add it behind a named setting (for example `LiteGraph.Hooks.StrictHandled`, decision 0007), and name that setting in every warning or refusal it causes.
3. **Documents carry their semantics.** A change in how saved data is read adds a marker and a migration on load, never a silent reinterpretation. Files a marker cannot classify get a setting (`LiteGraph.Compat.*`) and a rewrite tool.
4. **Use the constants.** Code and docs use `LiteGraph.BYPASS`, `LiteGraph.ON_REQUEST` and the other constants, never their numbers.
5. **Present the trade-off; the human decides.** A compatibility cost (a renumbering, a behaviour change for new graphs, a dropped target) is written down with its options in a plan or decision record and decided by the maintainer, as decisions 0002, 0004 and 0008 were.
6. **Every target has a check.** A target without an automated check is marked *planned* in the table above until it gets one.

## Upgrade notes

Each release's upgrade notes are at the top of its section in [CHANGES.md](../CHANGES.md).


The historical node-base stabilization is documented in the [closure audit](../agents/audits/2026-12-11-node-base-closure.md) and [verification record](../agents/executions/2026-12-11-node-base-closure.md). Narrow host adapters preserve supported older call shapes. Session/output alternatives discussed as proposals in those dated records were subsequently settled by accepted decisions 0011/0012 and implemented as explicit versioned policies. The [nunuStudio integration provenance](https://github.com/atlasan/nunuStudio_LiteGraph/blob/v0.18.3-rc.1/source/lib/litegraph/COMPATIBILITY.md) cross-links this charter; use exact revisions and bundle hashes for acceptance.

The shared `node-base-compat-2026-12-11` integration checkpoint links exact source and host revisions through the [publication ledger](../agents/executions/2026-12-11-node-base-publication.md). Dated working-tree records retain their original scope; annotated tags carry final commit IDs and clean-clone proof.

NBC-4/5 are approved in [decision 0011](../agents/memories/decisions/0011-session-lifetime-compatibility.md) and [decision 0012](../agents/memories/decisions/0012-output-retention-compatibility.md): current defaults for new graphs, explicit historical compatibility, and no guessing between unmarked 0.18.1 documents. Implementation and acceptance are tracked in the roadmap.

In 0.18.3-rc.0, [versioned session/output policies](guide.md#versioned-session-and-retention-policies-0183-rc0) implement decisions 0011/0012. Explicit saved markers take precedence; ambiguous affected imports require a host/editor choice. The metadata-only migration tool is `tools/migrate-compatibility.mjs` (dry run unless `--write`).

RC0 component revisions, exact host/source hashes and final acceptance are linked in the [publication ledger](../agents/executions/2026-12-11-rc0-publication.md).

The [independent RC0 completion review](../agents/audits/2026-12-11-rc0-independent-review.md) records the gaps found at that checkpoint. The [RC1 closure ledger](../agents/executions/2026-12-12-rc1-closure.md) records their repairs: canonical behavior adoption, [kept-configuration retirement](guide.md#kept-graph-configuration-0183-rc1), the actual host distribution rebuild, binary save/reopen and exported ZIP playback. The accepted current/legacy policies and saved topology remain intact.

The [independent final RC1 review](../agents/audits/2026-12-12-rc1-independent-final-review.md) subsequently found a public host loader override regression. The [post-RC1 follow-up](../agents/executions/2026-12-12-loader-dispatch-followup.md) restores root/child `ObjectLoader.parseObject()` dispatch while preserving one canonical preflight before resources, isolated nested imports and saved policy precedence. Its source, rebuilt host publication and verification are linked separately from the tagged RC1 checkpoint. RC0 and RC1 tags retain their original payloads. Hardware, live-network and native/mobile packaging acceptance remains bounded as described in the review.

The 0.18.3-rc.2 [source milestone](../agents/executions/2026-12-13-rc2-milestone.md) consolidates the restored host loader dispatch and reference cleanup without changing policy-marker version 1, node/slot layout or the accepted legacy/current semantics. The [linked RC2 closure](../agents/executions/2026-12-13-rc2-closure.md) records the exact host publication, final software checks and explicit timing/dependency/platform qualifications separately from the immutable RC0/RC1 checkpoints.

The [post-RC2 host dependency/render-check closure](../agents/executions/2026-12-13-host-dependency-render-checks.md) closes the recorded production audit and two case-budget gaps with a committed lock, patched browser tools and a complete 163/163 host run. Production save/reopen/ZIP and all committed asset hashes pass; the standalone runtime is byte-identical to RC2. Historical tagged payloads and version-1 compatibility policies remain fixed. Separate upstream feature candidates retain explicit ISP/NodeScript preservation constraints.

The [RC3 source milestone](../agents/executions/2026-12-14-rc3-milestone.md) promotes the verified host closure with a version-only library change. Package/runtime, tracked builds and the host vendor must agree before the linked tags are created; graph semantics and policy-marker version 1 remain unchanged.

The [final RC3 closure](../agents/executions/2026-12-14-rc3-closure.md) verifies matching package/runtime, milestone, vendor and embedded versions with immutable reciprocal host links. Fresh full library CI and production save/reopen/ZIP acceptance pass. Previous release tags remain unchanged.

The [0.18.3-rc.4 release candidate](../agents/executions/2026-12-22-release-rc4.md) adds reroutes, Link tools, drag pan, shortcuts, host seams H1–H4 and the drawing performance fixes. All new APIs are additive; graph schema, slot layout and policy-marker version 1 are unchanged. Link names and visibility round-trip through ComfyUI 0.4 and 1.0 conversion (ComfyUI probes 79/79). nunuStudio runs it without source changes.

The [0.18.3-rc.5 release candidate](../agents/executions/2026-12-23-release-rc5.md) adds the reviewed node baseline, node profiles, compiled graphs, the headless and interop entries, host runtime contract stage 1 and the diagnostics store. Saved graphs keep their type ids, slots and results. Some types moved to other packs, so a host that picks packs by id must add the new ones; see the upgrade notes in [CHANGES.md](../CHANGES.md).

The [0.18.3-rc.6 release candidate](../agents/executions/2026-12-31-release-rc6.md) keeps saved types, slots and results. A few defaults of the editor and the example runner changed; [CHANGES.md](../CHANGES.md) lists each with the setting that restores it. Graphs of more than 1,000 nodes no longer lose nodes when loaded.

The [0.18.3-rc.7 release candidate](../agents/executions/2027-01-02-release-rc7.md) replaces rc.6, which was not released. Saved graphs keep their types, slots, modes, timing and results. New graphs show a value that an event changes at once, and new nodes start in the mode that suits them; [CHANGES.md](../CHANGES.md) lists each changed default with the setting that restores it.
