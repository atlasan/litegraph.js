# ComfyUI LiteGraph feature map

> **Date** 2026-12-20 · **Kind** research · **Status** final · **Base** `LG/dev` @ `95592cdd`

**Which ComfyUI features should Atlasan integrate, and where?** [I] Start with wire names and visibility. A workflow already loses presentation information before any UI is involved. Fix round trips first, then offer a named-wire editor. Reuse the new reroute extension, alignment guides, Jump and multiline controls. The next independent improvements are cancellable placement and richer controls.

## Integration choices

| Order [I] | Smallest useful delivery | Shared responsibility | Optional owner and reason |
|---|---|---|---|
| 1 | [Wire metadata](#links-and-routing) | Stable link identity, save/load, transfer and default visibility | ComfyInterop translates formats. One Link tools extension shares hit tests between naming, badge stacks, revealing and choosing endpoints. |
| 2 | [Place after search](#canvas-and-selection) | A preview can finish or cancel exactly once | A single-feature extension changes insertion. Extra guide modes belong with the existing alignment controls so they also work for ordinary drags. |
| 3 | [Rich controls](#widgets-and-values) | Row sizing, control identity, fallback, mount and cleanup | Group text and option controls by focus and keyboard handling. Keep mathematical editors and media viewers independently installable. |
| 4 | [Graph repair](#documents-and-repair) | Validation, scoped identity remap and atomic edits | One panel for diagnostics, replacement previews and repair. Keep vendor-specific migrations in ComfyInterop. |
| 5 | [Reusable components](#subgraphs-and-reuse) | Stable instance paths and typed boundaries | Extend Subgraph tools for ports and host selection. Preview should work independently on any node or panel. |
| 6 | [Discovery and inspection](#discovery-and-inspection) | Existing search, path queries and observations | Extend Jump and the palette in place. Separate Notes, Execution follow and Export image because each works alone. |
| 7 | [Workspace](#workspace-and-extensions) | Extension ownership and compatibility | Hosts choose tabs, permissions, storage, collaboration and specialized runtimes. |

**Implementation boundaries [I]**

- **Model and adapter first** — L4, L8, W5, W6, S4, D2 and D6 need identity, persistence or remapping that works without a canvas. Bind the format-specific parts to ComfyInterop. Link visibility is the first deliverable.
- **Canvas only when shared** — C1, C3, C4 and W2 need consistent geometry and cancellation. Prototype the rest through existing hooks before expanding the public API.
- **One feature per switch** — C2, C7, C9, W15, D8 and I8 can each stand on their own. Avoid forcing a host that wants note editing to load media support.
- **One area per extension** — L5–L7 share a wire overlay. W4, W7 and W8 share keyboard focus. W9–W10 share numeric editors. W11–W12, S6 and I9 share preview resources. D3–D5 share a review panel. Keep each area's commands separately addressable.

**Scope and evidence.** Compared these pinned trees, selected implementation paths, upstream test cases and design records with [November's core study](2026-11-19-comfy-core-harvest.md), [app study](2026-11-19-comfy-app-layer.md) and [current integration](https://github.com/atlasan/litegraph.js/tree/95592cdda12edb20b1306e26781fbd40e56d7c89). Ran the [workflow checks](#workflow-checks) on Atlasan. No upstream build, upstream browser run, backend execution, plugin installation or speed comparison. This inventory covers transferable editor and graph behavior, excluding a census of custom nodes and cloud products.

| Evidence | Interpretation |
|---|---|
| **S** [standalone][S1] @ `ea0e1a85c612454540152aa56b0d1e104738e6dc` | 91 TypeScript paths under src. Its README directs development to the frontend. Only this lineage through the cutoff is eligible for attributed manual adaptation under [ADR 0005](../../decisions/0005-porting-style.md) and the [MIT notice][S2]. |
| **F** [integrated graph][F3], **A** frontend app or package, **T** browser test @ `3ec2ca6bc5d63d4d88061cbd6854223f12c973ad` | 176 graph TypeScript paths excluding tests and fixture directories. [Integration decision][A4], [root license][A5], [subtree notice][F6]. Design reference only under [repository rules](../../../../AGENTS.md). Tests establish intended scenarios. A proposed design is not evidence of delivery. |

**Reading the tables.** Links in the first column identify upstream evidence. Local fit and acceptance cases are recommendations **[I]**. Keep means there is a working local counterpart, without claiming complete parity. Extend targets an existing feature. Add identifies new work. IDs are local to this study. CFY and GRP refer to the [catalog](../../../ideas/catalog.md). This is research outside the [accepted roadmap](../../../plans/roadmap.md).

## Links and routing

| ID and evidence | Local fit and destination [I] | Test that matters [I] |
|---|---|---|
| L1 [S connector][S7] | Keep [move, fan-out and cancel](../../../../test/link-connector.test.js) and [release choices](../../../../test/pointer-gestures.test.js). | Cancel a move on a shared route without changing a sibling. |
| L2 [S reroutes and floating ends][S8] | Keep [shared chains](../../../../test/reroutes.test.js), [segment insertion, drops and waypoints](../../../../src/extensions/reroutes.js). GRP-07 now has [editing tests](../../../../test/reroute-editing.test.js). | Disable advanced gestures, save nested and floating routes, then re-enable. |
| L3 [S indicators][S9], [A defaults][A10] | Extend [Quick Connect](../../../../src/extensions/quick_connect.js) with overridable suggestions per type. Respect [free-input defaults](../../../../src/extensions/autoconnect.js). Reuse [widget row targets](../../../../test/widgets.test.js). | Preview, click and drop agree on a compatible free socket. |
| L4 [F visibility][F11], [A schema][A12] | Extend [link persistence](../../../../src/llink.js) and [adapter](../../../../src/extensions/comfy_interop.js). [View Tools](../../../../src/extensions/view_tools.js) already filters by type. | Both presentation fixtures survive either format. Hiding a link never stops execution. |
| L5 [F badge stacks][F13], [temporary reveal][F14] | Add Link tools over [routers and styles](../../../../src/linkrender.js). Hover and expansion are per view. | Three identical names expand predictably. Disable reveals wires without deleting metadata. |
| L6 [A named outputs][A15], [T rebind][T16] | Add a graph-local name picker backed by ordinary typed links. Defer implicit cross-graph routing. | Resolve duplicate names explicitly. Rename, paste and undo preserve endpoints. |
| L7 [F wire marquee][F17], [T endpoint picker][T18] | Extend [wire hit tests](../../../../test/reroute-editing.test.js) and existing source/target commands with multi-wire actions. | A rectangle crossing two segments selects the wire once. Bulk delete undoes once. |
| L8 [A presentation transfer][A19] | Extend [fragment insertion](../../../../src/lgraphcanvas.js) and [replacement](../../../../src/packs.js) with graph-scoped ID remapping. | Pasting into a graph with overlapping IDs cannot rename an incumbent wire. |
| L9 [S reconnect on delete][S20], [F bypass][F21] | Add explicit dissolve using [local BYPASS](../../../../test/bypass-mode.test.js) compatibility. | Bridge an unambiguous path. Ask for a mapping on ambiguous or event paths. |
| L10 [S render links][S22], [F geometry][F23] | Extend [custom router tests](../../../../test/link-view.test.js) to cover the same sampled geometry in labels, hit tests and insertion. | Custom paths, collapsed nodes and high DPI agree. |

## Canvas and selection

| ID and evidence | Local fit and destination [I] | Test that matters [I] |
|---|---|---|
| C1 [S pointer][S24], [F transition rules][F25] | Extend [CanvasPointer](../../../../src/canvaspointer.js) cancellation coverage before migrating more legacy gestures. | Lost capture, blur, second pointer or graph switch ends once. |
| C2 [T cursor-following insertion][T26] | Add Place after search over [search box](../../../../src/searchbox.js). Preview from metadata before constructing a live node. | Escape, secondary click and tab switch cost zero history entries. Confirm costs one. |
| C3 [F snap provider][F27], [A spacing and wires][A28] | Extend [existing edge and center guides](../../../../src/lgraphcanvas.js#L3919) with gap, matching width and socket alignment. One writer applies the chosen delta. | Keep Shift suppression, zoom-independent tolerance and grid precedence. |
| C4 [T selection resizing][T29] | Extend [mixed selection](../../../../test/selection.test.js) with an optional transform box and one geometry transaction. | No double move of grouped children. Respect pins and minimums through mid-drag zoom. |
| C5 [S distribute][S30], [A equal gaps][A31] | Extend alignment with horizontal and vertical gap commands. Keep [auto layout](../../../../test/layout-palette.test.js). | Stable order, negative coordinates, uneven widths and one undo. |
| C6 [S animated fitting][S32], [A viewport][A33] | Extend [frameItems](../../../../src/lgraphcanvas.js#L4614) with optional animation and host-provided occlusion bounds. | Docked panels leave the target visible. User pan cancels and reduced motion jumps. |
| C7 [A touch support][A34], [T gestures][T35] | Add optional touch mapping over [canvas events](../../../../src/lgraphcanvas.js). Separate navigation from editing. | Pinching never commits a cable or opens the mouse menu. |
| C8 [S group sizing][S36], [T child selection][T37] | Keep [fit and membership](../../../../src/lgraphgroup.js), [Edit group and multiline titles](../../../../test/groups-text-search.test.js). | Nested selection deduplicates members and keeps outside nodes untouched. |
| C9 [T selection toolbar][T38], [rename][T39] | Add contextual actions using [commands](../../../../src/commands.js) and [menus](../../../../src/menus.js). | Keyboard and pointer share enabled state. Hide unavailable edits in read-only mode. |
| C10 [A graph transfer][A40], [editable targets][A41] | Keep [serializeSelection and insertFragment](../../../../src/lgraphcanvas.js). Extend system clipboard transport independently. | Storage refusal does not break duplication. Text selection wins. Old payloads and reconnect-paste work. |
| C11 [F quality threshold][F42], [text cache][F43] | Extend [local detail choices](../../../../src/lgraphcanvas.js) with measured legibility and bounded per-font caching. | Font, scale and device changes invalidate widths and preserve socket targeting. |
| C12 [A spatial index][A44], [scheduler][A45] | Defer general indexing until measured against [existing grid](../../../../src/lgraphcanvas.js#L3857). Evaluate skipping stale hidden-view work first. | Compare pan times and hit results with linear scans including moves, undo and dispose. |

## Widgets and values

| ID and evidence | Local fit and destination [I] | Test that matters [I] |
|---|---|---|
| W1 [S legacy and class dispatch][S46], [F arithmetic][F47] | Keep [typed controls, legacy draw, safe math and linked rows](../../../../test/widgets.test.js). | Local defaults survive connection, save and disconnect. |
| W2 [S space allocation][S48], [F sizing][F49] | Extend [node sizing](../../../../src/lgraphnode.js) with one row geometry for paint, sockets, hit tests and overlays. CFY-51. | Two flexible rows obey min/max. Legacy fixed rows and compact rendering still fit. |
| W3 [A widget lifecycle][A50], [height proposal][A51] | Add sparse size overrides keyed to stable controls. Keep [multiline settings](../../../../test/groups-text-search.test.js). | Automatic layout leaves JSON alone. A manual resize survives reorder and undo. |
| W4 [A DOM widgets][A52], [T alignment][T53] | Extend [HTML lifecycle](../../../../test/html-lifecycle.test.js) into a per-view mount contract. Pilot an inline textarea with the current canvas fallback. [Earlier proposal](../../../plans/2026-11-28-fork-follow-up.md). | Clip on pan, handle IME and focus, switch graphs, dispose one of two canvases. No DOM in Node. |
| W5 [T duplicate names][T54], [fallback][T55], [F type restoration][F56] | Extend [positional widget saving](../../../../src/lgraphnode.js) with optional stable keys and explicit legacy fallback. | Rename and reorder duplicate captions. Preserve false, zero, empty strings, numeric-looking IDs and unknown payloads. |
| W6 [A autogrow][A57], [T persistence][T58] | Add opt-in repeated input groups above [slot operations](../../../../src/lgraphnode.js). Shared identity and index remapping belong in core. | One empty tail, bounded growth, disconnect middle, undo and reopen. |
| W7 [A dynamic groups][A59], [dependent choices][A60] | Add conditional controls to Rich controls. Define inactive-value retention explicitly. | Switching a variant never silently redirects a cable to another property. |
| W8 [F tree select][F61], [multi-select][F62], [button choices][F63] | Add keyboard-accessible choices and large-list filtering, CFY-07/08. Use [existing value types](../../../../src/valuetypes.js). Some F classes delegate to Vue. | Store typed IDs, preserve unknown choices, discard obsolete async results on close. |
| W9 [S knob][S64], [F range][F65], [gradient][F66], [palettes][F67] | Add Value editors with separate registrations, CFY-04/05. Keep current [color and vector controls](../../../../src/widgets.js). | Keyboard precision, alpha, endpoints, crossing policy and one undo per drag. |
| W10 [F curve][F68], [T interactions][T69] | Extend [CurveEditor](../../../../src/curveeditor.js) with a widget adapter, CFY-02. Keep numeric interpolation independent of display. | Endpoint clamping and sampled values match after reload without a canvas. |
| W11 [F charts][F70], [A text preview][A71] | Add display-only charts and text over [watch data](../../../../test/watch-tree.test.js), CFY-25. | Bound history, clear on graph replacement and never save samples in widget values. |
| W12 [F compare][F72], [gallery][F73], [A history][A74] | Add optional Preview renderers, CFY-09/24. Hosts resolve assets. | Two runs, reversed completion order, A/B slider, revoke stale object URLs on teardown. |
| W13 [F crop][F75], [boxes][F76], [paint][F77], [composite][F78] | Host media editors share a commit/cancel contract, CFY-06/13. Store coordinates and asset references. | Cancel leaves no edits. Commit is one transaction. No bitmap in undo history. |
| W14 [F assets][F79], [A camera][A80], [video editing][F81], [3D][A82] | Host adapters only, CFY-10/11/12/15. Keep permissions, uploads, codecs and GPU lifetimes outside core. | Missing host shows a readable placeholder. Import never starts capture or upload. |
| W15 [A notes][A83], [T text editor][T84] | Extend annotations with a Notes extension using plain text by default and a host sanitizer for rich rendering, CFY-18. | Pasted markup cannot run handlers. Edit keys stay inside the field. |

## Subgraphs and reuse

| ID and evidence | Local fit and destination [I] | Test that matters [I] |
|---|---|---|
| S1 [S definitions][S85], [F boundary endpoints][F86] | Keep [ADR 0001](../../decisions/0001-subgraph-document-format.md), [definitions and legacy inline reads](../../../../test/subgraph-definitions.test.js). | Unused definitions, native events and reserved endpoints survive round trips. |
| S2 [S convert][S87], [F unpack][F88] | Keep [conversion, unpack and rollback](../../../../test/subgraph-authoring.test.js). Extend tests with [T recovery][T89]. | Fan-out, reroutes, disconnected inputs and occupied space. Fail atomically on unresolved endpoints. |
| S3 [S empty IO targets][S90], [T reorder][T91] | Extend [expose and reorder](../../../../test/subgraph-editing.test.js) with drag-to-add boundary rows, inline rename and keyboard ordering. | Shared instances receive the same IDs and retain outside connections after reorder. |
| S4 [F host slot order][F92], [A input matching][A93] | Extend [instance reconciliation](../../../../src/subgraph.js) with a policy for omitted promoted sockets. See fixture changes below. | Compact host representation stays compact until a real edit requires expansion. |
| S5 [T host isolation][T94], [A value sources][A95] | Keep [per-instance values](../../../../test/subgraph-promotion.test.js). Add source indicators and an explicit host picker when ambiguous. | Editing host B cannot write A. Upstream computed values stay read-only. Deleted host invalidates the picker. |
| S6 [A nested preview exposure][A96] | Add Preview on a component face using [path-addressed state](../../../../src/executionstate.js), independently of editable promotions. | Two hosts of one definition display different outputs. No preview bytes become defaults. |
| S7 [T return viewport][T97], [breadcrumb][T98] | Keep [breadcrumb navigation](../../../../test/subgraph-editing.test.js). Extend history with instance-specific framing and selection restoration. | Return via an ancestor after moving one host. A second canvas stays put. |
| S8 [T blueprints][T99], [A templates][A100] | Keep [copy, linked insertion, update and fork](../../../../test/subgraph-components.test.js). Add a changed-port preview before updating linked consumers. | Copy remains independent. Linked update names each affected instance and undoes once. |
| S9 [F dangling boundary handling][F101], [T cycles][T102] | Extend loader diagnostics and Graph repair with nested paths, affected IO and raw-data recovery. | No recursive expansion. Repair never silently discards a definition. |
| S10 [T autogrow conversion][T103], [A limitations][A104] | Defer automatic interface growth across instances. Conversion and ongoing propagation are separate capabilities. | Require explicit exposure for a newly grown slot. Test wildcard narrowing and conflicts across two hosts. |
| S11 [S flattened paths][S105], [A slot sources][A106] | Add a read-only upstream path resolver using [local paths](../../../../test/subgraph-editing.test.js). Keep [execution models](../../../../test/execution-models.test.js). | Trace bypass, nested IO and cycles without invoking nodes or conflating two instances. |

## Documents and repair

| ID and evidence | Local fit and destination [I] | Test that matters [I] |
|---|---|---|
| D1 [A workflow serializer][A107], [F configure phases][F108] | Keep [validation](../../../../src/graphloader.js), [native format](../../../../test/serialization-format.test.js) and optional translation separate. Extend reports to distinguish normalization from data loss. | Validate before mutation. Show exact paths for incompatible values. |
| D2 [F duplicate links][F109], [endpoint remap][F110] | Extend [link diagnostics](../../../../test/link-integrity.test.js) with a proposed remap and ambiguity report. Reassign IDs once per payload. | Chained collisions and duplicate source IDs never steal an existing endpoint. |
| D3 [A repair menu][A111], [T warnings][T112] | Add Graph repair over [loader reports](../../../../test/graph-loader.test.js). Show affected paths, severity and a dry run. | A document edit invalidates stale suggestions. Cancel changes nothing. |
| D4 [A Set/Get][A113] and [legacy reroute conversion][A114] | Add explicit ComfyInterop conversions with before/after topology. Never interpret arbitrary nodes by title. | Refuse ambiguous setters, preserve muted chains and keep unsupported nodes opaque. |
| D5 [T batch replacement][T115], [A missing types][A116] | Extend [existing replacement maps](../../../../test/packs.test.js) with grouped previews of retained properties, broken ports and eligible selections. | Replace only eligible nodes. One undo restores unknown fields, routes and IDs. |
| D6 [F extension persistence][F117] | Extend [foreign-field safeguards](../../../../test/graph-loader.test.js) with versioned, namespaced extension data and a size limit. | Absent extensions round-trip data without overriding canonical fields or executing hooks. |
| D7 [A graph load ordering proposal][A118] | Add document-local load coordination to hosts with overlapping opens. Keep ordinary synchronous graph edits synchronous. | Reverse completion order, re-entry and a closed view cannot overwrite a newer document. |
| D8 [T metadata import][T119], [A workflow image][A120] | Add Export image with separate opt-in embedded workflow data, CFY-30/35. Validate imports through the loader. | Export a selection without embedding the rest. Report unreadable assets. Never run imported graphs. |

## Discovery and inspection

| ID and evidence | Local fit and destination [I] | Test that matters [I] |
|---|---|---|
| I1 [A definition interpreter][A121], [search][A122] | Keep [static definitions](../../decisions/0006-node-metadata.md), [ranking](../../../../test/node-search-golden.test.js), [synonyms](../../../../test/groups-text-search.test.js) and [context filters](../../../../test/search-box-context.test.js). | Search a missing optional pack without constructing expensive nodes. |
| I2 [A library][A123], [bookmarks][A124] | Extend [palette favorites and recents](../../../../src/palette.js) with named collections and host-curated essentials. | Moving a favorite does not mutate its type or unhide a disabled pack. |
| I3 [T subgraph search][T125], [insertion target][T126] | Extend [providers](../../../../test/search-providers.test.js) with blueprint aliases and explicit component targets. | Reject a stale target after navigation. No self-referential insertion. |
| I4 [A nested focus][A127], [wire navigation][A128] | Extend [Jump](../../../../src/lgraphcanvas.js#L4634) across instance paths, with a scope selector and back action. | Same-titled nodes in two hosts show distinct paths. Jumping creates no node. |
| I5 [A favorite parameters][A129], [T panel actions][T130] | Extend [panel sections](../../../../test/panels.test.js) with pinned controls and common-property multi-edit. | Mixed values are explicit. Unsupported controls stay read-only. Batch edits undo together. |
| I6 [S badges][S131] and [title buttons][S132], [T help][T133] | Keep [title providers](../../../../test/pointer-gestures.test.js) and [local tooltip profiles](../../../../CHANGES.md). Add pack-specific help via optional providers. | Keyboard access and narrow titles retain critical actions. |
| I7 [A minimap decorations][A134] | Extend [MiniMap.addLayer](../../../../src/minimap.js) for matches, errors and bookmarks. Reuse [View Tools](../../../../src/extensions/view_tools.js). | Removing the layer unregisters listeners. No continuous redraw for an idle map. |
| I8 [A execution state][A135], [boundary errors][A136] | Add Execution follow over [status and progress](../../../../test/workspace-state.test.js). Opt in to follow active, pause on manual pan and jump to first failure. | Old run updates never recenter a newer graph. Nested error points to the exact host. |
| I9 [A preview registry][A137], [output store][A138] | Extend [bounded watch inspection](../../../../test/watch-tree.test.js) with typed preview providers tied to run, revision, path and slot. | Clear obsolete data on disconnect. Never force a pull to draw a hover preview. |
| I10 [A simplified input/output UI][A139], [T app values][T140] | Host builds a form over existing Live visibility and promoted inputs, CFY-37. Keep its layout separate from graph execution. | Form and canvas edit the same saved defaults and respect connected inputs. |

## Workspace and extensions

| ID and evidence | Local fit and destination [I] | Test that matters [I] |
|---|---|---|
| E1 [A extension service][A141], [loader][A142] | Keep [scoped registration](../../../../src/extensionregistry.js) and [canvas hooks](../../../../test/canvas-hooks.test.js). Offer late activation only for trusted contributions with teardown. | Toggle during a drag, switch graphs and dispose. No duplicate handlers or stale commands. |
| E2 [A menu assembly][A143], [translation][A144] | Extend [menu providers](../../../../src/menus.js) with stable action IDs, sections and translatable fallback text, CFY-49/53. | Two translated actions with identical labels remain independently invocable. |
| E3 [A key routing][A145], [presets][A146] | Extend [user binding layers](../../../../src/keybindings.js) with conflict previews, scope explanations and preset import, CFY-48. | Escape closes the topmost editor. Disabling an extension restores the previous binding. |
| E4 [A theme service][A147], [T group contrast][T148] | Extend [settings](../../../../src/settings.js) with shared palette and contrast tokens for canvas and DOM controls, CFY-45/46. | Missing tokens use readable defaults. Theme changes do not dirty workflows. |
| E5 [T workflow tab ownership][T149], [instance retention][T150] | Host tabs own graphs and undo stacks. Use [retainGraph](../../../../src/extensionregistry.js) for background ownership. | Switching preserves viewport and history. Closing one of two views leaves the other alive. |
| E6 [A draft recovery][A151], [eviction][A152] | Extend [Workflows and autosave](../../../../src/litegraph-editor.js) with document-keyed recovery, timestamps and quota reporting. | Corrupt draft, failed storage and same-name workflows never overwrite a clean graph. |
| E7 [A renderer][A153], [layout proposal][A154] | Defer renderer replacement, shared document engines and distributed history. Preserve [dependency-free core](../../decisions/0010-dependency-free-core.md). | A future renderer must prove identical topology, hit targets, legacy widgets and headless behavior. |
| E8 [A auto queue][A155], [progress][A156] | Host scheduling, backend jobs and model management stay separate from the [local runner policy](../../../../apps/runner/nodePolicy.js). | Opening a workflow never authorizes network access, package installation or job submission. |

## Workflow checks

The [recovery record](../../../executions/2026-12-18-worktree-recovery.md) left the real fixture run open. Ran the existing [feature fidelity probe](../../../../experiments/comfy-interop/probe_feature_fidelity.mjs) against the pinned frontend. The four graph fixture JSONs plus eight directories of browser assets contained 131 JSON files. Five lacked the workflow shape. **All 126 eligible inputs were version 0.4.** The two synthetic cases below are separate. A fixture directory may contain intentionally malformed inputs.

| Observed result | Files | Interpretation |
|---|---:|---|
| No difference in selected fields | 75 | Includes [shared floating branch][A157]. No claim of byte fidelity. |
| Properties only | 30 | Together with the next row, 57 hosts gained [default properties](../../../../src/subgraph.js#L46) `enabled` and `subgraph_id`. |
| Properties and slots | 17 | 34 extra inputs on 20 hosts. Existing slot sequences remained prefixes. See [compact host][A158] and [two hosts][A159]. |
| Group bounds | 2 | Fractional bounds rounded in [mixed items][A160] and [nested groups][A161]. |
| Reroute parent | 1 | [linkedNodes][A162] points at an absent reroute. The dangling parent disappears. The wire remains. |
| Configuration error | 1 | [Self-referential definition][A163] triggered the expected error. The probe stops before export. |

**125 exports.** The same categories occurred on direct export, conversion to 1 and return to 0.4. The second same-version pass showed no additional differences in the compared fields. No changed wire tuples, widget values, floating links or definition ports were reported. The probe normalizes ordering and some empty values, checks slot names, types and link references, and omits fields such as node positions, graph IDs and arbitrary extra data. It does not evaluate unknown node types, validate every reference or test an interactive edit.

**Schema check.** Using the version-specific definitions from [workflowJsonSchema.json][A164] and Python jsonschema 4.10.3 Draft 2020-12 without format checking, 117/126 originals and 119/125 files at each export stage validated. Three missing-flags cases became valid. Six retained invalid identifiers, including [this group selection fixture][A165]. The cyclic fixture was structurally valid. These are structural checks independent of field comparisons, frontend runtime validation and the [earlier Zod experiment](../../../../experiments/comfy-interop/README.md).

### Link presentation is the first compatibility gap

The [schema][A12] represents a 0.4 wire as a tuple with presentation in `extra.linkPresentation[id]`. A version 1 object can carry `hidden` and `label` directly. Both synthetic inputs use a hidden wire named `gain`.

| Input | Same format | Other format | Return to source format |
|---|---|---|---|
| Synthetic 0.4 | Side table retained | Table remains in extra, fields missing on the v1 wire | Table survives |
| Synthetic 1 | Both fields lost | Both fields lost | Both fields lost |

[Import and export](../../../../src/extensions/comfy_interop.js) translate reroute parents. The [link reader](../../../../src/llink.js) and object reconstruction omit the two presentation fields. A separate edit probe also found that disconnecting link 1 in the 0.4 sample left `extra.linkPresentation["1"]` intact with an empty links array. The existing field comparison visits live links only, so this needs an explicit orphan check.

**Proposed first change [I]**

1. Normalize both formats at the adapter boundary for the root and every definition. Prefer explicit object fields when both exist, including false and empty label. Preserve unknown vendor metadata separately. Keep the existing six-element tuple and legacy defaults.
2. Own durable presentation by graph and link identity. Preserve it across reconnect, remap through copy, replacement, convert and unpack, drop it on deletion, and restore on undo. Never merge incompatible labels silently. Test two graphs with the same link ID.
3. With the optional tools off, draw ordinary visible wires and retain the saved intent. With tools on, show accessible endpoint badges, reveal on demand, provide a keyboard reveal-all command and never alter execution. Reuse [canvas hooks](../../../../test/canvas-hooks.test.js) and [View Tools](../../../../src/extensions/view_tools.js). Keep the [reroute gesture defaults](../../../executions/2026-12-20-reroutes-r5d.md) intact.
4. Add hand-authored regression tests beside [ComfyInterop](../../../../test/comfy-interop.test.js) before extending UI. Exercise both format directions, dangling metadata and ID reuse, a shared reroute, two linked hosts, save/reopen, cancellation and one undo after a seeded history entry. Verify both bare core and the bundled editor.

### Reproduce

Use a trusted frontend checkout outside the repository at the pinned revision above. The probe reads JSON from `src/lib/litegraph/src/__fixtures__/assets` and the groups, inputs, links, reroute, selection, smartGuides, subgraphs and widgets directories under `browser_tests/assets`. It loads Atlasan source, registers placeholders and never runs the workflows. From the Atlasan root, set `FE` to that checkout. Keep document output outside the repository.

```sh
git -C "$FE" rev-parse HEAD
out=$(mktemp)
node experiments/comfy-interop/probe_feature_fidelity.mjs "$FE" --documents > "$out"
python3 - "$FE" "$out" <<'PY'
import collections, json, pathlib, sys
from jsonschema import Draft202012Validator
schema = pathlib.Path(sys.argv[1]) / 'packages/graph-model/src/workflowJsonSchema.json'
checks = {k: Draft202012Validator(v) for k, v in json.loads(schema.read_text())['$defs'].items()}
changes, valid = collections.Counter(), collections.Counter()
for line in open(sys.argv[2]):
    row = json.loads(line)
    docs = row.pop('docs')
    if row['file'].startswith('synthetic/'):
        print(row)
        continue
    changes[tuple(row['direct']) if 'direct' in row else row['error']] += 1
    if row.get('repeat') or row.get('direct') != row.get('converted') or row.get('direct') != row.get('viaOther'):
        print(row)
    for stage, doc in docs.items():
        check = checks['workflow1' if doc['version'] == 1 else 'workflow04']
        valid[stage, check.is_valid(doc)] += 1
print(changes, valid)
PY
```

The Python step is optional. The Node probe reports differences even when it exits successfully. To reproduce the separate deletion case using the synthetic data from the same run, execute in the same shell.

```sh
node --input-type=module - "$out" <<'JS'
import { readFileSync } from 'node:fs'
import { LiteGraph } from './src/litegraph.js'
import { LGraph } from './src/lgraph.js'
import { ComfyInterop } from './src/extensions/comfy_interop.js'
LiteGraph.initialize()
await LiteGraph.LibraryManager.ready
const rows = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(line => JSON.parse(line))
const sample = rows.find(row => row.file === 'synthetic/presentation04')
const graph = new LGraph()
ComfyInterop.importWorkflow(graph, sample.docs.source)
graph.getNodeById(2).disconnectInput(0)
const saved = ComfyInterop.exportWorkflow(graph)
console.log(saved.links, saved.extra.linkPresentation)
JS
```

## Extension rules for implementation [I]

- **Core** owns graph invariants, identity, atomic mutations and persistence. Canvas owns shared geometry and pointer cancellation. Use the existing [transaction contract](../../../../test/transactions.test.js) and [compatibility charter](../../../../docs/compatibility.md). Keep execution, browser and Node parity, classic globals and runner restrictions unchanged.
- **Group features** when they share selection, hit areas, state or teardown. Give unrelated interactions independent switches. Follow [Reroute editing](../../../../src/extensions/reroutes.js) and [ExtensionRegistry](../../../../src/extensionregistry.js). Use `onGraph` for one subscription per graph, `onCanvas` for view-local DOM and hover state, and scoped disposal for registrations. Start with commands and menus. Add shortcuts after conflict checks.
- **Watch registration ownership.** [registerWidgetType](../../../../src/litegraph.js#L799) assigns a global class without returning a disposer. Before offering live renderer switches, introduce owned restoration or leave the type registered and switch only the renderer. Preserve values and unknown control data when a pack is absent. Round-trip [settings files](../../../../test/settings-files.test.js) with the pack off and on.
- **Verify** with two canvases sharing one graph, overlapping IDs in different graphs, a nested instance, a mid-gesture disable and a headless reopen. Run `bun run check` or `npm run check` and exercise the bundled editor for extension interactions. For each new persisted field, add an absence case, a legacy read and a round trip with extensions disabled.

[S1]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/README.md
[S2]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/LICENSE
[F3]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/README.md
[A4]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/docs/adr/DEPS-LITEGRAPH-integrate-litegraph-into-the-frontend.md
[A5]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/LICENSE
[F6]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/LICENSE
[S7]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/canvas/LinkConnector.ts#L123
[S8]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/Reroute.ts
[S9]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/canvas/InputIndicators.ts
[A10]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/extensions/core/slotDefaults.ts
[F11]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/canvas/linkVisibility.ts
[A12]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/packages/graph-model/src/workflowSchema.ts
[F13]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/canvas/linkBadges.ts
[F14]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/canvas/linkRevealState.ts
[A15]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/namedOutputs/namedOutputs.ts
[T16]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/links/namedOutputLinks.spec.ts
[F17]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/canvas/linkSelection.ts
[T18]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/links/linkMarqueeSelection.spec.ts
[A19]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/transferLinkPresentation.ts
[S20]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/LGraphNode.ts#L3468
[F21]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/node/bypassInputIndex.ts
[S22]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/canvas/RenderLink.ts
[F23]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/canvas/linkGeometry.ts
[S24]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/CanvasPointer.ts
[F25]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/canvas/reduceGesture.ts
[T26]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/nodeGhostPlacement.spec.ts
[F27]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/canvas/gestureSnap.ts
[A28]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/core/canvas/smartGuides/useSmartGuides.ts
[T29]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/selection/selectionResize.spec.ts
[S30]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/utils/arrange.ts
[A31]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/packages/graph-model/src/arrange/distributeGaps.ts
[S32]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/DragAndScale.ts
[A33]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/core/canvas/canvasViewport.ts
[A34]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/extensions/core/simpleTouchSupport.ts
[T35]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/vueNodes/interactions/canvas/pointerGestures.spec.ts
[S36]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/LGraphGroup.ts
[T37]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/groupSelectChildren.spec.ts
[T38]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/selectionToolboxActions.spec.ts
[T39]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/selectionToolboxRename.spec.ts
[A40]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/clipboard/graphTransfer.ts
[A41]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/core/clipboard/clipboardTarget.ts
[F42]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/LGraphCanvas.ts
[F43]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/utils/textMeasureCache.ts
[A44]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/core/spatial/SpatialIndex.ts
[A45]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/core/canvas/useCanvasScheduler.ts
[S46]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/widgets/widgetMap.ts
[F47]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/utils/mathParser.ts
[S48]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/utils/spaceDistribution.ts
[F49]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/utils/widgetLayout.ts
[A50]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/docs/adr/WIDGET-COMPONENTS-shared-component-lifecycle-and-persistence.md
[A51]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/docs/adr/WIDGET-LAYOUT-user-sized-widget-heights-are-widget-intent.md
[A52]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/scripts/domWidget.ts
[T53]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/widgets/domWidgetResizeAlignment.spec.ts
[T54]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/widgets/duplicateWidgetNamePersistence.spec.ts
[T55]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/widgets/fallbackWidgetNameRestoration.spec.ts
[F56]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/utils/restoredWidgetValue.ts
[A57]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/widgets/dynamicWidgets.ts
[T58]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/links/autogrowInputPersistence.spec.ts
[A59]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/widgets/dynamicGroupWidget.ts
[A60]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/widgets/dynamicComboPromotion.test.ts
[F61]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/TreeSelectWidget.ts
[F62]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/MultiSelectWidget.ts
[F63]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/SelectButtonWidget.ts
[S64]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/widgets/KnobWidget.ts
[F65]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/RangeWidget.ts
[F66]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/GradientSliderWidget.ts
[F67]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/ColorsWidget.ts
[F68]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/CurveWidget.ts
[T69]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/curveWidget.spec.ts
[F70]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/ChartWidget.ts
[A71]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/extensions/core/textPreviewWidgets.ts
[F72]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/ImageCompareWidget.ts
[F73]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/GalleriaWidget.ts
[A74]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/extensions/linearMode/useOutputHistory.ts
[F75]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/ImageCropWidget.ts
[F76]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/BoundingBoxesWidget.ts
[F77]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/PainterWidget.ts
[F78]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/CompositorWidget.ts
[F79]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/AssetWidget.ts
[A80]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/extensions/core/webcamCapture.ts
[F81]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/widgets/VideoEditWidget.ts
[A82]: https://github.com/Comfy-Org/ComfyUI_frontend/tree/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/extensions/core/load3d
[A83]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/extensions/core/noteNode.ts
[T84]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/vueNodes/widgets/text/textEditorDialog.spec.ts
[S85]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/subgraph/Subgraph.ts
[F86]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/subgraph/linkEndNodes.ts
[S87]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/subgraph/subgraphUtils.ts
[F88]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/subgraph/unpackSubgraph.ts
[T89]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/subgraph/subgraphUnpackRecovery.spec.ts
[S90]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/subgraph/EmptySubgraphInput.ts
[T91]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/subgraph/subgraphIoReorder.spec.ts
[F92]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/subgraph/hostSlotOrder.ts
[A93]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/subgraph/matchPromotedInput.ts
[T94]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/subgraph/subgraphSharedDefinitionHostIsolation.spec.ts
[A95]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/subgraph/resolveInputValueSource.ts
[A96]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/subgraph/preview/previewExposureChain.ts
[T97]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/subgraph/subgraphViewportRestore.spec.ts
[T98]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/subgraph/subgraphBreadcrumb.spec.ts
[T99]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/subgraph/userBlueprintLoading.spec.ts
[A100]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/extensions/core/nodeTemplates.ts
[F101]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/subgraph/pruneDanglingSubgraphLinks.ts
[T102]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/subgraph/subgraphCyclicReferenceCrash.spec.ts
[T103]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/subgraph/subgraphConvertAutogrowInputs.spec.ts
[A104]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/subgraph-dynamic-input-limitations.md
[S105]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/subgraph/ExecutableNodeDTO.ts
[A106]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/preview/slotSource.ts
[A107]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/serialization/graphSerializer.ts
[F108]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/configureGraphPhases.ts
[F109]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/linkDeduplication.ts
[F110]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/remintLinkRemap.ts
[A111]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/graphRepair/repairMenu.ts
[T112]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/propertiesPanel/errorsTabNodeWarnings.spec.ts
[A113]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/graphRepair/setGetRepair.ts
[A114]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/graphRepair/rerouteNodeConversion.ts
[T115]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/nodeReplacement.spec.ts
[A116]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/workflowErrors/nodeReplacement/missingNodeScan.ts
[F117]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/extensionPersistence.ts
[A118]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/docs/adr/GRAPH-LOAD-serialize-graph-mutation-and-scope-hook-re-entry-to-its-dispatch.md
[T119]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/metadataWorkflowImport.spec.ts
[A120]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/core/canvas/workflowImage/renderWorkflowImage.ts
[A121]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/nodeDef/inputSpecInterpreter.ts
[A122]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/services/nodeSearchService.ts
[A123]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/components/sidebar/tabs/NodeLibrarySidebarTabV2.vue
[A124]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/components/sidebar/tabs/nodeLibrary/NodeBookmarkTreeExplorer.vue
[T125]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/subgraph/subgraphSearch.spec.ts
[T126]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/subgraph/nodeSearchBoxInsertionTarget.spec.ts
[A127]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/composables/canvas/useFocusNode.ts
[A128]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/core/canvas/useLinkDestinationNavigation.ts
[A129]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/extensions/propertiesPanel/favoritedWidgetsStore.ts
[T130]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/propertiesPanel/widgetActionsMenu.spec.ts
[S131]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/LGraphBadge.ts
[S132]: https://github.com/Comfy-Org/litegraph.js/blob/ea0e1a85c612454540152aa56b0d1e104738e6dc/src/LGraphButton.ts
[T133]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/nodeHelp.spec.ts
[A134]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/canvas/minimapDecorationRegistry.ts
[A135]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/stores/executionStore.ts
[A136]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/subgraph/liftNodeErrorsToBoundary.ts
[A137]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/core/graph/preview/previewRegistry.ts
[A138]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/stores/nodeOutputStore.ts
[A139]: https://github.com/Comfy-Org/ComfyUI_frontend/tree/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/extensions/linearMode
[T140]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/appModeWidgetValues.spec.ts
[A141]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/extensions/services/extensionService.ts
[A142]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/extensions/services/extensionLoader.ts
[A143]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/extensions/graphContextMenu/nodeMenu.ts
[A144]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/extensions/graphContextMenu/useContextMenuTranslation.ts
[A145]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/keybindings/keybindingService.ts
[A146]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/keybindings/presetService.ts
[A147]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/theme/themeService.ts
[T148]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/groupTitleContrast.spec.ts
[T149]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/workflow/workflowTabCanvasOwnership.spec.ts
[T150]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/tests/topbar/workflowTabSwitchKeepsGraphInstance.spec.ts
[A151]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/workflow/persistence/workflowRecovery.ts
[A152]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/workflow/persistence/draftEvictionPolicy.ts
[A153]: https://github.com/Comfy-Org/ComfyUI_frontend/tree/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/renderer/extensions/vueNodes
[A154]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/docs/adr/CRDT-LAYOUT-crdt-layout-intent-and-local-measurement.md
[A155]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/queue/runtime/autoQueueService.ts
[A156]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/platform/execution/composables/useQueueProgress.ts
[A157]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/__fixtures__/assets/floatingBranch.json
[A158]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/assets/subgraphs/subgraph-compressed-target-slot.json
[A159]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/assets/subgraphs/shared-definition-two-hosts-promoted-text.json
[A160]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/assets/groups/mixed_graph_items.json
[A161]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/assets/groups/nested-groups-1-inner-node.json
[A162]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/src/lib/litegraph/src/__fixtures__/assets/linkedNodes.json
[A163]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/assets/subgraphs/self-referencing-subgraph.json
[A164]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/packages/graph-model/src/workflowJsonSchema.json
[A165]: https://github.com/Comfy-Org/ComfyUI_frontend/blob/3ec2ca6bc5d63d4d88061cbd6854223f12c973ad/browser_tests/assets/selection/subgraph-with-regular-node.json
