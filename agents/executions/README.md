# Executions

What was done and how it was verified. Plans say what *will* happen; executions record what *did*. New records start from the [execution template](../_templates/execution.md).

## Index

| Date | Record | Status |
|---|---|---|
| 2027-01-02 | [Demos rebuilt](2027-01-02-demos-rebuilt.md) | 31 demos with today's node modes and inputs, compared value by value; layouts fixed; builds repeatable |
| 2027-01-02 | [Group membership](2027-01-02-group-membership.md) | Spatial and persistent frames, conversion previews and overlap priority. |
| 2027-01-02 | [Flow debugger](2027-01-02-flow-debugger.md) | Breakpoints, conditions, watches, pause and step, in the core and the editor; stops nunuStudio's Play |
| 2027-01-02 | [Layout and organization](2027-01-02-layout-organization.md) | Scoped arrangement, placement, alignment, frame previews and silent fixed gestures. |
| 2027-01-02 | [0.18.3-rc.7 release candidate](2027-01-02-release-rc7.md) | `43e49a2a`: replaces rc.6; version, milestone, full local CI pass; in `master` ([PR #16](https://github.com/atlasan/litegraph.js/pull/16)) and tagged |
| 2027-01-01 | [Always mode and default modes](2027-01-01-always-mode-and-default-modes.md) | A value that an event changes shows at once in new graphs; every built-in node starts in the mode that suits it |
| 2027-01-01 | [Skipping what did not change, and pure nodes on request](2027-01-01-skip-unchanged-and-pure-on-request.md) | Two settings, off: a step passes by On Request nodes that nothing changed, and pure nodes run only when read while the document keeps its modes; both in the runner |
| 2027-01-01 | [Bypassed rows, readers on the engine and steady budgets](2027-01-01-bypassed-rows-and-engine-readers.md) | Rows of bypassed nodes grow with their length; On Request nodes compile for a reader on the engine; each allocation case has its own process |
| 2027-01-01 | [Editing around widget inputs](2027-01-01-widget-input-editing.md) | Links dropped on widgets, new nodes that take the input's value and are selected, one value editor |
| 2027-01-01 | [Growing graphs in the performance suite](2027-01-01-growth-curves.md) | 35 curves from 100 to 10,000 nodes with a table and a chart; only a row of bypassed nodes grows with its square |
| 2026-12-31 | [Compiling long rows](2026-12-31-compile-long-rows.md) | A row of 1000 On Request nodes froze the compiled stepper for 34 s, one of 10,000 overflowed the stack; both fixed, same nodes compiled |
| 2026-12-31 | [Values that a loop changes and reads](2026-12-31-loop-held-values.md) | `checkExecution` reports a running value that a loop cannot refresh, with a fix; when held values should show is decision 0018 |
| 2026-12-31 | [Jobs as plain code and as graphs](2026-12-31-plain-code-comparison.md) | Five jobs with a "times plain" column; the one-operation Math nodes compile, about 4 times faster than the engine |
| 2026-12-31 | [Trace of a running copy](2026-12-31-trace-running-copy.md) | The trace also records the copy a host runs, such as nunuStudio's Play (`graph.isRunningCopy`) |
| 2026-12-31 | [0.18.3-rc.6 release candidate](2026-12-31-release-rc6.md) | `9558cf83`: version, 20-file milestone, full local CI pass; never released, replaced by rc.7 |
| 2026-12-31 | [Step rates, compile scope and runner executables](2026-12-31-step-rates-and-compile-scope.md) | Spare worker on by default, optional step rates with presets, compiling by type or pack, the runner as a Bun executable of three kinds |
| 2026-12-31 | [WebSocket security update](2026-12-31-ws-security-update.md) | `ws` 8.23.4 throughout the tree; four advisories fixed, clean audit |
| 2026-12-31 | [Open checks of the glTF format and the Node-RED runner](2026-12-31-interop-open-checks.md) | Repairs of invalid glTF graphs are reported; the runner refuses Bun, where Node-RED fails silently |
| 2026-12-30 | [Performance follow-up](2026-12-30-performance-follow-up.md) | Lost nodes and deep pulls fixed, small undo entries, spare and compiled runner workers, performance in the local CI |
| 2026-12-30 | [Performance suite and faster paths](2026-12-30-performance.md) | Suite for Node.js, Bun, compiled, Firefox and the runner; faster steps, edits, loading, undo and drawing; same results |
| 2026-12-30 | [Tool panels and execution trace](2026-12-30-tool-panels-and-trace.md) | Selection inspector, node presets, settings profiles, Problems and Trace panels as five extensions; `ExecutionTrace` in the core (Q3, Q5, Q7) |
| 2026-12-30 | [Node-RED runner](2026-12-30-node-red-runner.md) | Flows run with the installed Node-RED, types allowed by name; 22 of 22 comparable flows equal plain Node-RED 5.0.12 (C6) |
| 2026-12-30 | [glTF behaviour graphs as an interop format](2026-12-30-khr-interactivity-format.md) | KHR_interactivity read, edited and written; published files come back equal; large pastes 50 times faster |
| 2026-12-30 | [Host contract stage 2: references and packs](2026-12-30-host-stage2.md) | Properties declare what they point at in the host; packs take away all they registered (C1, B3) |
| 2026-12-30 | [FBP graphs as an interop format](2026-12-30-fbp-format.md) | NoFlo's JSON graphs read, edited and written equal; 15 of 15 published graphs come back the same |
| 2026-12-30 | [Lifecycle and named events, pause](2026-12-30-lifecycle-and-named-events.md) | Eight event nodes, `graph.callEvent`, `pause` and `resume` (FLW-05/06) |
| 2026-12-30 | [Operator nodes from one table](2026-12-30-operator-nodes.md) | `OperatorFamily` and `OperatorNode` behind the four operator nodes and public for packs; behaviour compared before and after |
| 2026-12-30 | [Decisions recorded, foreign nodes refused by the runner](2026-12-30-decisions-and-foreign-node-refusal.md) | Eight decisions answered; the example runner refuses nodes of other editors by name; rc.5 in `master`; C# port in `apps/csharp/` |
| 2026-12-30 | [Open work closed](2026-12-30-open-work-closure.md) | Roadmap matched to git, install tag fixed, Alt + drag clone as one undo step, basic nodes first in search; every blocker in one table |
| 2026-12-28 | [ComfyUI as an interop format](2026-12-28-comfyui-format.md) | Workflows read, edited and written equal; new ones built from the user's own `/object_info`; 165 of 165 checks with ComfyUI's schema on 41 real workflows |
| 2026-12-28 | [Compatibility editor: reuse, more lists, safer copies](2026-12-28-compatibility-editor-reuse.md) | Nodes of every format can be kept and placed again; seven more Node-RED lists; host colours and missing-setting marks; copies checked by reading them again |
| 2026-12-26 | [Basic nodes first in search](2026-12-26-search-basic-nodes.md) | Primitives and everyday nodes rank higher when the words match their name; one setting, one definition field |
| 2026-12-25 | [Compatibility editor](2026-12-25-compatibility-editor.md) | Node-RED flows built here from its own node list; a real Node-RED loads and runs them. Foreign nodes still do not run in LiteGraph |
| 2026-12-24 | [Editor feedback from nunuStudio](2026-12-24-editor-feedback-2.md) | Property choices of every shape (Properties menu crash), Alt + drag clone setting, slot colours by type, socket card name; spawn limit in nunuStudio |
| 2026-12-24 | [Everyday nodes, variables and Live mode](2026-12-24-everyday-nodes-and-live-mode.md) | Variables with rename everywhere, types and a parents scope; 29 nodes; collapsed display choices; controls in Live mode |
| 2026-12-24 | [Editor feedback](2026-12-24-editor-feedback.md) | Closer slot click areas, exact names first in search, removable exposed inputs and widgets, a smallest node size, removal and draft bar fixes; wider wishes planned |
| 2026-12-23 | [0.18.3-rc.5 release candidate](2026-12-23-release-rc5.md) | `9740348b`: version, 20-file milestone, full local CI pass (ComfyUI 79/79); same bundle as nunuStudio `7a70cdc66` apart from the version; merged into `LG/dev` and, with PR #14, into `master`; tagged |
| 2026-12-23 | [Text and number editors](2026-12-23-text-editors.md) | One value editor on the canvas and in Details; the Text node wraps, clips and has collapsed summaries; saved text keeps its look |
| 2026-12-23 | [Mixed graphs](2026-12-23-mixed-graphs.md) | Graphs with events run their numeric parts compiled, the engine the rest; a fix for nodes activated after a bypass |
| 2026-12-23 | [Compiled graphs: the public entry](2026-12-23-compiled-graphs.md) | `@litegraph/litegraph/compile`: plan, stepper with fallback, built-in forms, subgraphs; decision 0016 accepted |
| 2026-12-23 | [Native compilation, first steps](2026-12-23-native-compilation.md) | Audit suite and baseline, cheap call ids, leaner engine step, runner data folder, compiled plan prototype |
| 2026-12-23 | [Node baseline phase 8](2026-12-23-node-baseline-compatibility.md) | Implemented: a document with every node type of rc.4, results compared between Firefox and Node.js, a list of what is not verified, faster loading |
| 2026-12-23 | [Node baseline phase 7](2026-12-23-node-baseline-discovery.md) | Implemented: one rule for what search, palette, Add Node and wire suggestions offer, descriptions on sockets and in Details, a node pack tutorial in both styles, a signed Number |
| 2026-12-23 | [Node baseline phase 6](2026-12-23-node-baseline-remaining.md) | Implemented: full definitions for every other bundled type, five packs split by need, evidence per pack, a drawing check for texture nodes and the faults it found |
| 2026-12-23 | [Node baseline phase 5](2026-12-23-node-baseline-essential.md) | Implemented: 73 Essential types, the lists pack, full definitions for every Essential type, three Essential-only workflows |
| 2026-12-23 | [Node baseline phase 4](2026-12-23-node-baseline-pilot.md) | Implemented: invalid-data policy, Multiply, reviewed Operation, Clamp, Number, Sequence and JSON Parse, upgrades for saved nodes |
| 2026-12-23 | [Node baseline phase 3](2026-12-23-node-profiles.md) | Implemented: node profiles and host policy (`LiteGraph.profiles`), inactive placeholders, locked actions, pack tiers; off until a host attaches one |
| 2026-12-22 | [Node baseline phases 1 and 2](2026-12-22-node-baseline-authoring.md) | In progress: inventory of every registered type, frozen slots, defaults and results of 275 types, `defineNodeType` and `checkNodeDefinition`; phases 3 to 8 open |
| 2026-12-23 | [Multi-format interop I3: command-line converter](2026-12-23-interop-convert-cli.md) | `tools/convert-graph.mjs` (`lg convert`): foreign files to LiteGraph files and back (444 of 444 samples equal), with a report |
| 2026-12-23 | [Multi-format interop I3: BaklavaJS, JSON Canvas and n8n](2026-12-23-interop-baklava-canvas-n8n.md) | Three more formats read, edited and written back (203 of 203 sample files equal); pasted nodes of any kind keep their size |
| 2026-12-23 | [Multi-format interop I3: Rete v1 and Drawflow](2026-12-23-interop-rete-drawflow.md) | Rete v1 and Drawflow graphs read, edited and written back (136 of 136 recognised sample files equal); bends of wires as reroutes |
| 2026-12-23 | [Multi-format interop I3: React Flow tools](2026-12-23-interop-react-flow.md) | Langflow, Flowise and generic React Flow graphs read, edited and written back (104 of 104 sample flows equal); profiles for other tools |
| 2026-12-23 | [Multi-format interop I2](2026-12-23-interop-clipboard.md) | Graphs of other editors paste with Ctrl+V and open from dropped files; copies also reach the system clipboard (off for library users, on in the editor); core paste, copy and drop seams |
| 2026-12-23 | [Multi-format interop I1](2026-12-23-interop-first-slice.md) | Optional `./interop` module: Unreal Engine graphs shown, Node-RED flows read, edited and written back (113 of 113 sample flows equal); core fixes for dropped files, pasted unknown types and shared inputs |
| 2026-12-22 | [Merged priorities run](2026-12-22-merged-priorities-run.md) | In progress: status of M1–M8 and Q1–Q10, file ownership during the parallel wave, merges into `LG/dev` with their Local-CI lines |
| 2026-12-22 | [M8: diagnostics store](2026-12-22-diagnostics-store.md) | `graph.diagnostics` (C4): event feeds, providers for missing nodes, execution and capabilities, fixes; nunuStudio's bar renders the store alone; heavy checks pending |
| 2026-12-22 | [M6: headless entry](2026-12-22-headless-entry.md) | `./headless` (ESM, CJS, types) without canvas, DOM or editor modules; saved-graph fixture on the host clock, identical across headless and standard bundles; `./core` require types checked; `Local-CI: pass 4567103` |
| 2026-12-22 | [M4: activity link style and menu item ids](2026-12-22-link-activity-menu-ids.md) | Built-in opt-in `activity` link style (E1, clock-agnostic), stable canvas and node menu ids with `menus.hide` (D2); nunuStudio drops its override and label filter |
| 2026-12-22 | [Host runtime contract stage 1](2026-12-22-host-stage1.md) | A1 clock, A2 phases, A3 host, A4 error policy, A6 traversal, B1 metadata, B2 capability probes; nunuStudio pairing on `nunu_host_stage1`; Proving Ground 33/33, nunu 144/145 (one pre-existing failure) |
| 2026-12-22 | [Settings editors and gestures (Q1, Q2)](2026-12-22-settings-editors.md) | Map and list table editors for Quick node keys, link styles and hidden link types; gestures in the `?` panel from one table that generates the guide's gesture tables |
| 2026-12-22 | [0.18.3-rc.4 release candidate](2026-12-22-release-rc4.md) | `c7a4b31b`: version, 14-file milestone, full local CI pass (ComfyUI 79/79); nunuStudio re-vendored, suites 141/145 (three load timeouts pass alone, one older failure), Proving Ground 33/33; tag, push and PR wait for approval |
| 2026-12-20 | [Reroutes R9: wires and reroutes docs, settings reference](2026-12-20-reroutes-r9.md) | The guide's "Wires and reroutes" section with one gesture table; generated `docs/settings.md` with a freshness test |
| 2026-12-20 | [Reroutes R8: legacy Reroute nodes](2026-12-20-reroutes-r8.md) | Built-in pass-through `Reroute` node type; convert to native reroutes and back; `RerouteNodesOnLoad`; runner test |
| 2026-12-20 | [Reroutes R7: reroute commands](2026-12-20-reroutes-r7.md) | Straighten (Q), Select the chains, Remove the reroutes on links, Insert a reroute (R); `straightenReroutes`, `unrouteLinks` |
| 2026-12-20 | [Reroutes R6: reroute drawing](2026-12-20-reroutes-r6.md) | Rings with a flow arrow, smooth curves through reroutes, hovered route highlight, link handle, hint on unconnected reroutes; `addRerouteRenderer`, `addLinkPathDirections` |
| 2026-12-20 | [Reroutes R5d: fewer reroutes, reroute menu, safe Auto-connect](2026-12-20-reroutes-r5d.md) | Reroutes added only on purpose, rerouted links without centre markers, floating chains drag a link, reroute menu and hover card, Auto-connect keeps links, group titles at every zoom out |
| 2026-12-19 | [Reroutes R5c: complete settings and settings files](2026-12-19-reroutes-r5c.md) | Every setting with tooltip, option texts and range, checked by a test; `.lgsettings.json` export, import, reset and `?settings=` startup defaults |
| 2026-12-19 | [Reroutes R5b: the Reroute editing extension and canvas interaction hooks](2026-12-19-reroutes-r5b.md) | Advanced reroute gestures and their settings move to `litegraph.reroutes` (on by default); the core keeps basic, compatible reroutes; eight canvas hooks and two menu locations |
| 2026-12-19 | [Reroutes R5: waypoints while dragging a link](2026-12-19-reroutes-r5.md) | R or a click in click-to-connect drops a waypoint reroute; Escape removes them; floating chain on empty space; "Add reroute here" in the release menu |
| 2026-12-19 | [Bun track, phase 1](2026-12-19-bun-track-phase-1.md) | `lg setup` / `doctor` with guided fixes, `bun --watch` server scripts, Bun measurements, `bun build --compile` prototype; plan, ideas and card |
| 2026-12-19 | [Reroutes R4: reroutes on a wire](2026-12-19-reroutes-r4.md) | Drag or double click a wire to add a reroute in that segment; Alt+click, right-click menu; `WireDrag` and `NodeOnWire` settings |
| 2026-12-19 | [Reroutes R3: drop a link on a reroute](2026-12-19-reroutes-r3.md) | Tap a reroute's source, rewire every link through it, revive a floating chain; hover ring and hint, refusal reasons |
| 2026-12-19 | [Reroutes R2: reroute gestures](2026-12-19-reroutes-r2.md) | Drag and double-click settings, chain selection, Alt+click removal, Shift+Delete with links |
| 2026-12-19 | [Reroutes R0–R1: audit and hit testing](2026-12-19-reroutes-r0-r1.md) | Reroute audit tests and ComfyUI round trips, version 1 subgraph-definition export fix, `canvas.hitTest` with screen-pixel grab sizes |
| 2026-12-19 | [Editor feedback: menus, custom outputs, colour picker, link menu and Jump](2026-12-19-editor-menus-custom-outputs.md) | Wheel-scrolled menus, custom outputs off by default with event buttons, `widget/color`, link menu on right click, Jump ranking |
| 2026-12-19 | [Bun-first toolchain](2026-12-19-bun-first-toolchain.md) | Bun runs scripts, apps and local CI by default, npm/Node 22 the fallback; `tools/run-scripts.mjs`; one lockfile (decision 0013) |
| 2026-12-19 | [Demos deep pass](2026-12-19-demos-deep-pass.md) | 26 demos rebuilt in code with guides, three new; demo builder and headless runner; `demos.js` refactor |
| 2026-12-18 | [Recovery of unmerged worktree work](2026-12-18-worktree-recovery.md) | Six sources checked; four recovered, two already landed; editor recovery 1,677 Jest / 224 integration / 44 Firefox / five parity |
| 2026-12-19 | [Editor feedback items 2–7](2026-12-19-editor-feedback-items-2-7.md) | Operator search, tooltip profiles and interactive card, link drop and reconnect choices, group title overlay, Live mode visibility, nearby-only snapping |
| 2026-12-15 | [Node Packs and View Tools cleanup](2026-12-15-node-packs-view-tools-cleanup.md) | Live switches and scoped cleanup for missing-node reports and minimaps |
| 2026-12-14 | [Bundled editor extension lifecycle](2026-12-14-bundled-editor-extension-lifecycle.md) | Live switches and scoped cleanup for Auto Connect, Quick Connect, and Graph Status |
| 2026-12-14 | [RC3 linked release closure](2026-12-14-rc3-closure.md) | Full clean-clone release CI; exact RC3 host vendor/embedded version, fresh production save/reopen/ZIP, 23 standalone cases and 277 committed asset hashes |
| 2026-12-14 | [RC3 source milestone](2026-12-14-rc3-milestone.md) | Version-aligned 12-bundle milestone; required gate phases and snapshot passed, clean-clone release proof follows |
| 2026-12-13 | [Host dependency and render-check closure](2026-12-13-host-dependency-render-checks.md) | 13 production findings resolved; committed lock; full host 163/163, production 23/23, NSP save/reopen/ZIP and 277 committed asset hashes; upstream candidates reviewed |
| 2026-12-13 | [RC2 linked release closure](2026-12-13-rc2-closure.md) | Full library release CI; 163 host cases functionally completed with two explicit diagnostic timing limits; exact production save/reopen/ZIP and 277 committed assets |
| 2026-12-13 | [RC2 source milestone](2026-12-13-rc2-milestone.md) | 0.18.3-rc.2, fresh 12-bundle milestone, full gate and native WebGL checks |
| 2026-12-12 | [Post-RC1 loader and reference follow-up](2026-12-12-loader-dispatch-followup.md) | RC1-1/2 closed; preserved canonical preflight, rebuilt production publication and compatibility checks |
| 2026-12-12 | [RC1 review closure](2026-12-12-rc1-closure.md) | R1/R2/R3 closed; full release proof, actual save/reopen and ZIP playback |
| 2026-12-12 | [Kept configuration ownership and RC1 milestone](2026-12-12-kept-configuration-retirement.md) | R3/R4 closed; full gate, fresh milestone and native WebGL passed |
| 2026-12-11 | [Canonical host behavior compatibility](2026-12-11-canonical-behavior-compatibility.md) | R1 source closed; three historical editor cases and static checks pass |
| 2026-12-11 | [0.18.3-rc.0 linked compatibility acceptance](2026-12-11-rc0-publication.md) | Final full clean-clone release proof; 145 distinct host cases; exact linked revisions |
| 2026-12-11 | [RC0 Bun cyclic logging correction](2026-12-11-rc0-bun-logging.md) | Required gate, fresh milestone and 15 Bun Sys cases passed |
| 2026-12-11 | [RC0 optional Engine.IO security patch](2026-12-11-rc0-engineio-security.md) | One-package patch; audit clean and 22 affected integrations passed |
| 2026-12-11 | [chore: prepare 0.18.3-rc.0 milestone](2026-12-11-0.18.3-rc0.md) | Implemented; combined working-tree gate passed |
| 2026-12-11 | [fix: preserve explicit historical output retention](2026-12-11-nbc5-retention-policy.md) | Implemented; combined working-tree gate passed |
| 2026-12-11 | [fix: preserve explicit legacy network session lifetime](2026-12-11-nbc4-session-policy.md) | Implemented; combined working-tree gate passed |
| 2026-12-11 | [feat: add versioned graph compatibility profiles](2026-12-11-compatibility-profiles.md) | Implemented; combined working-tree gate passed |
| 2026-12-11 | [Node-base component commits and linked host checkpoint](2026-12-11-node-base-publication.md) | Five component clean-clone checks passed; shared checkpoint, exact final-target proof in tag annotations, immutable host/source links |
| 2026-12-11 | [Node-base compatibility closure and host cross-link](2026-12-11-node-base-closure.md) | Final bounded: 1,609 Jest / 221 integration / 38 Firefox / five parity; native WebGL 1/2; final host 52/52 and preceding candidate 142/142; uncommitted |
| 2026-12-10 | [Shader integration and native resource recovery](2026-12-10-shader-integration.md) | Final bounded; frozen full gate 1,591 Jest / 205 integration / 38 Firefox / five parity; native recovery/ownership and actual N18 host 142/142; uncommitted |
| 2026-12-10 | [Gamepad metadata and remaining node-base compatibility review](2026-12-10-node-base-follow-up.md) | NBC-3 verified; full gate and native WebRTC passed; exact dev bundle re-vendored to nunuStudio after 51 host checks; shader review and policy limits recorded; uncommitted |
| 2026-12-10 | [WebRTC and WebSocket host compatibility adapters](2026-12-10-network-host-compatibility.md) | Verified P1 host/protocol slice; 22 new tests, 1,588 Jest / 194 integration / 38 browser / five parity; uncommitted |
| 2026-12-10 | [Basics and shared compatibility fixtures](2026-12-10-basics-shared-compatibility.md) | Verified P0; historical corpus, 24 new compatibility tests, Details history correction; gate stages completed, uncommitted |
| 2026-12-09 | [Pack flavours](2026-12-09-pack-flavors.md) (host runtime contract B5, for nunuStudio N12) | Final; clean-clone CI passed; merged into `LG/dev` in `ec7212ad` |
| 2026-12-09 | [Host seams: palette graph filter, seedable ids, replacement warnings](2026-12-09-host-seams.md) (host runtime contract D4, C6, C5) | Final; clean-clone CI passed; merged into `LG/dev` in `2263dcc3` |
| 2026-12-08 | [nunuStudio check of the node base merge](2026-12-08-nunustudio-node-base-check.md): `LG/dev` `46e86409` vendored into nunuStudio, its LiteGraph and shader suites (host runtime contract H4) | Final; 141 of 142, the one timing failure passed alone |
| 2026-12-08 | [Node base integration into LG/dev](2026-12-08-node-base-integration.md) | Final; clean-clone local CI passed on `b6e7a37` |
| 2026-12-07 | [Node base unification handoff](2026-12-07-node-base-handoff.md) | Commit series, validation and remaining work |
| 2026-12-07 | [WebGL FX authoring pass](2026-12-07-webgl-fx-authoring.md) | Shared reuse, FX feedback and Bokeh target ownership |
| 2026-12-07 | [WebGL Textures authoring pass](2026-12-07-webgl-textures-authoring.md) | Texture drops, Color fallback and Downsample feedback |
| 2026-12-07 | [Watch authoring pass](2026-12-07-watch-authoring.md) | Tree interaction, input refresh and saved compatibility |
| 2026-12-07 | [Interface authoring pass](2026-12-07-interface-authoring.md) | Widget authoring, lifecycle and workflow verification |
| 2026-12-07 | [HTML authoring pass](2026-12-07-html-authoring.md) | Preview, listener and DOM mutation regressions |
| 2026-12-07 | [Network authoring pass](2026-12-07-network-authoring.md) | Request, socket, signaling and server regressions |
| 2026-12-07 | [Audio authoring pass](2026-12-07-audio-authoring.md) | Web Audio lifecycle and compatibility regressions |
| 2026-12-07 | [MIDI authoring pass](2026-12-07-midi-authoring.md) | MIDI lifecycle, message encoding and compatibility regressions |
| 2026-12-07 | [Input authoring pass](2026-12-07-input-authoring.md) | Gamepad host sampling and compatibility regressions |
| 2026-12-07 | [Color authoring pass](2026-12-07-color-authoring.md) | Palette validation and compatibility regressions |
| 2026-12-07 | [Graphics authoring pass](2026-12-07-graphics-authoring.md) | Node help, canvas state and media lifecycle regressions |
| 2026-12-07 | [Objects authoring pass](2026-12-07-objects-authoring.md) | Node help, script permission, cache and editor regressions |
| 2026-12-07 | [Strings authoring pass](2026-12-07-strings-authoring.md) | Named classes, node help and targeted regressions |
| 2026-12-06 | [Geometry authoring pass](2026-12-06-geometry-authoring.md) | Node help, CPU geometry fixes and compatibility regressions |
| 2026-12-06 | [Math3D authoring pass](2026-12-06-math3d-authoring.md) | Node help, host rotation compatibility and vector regressions |
| 2026-12-06 | [Math authoring pass](2026-12-06-math-authoring.md) | Category documentation, targeted bug fixes and workflow verification |
| 2026-12-06 | [Logic authoring pass](2026-12-06-logic-authoring.md) | Category documentation, targeted bug fixes and workflow verification |
| 2026-12-06 | [Events authoring pass](2026-12-06-events-authoring.md) | Category documentation, targeted bug fixes and workflow verification |
| 2026-12-06 | [File persistence and execution status](2026-12-06-file-persistence-and-status.md) | Backward-compatible drop metadata and explicit I/O status ownership |
| 2026-12-06 | [Basics lifecycle fixes](2026-12-06-basics-lifecycle.md) | Five implementation priorities and regression checks |
| 2026-12-06 | [Node behavior and authoring investigation](2026-12-06-node-authoring-investigation.md) | final; source inventory, deterministic probes, worked examples and validation |
| 2026-12-06 | [Shared node API and Basics contract pass](2026-12-06-node-base.md) | final; 1,238 Jest, 34 browser, 5 parity; integration worker timeout passed in isolated retry |
| 2026-12-06 | [Node search polish](2026-12-06-node-search-polish.md): safe slot probing (`LiteGraph.Search.ProbeSlots`), tighter subsequences, highlight mapping, search box key, focus and insertion fixes, palette sync | final; 54/54 golden cases; clean-clone local CI passed on `89d61036` |
| 2026-12-06 | [LG/dev local and remote integration](2026-12-06-dev-remote-merge.md) | final; clean-clone local CI passed on `921b9047` |
| 2026-12-04 | [Node search track](2026-12-04-node-search.md): step 1 baseline (54 golden ranking cases, keystroke benchmark); step 2 tags and keywords; step 3 index and forgiving matcher; step 4 query language; step 5 type compatibility; step 6 ranking and usage; step 7 providers; step 8 search box; step 9 shared palette search | 54/54 cases pass; p95 4.24 ms at 1,000 synthetic types |
| 2026-12-03 | [Socket and widget labels at editing zoom](2026-12-03-editing-zoom-labels.md) | final; default editing visibility and hover-only option |
| 2026-12-03 | [Connection and keyboard controls](2026-12-03-connection-and-keyboard-controls.md) | final; click wiring, drop search, configurable shortcuts, working-tree gate passed |
| 2026-12-03 | [Shared canvas tooltip appearance](2026-12-03-shared-tooltip-appearance.md) | final, node/widget/socket tooltip settings |
| 2026-12-03 | [Socket values and binding controls](2026-12-03-socket-and-binding-polish.md) | final, editor screenshot follow-up |
| 2026-12-02 | [Examples screenshots and editor workability](2026-12-02-example-workability.md): guide docking, presets, source startup and local capture module | final; full working-tree gate passed |
| 2026-12-02 | [Dependency-free core release checks](2026-12-02-dependency-free-core-ci.md) for 0.18.1 | final, full local CI passed on `6332609f`, packed consumers 11/11 on each runtime |
| 2026-12-02 | [0.18.1 full local CI](2026-12-02-0181-full-local-ci.md): committed security fixes and required Bun/Node checks in a clean clone | final; `Local-CI: pass 40eecfa`, audit 0, Jest 1211/1211, Node/Bun integration 185/185 on each |
| 2026-12-02 | [Engine.IO security verification](2026-12-02-engineio-security-verification.md): approved Engine.IO 6.6.12 patch, flexible release-age policy and invalid-upgrade regression | final; zero runtime audit findings, Bun/Node integration 185/185 on each |
| 2026-12-02 | [WebSocket dependency security](2026-12-02-websocket-dependency-security.md): ws 8.23.0 throughout the tree; Bun and Node Socket.IO transport checks | final; remaining findings resolved by the Engine.IO follow-up above |
| 2026-12-02 | [Bun and Node verification for 0.18.1](2026-12-02-bun-node-0181-verification.md): isolated Bun suite, required Bun CI results, portable packed-consumer checks and fresh Linux gate | final; Bun 182/182, Node integration 182/182; dependency audit has five high findings |
| 2026-11-27 | [LiteGraph 0.18.0 release rehearsal](2026-11-27-0.18-release-rehearsal.md) | Linux release gate and both host checks passed on rehearsal candidate `612925d` |
| 2026-11-27 | [LiteGraph host support and pipeline integration](2026-11-27-host-pipeline-merge.md) | final, full local CI passed on `6d65e20` |
| 2026-11-27 | [Development plan integration](2026-11-27-dev-plan-merge.md) into `LG/dev` | final, full local CI passed on `9308cea` |
| 2026-11-27 | [LiteGraph scripts in nunuStudio](2026-11-27-nunustudio-litegraph.md): host-driven execution, prototype-format import, editor and exported preview | final |
| 2026-11-27 | [Classic browser build and WebGLStudio compatibility](2026-11-27-classic-browser-webglstudio.md) | final |
| 2026-11-27 | [Browser and Node execution parity verification](2026-11-27-browser-node-execution-parity.md) | final |
| 2026-11-27 | [Tier 1 integration](2026-11-27-tier1-integration.md): loader, hook deprecations, call scopes and browser smoke merged into `LG/dev`; only records and minified bundles conflicted; stale `docs/callbacks.md` (new `load-report` event) regenerated; Jest 1151, integration 170 | final |
| 2026-11-25 | [Validated loader for untrusted graphs](2026-11-25-graph-loader.md): `LiteGraph.validateGraphData` (`src/graphloader.js`) with `LiteGraph.Loader.*` limits, runtime fields dropped, link checks and a type hook; the runner refuses failing workflows with a structured report; `graph.load()` and the Editor drop validate in repair mode; branch `LG/dev_graph_loader` | final; not merged |
| 2026-11-25 | [Hooks: generated doc tables, deprecation logs and strict "handled"](2026-11-25-hooks-deprecations.md): `npm run docs:callbacks` and its freshness test, `cb_handler` / `callbacks_handlers` / `callbackhandler_setup` log once, `LiteGraph.Hooks.StrictHandled` with `CallbackHandler.handledAt` on 8 sites and a strict-mode snapshot column (decision 0007); `Local-CI: pass 9b75f27`; branch `LG/dev_hooks_deprecations` | final |
| 2026-11-25 | [Call scopes and pure semantics](2026-11-25-call-scopes.md): flows step 4 (D-4): call scopes per frame, event, Sequence output, loop iteration and function call; `pure: "volatile"`; property version; `refresh` input; `volatile-loop-input`; audit findings 1–4 fixed; `benchmark.json` 40% faster under `ancestors`; branch `LG/dev_flows_call_scopes` | final; `Local-CI: pass cc2a532` |
| 2026-11-25 | [Browser smoke test of the built bundles](2026-11-25-browser-smoke.md) (USE-09): `editor_build.html` in a headless Firefox through WebDriver BiDi (no dependency), 9 checked steps with pointer and key input, in `npm run check`, skipped without Firefox; four findings (shared `LiteGraph` and MIDI, double click across a menu, search Enter before refresh, snap signals); `Local-CI: pass c5dfb77 ... browser 9/9 fresh ok`; branch `LG/dev_browser_smoke` | final |
| 2026-11-25 | [`no-undef` in the lint config, and the compatibility charter](2026-11-25-lint-charter.md): `no-undef` an error with browser/Node/provided globals (`globals` dev dependency), undeclared-names test guards the config, `docs/compatibility.md` (targets, checks, six rules; decision 0008, C-4); branch `LG/dev_lint_charter` | final |
| 2026-11-24 | [Pre-release 0.18.0-dev.2: push and merge](2026-11-24-release-0.18.0-dev.2-merge.md): `LG/dev` pushed, local CI `--full` proofs posted on PR #11, PR merged into `master` as `0bdeff3`, branches aligned; GitHub checks skipped by the gate; tagged `v0.18.0-dev.2` | final |
| 2026-11-24 | [Local CI and the gated GitHub workflow](2026-11-24-local-ci.md): `tools/ci/ci.mjs` (`npm run ci:local`, `lg ci`) in clean clones under `.lg/ci/`, parallel runs, optional audit/pack/ComfyUI/Bun steps, proof reports and `Local-CI:` summaries; workflow kept, gated on `LG_GITHUB_CI`; two parallel `--full` runs pass; branch `LG/dev_HMD_ci` | final |
| 2026-11-24 | [Group UX](2026-11-24-groups-ux.md): group body drag pans (title bar or Alt moves, `LiteGraph.Group.BodyDrag`), title size by zoom (`LiteGraph.Group.TitleScale`, 12–48 px), header toggle capped and clear of the title, space panning fixed (the space key threw in the keybinding lookup) and moved onto the gesture path (N-4); branch `LG/dev_HMD_groups` | final |
| 2026-11-24 | [Human feedback usability first pass](2026-11-24-hmd-usability-first-pass.md): starter pack/section inventories, six explained examples, boolean/auto-watch improvements and glyph slots; full gate and browser acceptance | final |
| 2026-11-23 | [HMD-06 starter workflow clarification](2026-11-23-hmd06-starter-workflow-clarification.md): auto workflow generator as an existing editor/runner feature; whole-section/pack coverage, organization and metadata suggestions, expanding packs | final; ideas only |
| 2026-11-23 | [Human feedback usability intake](2026-11-23-human-feedback-usability-intake.md): seven idea sketches for examples, common base nodes, adaptive watches, slot icons and an editor-based workflow builder; branch `LG/dev_hmd_examples_nodes_icons` | final; ideas only |
| 2026-11-23 | [Editor examples polish](2026-11-23-editor-examples.md): explicit models, fitted nodes and notes on every example; Basics and one example per flow category (11 new, 4 rewritten); stricter examples test; 6 library fixes; branch `LG/dev_HMD_examples` | final |
| 2026-11-23 | [Node pin, modes and exec slots](2026-11-23-node-pin-modes-exec-slots.md): mode 4 = BYPASS and ON_REQUEST = 5 with a migration and pass-through; exec slots on the node edges, created under `ancestors`; pin styles by mode and state, pin quick menu, graph status chip; branches `LG/dev_HMD_modes`, `LG/dev_HMD_exec_slots`, `LG/dev_HMD_node_pin` | final; track D (debugger) separate |
| 2026-11-23 | [Launcher and Bun commands](2026-11-23-launcher-and-bun.md): `lg.sh` / `lg.bat` and `tools/lg/` on Bun or Node (start, stop, restart, status, open, logs, info, menu), apps on Bun, `"node"` node types run on Bun, editor serves `/docs`; tests on Node and Bun | final; Windows and macOS not run |
| 2026-11-23 | [State audit fixes before the release](2026-11-23-audit-fixes.md): D-5 `triggerInput` through the engine, D-6 `executionModel` setter, D-8 `o:`/`i:` probe, library badges, `npm run docs` exits 0; D-7 not reproducible | final |
| 2026-11-23 | [Pre-release 0.18.0-dev.2](2026-11-23-pre-release-0.18.0-dev.2.md): records hygiene, D-1 to D-3 fixed, version, release checks (clean clone, packed install, ComfyUI probes, browser) | final; released ([step 6](2026-11-24-release-0.18.0-dev.2-merge.md)) |
| 2026-11-22 | [Wave 7: the deferred items](2026-11-22-wave7-deferred.md): per-site result snapshot, hook/event order golden, `fireHookThenEvent` (events skipped after a veto), dispatch tap, typed hook maps and check, `objectOf` menu sites | final |
| 2026-11-22 | [Panels and widgets](2026-11-22-panels-and-widgets.md): value types (type → canvas widget and panel editor), colour and vector widgets, options panel tabs, node details panel, panel editors and sections; branch `LG/dev_panel_and_widget`, merged into `LG/dev` | final |
| 2026-11-22 | [Flows track, examples](2026-11-22-flows-examples.md): examples manifest, Demo menu by category, `packs.listTemplates()`, examples test, audit finding 10 fixed (example and first-value pull) | final |
| 2026-11-22 | [Flows track, declarations](2026-11-22-flows-declarations.md): pure, ticks and ON_EVENT defaults for 36 more types (86 of 273), volatile types commented, host `actionDo` pulls under `ancestors` | final |
| 2026-11-22 | [Wave 7: event integration, the core](2026-11-22-wave7-event-core.md): one listener core for hooks and typed events, compatible `onX`, fast path, isolated errors, `LiteGraph.events`, `ctx.listen`, E12/E13 fixed | final |
| 2026-11-22 | [Flows track, reference](2026-11-22-flows-reference.md): `npm run docs:nodes` node reference, pack descriptions, `def.usage`, descriptions for every bundled type, catalog test of 273 types | final |
| 2026-11-22 | [Pre-release 0.18.0-dev.1](2026-11-22-pre-release-0.18.0-dev.1.md): all planned waves done, release checks (clean clone, packed install, probes, browser), version bump | final; never tagged, superseded by 0.18.0-dev.2 |
| 2026-11-22 | [Wave 5c: apps move](2026-11-22-wave5c-apps-move.md): apps/, vendor/, old URLs kept, one defaults module, runner prefix fix | final |
| 2026-11-22 | [Wave 6e: deprecations, docs, Wave 6 summary](2026-11-22-wave6e-polish.md): legacy flags deprecated (one log per flag, removal no earlier than 0.20), guide Execution and Events rewritten, decision 0002 | final |
| 2026-11-22 | [Wave 6d: graph info, event-run reporting, runner](2026-11-22-wave6d-graphinfo-runner.md): execution model in the graph info, `execution-state` for action and pull runs, runner overlay and parity | final |
| 2026-11-22 | [Wave 6c: node execution declarations](2026-11-22-wave6c-declarations.md): `static def.execution`, `declareNodeExecution`, mode checks, the model's default mode | final |
| 2026-11-22 | [Wave 6b: execution engine and models](2026-11-22-wave6b-engine.md): `ExecutionEngine`, model registry (`ancestors`, `step`, `strict`, `event`), `config.execution`, `legacy` paths | final |
| 2026-11-22 | [Wave 6a: characterization and event fixes](2026-11-22-wave6a-ensure.md): characterization matrix, golden snapshots, flag-independent event fixes | final |
| 2026-11-21 | [Wave 5a–5b: packaging, CI, docs](2026-11-21-wave5ab-packaging-ci-docs.md): dependency advisories, no required dependencies, explicit exports, no debug defaults in builds, build freshness in CI, getting started and architecture docs | final |
| 2026-11-21 | [Wave 4e: catalog and boundaries](2026-11-21-wave4e-catalog-boundaries.md): one watch node, network and process renames with mappings, jQuery file removed, reroutes across subgraph boundaries; Wave 4 complete | final |
| 2026-11-20 | [Integrate LG/dev and align master](2026-11-20-integrate-dev-and-master.md): joined the records and runner lines, then opened PR #8 to `master` | final |
| 2026-11-20 | [Wave 4d: layout and palette](2026-11-20-wave4d-layout-palette.md): auto-layout adapter (dagre on demand, layered, ELK), node palette API and Editor panel | final |
| 2026-11-20 | [Wave 4c: links and view](2026-11-20-wave4c-links-view.md): RenderLink and routers, link styles, minimap, pan as a pointer gesture | final |
| 2026-11-20 | [Wave 4b: workspace state and execution](2026-11-20-wave4b-workspace.md): change stream, dirty flag, draft autosave, execution-state protocol, overlays and title icons | final |
| 2026-11-20 | [Wave 4a: packs and missing nodes](2026-11-20-wave4a-packs.md): pack manifests and registry, builtin packs, provenance stamping, missing-nodes report and panel, replacement mappings | final |
| 2026-11-20 | [Wave 3c: components](2026-11-20-wave3c-components.md): registered subgraph components with updates, blueprints, 43 SA acceptance cases; Wave 3 complete | final |
| 2026-11-20 | [Wave 3b: subgraph authoring](2026-11-20-wave3b-subgraph-authoring.md): breadcrumb, subgraph commands, interface editing, promoted widgets, path ids | final |
| 2026-11-20 | [Wave 3a: schema probe](2026-11-20-wave3a-schema-probe.md): ComfyUI schema validation (79/79), content kept, definitions by default, ADR 0001 accepted | final |
| 2026-11-20 | [Wave 3a: subgraph definitions](2026-11-20-wave3a-subgraph-definitions.md): ComfyUI-form definitions, registry, linked instances, function node, runner policy, interop | final; probe closed in the next record |
| 2026-11-20 | [Wave 2a: authoring operations](2026-11-20-wave2a-authoring.md): subgraph convert/unpack, groups, clipboard fragments, ranked search | final |
| 2026-11-20 | [Wave 2b: links and pointer](2026-11-20-wave2b-links.md): link snapping and events, quick connect, drags as pointer gestures, floating reroutes, badges and title buttons | final |
| 2026-11-01 | [Baseline validation](2026-11-01-baseline-validation.md): setup, contracts, editor, tester and runner acceptance | final |
| 2026-11-01 | [Readiness checklist](2026-11-01-readiness-checklist.md): verified foundation and remaining acceptance work | snapshot |

## Waves

| Wave | Branches | Record |
|---|---|---|
| 0 Safety | `LG/wave0_safety` ([PR #5](https://github.com/atlasan/litegraph.js/pull/5)) | [roadmap](../plans/roadmap.md#wave-0-safety-and-correctness-done), [review](../audits/2026-11-19-wave0-pr5-review.md), `CHANGES.md` |
| 1 Platform | `LG/wave1_platform`, `LG/wave1_finish` | [roadmap](../plans/roadmap.md#wave-1-platform-layer-done), `CHANGES.md` |
| 2a Authoring operations | `LG/wave2_authoring` | [execution](2026-11-20-wave2a-authoring.md), [plan](../plans/2026-11-20-wave2-authoring-core.md) |
| 2b Links and pointer | `LG/wave2_links` | [execution](2026-11-20-wave2b-links.md), [plan](../plans/2026-11-20-wave2-authoring-core.md) |
| 3a–3c Subgraph system | `LG/wave3_subgraphs`, `LG/wave3b_authoring`, `LG/wave3c_components` ([PR #10](https://github.com/atlasan/litegraph.js/pull/10)) | [3a](2026-11-20-wave3a-subgraph-definitions.md), [probe](2026-11-20-wave3a-schema-probe.md), [3b](2026-11-20-wave3b-subgraph-authoring.md), [3c](2026-11-20-wave3c-components.md), [plan](../plans/2026-11-20-wave3-subgraph-system.md) |
| 4a Packs and missing nodes | `LG/wave4a_packs` | [execution](2026-11-20-wave4a-packs.md), [plan](../plans/2026-11-20-wave4-ecosystem-workspace.md) |
| 4b Workspace state and execution | `LG/wave4b_workspace` | [execution](2026-11-20-wave4b-workspace.md), [plan](../plans/2026-11-20-wave4-ecosystem-workspace.md) |
| 4c Links and view | `LG/wave4c_links` | [execution](2026-11-20-wave4c-links-view.md), [plan](../plans/2026-11-20-wave4-ecosystem-workspace.md) |
| 4d Layout and palette | `LG/wave4d_layout` | [execution](2026-11-20-wave4d-layout-palette.md), [plan](../plans/2026-11-20-wave4-ecosystem-workspace.md) |
| 4e Catalog and boundaries | `LG/wave4e_catalog` | [execution](2026-11-21-wave4e-catalog-boundaries.md), [plan](../plans/2026-11-20-wave4-ecosystem-workspace.md) |
| 5a–5b Packaging, CI, docs | `LG/wave5a_packaging`, `LG/wave5b_ci_docs` | [execution](2026-11-21-wave5ab-packaging-ci-docs.md), [plan](../plans/2026-11-21-wave5-repository-packaging.md) |
| 5c Apps move | `LG/wave5c_apps` | [execution](2026-11-22-wave5c-apps-move.md), [plan](../plans/2026-11-21-wave5-repository-packaging.md) |
| 6a Event characterization and fixes | `LG/wave6a_ensure` | [execution](2026-11-22-wave6a-ensure.md), [plan](../plans/2026-11-22-events-execution.md) |
| 6b Execution engine and models | `LG/wave6b_engine` | [execution](2026-11-22-wave6b-engine.md), [plan](../plans/2026-11-22-events-execution.md) |
| 6c Node execution declarations | `LG/wave6c_declarations` | [execution](2026-11-22-wave6c-declarations.md), [plan](../plans/2026-11-22-events-execution.md) |
| 6d Graph info, reporting, runner | `LG/wave6d_graphinfo` | [execution](2026-11-22-wave6d-graphinfo-runner.md), [plan](../plans/2026-11-22-events-execution.md) |
| 6e Deprecations, docs, Wave 6 summary | `LG/wave6e_polish` | [execution](2026-11-22-wave6e-polish.md), [plan](../plans/2026-11-22-events-execution.md), [decision 0002](../memories/decisions/0002-execution-models.md) |
| 7 Event integration | `LG/wave7_events`, `LG/dev_events_deferred` | [core](2026-11-22-wave7-event-core.md), [deferred](2026-11-22-wave7-deferred.md), [review](../audits/2026-11-22-wave7-review.md), [plan](../plans/2026-11-22-event-integration.md) |
| Track: flows | `LG/dev_flows_reference`, `LG/dev_flows_declarations`, `LG/dev_flows_examples` | [reference](2026-11-22-flows-reference.md), [declarations](2026-11-22-flows-declarations.md), [examples](2026-11-22-flows-examples.md), [plan](../plans/2026-11-22-flows-reference-examples.md) |
| Track: panels and widgets | `LG/dev_panel_and_widget` | [execution](2026-11-22-panels-and-widgets.md), [plan](../plans/2026-11-22-panels-options-node-details.md) |

From Wave 2 on, each wave gets a dated execution record: what changed, the gate result, browser checks, and what was left open.

**Evidence:** capture screenshots or logs only when they prove something a test cannot. Store them in `evidence/YYYY-MM-DD-topic/`, next to the record that cites them. The 2026-10 screenshots were dropped as outdated.

| [2026-12-03 Small node presentation](2026-12-03-small-node-presentation.md) | Configurable title reveal, content thresholds and bounded widget interaction |
