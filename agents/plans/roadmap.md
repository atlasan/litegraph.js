# Roadmap: waves

> **Updated** 2027-01-02 · **Kind** roadmap · **Status** living; Waves 0–7 done; `LG/dev` holds 0.18.3-rc.7; `master` is at 0.18.3-rc.5 ([current priorities](#current-priorities))

This is the single place for the current status of planned work.

- **Design reasoning and idea catalog:** [feature harvest and priorities](2026-11-19-feature-harvest-and-priorities.md).
- **Evidence:** [ecosystem study](../memories/research/ecosystem-study/README.md) and [audits](../audits/README.md).
- **Next priorities (proposed 2026-11-25):** [next priorities after 0.18.0-dev.2](2026-11-25-next-priorities-after-0.18.0-dev.2.md), five tiers from a stable 0.18.0 to the 0.20 removals.
- **Open items, classified:** the [state audit of 2026-11-23](../audits/2026-11-23-state-audit.md) (FIX D-4 to D-8, DECISION DEC-1 to DEC-5, NICE N-1 to N-12). D-5, D-6 and D-8 are fixed and D-7 was not reproducible ([record](../executions/2026-11-23-audit-fixes.md)); D-4 is flows step 4, done on `LG/dev_flows_call_scopes` ([record](../executions/2026-11-25-call-scopes.md)).

## Branch model

| Branch | Role |
|---|---|
| `master` | Released baseline. It changes only through reviewed PRs. |
| `LG/dev` | **Progressive integration branch.** Every finished wave (or part of one) lands here first. Docs, plans and audits are kept current here. |
| `LG/dev_<topic>` | **Parallel work** (tracks, not milestones): temporary branches cut from `LG/dev` and merged back with `--no-ff` when done. They get a named track on this roadmap, not a wave number. Example: `LG/dev_flows_reference`, `LG/dev_flows_declarations`, `LG/dev_flows_examples`. |
| `LG/wave<N>_<topic>` | Waves are **milestones** with a build and verification pass. One branch per wave part, cut from `LG/dev` and merged back after `npm run check` passes. Wave 4: `LG/wave4a_packs`, `LG/wave4b_workspace`, `LG/wave4c_links`, `LG/wave4d_layout`, `LG/wave4e_catalog` (merged into `LG/dev`). |
| `LG/wave0_safety` | [PR #5](https://github.com/atlasan/litegraph.js/pull/5), merged into `master` on 2026-11-19. |
| `LG/runner_deny_servers` | [PR #6](https://github.com/atlasan/litegraph.js/pull/6) (safe runner defaults with clear opt-ins), merged into `master` and `LG/dev` on 2026-11-19. |
| `LG/runner_deny_d1` | [PR #7](https://github.com/atlasan/litegraph.js/pull/7) (rest of D1 denied, family opt-ins), merged into `master` and `LG/dev` on 2026-11-20. |
| `LG/dev` → `master` | [PR #10](https://github.com/atlasan/litegraph.js/pull/10) (Wave 3) was merged into `master` on 2026-11-20 as `18f5545` after CI passed; `LG/dev` was fast-forwarded to the same commit. Earlier: [PR #9](https://github.com/atlasan/litegraph.js/pull/9) (Wave 2) as `768f176`, [PR #8](https://github.com/atlasan/litegraph.js/pull/8) (Wave 1) as `35c7e4f`. |

Routine changes build into the ignored `.lg/local-build/` package. Refresh the tracked `build/` and `build_node/` snapshot in a separate build commit at agreed milestones. See [Milestone builds](../../docs/development.md#milestone-builds).

## Integration baseline

`LG/dev` at merge commit `6d65e20` passed full local CI on Linux. The classic script and host-driven lifecycle landed with the tracked bundle snapshot intact. The optional ComfyUI comparison lacked local inputs and Bun retained three advisory failures. [Merge and CI results](../executions/2026-11-27-host-pipeline-merge.md)

Core dependency and upgrade policy: [decision 0010](../memories/decisions/0010-dependency-free-core.md). Full release validation exercises minimal packed consumers on both Bun and Node.

## Current priorities

**Now (reviewed 2026-12-30).** The must-haves M1–M4, M6 and M8 and the editor slice Q1+Q2 of the [merged priorities](2026-12-22-merged-priorities.md) are done. Since rc.5, `LG/dev` also has the [24 December editor feedback](#human-feedback-usability-track) and the compatibility editor with ComfyUI workflows ([interop track](#multi-format-interop-track)). It also has two fixes with a local CI pass of 2026-12-30, without `--full` ([record](../executions/2026-12-30-open-work-closure.md)).

Essentials, in order:

1. **Finish 0.18.3.** rc.5 is in `master` (`a87f5564`, [PR #14](https://github.com/atlasan/litegraph.js/pull/14), 2026-12-30). [rc.7](../executions/2027-01-02-release-rc7.md) has all the work after it, replaces rc.6 and passes the full local CI; its pull request to `master` ([PR #16](https://github.com/atlasan/litegraph.js/pull/16)) waits for the user. The launcher still needs a check on Windows and macOS (M7).
2. **Accepted work:** the list decided on 2026-12-30 is done. What comes next is a choice from the lines below.

Everything that waits for a person is in one table: [Waiting for you](#waiting-for-you).

Quality of life: the mixed-selection inspector (Q5), presets and settings profiles (Q3), the Problems panel and the execution trace (Q7) are done ([record](../executions/2026-12-30-tool-panels-and-trace.md)). Next is the flow debugger (FLW-16): breakpoints and stepping, whose implementation was deferred by the user.

Later: movable panels (Q9), keyboard and screen-reader access (Q6), touch gestures (X-09), visual fixtures (Q10), full pack enable and disable (Q8), the compiled runner ([track B](2026-12-23-native-compilation.md)), Unreal write-back (needs a person with UE5). M5 stays deferred.

### Recent tracks

**Layout and organization** (2027-01-01, `LG/dev_layout_organization`) implements the first [cards](2027-01-01-layout-organization.md) for scoped arrangement, alignment, automatic placement and previews of new spatial groups. Fixed nodes stay out of snapping, movement and history. Later cards cover per-group persistent membership, recursive layout, configurable restructuring and Jump paths. [Audit](../audits/2027-01-01-layout-organization.md) · [Guide](../../docs/guide.md#layout-and-the-node-palette)

**Always mode and default modes (2027-01-01), done:** values that an event changes show at once in new graphs, and every built-in node starts in the mode that suits it ([decision 0018](../memories/decisions/0018-when-held-values-show.md), [record](../executions/2027-01-01-always-mode-and-default-modes.md)).

**Performance** (2026-12-31, merged into `LG/dev`): a [suite](../../tools/bench/README.md) for the engine, canvas and runner on every runtime (DEV-02, M2), and faster steps, edits, loading, undo and drawing without a change in behaviour ([record](../executions/2026-12-30-performance.md), [follow-up](../executions/2026-12-30-performance-follow-up.md), [audit](../audits/2026-12-30-performance.md)). The follow-up fixed the loss of nodes past 1000 on load, shrank undo entries, and added a spare worker and compiled steps to the runner and performance steps to the local CI. A spare worker is now the default, and step rates, compile scopes and runner executables are options ([record](../executions/2026-12-31-step-rates-and-compile-scope.md)). The suite now also compares graphs with plain code, and the one-operation Math nodes compile ([record](../executions/2026-12-31-plain-code-comparison.md)). It also shows how time grows with the graph ([record](../executions/2027-01-01-growth-curves.md)); the one steep curve, rows of bypassed nodes, is fixed, and On Request nodes read by an engine node compile ([record](../executions/2027-01-01-bypassed-rows-and-engine-readers.md)). Two settings, off, run less of a large graph: skip what nothing changed, and run pure nodes on request without changing the document ([record](../executions/2027-01-01-skip-unchanged-and-pure-on-request.md)). Next: the [proposals](2026-12-30-performance-next.md).

**Tool panels and execution trace (2026-12-30), done:** Selection Inspector, Node Presets, Settings Profiles, Problems Panel and Execution Trace, each a bundled extension with its own settings (X-11, X-12, X-14, USE-34). [Record](../executions/2026-12-30-tool-panels-and-trace.md)

**Node-RED runner (2026-12-30), done:** `apps/node-red-runner` runs flows with the installed Node-RED (C6). It refuses Bun, where Node-RED fails silently ([checks](../executions/2026-12-31-interop-open-checks.md)). Not checked: Node-RED 4.1. LiteGraph nodes do not take part in a flow. [Record](../executions/2026-12-30-node-red-runner.md)

**KHR_interactivity format (2026-12-30), done:** glTF behaviour graphs are read, edited and written; large pastes are fast. Running them, and `.glb` files, are not part of it ([idea 3D-01](../ideas/cards/3D-01-gltf-khr-interactivity.md)). [Record](../executions/2026-12-30-khr-interactivity-format.md)

**Host contract stage 2 (2026-12-30), done here:** reference kinds and packs that own what they register (C1, B3); the rest of the stage was done earlier. Open: nunuStudio adopts them and reruns its suite (H4). [Record](../executions/2026-12-30-host-stage2.md) · [Plan](2026-12-07-host-runtime-contract.md)

**Operator nodes, events by name and pause, FBP JSON (2026-12-30), done:** the first three items of the accepted work ([operator nodes](../executions/2026-12-30-operator-nodes.md), [lifecycle and named events](../executions/2026-12-30-lifecycle-and-named-events.md), [FBP format](../executions/2026-12-30-fbp-format.md)).

**Node baseline and pack authoring** (`LG/dev_node_baseline`, plan accepted 2026-12-22; phases 1 and 2 implemented, [record](../executions/2026-12-22-node-baseline-authoring.md); phase 3, node profiles and host policy, implemented, [record](../executions/2026-12-23-node-profiles.md); phase 4, the pilot on Multiply, Operation, Clamp, Number, Sequence and JSON Parse with the invalid-data policy, implemented, [record](../executions/2026-12-23-node-baseline-pilot.md); phase 5, the Essential families, implemented, [record](../executions/2026-12-23-node-baseline-essential.md); phase 6, the remaining registrations, implemented, [record](../executions/2026-12-23-node-baseline-remaining.md); phase 7, discovery and teaching, implemented, [record](../executions/2026-12-23-node-baseline-discovery.md); phase 8, compatibility and release readiness, implemented, [record](../executions/2026-12-23-node-baseline-compatibility.md); merged into `LG/dev` on 2026-12-23). The [eight-phase plan](2026-12-22-node-baseline.md) expands Q4 and Q8 across all first-party packs. Start with the [inventory](2026-12-22-node-baseline-inventory.md) and verify the [authoring, host and migration contracts](2026-12-22-node-baseline-contracts.md) on a small pilot before converting whole families.

**Merged priorities (proposed 2026-12-22):** [must-haves and quality of life across LiteGraph and nunuStudio](2026-12-22-merged-priorities.md). Its original order was: M1 release rc.4/0.18.3 after an M2 large-graph baseline, M3 host contract stage 1, M4 activity link style and menu ids, then the quality-of-life slice.

**Q1 and Q2 (editor slice, `LG/dev_settings_editors`, 2026-12-22):** table editors for Quick node keys, link styles and hidden link types in Options → Settings (generic `map` and `list` setting editors), and gestures in the `?` panel from one table that generates the guide's gesture tables ([record](../executions/2026-12-22-settings-editors.md)).

**M4 (`LG/dev_link_activity_menu_ids`, merged into `LG/dev` 2026-12-22):** the built-in opt-in `activity` link style (host contract E1) and stable canvas and node menu item ids with `LiteGraph.menus.hide` (D2); nunuStudio drops its `renderLinkPath` override and label filter on `nunu_link_activity_menu_ids`. [Execution](../executions/2026-12-22-link-activity-menu-ids.md)

**Text and number editors (`LG/dev_text_editors`, 2026-12-23, merged `54a3a101`):** one value editor serves the canvas popup and the fields in Details, and the Text node gained `wrap`, `clip` and `collapsedText`. [Execution](../executions/2026-12-23-text-editors.md)

**M6 headless entry (`LG/dev_headless_entry`, 2026-12-22, merged `790ea14e`):** `@litegraph/litegraph/headless` (`build/litegraph.headless.js`, `build_node/litegraph.headless.cjs`, types `src/litegraph.headless.d.ts` / `.d.cts`) loads and runs saved graphs with no canvas, DOM or editor module. The core and the compute node families are included; the canvas, pointer, menu, widget, panel and link-drawing modules are not (`build.py` `HEADLESS_EXCLUDED`). A saved graph stepped on M3's host clock gives the same golden lines from the headless ESM and CommonJS bundles as from `litegraph.cjs` and `litegraph.full.js`. `check:types` now checks `./core` for `require` too. The runner keeps `litegraph_nodejs.full.cjs`, which has the Node-only nodes. The tracked snapshot has the headless pair since 0.18.3-rc.5.  [Execution](../executions/2026-12-22-headless-entry.md)

### Earlier priorities (November, kept for their links)

1. **0.18.1 validation.** The first patch addresses linked-subgraph save and redo, sibling refresh, workflow load errors and the Git-tag install instructions. The [legacy editor restoration and editor polish](#0181-legacy-editor-restoration-and-editor-polish) passed the local Linux check. Native Windows and macOS launcher checks remain open as independent follow-ups.

   **0.18.0 baseline.** Tagged at `d27d0dba` and integrated into `LG/dev`. It includes [guided lessons](../../docs/examples.md#editor-lessons), [panel dismissal and search behavior](../../docs/guide.md#panels), and the [fork follow-up checks](2026-11-28-fork-follow-up.md).
2. **Continue the host tracks in parallel.** Use the classic script and WebGLStudio browser fixtures, and the ESM integration and Playwright fixtures in nunuStudio. Expand existing project coverage and track reverse export, shared scene behavior and shader materials as separate milestones. The [host runtime contract](2026-12-07-host-runtime-contract.md) (proposed) sets out what core adds for engine hosts, from the [nunuStudio host integration audit](../audits/2026-12-07-nunustudio-host-integration.md). Done: the re-vendor check (H4), host seams C5, C6, D4 and pack flavours B5. Stage 1 (A1–A4, A6, B1, B2) is implemented on `LG/dev_host_stage1` ([Host runtime contract stage 1 track](#host-runtime-contract-stage-1-track)). Merged into `LG/dev`. Next: stage 2.
3. **Add a headless entry for 0.19.** *Done on `LG/dev_headless_entry` (M6, above).* Verify graph execution without canvas dependencies and preserve the existing ESM, CommonJS and typed `./core` consumers. Use the host fixtures during later canvas and bundler refactors.
4. **Review one bounded editor proposal.** Example viewport fit and guide docking are implemented ([verification](../executions/2026-12-02-example-workability.md)). Basics/events metadata and a real pack template remain candidate authoring work. A small browser fixture can check discovery and one-step undo.

See the [pipeline and priority review](2026-11-27-pipeline-priority-review.md) for tasks, status, acceptance checks, dependencies and cards.

## Waiting for you

The only list of blocked work. Every row has the same four parts, and the recommendation is what happens on a plain "yes". Remove a row once it is answered and record the answer in the linked plan or decision.

**Do by hand**

| ID | Question | Recommendation | Unblocks |
|---|---|---|---|
| M7 | Does the launcher work on Windows and macOS? | Run `lg setup` and `lg doctor` once on each | LCH-01, release validation |
| I2 | Does Ctrl+V import work in Chromium? | Paste one Node-RED flow in the editor | Closes interop I2 |
| C4 | Does Unreal Engine 5 accept a Blueprint written here? | Needs a person with UE5; stays experimental until then | Unreal write-back |
| C8 | Does a workflow built here run in a real ComfyUI? | Load your `/object_info` in `apps/compat/`, build one workflow and queue it | Removes the untested note on ComfyUI |

**Choose what comes next**

| ID | Question | Recommendation | Unblocks |
|---|---|---|---|
| REL-1 | Merge the rc.7 pull request ([PR #16](https://github.com/atlasan/litegraph.js/pull/16)) into `master` and tag `v0.18.3-rc.7`? | Yes, after a look at the changed defaults in [CHANGES](../../CHANGES.md) | Finishing 0.18.3 |
| FLW-16 | Build breakpoints and stepping, which you deferred? | After the candidate; the execution trace is its base | Flow debugger phases 2 to 4 |

**Allow a removal**

| ID | Question | Recommendation | Unblocks |
|---|---|---|---|
| CL-4 | Delete `LG/dev_priorities_refresh` and `LG/dev_nunu-status` on GitHub? Approved 2026-12-30, but agents may not delete remote branches | The user deletes both on GitHub | The same |

## 0.18.1 legacy editor restoration and editor polish

**Implemented and verified on Linux.** The restored legacy shell comes from `684a5459`. The local `npm run check` passed 1,174 Jest tests, 178 integration tests, 17 Firefox smoke scenarios and five browser-to-Node execution parity cases. `npm run check:fresh` confirmed that the 0.18.1 milestone bundles match a fresh build.

- **Legacy editor.** Restore the original full editor at `/editor/editor_legacy.html`, using its historical layout and controls as the baseline. It should feel familiar alongside the current editor, with the original feature set and without the fork's extensions or customization. Populate its Demo menu with compatible original demos and new demos that open and run on the legacy runtime. Check that legacy workflows can be opened, edited, run, saved and reopened.
- **Minimal editors.** Keep the existing lightweight legacy editor available at its own URL and use it as a reference for building additional minimal editors around specific use cases. Start with opening, editing and running a legacy workflow, and embedding a LiteGraph canvas in a host page. Give each example the controls it needs for its use case and document how to launch it.
- **Editor links and Demo menus.** Give the current and legacy editors matching, clearly labeled toolbar links to each other. Organize each Demo menu into categories with collapsible subcategories.
- **Built-in node types.** Review base-node input and output types, starting with Basics and Events. Declare a concrete type wherever the node has a defined contract and reserve `*` for genuinely generic slots. Check that existing valid workflows still load and run.
- **Sequence.** Start new `events/sequence` nodes with two inputs and two outputs. Adjust the slot count and node size automatically as slots are used or freed, with stable spacing and smooth resizing around existing connections. Keep existing saved slot indices and event delivery order.
- **Insertion on connected slots.** When inserting a node from an occupied input or output slot, place it between the endpoints of that connection and reconnect both sides. Verify insertion from either end and that a single undo restores the original link.
- **Event and execution slots.** Make event slot markers slightly smaller and keep their hit areas easy to use. Prefer the dedicated `onTrigger` and `onExecuted` ports high on the node, with arrow markers that distinguish input from output. Expose the dedicated ports and their placement through the node menu.
- **Link labels.** Enable labels by default and keep each label to the most specific compatible type inferred from both the output and input. Avoid repeating matching types or showing a wildcard when the other endpoint supplies a concrete type.
- **Canvas context menu.** Remove the `(execution: …)` suffix from the right-click **Options** item. The execution model remains accessible from the Options panel and graph status control.
- **Function nodes example.** Reproduce the reported warning when opening or running **Function nodes** (`function-replication`), fix its cause, and verify that each instance runs independently through its `call` input and produces the expected Watch value without a warning.

The 0.18.1 Bun integration suite passes all 185 tests with per-file isolation, including the original random-console workflow snapshot and the network security regressions. Bun remains the preferred app and script runner, with Node compatibility checked alongside it. `bun run check:bun` validates the native Bun suite and launcher after a build; requested Bun local CI checks fail the run on errors. [Full local CI proof](../executions/2026-12-02-0181-full-local-ci.md). [Release checks](../../docs/development.md#local-ci)

**Current editor follow-up.** Compact Sequence layouts, typed slot and widget bindings with bulk property exposure and opt-in custom inputs, named workflow saves, the collapsible Nodes palette, keyboard context menus, and link-drag panning are implemented in the 0.18.1 release candidate. Expanded title renaming, compact collapsed controls, and configurable screen-size hover help are also included. Input widgets use full controls at 100% zoom and editable compact controls below it. Group-title overflow and the subdued overview type label are opt-in. See the [editor guide](../../docs/guide.md#node-titles-controls-and-tooltips). Default-on click-to-connect and the empty-drop handoff to node search are implemented. Keyboard navigation uses the command registry, with a searchable editor panel for contextual shortcuts and saved overrides. Socket and widget labels show at editing zoom by default, with a hover-only canvas option.

**Texture Preview at overview zoom.** nunuStudio’s Graph Debug fits the texture graph at 40% zoom. Its Texture Preview opts into background drawing with `draw_background_in_overview` so the thumbnail stays visible below the compact-widget threshold.

The [text and number editors](../../docs/guide.md#editing-text-and-numbers) support multiline editing and per-field limits in Details and on the canvas. Text nodes wrap and clip by default and offer four collapsed summaries. Number popups preview expressions and use the field's step and range.

The [typed inputs as widgets plan](2026-11-29-input-widgets.md) records the shared value contract, optional property exposure, and the audit of all 25 base-pack nodes.

The release includes automatic typed input editors, reviewed base and math bindings, and registry-wide compatibility checks. [Peer review and rollout plan](2026-11-29-automatic-input-widget-review.md)

**Full 0.18.1 local CI (2026-12-02).** Commit `40eecfa1`, including Engine.IO 6.6.12 and ws 8.23.0, passed all full local CI steps in a clean clone: 1,211 Jest tests, 185 Node integration tests, 25 Firefox smoke scenarios, five browser/Node parity cases, snapshot guard, zero runtime audit findings, packed install 9/9, ComfyUI schema 79/79 with no content differences, and native Bun integration 185/185 plus its launcher. Dependency release age is now a preference rather than a strict minimum: younger releases require disclosure and confirmation, with the approval for Engine.IO 6.6.12 recorded. [Committed CI proof](../executions/2026-12-02-0181-full-local-ci.md). [Engine.IO security verification](../executions/2026-12-02-engineio-security-verification.md)

## Examples screenshot and workability follow-up

Implemented from `LG/dev` @ `00df4e7a`, at the user's request to verify usability, flows, nodes and presets against the ideas and plans. The local capture module, guide docking, responsive toolbar, shared DPI sizing, consistent undo/preset switching, demo discard protection and source-page startup fixes are recorded in the [execution](../executions/2026-12-02-example-workability.md). HMD-08 now includes a readable narrow-canvas starting view. Property presets (X-11), settings profiles (X-12), dockable panel layouts (X-13), touch gestures (X-09) and dynamic guided tours (FLW-28) remain separate proposals. Hardware and external-service acceptance remains host-dependent.

The December 3 screenshot follow-up adds hover-first socket value display, shared tooltip appearance controls, explicit Details access, and compact binding actions shared by the inspector and menus. See the [socket and binding record](../executions/2026-12-03-socket-and-binding-polish.md) and [shared tooltip record](../executions/2026-12-03-shared-tooltip-appearance.md).

## Node base unification track

**Node-base publication (2026-12-11):** source stabilization is committed in five parts (`290e80f9`, `e97eb799`, `f6022757`, `173f2284`, `40e2ac96`). The coupled nunuStudio N18/vendor commit is `a7cdbcb24`. [Publication ledger](../executions/2026-12-11-node-base-publication.md) records independent clean-clone checks, final tag proof and reciprocal exact-source links. The shared `node-base-compat-2026-12-11` tag is an integration checkpoint, with no package version or tracked main bundle refresh. The entries below dated 2026-12-10 and 2026-12-11 were written before those commits; where they say uncommitted, the work has since been committed.

**Node-base compatibility and shader integration (2026-12-10):** [verification](../executions/2026-12-10-shader-integration.md) supersedes the shader/N18/GPU open items in the [earlier review](../executions/2026-12-10-node-base-follow-up.md). P0 fixtures, NBC-1/2 adapters and NBC-3 metadata remain. The reviewed shader source is composed into dev with native context recovery and owned-resource cleanup; its original topic checkout is unchanged. Frozen full gate: 1,591 Jest, 205 integration, 38 Firefox and five parity. Native WebGL 1/2 repeated restoration/feedback/ownership passed. The exact shader-integrated bundle and N18 host-label adapter passed all 142 existing cases on the actual `nunu_litegraph` checkout; reciprocal provenance is in its `source/lib/litegraph/COMPATIBILITY.md`. Both HEADs remain unchanged and work is uncommitted. Result/session defaults are unchanged; [policy alternatives](2026-12-10-node-base-result-session-ledger.md) remain proposed. Optional style work stays deferred.

**Node-base source closure (2026-12-11):** the remaining Libraries, introspection, Node process/system and graph-specific subgraph reviews are complete. [Closure audit](../audits/2026-12-11-node-base-closure.md) classifies the needed fixes; [execution and host provenance](../executions/2026-12-11-node-base-closure.md) record cumulative acceptance. Category-local adapters/cancellation and a resource-only containing-subgraph detach preserve saved ports, graph interfaces and existing Stop/result defaults. Final gate: 1,609 Jest / 221 integration / 38 Firefox / five parity, native WebGL 1/2 and 52/52 affected host cases on the exact final bundle. The preceding full candidate passed 142/142; counts/versions remain separate. NBC-1/2/3/6/7 are implemented/covered; NBC-4/5 policy alternatives remain proposed pending a maintainer decision, with no silent default change. NBC-8 optional styling/restructuring is deferred. Hardware, production signaling/services, standalone WebGLStudio and later clean-commit CI remain explicit limits.

**P1 host/protocol compatibility implemented (2026-12-10):** [verification](../executions/2026-12-10-network-host-compatibility.md). WebRTC retains deprecated Promise-returning helpers and no-argument channel binding with current ownership guards. WebSocket supports explicit per-node, nonserialized host decoders; unknown classes remain plain data by default. Twenty-two new cases plus the full gate passed. Gamepad support, result/session policies and native remote-peer acceptance remain separate; parallel shader work is untouched.

**P0 Basics/shared compatibility implemented (2026-12-10):** [verification](../executions/2026-12-10-basics-shared-compatibility.md), [historical corpus](../../test/fixtures/node-base-compatibility/README.md). Twenty-four new tests cover saved identities/geometry, Script C and permissions, File ownership/persistence, Console, Watch and accepted editor/history behavior. Details now avoids history entries for vetoes and normalized no-ops; accepted previews remain one undo step. All validation gate stages completed (integration/browser stages rerun with required local access). P1 host/protocol adapters are recorded above; lifetime/result choices remain separate; parallel host/flavour/shader work is preserved.

**Compatibility consolidation (implementation followed up 2026-12-11):** [current audit](../audits/2026-12-10-node-base-compatibility-follow-up.md), [before/after findings](../audits/2026-12-08-node-base-compatibility.md), and [prioritized proposal](2026-12-10-node-base-compatibility-consolidation.md). Retain necessary repairs and completed host seams/pack flavours; start with Basics/shared historical workflows, then supported host/protocol adapters and explicit result/session policies. The 273-type comparison found stable default port order/types and modes. The separate shader snapshot has since been reviewed, composed and host-tested; the closure record supersedes that pending item. No broad rollback or optional result/session policy is introduced.

The five fixes selected from the catalog investigation are implemented on `LG/dev_node_base`. Script enforces permission at both entry points, bound widgets publish accepted values, File discards superseded completions, Watch inspects cycles and accessors, and Console supports opt-in action payloads. Alert and Download own their pending callbacks. [Implementation and checks](../executions/2026-12-06-basics-lifecycle.md)

The [investigation](../memories/research/2026-12-06-node-authoring-investigation.md), [coverage matrix](../memories/research/node-authoring-2026-12-06/coverage.md) and [contributor examples](2026-12-06-node-authoring.md) explain the scope. The [initial node base work](../executions/2026-12-06-node-base.md) covers slot readers, constants and collection operations. Dropped-file persistence and pending I/O reporting are implemented. New drops save a name and a blank URL for older readers. File owns its status using the existing protocol. Unmarked URLs keep their original interpretation. Property-event timing and changes to existing defaults remain separate compatibility decisions. [File persistence and status record](../executions/2026-12-06-file-persistence-and-status.md) [Lifecycle proposal](2026-12-06-node-base-lifecycle.md)

**Built-in category pass.** Events is the first category reviewed on `LG/dev_node_base`. Reviewed all 14 registrations in `src/nodes/events.js`, including `basic/data_store`. The pass adds usage guidance and corrects demonstrated routing, output freshness, timing, serialization and undo defects. [Events audit](../audits/2026-12-06-events-authoring.md) [Implementation record](../executions/2026-12-06-events-authoring.md)

Logic follows Events on `LG/dev_node_base`. Reviewed all 10 Logic registrations and corrected boolean port reads, Selector and Sequence value handling, and invalid loop invocations while keeping saved ports, modes and loop call scopes. [Logic audit](../audits/2026-12-06-logic-authoring.md) [Implementation record](../executions/2026-12-06-logic-authoring.md)

Math follows Logic on `LG/dev_node_base`. Reviewed all 24 `math/*` registrations in `src/nodes/math.js`. Corrected scalar conversion, descending range clamping, rolling-window state, boolean outputs, undefined increments and invalid octave counts. The six Math3D registrations in the same file belong with the separate Math3D category review. [Math audit](../audits/2026-12-06-math-authoring.md) [Implementation record](../executions/2026-12-06-math-authoring.md)

Math3D follows Math on `LG/dev_node_base`. Reviewed 21 registrations across `math3d.js` and the six vector helpers in `math.js`. Corrected both Euler host signatures, zero normalization, missing quaternion pass-through, input loss in component splitters and remap source retention. [Math3D audit](../audits/2026-12-06-math3d-authoring.md) [Implementation record](../executions/2026-12-06-math3d-authoring.md)

Geometry follows Math3D on `LG/dev_node_base`. Reviewed 12 active registrations, including five deferred LiteGL types. Corrected CPU geometry updates, mesh buffer replacement and script permission enforcement. The host camera and GPU draw paths still need real rendering verification. [Geometry audit](../audits/2026-12-06-geometry-authoring.md) [Implementation record](../executions/2026-12-06-geometry-authoring.md)

Strings follows Geometry on `LG/dev_node_base`. Reviewed eight registrations, replaced generated wrappers with named classes, and fixed precision bounds and stale table outputs. [Strings audit](../audits/2026-12-07-strings-authoring.md) [Implementation record](../executions/2026-12-07-strings-authoring.md)

Objects follows Strings on `LG/dev_node_base`. Reviewed ten registrations and corrected script permission, stale method receivers, property result freshness and JSON Editor paths. [Objects audit](../audits/2026-12-07-objects-authoring.md) [Implementation record](../executions/2026-12-07-objects-authoring.md)

Graphics follows Objects on `LG/dev_node_base`. Reviewed ten registrations and corrected media replacement and capture cleanup, plot history, fade settings and shared canvas drawing state. [Graphics audit](../audits/2026-12-07-graphics-authoring.md) [Implementation record](../executions/2026-12-07-graphics-authoring.md)

Color follows Graphics on `LG/dev_node_base`. Palette handles one usable stop, skips malformed stops and clears missing results. Its saved ports and CSS output format are preserved. [Color audit](../audits/2026-12-07-color-authoring.md) [Implementation record](../executions/2026-12-07-color-authoring.md)

Input follows Color on `LG/dev_node_base`. Gamepad returns neutral data on loss, handles partial controller reports and delivers native button press events. [Input audit](../audits/2026-12-07-input-authoring.md) [Implementation record](../executions/2026-12-07-input-authoring.md)

MIDI follows Input on `LG/dev_node_base`. Reviewed 12 registrations and corrected port ownership, short packets, channel-aware notes, stale file loads and keyboard note releases. [MIDI audit](../audits/2026-12-07-midi-authoring.md) [Implementation record](../executions/2026-12-07-midi-authoring.md)

Audio follows MIDI on `LG/dev_node_base`. Reviewed 15 active registrations and corrected route ownership, oscillator restart, capture and decode cleanup, script permission, and spectrum bounds. [Audio audit](../audits/2026-12-07-audio-authoring.md) [Implementation record](../executions/2026-12-07-audio-authoring.md)

Network follows Audio on `LG/dev_node_base`. Reviewed nine `network/*` registrations and the optional browser OSC client. Corrected request outcomes, retry timing, endpoint changes, and WebRTC and OSC message delivery. [Network audit](../audits/2026-12-07-network-authoring.md) [Implementation record](../executions/2026-12-07-network-authoring.md)

HTML follows Network on `LG/dev_node_base`. Reviewed 12 registrations and corrected overlay content updates, JSON inspection, listener ownership, and DOM mutation outcomes. [HTML audit](../audits/2026-12-07-html-authoring.md) [Implementation record](../executions/2026-12-07-html-authoring.md)

Interface follows HTML on `LG/dev_node_base`. Reviewed the ten `widget/*` registrations in `interface.js` and corrected control edits, linked fallbacks, pointer release, and preview rendering. [Interface audit](../audits/2026-12-07-interface-authoring.md) [Implementation record](../executions/2026-12-07-interface-authoring.md)

Watch follows Interface on `LG/dev_node_base`. Reviewed the dedicated Tree display and legacy `watch/value` replacement. Corrected branch hit testing, scheduled redraws, and input refresh on stopped graphs. [Watch audit](../audits/2026-12-07-watch-authoring.md) [Implementation record](../executions/2026-12-07-watch-authoring.md)

WebGL Textures follows Watch on `LG/dev_node_base`. The `gltextures.js` pass corrects native texture drops, source and preview freshness, Color's saved fallback, and Downsample's GPU pool ownership. [WebGL Textures audit](../audits/2026-12-07-webgl-textures-authoring.md) [Implementation record](../executions/2026-12-07-webgl-textures-authoring.md)

WebGL FX follows WebGL Textures on `LG/dev_node_base`. The four FX types and shared texture target callers render through scratch space when a sampler and destination alias. Both input identity in Texture reuse mode and separate outputs in the existing FX reuse mode are preserved. [WebGL FX audit](../audits/2026-12-07-webgl-fx-authoring.md) [Implementation record](../executions/2026-12-07-webgl-fx-authoring.md)

**Checkpoint.** The first node base series is [integrated into `LG/dev`](../executions/2026-12-08-node-base-integration.md). Shader graphs and the remaining Libraries, introspection, Node process/system and graph-specific reviews are complete and committed; see the [closure record](../executions/2026-12-11-node-base-closure.md). The [handoff](../executions/2026-12-07-node-base-handoff.md) records the local commit series, remaining compatibility decisions and acceptance work.

## Status at a glance

| Wave | Theme | Status |
|---|---|---|
| Track | [Legacy project compatibility and 3D editor integration](2026-11-27-legacy-projects-and-editor-integration.md) | **In progress.** WebGLStudio’s bundled and Atlasan classic runtimes pass the same code, material shader, and integration suites. The host’s `test/legacy-compat/modern-comparison.json` records the results. nunuStudio (branch `nunu_litegraph`, three.js r187) has milestone 4 done: the prototype-format import, graph tab, object bindings, host-driven Play and Stop, Graph Debug, bundled starters, and the published web runtime ([verification](../executions/2026-11-27-nunustudio-litegraph.md)). Its milestone 6 work also landed: Shader Graph materials, WebGLStudio `.GRAPH.json` import and export, and ShaderCode ports, covered by its Playwright suites. Reverse export remains open. Texture Preview supports overview detail (see [0.18.1](#0181-legacy-editor-restoration-and-editor-polish)). |
| Track | [Browser and Node execution parity](2026-11-27-browser-node-execution-parity.md) | Trace comparison covers linked instance state and deferred queues across stop/start, reopen, and explicit clearing, plus paused inspection for unavailable models |
| 0 | Safety and correctness | **Done**: [PR #5](https://github.com/atlasan/litegraph.js/pull/5) merged into `master`; follow-up [PR #6](https://github.com/atlasan/litegraph.js/pull/6) merged into `master` and `LG/dev` |
| 1 | Platform layer | **Done** (`LG/wave1_platform` + `LG/wave1_finish`), merged into `LG/dev` and `master` ([PR #8](https://github.com/atlasan/litegraph.js/pull/8)) |
| 2 | Authoring core (standalone ports) | **Done**: 2a (subgraphs, groups, clipboard, search) on `LG/wave2_authoring` and 2b (links, pointer gestures, floating reroutes, badges) on `LG/wave2_links`, both merged into `LG/dev` and `master` ([PR #9](https://github.com/atlasan/litegraph.js/pull/9)). See the [plan](2026-11-20-wave2-authoring-core.md). |
| 3 | Subgraph v2 and components | **Done**: 3a definitions, function node, interop ([record](../executions/2026-11-20-wave3a-subgraph-definitions.md), [probe](../executions/2026-11-20-wave3a-schema-probe.md)); 3b authoring ([record](../executions/2026-11-20-wave3b-subgraph-authoring.md)); 3c components, blueprints, SA port ([record](../executions/2026-11-20-wave3c-components.md)); merged into `LG/dev` and `master` ([PR #10](https://github.com/atlasan/litegraph.js/pull/10)). See the [plan](2026-11-20-wave3-subgraph-system.md). |
| 4 | Ecosystem and workspace features | **Done**: 4a packs and missing nodes ([record](../executions/2026-11-20-wave4a-packs.md)), 4b workspace state and execution ([record](../executions/2026-11-20-wave4b-workspace.md)), 4c links and view ([record](../executions/2026-11-20-wave4c-links-view.md)), 4d layout and palette ([record](../executions/2026-11-20-wave4d-layout-palette.md)), 4e catalog and boundaries ([record](../executions/2026-11-21-wave4e-catalog-boundaries.md)), all merged into `LG/dev`. See the [plan](2026-11-20-wave4-ecosystem-workspace.md) |
| 5 | Repository organization and packaging | **Done**: 5a packaging and 5b CI/docs ([record](../executions/2026-11-21-wave5ab-packaging-ci-docs.md)), 5c apps move ([record](../executions/2026-11-22-wave5c-apps-move.md)); in `LG/dev`. One tester controller deferred |
| 6 | Events and execution models | **Done** (6a–6e merged into `LG/dev`; [plan](2026-11-22-events-execution.md), [summary](../executions/2026-11-22-wave6e-polish.md), [decision 0002](../memories/decisions/0002-execution-models.md)): per-document execution models with `ancestors` as the default, one execution engine, node execution declarations, `legacy` compatibility; see [Wave 6](#wave-6-events-and-execution-models-done) |
| Track | Flows: node reference, declarations, examples | **Done** (in `LG/dev`) ([plan](2026-11-22-flows-reference-examples.md); steps 1–3 of the [flows direction](2026-11-22-flows-direction.md)); see [Flows track](#flows-track-reference-declarations-examples) |
| 7 | Event integration (one core, two faces) | **Done**; the two leftovers (generated doc tables, deprecation logs) and `LiteGraph.Hooks.StrictHandled` (decision 0007) done on `LG/dev_hooks_deprecations` ([plan](2026-11-25-hooks-deprecations.md), [record](../executions/2026-11-25-hooks-deprecations.md)), merged into `LG/dev` from `LG/wave7_events` and `LG/dev_events_deferred` ([plan](2026-11-22-event-integration.md), [audit](../audits/2026-11-22-event-handling.md), [record](../executions/2026-11-22-wave7-event-core.md)): hooks and typed events on `ListenerList`, compatible `onX` API. The deferred items (snapshot and order golden, hook → event helper, tap, hook typing) are done on `LG/dev_events_deferred`, merged into `LG/dev` ([record](../executions/2026-11-22-wave7-deferred.md)); see [Wave 7](#wave-7-event-integration-done) |
| Track | Panels and widgets: value types, options and node panels | **Done**, merged into `LG/dev` ([plan](2026-11-22-panels-options-node-details.md), [record](../executions/2026-11-22-panels-and-widgets.md)); see [Panels and widgets track](#panels-and-widgets-track) |
| Track | Node pin, modes and exec slots | **Done** except D ([plan](2026-11-23-node-pin-modes-exec-slots.md)): A (mode 4 = BYPASS, ON_REQUEST = 5, [decision 0004](../memories/decisions/0004-mode-4-bypass.md)) merged into `LG/dev` from `LG/dev_HMD_modes`; B (exec slots: layouts, per-model creation) merged from `LG/dev_HMD_exec_slots`; C (pin styles and quick menu, graph status chip) merged from `LG/dev_HMD_node_pin`; D (debugger notes) proposed as its own session; see [Node pin track](#node-pin-modes-and-exec-slots-track) |
| Track | Editor examples polish | **Done**, merged into `LG/dev` from `LG/dev_HMD_examples` ([audit](../audits/2026-11-23-editor-examples.md), [record](../executions/2026-11-23-editor-examples.md)): every example states its execution model, fits its nodes and explains itself; 11 new examples (basics and one per flow category); a stricter examples test; 6 library fixes |
| Track | Launcher and Bun commands (`lg.sh` / `lg.bat`) | **Done**, merged into `LG/dev` from `LG/dev_HMD_launcher` ([plan](2026-11-23-launcher-and-bun.md), [record](../executions/2026-11-23-launcher-and-bun.md)); see [Launcher track](#launcher-track) |
| Track | Group UX: body drag, title size, header toggle, space panning | **Done**, merged into `LG/dev` from `LG/dev_HMD_groups` ([record](../executions/2026-11-24-groups-ux.md)): the body pans and the title bar or Alt moves (`LiteGraph.Group.BodyDrag`), titles 12–48 px on screen (`LiteGraph.Group.TitleScale`), a capped node-pin-like toggle clear of the title, space panning fixed and on the gesture path (audit N-4) |
| Track | Next priorities, Tier 1 ([plan](2026-11-25-next-priorities-after-0.18.0-dev.2.md#execution-tracks-dependencies-and-coordination)) | **Done in `LG/dev` (2026-11-27)**, except step 6 (launcher on Windows/macOS and release validation): decisions 0005–0008 and the nvm/Bun environment; `no-undef` and the compatibility charter ([record](../executions/2026-11-25-lint-charter.md)); call scopes, D-4 ([record](../executions/2026-11-25-call-scopes.md), decision 0009); browser smoke test, USE-09 ([record](../executions/2026-11-25-browser-smoke.md)); validated loader, X-04 ([record](../executions/2026-11-25-graph-loader.md)); hook deprecations and `StrictHandled`, N-1 / decision 0007 ([record](../executions/2026-11-25-hooks-deprecations.md)). Integration: [record](../executions/2026-11-27-tier1-integration.md). Next: Tier 2 step 7, revised to deliver an additive headless entry |
| Track | Reroutes and wire editing (`LG/dev_reroutes`) | **Done** (R0–R9), merged into `LG/dev` ([plan](2026-12-19-reroutes-and-wire-editing.md)): R0 audit and R1 hit testing done ([record](../executions/2026-12-19-reroutes-r0-r1.md)), R2 reroute gestures, R3 drop on a reroute and R4 reroutes on a wire done ([R2](../executions/2026-12-19-reroutes-r2.md), [R3](../executions/2026-12-19-reroutes-r3.md), [R4](../executions/2026-12-19-reroutes-r4.md)), R5 waypoints done ([R5](../executions/2026-12-19-reroutes-r5.md)); R5b extension split done ([R5b](../executions/2026-12-19-reroutes-r5b.md)); R5c settings quality and files done ([R5c](../executions/2026-12-19-reroutes-r5c.md)); R5d fewer reroutes and reroute menu done ([R5d](../executions/2026-12-20-reroutes-r5d.md)); R6 drawing done ([R6](../executions/2026-12-20-reroutes-r6.md)); R7 commands done ([R7](../executions/2026-12-20-reroutes-r7.md)); R8 legacy Reroute nodes done ([R8](../executions/2026-12-20-reroutes-r8.md)); R9 docs done ([R9](../executions/2026-12-20-reroutes-r9.md)): the guide's "Wires and reroutes" section with the gesture table, and the generated [settings reference](../../docs/settings.md). See [Reroutes track](#reroutes-and-wire-editing-track) |
| Track | Groups, multi-line text and tag search | **Done**, committed on `LG/dev` as `ad603624` ([plan](2026-12-19-groups-text-and-search.md)): zoomed-out group drag settings, Edit group first and a group panel, multi-line group titles and group properties, one title prompt, multi-line text widget rows and Const String toggle, search synonyms and a core coverage test |
| Release | Pre-release `0.18.0-dev.2`: everything on `LG/dev` | **Merged into `master` (2026-11-24)** as `0bdeff3` from [atlasan/litegraph.js#11](https://github.com/atlasan/litegraph.js/pull/11), after a local CI `--full` proof on the head ([record](../executions/2026-11-24-release-0.18.0-dev.2-merge.md))and tagged `v0.18.0-dev.2` (annotated, pushed). **Released.** Before: steps 2–5 done and merged into `LG/dev` ([plan](2026-11-23-pre-release-0.18.0-dev.2.md), [record](../executions/2026-11-23-pre-release-0.18.0-dev.2.md)); release checks rerun on `LG/dev` @ `ce8c231` after the [audit fixes](../executions/2026-11-23-audit-fixes.md), and again on the final `LG/dev` @ `3c2ada2` on 2026-11-24, browser included (see the plan's History); push, PR and tag wait for approval; supersedes `0.18.0-dev.1`, which was never tagged; see [Pre-releases](#pre-releases) |

## Wave 0: safety and correctness (done)

**Delivered:**
- **Runner lockdown:**
  - Origin and Host checks, including IPv6 and default ports.
  - A recursive node-type denylist.
  - Script nodes disabled unless `RUNNER_ALLOW_SYS=1`.
- **LibraryManager:** no shell, validated package specs, remote server code opt-in, and waiting that ends instead of polling forever.
- **`ws` 8.22.1.**
- **CallbackHandler (B6, B14).**
- **Canvas:**
  - `dispose()` (B10), `setCanvas` (B7), `tabIndex` (B8), subgraph view restore (B11).
  - `getTopGraph`, the render-loop token, and search box changes (B12).
- **Group bounding and nesting.**
- **`LGraph.validateLinks({repair})`.**
- **Version source (B15).**
- **Dead files removed.**

**Evidence:**
- 311 Jest and 87 integration tests.
- Browser checks: editor multiview, search, subgraphs; runner own-origin and cross-origin connections.
- The [independent review](../audits/2026-11-19-wave0-pr5-review.md).

**Left open at the time:** the advisories on `socket.io-parser`, `engine.io` and `osc`. They were fixed with D7 (`17e357a`, 12 findings to 0) before the 0.18.0-dev.1 checks. Decision D1 is settled, see below.

## Wave 1: platform layer (done)

**Delivered:**
- **Registries:** `LiteGraph.commands`, `keybindings` (default/user/unset layers), `settings` (defaults, migrate, `onChange`, bind onto flags, storage adapter) and `menus` (canvas/node contributions, `{command: id}` items).
- **`LiteGraph.registerExtension`:** tracked disposal of commands, bindings, settings, hooks, menus and typed listeners; disabled list; required extensions; per-canvas hooks.
- **Extensions rebuilt on commands and key bindings:** renamer, autoconnect, keyboard_helper.
- **`LiteGraph.persistPlatformState`:** settings and the user key-binding layer survive reloads; the Editor enables it.
- **Node definitions:**
  - `static def` plus classic statics → `getNodeDefinition` / `listNodeDefinitions`.
  - `declareCapabilities` per node family; `isNodeTypeSupported`.
  - Search box matching titles, aliases and descriptions.
- **Library manifest:** `describeLibraries()` and `probeLibraries()`; object-form registrations everywhere; dead manager code removed.
- **Typed events:** link-connected/removed, node-property-changed, widget-changed, execution-step, node-error, selection-changed.
- **Widget classes** (`src/widgets.js`, `registerWidgetType`) in place of the two `switch` blocks:
  - Plain-object and legacy custom widgets keep working.
  - Number entry uses a safe arithmetic parser (it was `eval`).
  - Text and toggle widgets report correct values.
- **Widget-input sockets:**
  - `addWidgetInput` or `socket: true`: the input sits on the widget's row.
  - The widget is disabled while linked.
  - `getWidgetValue` returns the link value.
  - Dropping a link on the row connects it.
- **Unified selection:**
  - `selectedItems` covers nodes, groups and reroutes.
  - `selectItem`, `moveSelected` and `deleteSelected` are one undo step each.
  - Rectangle selection, Delete and the keyboard moves cover all three.
- **`CanvasPointer` gesture handlers** (`onClick` … `onDragEnd`, `finally`); reroute dragging moved onto them.
- **Undo:** one step per widget gesture, search insert, group drag, keyboard move, rename.

**Evidence:**
- 344 Jest and 88 integration tests.
- Browser checks in `editor_build.html`: widgets through the classes; a link dropped on a widget row; arrow keys, F2, Shift+→; a reroute drag with undo.

**Carried over to Wave 2** (they belong with the standalone ports):
- Moving node, group and link dragging onto the gesture pattern (with the `LinkConnector` port).
- Folding the canvas pointer flags and DragAndScale's own listeners into `CanvasPointer`.
- Collapsing CallbackHandler and `LGraphEventTarget` into a single pipe. Both are bridged through the extension context today, and the main points emit typed events. **Not done in Wave 2, and out of scope in Wave 6. Core done in [Wave 7](#wave-7-event-integration-done).**

## Bundled editor extension lifecycle track

The pilot builds on Wave 1 registration and Wave 7 event ordering. Auto Connect, Quick Connect, and Graph Status have live switches in the bundled editor. Extensions own their canvas and graph contributions independently, a shared graph keeps one contribution across its views, and inactive extension shortcuts use the applicable default while their saved assignments are preserved. [Extension authoring](../../docs/guide.md#extensions) · [Execution record](../executions/2026-12-14-bundled-editor-extension-lifecycle.md)

The next pass applies canvas ownership to real contributions from Node Packs and View Tools. Each missing-nodes report keeps its listeners for only as long as it is open. The minimap follows its viewport's graph and releases its element, subscriptions and queued redraw when View Tools removes it. Host-supplied minimaps keep their own lifetime. [Execution record](../executions/2026-12-15-node-packs-view-tools-cleanup.md)

Recovered editor work (an uncommitted worktree from 2026-11-29): [Workflows and Quick start](../../docs/examples.md#manage-workflows), Jump, alignment guides, the group menu with restorable node modes, hidden nodes and packs, Space panning during playback, empty automatic inputs that leave Plot drawings clear, link hover cards and narrow-widget fixes. Where it overlapped later LG/dev work, the later design was kept: widget labels shorten with an ellipsis instead of disappearing, node, widget and socket tooltips keep their style presets, and automatic input widgets keep the label-visibility and bounds checks.

Build on these examples and the existing panel host, search, and menu registries for panel provenance, owned UI layers, and menu IDs (CFY-47, CFY-49, CFY-50). Independent graph and viewport activation controls, idle loading and editor profiles remain follow-up work.

## Wave 2: authoring core (done)

**2a** ([execution record](../executions/2026-11-20-wave2a-authoring.md)): subgraph conversion and unpack (B2, B3), group fit / mode / group-selected, clipboard fragments with groups and reroutes plus `insertFragment`, and ranked search with `i:` `o:` `c:` `s:` and definition filters.

**2b** ([execution record](../executions/2026-11-20-wave2b-links.md)):
- link dragging: snap and highlight to a compatible slot, `link-drag-start` / `link-drag-end` events (H5), drag from a reroute or a link center, and the `quick_connect` extension (link-release actions, chain selection)
- node, group and link drags as `CanvasPointer` gestures, with a multi-selection drag that works
- floating reroutes (ComfyUI `floatingLinks` modelled); reroutes move with the selection
- node badges (id, source, lifecycle), title buttons, the group header toggle

**Carried over** (to Wave 4, with the link style resolver):
- Folding DragAndScale's own listeners and the canvas pointer flags into `CanvasPointer`.
- RenderLink classes, and split title drawing with icons (H2).
- Carrying reroutes across a subgraph boundary on conversion and unpack.

## Wave 3: subgraph v2 and components (done)

ADR 0001 (D2): option B, accepted 2026-11-20 after 3a. Plan: [Wave 3: subgraph system](2026-11-20-wave3-subgraph-system.md) (accepted; decisions W3-1–W3-6 taken).

- Definitions (`definitions.subgraphs`), virtual IO nodes (`-10`/`-20`) and stable slot ids.
- Promoted widgets with host-owned values; host-slot rebinding by id, then signature, then name.
- Path ids and the `ExecutableNodeDTO`-style resolver for the inspector.
- SA's 14 subgraph test files ported as acceptance cases.
- Blueprints: insert as a copy; linked instances only as an explicit later choice.

## Wave 4: ecosystem and workspace (done)

Plan: [Wave 4: ecosystem and workspace](2026-11-20-wave4-ecosystem-workspace.md) (accepted; decisions W4-1–W4-7 taken).

| Part | Items | Status |
|---|---|---|
| 4a | **Pack manifest** (`id`, `version`, `requires.litegraph`, nodes, extensions, libraries, templates, locales) and registry, builtin packs per family (D6), provenance stamping, a missing-nodes report on load, **replacement mappings as data** | **Done** on `LG/wave4a_packs`, merged into `LG/dev` ([record](../executions/2026-11-20-wave4a-packs.md)) |
| 4b | `graph-changed` / `viewport-changed` (H9), **dirty flag** and draft autosave, **shared execution-state protocol** between the editor and the runner, node status / progress / error overlays, split title drawing with icons (H2, carried over) | **Done** on `LG/wave4b_workspace`, merged into `LG/dev` ([record](../executions/2026-11-20-wave4b-workspace.md)) |
| 4c | RenderLink classes (carried over), **link style resolver** (spotlight, dim by type, hidden or labelled links), link router plug-in, **minimap** with decoration layers (H1, H9), DragAndScale listeners into `CanvasPointer` (carried over) | **Done** on `LG/wave4c_links`, merged into `LG/dev` ([record](../executions/2026-11-20-wave4c-links-view.md)) |
| 4d | **Auto-layout adapter** (dagre loaded on demand, ELK optional; one transaction; selection scope), **node palette** with drag-to-canvas, favourites and a preview | **Done** on `LG/wave4d_layout`, merged into `LG/dev` ([record](../executions/2026-11-20-wave4d-layout-palette.md)) |
| 4e | **Catalog cleanup** (one watch node, `jquery` → `html`, one network naming scheme, category roots) through 4a mappings; reroutes across subgraph boundaries (carried over) | **Done** on `LG/wave4e_catalog`, merged into `LG/dev` ([record](../executions/2026-11-21-wave4e-catalog-boundaries.md)) |

## Wave 5: repository organization and packaging (done)

From the [workspace plan](2026-11-01-workspace-structure-and-memory.md) and the 11-18 roadmap phases 2 and 5:

- **Packaging truthfulness:** an exports map without `./build/*` wildcards, real runtime dependencies, no `defaults_debug.js` in library builds.
- **CI:** test the local output and check that validation leaves the tracked milestone snapshot untouched. `npm run ci:local` records the proof (D10); the GitHub workflow is kept, gated off.
- **Documentation:** README, getting-started, architecture docs; generated API docs out of the authored tree. **Not done:** the generated API is still in `docs/api/` (see the [state audit](../audits/2026-11-23-state-audit.md) §3); it is regenerated for 0.18.0-dev.2 (D-3).
- **Applications:** move the editor, tester and runner apps into their own homes; one defaults module; one tester controller (**not done**: N-3).

## Pre-releases

- **0.18.0-dev.1** ([plan](2026-11-20-pre-release-0.18.0-dev.1.md), [record](../executions/2026-11-22-pre-release-0.18.0-dev.1.md)): Waves 4 and 5, D7 and the loose ends were done and the version was bumped on `LG/release_0.18.0-dev.1`. It was **never pushed or tagged**, and is **superseded** by 0.18.0-dev.2.
- **0.18.0-dev.2** ([plan](2026-11-23-pre-release-0.18.0-dev.2.md)): everything on `LG/dev` (Waves 0–7, the flows and panels tracks; since 2026-11-24 also the editor examples, launcher, node pin and modes, and group UX tracks, folded into its `CHANGES.md` section), from the [state audit](../audits/2026-11-23-state-audit.md). Records hygiene, three pre-release fixes (D-1 to D-3), version and release checks on `LG/dev_release_0.18.0-dev.2`. **Done** and merged into `LG/dev` ([record](../executions/2026-11-23-pre-release-0.18.0-dev.2.md)). Pushed and merged into `master` on 2026-11-24 (`0bdeff3`, PR #11, [record](../executions/2026-11-24-release-0.18.0-dev.2-merge.md)); tagged `v0.18.0-dev.2` the same day.

## Wave 6: events and execution models (done)

[Plan](2026-11-22-events-execution.md) (accepted 2026-11-22; open decisions 3–8 adopted as recommended; forced pulls are memoized per frame and call). One branch per part, merged into `LG/dev`:

| Part | Items | Status |
|---|---|---|
| 6a | Characterization matrix and golden snapshots; B5, B9, B10, B11, B13, B15, B16, B17 | **Done** on `LG/wave6a_ensure`, merged into `LG/dev` ([record](../executions/2026-11-22-wave6a-ensure.md)) |
| 6b | `src/execution.js` engine and model registry; `config.execution`; the `ancestors` semantics; boundaries; `event-dropped`; `strict` and `event` | **Done** on `LG/wave6b_engine`, merged into `LG/dev` ([record](../executions/2026-11-22-wave6b-engine.md)) |
| 6c | `static def.execution`; mode validity; flow-node rewrites; `checkExecution` and the badge | **Done** on `LG/wave6c_declarations`, merged into `LG/dev` ([record](../executions/2026-11-22-wave6c-declarations.md)) |
| 6d | Graph info model combo; `execution-state` for action and pull runs; runner page overlay; runner parity | **Done** on `LG/wave6d_graphinfo`, merged into `LG/dev` ([record](../executions/2026-11-22-wave6d-graphinfo-runner.md)) |
| 6e | Deprecations; docs; decision record | **Done** on `LG/wave6e_polish`, merged into `LG/dev` ([record](../executions/2026-11-22-wave6e-polish.md), [decision 0002](../memories/decisions/0002-execution-models.md)) |

## Wave 7: event integration (done)

[Plan](2026-11-22-event-integration.md) (accepted 2026-11-22), from the [event handling audit](../audits/2026-11-22-event-handling.md). Implemented on `LG/wave7_events`, reviewed ([audit](../audits/2026-11-22-wave7-review.md)) and merged into `LG/dev` ([record](../executions/2026-11-22-wave7-event-core.md)).
- **Target ("one core, two faces"):** the legacy `onX` callbacks, the CallbackHandler hooks and the typed events run on one listener engine. Hooks stay the intercept face and typed events the observe face, fired in one documented order. The API stays compatible.
- **Fixes:**
  - registering during a dispatch re-runs handlers, or hangs (E1);
  - a throwing hook aborts the chain (E2);
  - each call site reads results its own way (E3);
  - a dispatch costs ≈ 32× a direct call (E4);
  - the pairs of hooks and events have no defined order and cover different points (E5, E6);
  - the docs and typings have drifted (E7).
- **Adds:**
  - `LiteGraph.events`;
  - group, reroute and slot events;
  - `ctx.listen`;
  - wildcard observers;
  - a dispatch tap for the trace (USE-34).

| Part | Items | Status |
|---|---|---|
| 7a | Characterization: hook semantics, results with and without handlers, E1/E2 regressions, a benchmark baseline (`test/hook-pipeline.test.js`); the per-site result snapshot (`test/hook-results.test.js`) and the order golden (`test/hook-order.test.js`) | **Done** (snapshot and golden on `LG/dev_events_deferred`, merged) |
| 7b | `ListenerList` (the plan's `ListenerStore`) and the `installHooks` mixin; copy-on-write, error isolation, fast path, disposers | **Done** |
| 7c | `CallbackHandler.is` / `handled` / `valueOf` (the plan's `hookResult`) on 21 sites, each keeping its rule; panel hook bypasses; E12 and E13 fixed; `objectOf` on the 8 menu-array sites | **Done** (menu sites on `LG/dev_events_deferred`, merged) |
| 7d | Selection parity; `LiteGraph.events`; group events; `fireHookThenEvent` (hook → `onX` → event, event skipped after a veto) | **Done** (helper on `LG/dev_events_deferred`, merged) |
| 7e | `ctx.listen`, `events.on("*")`, `priority`; the emitted-versus-declared event check; docs; decision [0003](../memories/decisions/0003-event-pipe.md); the dispatch tap; typed hook maps and the declared-hooks check | **Done** (tap and typing on `LG/dev_events_deferred`, merged) |
| 7f | The leftovers (N-1 in the [state audit](../audits/2026-11-23-state-audit.md)): hook and event tables in `docs/callbacks.md` generated from the maps (`npm run docs:callbacks`, freshness test); one-time deprecation logs for `cb_handler`, `callbacks_handlers`, `callbackhandler_setup`. Plus decision [0007](../memories/decisions/0007-hook-handled-rule.md): `LiteGraph.Hooks.StrictHandled` and `CallbackHandler.handledAt` on the 8 lenient sites | **Done** on `LG/dev_hooks_deprecations` ([plan](2026-11-25-hooks-deprecations.md), [record](../executions/2026-11-25-hooks-deprecations.md)) |

Open decisions: see D8 below and the [plan](2026-11-22-event-integration.md#open-decisions-each-with-a-recommendation).

## Flows track: reference, declarations, examples

[Plan](2026-11-22-flows-reference-examples.md) (accepted 2026-11-22). These are steps 1–3 of the [flows direction](2026-11-22-flows-direction.md), from the [event flows audit](../audits/2026-11-22-event-flows-audit.md). It is parallel work, so it has no wave number.

| Part | Branch | Items | Status |
|---|---|---|---|
| Reference | `LG/dev_flows_reference` | `npm run docs:nodes` (`tools/node-reference.mjs`) → `docs/nodes/` (local, not committed: D9); pack descriptions; `def.usage`; catalog test | **Done** ([record](../executions/2026-11-22-flows-reference.md)) |
| Declarations | `LG/dev_flows_declarations` | `pure` / `ticks` / default modes for the undeclared types; volatile nodes stay ALWAYS until FLW-02 | **Done** ([record](../executions/2026-11-22-flows-declarations.md)) |
| Examples | `LG/dev_flows_examples` | `apps/editor/examples/index.json`, pack `templates[]`, Demo menu by category, examples test, audit finding 10 | **Done** ([record](../executions/2026-11-22-flows-examples.md)) |
| Examples polish | `LG/dev_HMD_examples` | Explicit models, sizes, notes, Watch/Button controls; Basics category and one example per flow category; stricter test ([audit](../audits/2026-11-23-editor-examples.md)) | **Done** ([record](../executions/2026-11-23-editor-examples.md)) |
| Demos deep pass | `LG/dev` | Demos authored in code (`tools/examples/`): one visual language, guides for every demo, richer scenarios, three new demos, `demos.js` refactor ([record](../executions/2026-12-19-demos-deep-pass.md)) | **Done** |
| Call scopes (step 4, D-4) | `LG/dev_flows_call_scopes` | One scope id per frame, outer call, Sequence output, loop iteration and function call; `pure: "volatile"`; property version; `refresh` input; `volatile-loop-input` (FLW-01 to FLW-04, FLW-14; audit findings 1–4; [plan](2026-11-25-call-scopes.md), [decision 0009](../memories/decisions/0009-call-scopes.md)) | **Done on the branch, waiting for the merge** ([record](../executions/2026-11-25-call-scopes.md); `Local-CI: pass cc2a532`) |

**Step 4 (call scopes, D-4) accepted (user, 2026-11-25, DEC-5)** as step 2 of the [next priorities](2026-11-25-next-priorities-after-0.18.0-dev.2.md); implemented on `LG/dev_flows_call_scopes`. Steps 5–7 (lifecycle and custom events, profiles, flow docs) stay proposed; step 4 is in `LG/dev`. Step 5 can now build on Wave 7's listener core (in `LG/dev`).

## Panels and widgets track

[Plan](2026-11-22-panels-options-node-details.md) accepted 2026-11-22; done on `LG/dev_panel_and_widget` and **merged into `LG/dev`**. It is parallel work, so it has no wave number ([record](../executions/2026-11-22-panels-and-widgets.md)):
- value types ("widget for type");
- `ColorWidget` and `VectorWidget`;
- the options panel (Graph, Canvas and Settings tabs);
- the node details panel;
- panel editors and sections.

Follow-ups: movable, dockable and configurable panels (X-13). Multi-node editing (X-14), property presets (X-11) and settings profiles (X-12) are done.

## Launcher track

[Plan](2026-11-23-launcher-and-bun.md) accepted 2026-11-23 from the user's findings of that day; parallel work on `LG/dev_HMD_launcher_intake` (records) and `LG/dev_HMD_launcher` (code), both merged into `LG/dev` ([record](../executions/2026-11-23-launcher-and-bun.md)):
- `lg.sh` / `lg.bat` → `tools/lg/lg.mjs` on Bun or Node: start, stop, restart, status, open, logs, info, menu; state in `.lg/`.
- The apps run on Bun (`bun run editor:bun`, `graphrunner:bun`); `"node"` runtime declarations match Bun.
- **Bun-first toolchain (2026-12-19):** Bun is the default for scripts, apps, docs and agent guidance; npm and Node 22 remain the supported fallback. Chained scripts keep the invoking package manager (`tools/run-scripts.mjs`); local CI runs `bun run check` when Bun is installed; `package-lock.json` stays the only lockfile. [Decision 0013](../memories/decisions/0013-bun-first-toolchain.md), [record](../executions/2026-12-19-bun-first-toolchain.md)
- **Bun track (2026-12-19):** [plan](2026-12-19-bun-track.md). Phase 1 done ([record](../executions/2026-12-19-bun-track-phase-1.md)): `lg setup` / `doctor` checks and fixes the setup (Bun, Node against `.nvmrc`, dependencies against the lock, build, Firefox), `bun --watch` server scripts, measured Bun gains. Next: portable app roots (BUN-23), then the compiled launcher and runner (LCH-06, BUN-15) and release executables (BUN-24).
- **Native compilation (in progress, 2026-12-23):** [plan](2026-12-23-native-compilation.md) and [audit](../audits/2026-12-23-native-compilation.md). `bun compile` gives fast-starting executables but slower steps; compiling the graph gives the speed. Done: cheap call ids and a leaner engine step ([record](../executions/2026-12-23-native-compilation.md)). Also done: compiled graphs as the entry `./compile` ([record](../executions/2026-12-23-compiled-graphs.md), [decision 0016](../memories/decisions/0016-compiled-execution.md) accepted). Graphs with events run their numeric parts compiled ([record](../executions/2026-12-23-mixed-graphs.md)). Next: the compiled runner (B1 to B3) or the exporter (B4). `bun run plan:native` prints the progress, `bun run check:native` audits a build.
- The editor server serves `/docs`.
- The [editor script](../../docs/getting-started.md#the-apps-in-this-repository) polls only the server and its build path helper for automatic restarts.

Open: [native Windows and macOS wrapper smoke checks](2026-11-27-pipeline-priority-review.md#launcher-and-comfyui-verification) and launcher ideas LCH-04 and LCH-06 to LCH-09. GRP-01 and the compatibility charter (C-4) shipped. The reroute audit, deeper group UI, custom-node survey and concept docs remain candidates.

## Node pin, modes and exec slots track

[Plan](2026-11-23-node-pin-modes-exec-slots.md) accepted 2026-11-23 from the user's direction of that day. It is parallel work on `LG/dev_HMD_*` branches.

**A, modes (done, `LG/dev_HMD_modes`):**
- **Numbering:** `BYPASS = 4` (as in ComfyUI) and `ON_REQUEST = 5`, with [decision 0004](../memories/decisions/0004-mode-4-bypass.md) superseding D5.
- **Bypass execution:** pass-through via `ExecutionEngine.passThrough`.
- **Migration:**
  - `LGraph.migrateModes` runs on load, keyed on the `litegraph_version` / `litegraph_modes` markers;
  - the setting `LiteGraph.Compat.UnmarkedMode4` covers unmarked files;
  - `tools/migrate-modes.mjs` rewrites files;
  - the examples and fixtures are migrated.
- **ComfyUI interop:** mode 4 is native.

**B, exec slots (done, `LG/dev_HMD_exec_slots`):**
- the `onTrigger` / `onExecuted` slots placed by anchor and offset (setting `LiteGraph.Node.ExecSlotLayout`: `rows` by default, or `edges`; registered layouts);
- one geometry for links, rows, sizes and hit tests;
- the model rule `exec_slots`, on for `ancestors` (FLW-07 promoted);
- the setting `LiteGraph.Node.ExecSlots`.

**C, pin (done, `LG/dev_HMD_node_pin`):**
- **Core:**
  - `drawNodePin`, `isOverNodePin`;
  - the pin style registry (`LiteGraph.registerNodePinStyle`, setting `LiteGraph.Node.PinStyle`, `classic` built in);
  - `node.last_run_time`;
  - the `"node-pin"` menu location, with the setting `LiteGraph.Node.TitleQuickMenu`.
- **`node_pin` extension:** the `modes` style (a shape and colour per mode, state rings, a run glow), the quick menu, and the node mode commands (Ctrl+B bypass, Ctrl+M mute).
- **`graph_status` extension:** the execution model chip, with a menu to switch the model and to start or stop.
- **Editor:** both are on.

**D, debugger (deferred):** a research record and the FLW-16 card.

## Human feedback usability track

**Done** ([plan](2026-11-23-hmd-usability-first-pass.md), [execution](../executions/2026-11-24-hmd-usability-first-pass.md)), authorized 2026-11-23 and verified 2026-11-24. Feedback intake on `LG/dev_hmd_examples_nodes_icons`, then implementation on `LG/dev_hmd_usability`, merged into `LG/dev`: pack/section starter workflows in the existing editor, six explained examples, boolean and bounded auto-watch improvements, optional glyph/emoji slot labels. SVG asset management, schema validation, automatic wiring and generated-workflow reconciliation stay deferred. This is a named track, not a wave.

**Drag panning (2026-12-20), done on `LG/dev`:** dragging nodes, reroutes or a group pans the view at the canvas edge and with Space held, with the items kept under the pointer (`LiteGraph.Canvas.DragPan.*`, on). `LGraphCanvas._edgePan` is now shared with link-drag edge panning. Covered by [test/drag-pan.test.js](../../test/drag-pan.test.js).

**Next feedback (2026-12-18):** [editor feedback plan](2026-12-18-editor-feedback-tooltips-links-search.md) (HMD-09 to HMD-14) and [node families plan](2026-12-18-node-class-hierarchy.md) (HMD-15). Item 1 (the two bugs, HMD-14) done 2026-12-18 on `LG/dev`: sockets without a value keep their name, socket cards sit beside the socket, cards hide while a context menu is open; Jest covers it, no dedicated smoke step yet. Items 2–7 done 2026-12-19 ([record](../executions/2026-12-19-editor-feedback-items-2-7.md)), with nearby-only snapping and a setting for each behaviour; open: a link-centre drag into empty space deletes the link even if the menu is dismissed. HMD-15 (node families) done 2026-12-30 ([record](../executions/2026-12-30-operator-nodes.md)). **2026-12-19 feedback (HMD-16), done:** menus fit and wheel-scroll, custom outputs and output widgets behind `LiteGraph.Node.CustomOutputs` (off), event-output buttons fire, `widget/color`, the link menu on right click, Jump ranking ([record](../executions/2026-12-19-editor-menus-custom-outputs.md)).

**Feedback of 2026-12-24 (HMD-17 and HMD-18 done):** slot click areas, search order, menu keys, removing exposed inputs and widgets, a smallest node size, Details and tooltips after a removal, and the draft bar are fixed ([record](../executions/2026-12-24-editor-feedback.md)). Variables that are easy to switch and rename, 29 everyday nodes, a choice of what collapsed nodes show and controls in Live mode followed ([plan](2026-12-24-everyday-nodes-and-live-mode.md), [record](../executions/2026-12-24-everyday-nodes-and-live-mode.md)).

**nunuStudio feedback of 2026-12-24 (HMD-19 done on `LG/dev_editor_feedback_2`, HMD-20 an idea):** the Properties menu no longer crashes on property choices that are functions or objects; Alt + drag clones a node (`LiteGraph.Canvas.AltDragClone`, on); slots take their type colour (`LiteGraph.Canvas.SlotTypeColors`, on); socket cards show a larger name and no placeholder ([record](../executions/2026-12-24-editor-feedback-2.md)). Copying values out of a graph in Live or view-only mode is [HMD-20](../ideas/cards/HMD-20-copy-values-out.md), not planned.

**Alt + drag and basic nodes in search (2026-12-30):** an Alt + drag clone is one undo step, and search puts basic nodes first (`LiteGraph.Search.CommonFirst`, on) ([record](../executions/2026-12-30-open-work-closure.md), [search record](../executions/2026-12-26-search-basic-nodes.md)).

## Node search track

**Done** 2026-12-06 ([plan](2026-12-04-node-search.md), [record](../executions/2026-12-04-node-search.md), [polish record](../executions/2026-12-06-node-search-polish.md)); accepted 2026-12-04, built on `LG/dev_node_search` and merged into `LG/dev` ([PR #12](https://github.com/atlasan/litegraph.js/pull/12)). Step 1 (golden ranking cases, `tools/bench-search.mjs`) done: 37/54 cases pass at baseline. Step 2 (definition `tags` and `keywords`, pack tags, `declareNodeSearch`) done. Step 3 (cached search entries, camelCase/initials/typo/subsequence tiers, field weights, `LiteGraph.Search.Fuzzy`) done: 48/54 cases, p95 3.1 ms at 1,138 types. Step 4 (query language: phrases, `-` exclusions, `p:`, `#`/`t:`, `is:`, `registerQueryPrefix`, token positions; old queries parse as before) done. Step 5 (slot grades with `isValidConnection` as guard, `slot` and `group` per result, the search box connects the offered slot) done: 54/54 cases. Step 6 (usage store with favourites, recents and frecency; presets `balanced` / `strict` / `habit`; sort modes; `registerRanker`; the search box and palette record insertions) done. Step 7 (`registerSearchProvider`; presets from `registerSearchboxExtra` ranked with node types; the document's subgraph definitions in search, inserted linked and connected) done. Step 8 (`src/searchbox.js` `NodeSearchBox`: structured rows, details pane, connection chips, browse mode, Shift+Enter, Tab completion, Ctrl+D, listbox ARIA; `showSearchBox` a wrapper) done. Step 9 (shared palette search sorting and grouping, guide and benchmark) done. Polish pass (2026-12-06): with the editor's type filter a dragged link found almost nothing, because built-in nodes declare no slots and the box never probed. The setting `LiteGraph.Search.ProbeSlots` (`safe` default: no `audio`/`midi`/`network`/custom capabilities) now lets it learn them once. The pass also tightened the subsequence tier, mapped highlights to the written title, and fixed IME, ←, focus, Alt+digit, Ctrl+D, Shift+Enter, splice and HiDPI issues in the box, the `is:` flags for provider items, the same-pack bonus, and the palette's sync with the box. Left open: browse category counts leave out provider items; built-in nodes still declare no slots in `static def`. One search service (`NodeSearchIndex`) for the search box and the Nodes palette: forgiving matching (prefix, initials, typos, tags), connection-aware ranking with the slot to connect, recents and favourites (USE-07), presets and subgraph providers, a structured and accessible search box (`src/searchbox.js`), and `LiteGraph.Search.*` tunables.

## Reroutes and wire editing track

On `LG/dev_reroutes` ([plan](2026-12-19-reroutes-and-wire-editing.md), accepted 2026-12-19 with the recommended defaults). One hit-test order and gesture table for wires and reroutes, like Unreal Engine's wire knots, with ComfyUI documents unchanged. Every behaviour is a structured setting under `LiteGraph.Canvas.Reroute.*`.

- **Done:** R0 audit tests (ComfyUI 0.4 / 1.0 round trips, legacy `Reroute` nodes, pinned gestures), the version 1 subgraph-definition export fix, and R1 `canvas.hitTest` ([record](../executions/2026-12-19-reroutes-r0-r1.md)).
- **Done:** R2 reroute gestures: Drag and DoubleClick settings, chain selection, Alt+click and Shift+Delete ([record](../executions/2026-12-19-reroutes-r2.md)).
- **Done:** R3 drop on a reroute: tap its source, rewire through it, revive a floating chain, with a hover hint and refusal reasons ([record](../executions/2026-12-19-reroutes-r3.md)).
- **Done:** R4 reroutes on a wire: drag or double click a wire to add one in that segment, Alt+click and right-click menu, `WireDrag` and `NodeOnWire` settings ([record](../executions/2026-12-19-reroutes-r4.md)).
- **Done:** R5 waypoints while dragging: R (or a click in click-to-connect) drops a reroute and the link goes on from it; Escape removes them; dropped on empty space they stay as a floating chain; **Add reroute here** in the release menu ([record](../executions/2026-12-19-reroutes-r5.md)).
- **Decided (R-F):** basic, native and compatible reroutes in the core, safe with extensions off; advanced editing and its customization in a `litegraph.reroutes` extension with complete, documented settings that also load from files ([plan](2026-12-19-reroutes-extension-and-settings-files.md), accepted).
- **Done:** R5b the Reroute editing extension (`litegraph.reroutes`, on by default) on new canvas interaction hooks; the core keeps basic, compatible reroutes ([record](../executions/2026-12-19-reroutes-r5b.md)).
- **Done:** R5c every setting complete (tooltips, option texts, ranges; `test/settings-quality.test.js`) and settings files: `toJSON` / `load`, Export / Import / Reset in the Settings tab, `?settings=` startup defaults ([record](../executions/2026-12-19-reroutes-r5c.md)).
- **Done:** R5d from user feedback: reroutes added only by a double click on a wire or a drag on a link's centre marker; the wire body pans; rerouted links have no centre marker; a floating reroute drags a link through its chain; reroute right-click menu and hover card; Auto-connect never replaces links; group title overlay at every zoom out. Each a setting ([record](../executions/2026-12-20-reroutes-r5d.md)).
- **Done:** R6 drawing: rings with a flow arrow, smooth curves through reroutes, the hovered route highlighted, a link handle on the ring, a hint on unconnected reroutes; hooks `addRerouteRenderer` and `addLinkPathDirections` ([record](../executions/2026-12-20-reroutes-r6.md)).
- **Done:** R7 reroute commands: Straighten (Q), Select the chains, Remove the reroutes on links, Insert a reroute (R); `graph.straightenReroutes`, `graph.unrouteLinks` ([record](../executions/2026-12-20-reroutes-r7.md)).
- **Done:** R8 legacy `Reroute` nodes: a built-in pass-through node type loads, runs and saves them unchanged; convert to native reroutes and back; `LiteGraph.Compat.RerouteNodesOnLoad` ([record](../executions/2026-12-20-reroutes-r8.md)).
- **Done:** R9 docs: the guide's "Wires and reroutes" section with one gesture table (core or extension, and the setting for each gesture) and its settings; the generated settings reference `docs/settings.md` (`npm run docs:settings`, `tools/settings-reference.mjs`, a freshness test) ([record](../executions/2026-12-20-reroutes-r9.md)).
- Group dragging moves enclosed reroutes once per point, including shared branches. Ctrl-drag moves the frame alone. [Gesture and undo tests](../../test/pointer-gestures.test.js).

## Link presentation and Link tools track

- [Feature map](../memories/research/ecosystem-study/2026-12-20-comfyui-litegraph-feature-map.md#links-and-routing) L4, L5 and L8. Core owns undoable label and visibility edits, persistence and transfer. ComfyInterop translates object fields. The optional [Link tools extension](../../src/extensions/link_tools.js) owns menus, badge stacks and temporary reveal. See [model tests](../../test/link-presentation.test.js) and [canvas tests](../../test/link-tools.test.js).
- L6 and L7 implemented in Link tools. Graph-local output aliases support typed input rebinding and moving an entire fan-out. Ctrl-click and Ctrl+Alt-drag select wires for batch actions and endpoint navigation. Core exposes socket menu contributions, box selection handlers and rectangle hit testing. [Guide](../../docs/guide.md#named-outputs) · [Firefox scenario](../../tools/browser/smoke.mjs).

## Multi-format interop track

Read, show, edit and write graphs of other node editors through one optional extension bundle ([plan](2026-12-23-multi-format-interop.md), accepted 2026-12-23; [seam audit](../audits/2026-12-23-graph-io-seams.md); [format survey](../memories/research/2026-12-23-node-editor-formats.md)). It runs beside the release work and changes no default behaviour.

| Milestone | Content | Status |
|---|---|---|
| I1 | Groundwork, shared extension, Unreal view, Node-RED round trip | done ([record](../executions/2026-12-23-interop-first-slice.md)) |
| I2 | Ctrl+V from the system clipboard, Copy as…, file drop | done ([record](../executions/2026-12-23-interop-clipboard.md)); Ctrl+V in Chromium needs one try by hand |
| I3 | React Flow, Langflow, Flowise; Rete v1, Drawflow; BaklavaJS, JSON Canvas, n8n; Unreal write-back; command-line converter | React Flow, Langflow and Flowise done ([record](../executions/2026-12-23-interop-react-flow.md)), Rete v1 and Drawflow done ([record](../executions/2026-12-23-interop-rete-drawflow.md)); BaklavaJS, JSON Canvas and n8n done ([record](../executions/2026-12-23-interop-baklava-canvas-n8n.md)); command-line converter done ([record](../executions/2026-12-23-interop-convert-cli.md)); Unreal write-back left, needs a person with UE5 |
| I4 | Host node palettes: Node-RED core nodes, Unreal "learn from paste" | Node-RED done, with the compatibility editor ([record](../executions/2026-12-25-compatibility-editor.md)); seven more packs, and keeping nodes from a paste for every format, Unreal included, done ([record](../executions/2026-12-28-compatibility-editor-reuse.md)); ComfyUI, from the user's own server, done ([record](../executions/2026-12-28-comfyui-format.md)) |
| I5 | Convert to native nodes that run, and host to host | planned; FLW-05 and FLW-06 are done |

**Decisions CE-1 to CE-5 are made** ([decision 0017](../memories/decisions/0017-library-and-separate-implementations.md)): the [compatibility editor and foreign packs](2026-12-25-compatibility-editor-and-packs.md) plan (C1 to C3, C5, C6, C8 and C9 done, C4 without Unreal write-back, C7 open) details I4 and the separate [Node-RED runner](../../apps/node-red-runner/README.md) (C6, done). In a [probe](../../experiments/foreign-packs/README.md), 24 of 24 flows gave the same results as the real Node-RED. Hosts and next steps are in the [ecosystem catalog](../ideas/landscape/node-editor-ecosystems.md).

## Host customization seams track

- [Plan](2026-12-20-host-customization-seams.md), done on `LG/dev_host_customization` (2026-12-20). These seams came up when nunuStudio moved to LG/dev:
  - H1: quick nodes honour the node filter.
  - H2: the `litegraph.extensions(.mini).js` module and `registerBundledExtensions`.
  - H3: a selection-change reason.
  - H4: `setHighlight` / `revealNodes`.

## Host runtime contract stage 1 track

- [Plan](2026-12-07-host-runtime-contract.md) stage 1, item M3 of the [merged priorities](2026-12-22-merged-priorities.md), on `LG/dev_host_stage1` ([record](../executions/2026-12-22-host-stage1.md)). These are additive and the defaults are unchanged:
  - A1: host clock and `graph.step`.
  - A2: phases and `FixedStepper`.
  - A3: `graph.host`.
  - A4: `config.on_error` and `graph-stopped`.
  - A6: `visitNodes` and `getOutputValue`.
  - B1: `def.meta` and `getNodeSlots`.
  - B2: `registerCapability`.
- A5 (execution state per root graph) waits. A2 and A4 did not need it. nunuStudio pairs on `nunu_host_stage1`. [Guide](../../docs/guide.md#hosting-a-graph-in-an-engine) · [tests](../../test/host-runtime.test.js).

## Diagnostics store track

- [Plan](2026-12-07-host-runtime-contract.md) row C4, item M8 of the [merged priorities](2026-12-22-merged-priorities.md), on `LG/dev_diagnostics_store` ([record](../executions/2026-12-22-diagnostics-store.md)), paired with nunuStudio `nunu_diagnostics_store`. `graph.diagnostics` (`src/diagnostics.js`): entries `{code, severity, source, path, message, fix?}`, `report`/`clear(source)`/`setProvider`/`refresh`, `diagnostics-changed`; fed by `node-error`, `event-dropped`, `load-report`, dropped links and providers for missing nodes, execution checks and capabilities. Additive and canvas-free; nothing is collected until a host reads it. nunuStudio's diagnostics bar renders the store alone. [Guide](../../docs/guide.md#hosting-a-graph-in-an-engine) · [tests](../../test/diagnostics.test.js).
- Done since: the Problems panel shows the store in the editor ([record](../executions/2026-12-30-tool-panels-and-trace.md)), and reference kinds report into it through the `references` provider ([record](../executions/2026-12-30-host-stage2.md)).

## Deferred (each needs its own proposal)

Virtual/broadcast links, link routing as default, app mode / published parameters, graph tabs, remote pack registry, TypeScript migration, renderer change, async workflow scheduler.

## Open decisions

**Two B-series:** `B1`–`B15` are the bugs of the [11-18 review](2026-11-18-repo-review-and-roadmap.md) (Wave 0's "B10 dispose"); `B1`–`B17` in Wave 6a are the findings of the [Wave 6 plan](2026-11-22-events-execution.md) ("6a: B10, B11, B15"). The same number names different items; cite the source with the ID.

| # | Question | Recommendation |
|---|---|---|
| D1 | Should the runner also deny host-reading `sys/*` nodes, `mysql/*`, network servers and outbound request nodes ([review finding 3](../audits/2026-11-19-wave0-pr5-review.md))? | **Decided (2026-11-19, [PR #6](https://github.com/atlasan/litegraph.js/pull/6) + [PR #7](https://github.com/atlasan/litegraph.js/pull/7)):** all of them are denied by default, grouped in families (`@commands`, `@file-write`, `@host-read`, `@servers`, `@outbound`, `@databases`, `@remote-code`) and re-allowed with `RUNNER_ALLOW_TYPES` (types, prefixes or `@family`). Principle: safe by default, with each restriction liftable by a named setting that its refusal message names. |
| D2 | When should [ADR 0001](../memories/decisions/0001-subgraph-document-format.md) be decided (definitions, option B)? | **Decided 2026-11-20: option B**, with the litegraph runtime kept (see the [Wave 3 plan](2026-11-20-wave3-subgraph-system.md)); ADR **accepted** after the 3a schema probe |
| D3 | Porting style for SA modules | **Decided (user, 2026-11-25):** adapt module by module into ES6 with attribution ([decision 0005](../memories/decisions/0005-porting-style.md)) |
| D4 | Node metadata direction | **Decided (user, 2026-11-25):** `static def` is the stored format; `defineNodeType` later as a factory that produces it ([decision 0006](../memories/decisions/0006-node-metadata.md)) |
| D5 | Mode 4: ON_REQUEST here vs BYPASS in Comfy | **Superseded** 2026-11-23 by [decision 0004](../memories/decisions/0004-mode-4-bypass.md): BYPASS = 4 (as in ComfyUI), ON_REQUEST = 5, documents migrated on load (the D5 part of DEC-3 is settled) |
| D6 | Large built-in node catalog | **Decided 2026-11-20 (W4-6):** each family is declared as a builtin pack in 4a; the physical split into files and bundles is Wave 5 |
| D7 | Upgrading the remaining runtime dependencies with advisories | **Done** (`17e357a`, 12 findings to 0; [5a–5b record](../executions/2026-11-21-wave5ab-packaging-ci-docs.md)): releases at least 2 weeks old, after a changelog review |
| D8 | Wave 7: the error policy for hooks; making the rule for "handled" uniform; events after a veto; per-node `node.events`; wildcard scope; async hooks ([plan](2026-11-22-event-integration.md#open-decisions-each-with-a-recommendation)) | **Error policy decided (2026-11-22):** a handler error never stops the chain, and the first one is always rethrown after it (independent of `throw_errors`, so `runStep` still reports `node-error`). `"*"` per target, observe only: done. **Events after a veto decided (2026-11-22, as recommended):** a vetoing hook skips its typed event (`fireHookThenEvent`). Still open, with the plan's recommendations: making "handled" uniform in 0.20, no `node.events`, no async hooks. **Decided 2026-11-25 (user, DEC-2, [decision 0007](../memories/decisions/0007-hook-handled-rule.md)):** strict "handled" behind `LiteGraph.Hooks.StrictHandled` with one-time warnings and no removal date; no `node.events`; async hooks only with their own proposal. **The setting is implemented** (Wave 7 part 7f, off by default) |
| D9 | Generated node reference `docs/nodes/`: commit it (GitHub renders it, `check:fresh` guards it) or generate it in CI only ([plan](2026-11-22-flows-reference-examples.md#user-decisions-2026-11-22)) | **Postponed (user, 2026-11-22):** generated locally with `npm run docs:nodes` and git-ignored; no CI. Propose again when the reference has settled. **Deferred again (user, 2026-11-25, DEC-1)** |
| D11 | DEC-4: when to remove the `legacy` execution paths and deprecated flags ([decision 0002](../memories/decisions/0002-execution-models.md) says no earlier than 0.20) | **Keep for now (user, 2026-11-25)**, no removal date; old-API scope = the old global names in a classic-script bundle plus the `legacy` model, stated in a compatibility charter ([decision 0008](../memories/decisions/0008-legacy-compatibility-scope.md)). Tier 5 of the [next priorities](2026-11-25-next-priorities-after-0.18.0-dev.2.md) is on hold |
| D12 | Release distribution (RD-4) | **Decided (2026-11-27):** Git tag and release artifacts. Keep the packed-install check as a local compatibility test. |
| D13 | The C# port: archive, or keep as a check against a shared saved-graph JSON Schema | **Decided (user, 2026-12-30):** kept as a separate implementation in `apps/csharp/`, unmaintained and unchecked ([decision 0017](../memories/decisions/0017-library-and-separate-implementations.md)) |
| D14 | NB-1: packs in the example editor | **Decided (user, 2026-12-30):** every pack; hosts choose a smaller profile |
| D10 | Continuous integration: GitHub Actions or local | **Decided (user, 2026-11-24): local CI; GitHub CI kept but gated off.** The local CI (`bun run ci:local` or `npm run ci:local`, `tools/ci/`, [plan](2026-11-24-local-ci.md)) runs the workflow's steps in clean clones, in parallel, with proof reports (`Local-CI: pass <sha> ...`), before merges into `LG/dev` and PRs to `master`. `.github/workflows/validate.yml` stays, its job gated on the repository variable `LG_GITHUB_CI` = `on` (unset by default); only the user switches it (`bun run ci:github on|off`); a manual run (`workflow_dispatch`) always runs. No PR Auto-fix |

Small node presentation: title reveal, content thresholds and widget bounds are configurable per canvas; resize retains a default minimum with an explicit zero-size opt-in. See [guide](../../docs/guide.md#small-node-presentation).

NBC-4/5 policy decisions are accepted: [0011 session lifetime](../memories/decisions/0011-session-lifetime-compatibility.md) and [0012 output retention](../memories/decisions/0012-output-retention-compatibility.md). Implementation proceeds as saved compatibility profiles, historical lifecycle/retention tests and a linked host import boundary. Earlier proposed ledgers remain historical evidence.

**0.18.3-rc.0 NBC-4/5 implementation:** namespaced version-1 document/node profiles, explicit ambiguous-import choice, historical session/retention adapters, metadata-only migration/fixtures and public owner disposal implement accepted decisions 0011/0012. New graphs use current semantics; no port/wiring rewrite or security rollback. The linked nunuStudio import/owner boundary forwards choices per project. Verification and component commits are recorded in the new execution records.

RC0 release audit follow-up: [Engine.IO 6.6.13 security patch](../executions/2026-12-11-rc0-engineio-security.md) clears the optional server advisory without changing core or the existing ws pin.

RC0 Bun acceptance follow-up: the Node Sys logger guards ancestor cycles before native JSON serialization. This preserves existing output contracts while avoiding Bun native cycle-detection delays; shared-reference and `toJSON` assertions cover the compatibility boundary.

NBC-4/5 and 0.18.3-rc.0 are implemented and verified in the [linked RC0 acceptance ledger](../executions/2026-12-11-rc0-publication.md), including full release CI, explicit import policies and 145 distinct host cases.

**Independent RC0 completion assessment:** the [fresh review](../audits/2026-12-11-rc0-independent-review.md) qualifies the preceding source acceptance: canonical host behavior definitions still need profile adoption (R1), tracked host distribution files need a publication build (R2), and the pre-existing `keep_old` path can orphan owners (R3). The [closure proposal](2026-12-11-rc0-review-closure.md) separates mandatory compatibility work, packaging and optional proof precision. Full host/integration closure remains open; published RC0 tags stay fixed.

R1 source closure: [canonical behavior adoption](../executions/2026-12-11-canonical-behavior-compatibility.md) is committed in the host, including unused/local definitions and save-before-Play acceptance. R2 generated-output acceptance and R3 kept-owner cleanup remain separate parts; the successor build is 0.18.3-rc.1 and RC0 tags remain fixed.

R3 source closure: [kept-configuration retirement and RC1 milestone](../executions/2026-12-12-kept-configuration-retirement.md) preserve graph-level scheduling/state while retiring replaced owners and indexes. R4 now exercises the real off branch. The required full gate, milestone freshness and native WebGL checks pass; R2 static distribution/save/export acceptance remains open until its own verified build.

**RC1 closure complete:** [final ledger](../executions/2026-12-12-rc1-closure.md) closes R1/R2/R3 and R4 proof precision. Full clean-clone release CI passes at `1f8877b0`; the linked host production build passes save-before-Play, actual NSP reopen and exported ZIP playback, plus 23 static runtime cases. RC0 tags remain fixed; parallel work is preserved.

**Independent RC1 review and follow-up:** the [audit](../audits/2026-12-12-rc1-independent-final-review.md) identified a public loader dispatch regression and reference ambiguity. The [post-RC1 follow-up](../executions/2026-12-12-loader-dispatch-followup.md) closes both: host `aff61795f` restores root/child overrides while retaining one canonical preflight and isolated reentry; its clean production publication passes the 12-scenario probe, actual binary save/reopen/ZIP playback and 23 existing static runtime cases. Compatibility-reference links and historical proposal language are corrected. RC0/RC1 tags remain fixed; hardware, live-network and native/mobile packaging retain explicit limits.

**RC2 linked closure:** the [source milestone](../executions/2026-12-13-rc2-milestone.md) and [final ledger](../executions/2026-12-13-rc2-closure.md) record full clean-clone release CI, fresh 12-bundle milestone and native WebGL checks, all 163 host cases functionally completed (161 standard plus two old/new diagnostic completions beyond the stock 60-second limit), both runtime loader probes, 23 exact-publication runtime cases, native production save/reopen/ZIP playback and all 277 committed asset hashes. Linked annotated RC2 tags retain explicit timing/dependency/platform qualifications. Parallel work and exact RC0/RC1 tag objects/targets remain fixed.

**Host dependency/render gaps closed:** the [post-RC2 closure](../executions/2026-12-13-host-dependency-render-checks.md) resolves the 13 production findings and ignored-lock provenance gap with scoped dependency repairs, source-built browser JSHint and a committed root lock. Fresh locked installs audit at zero production findings. Two explicit slow-case annotations calibrate software rendering; the complete host suite passes 163/163 without a CLI timeout override, with unchanged assertions/baselines and zero retries. Exact production tools, 23 standalone cases, native NSP save/reopen/ZIP and 277 committed asset hashes pass. The runtime remains byte-identical to RC2. All three release tags and parallel work remain fixed; broader dev/platform audit scope is not declared clean.

**Tentone selective integration review (proposed follow-up):** the [upstream audit](https://github.com/atlasan/nunuStudio_LiteGraph/blob/ee033a985c9a1d3a7cb7188895e434ce06f7e9f0/source/lib/litegraph/2026-12-13-tentone-upstream-review.md) inventories 11 newer commits through December 10. Review bitmap-text geometry/color compatibility first, per-pass postprocessing repairs next, and animation/console/measurement features separately. Async workers are a larger restructuring track. Preserve ISP and historical NodeScript; no blanket merge, generated build replacement or publishing workflow is approved by that review.

**RC3 source milestone:** [preparation](../executions/2026-12-14-rc3-milestone.md) aligns 0.18.3-rc.3 package/runtime and all 12 bundles with the verified host-gap closure. Bundle changes are version-only. The [final RC3 ledger](../executions/2026-12-14-rc3-closure.md) records full clean-clone release CI, exact vendor/embedded-version checks, fresh production NSP save/reopen/ZIP playback, both runtime loader probes, 23 standalone cases and 277 committed asset hashes. Paired annotated RC3 tags cross-link exact targets; RC0–RC2 and parallel work remain fixed.

**RC4 release candidate (M1):** [record](../executions/2026-12-22-release-rc4.md). `LG/dev_release_rc4` @ `c7a4b31b` is `LG/dev` @ `25d5b6e4` with version 0.18.3-rc.4 and a refreshed milestone, now 14 files with `build/litegraph.extensions{,.mini}.js`. Full clean-clone local CI passes (`Local-CI: pass c7a4b31 … comfy 79/79 bun 247/247`); nunuStudio is re-vendored on `nunu_litegraph_rc4` with the Proving Ground at 33/33. Next, each on the user's OK: merge into `LG/dev`, tag `v0.18.3-rc.4`, push, PR to `master` (body drafted in the record). M3, M4 and Q1+Q2 go to rc.5 or 0.18.3.

**RC5 release candidate:** [record](../executions/2026-12-23-release-rc5.md). `LG/dev_release_rc5` is `LG/dev` @ `e8f21597` with version 0.18.3-rc.5 and a refreshed milestone. Merged into `LG/dev` (`bbfbe82a`), tagged `v0.18.3-rc.5` and pushed; merged into `master` as `a87f5564` with [PR #14](https://github.com/atlasan/litegraph.js/pull/14), which replaced PR #13.
