# Examples library screenshots and editor workability

> **Date** 2026-12-02 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `00df4e7a` plus uncommitted changes

The user requested local screenshots of the examples library and fixes verified against the intended usability, flow, node and preset behavior. This is a working-tree follow-up to 0.18.1, with no release, commit, merge or milestone bundle refresh.

## State and intended behavior

| Source | Current state and intended behavior | Result in this pass |
|---|---|---|
| [Roadmap](../plans/roadmap.md#0181-legacy-editor-restoration-and-editor-polish) | Preserve established editor controls, node bindings, Sequence, legacy workflows and one-step undo | Run the existing full interaction suite and add source-preset acceptance |
| [Typed inputs](../plans/2026-11-29-input-widgets.md), [family review](../audits/2026-11-29-node-families.md) | Connected values must preserve saved local fallbacks; computed outputs remain node-owned | Existing registry, output snapshots and browser editing/disconnect tests remain the acceptance baseline |
| [HMD-01/02](../ideas/catalog.md), HMD-08 | Discoverable, explained examples with a usable opening view | Guides now dock outside the canvas; narrow canvases start at readable zoom |
| X-11/12/13, X-09, FLW-28 in the [catalog](../ideas/catalog.md) | Property presets, settings profiles, configurable panel layouts, touch gestures and dynamic tours are separate proposals | This pass fixes existing page presets and lesson guides; these larger features remain open |

## Changes and reproduced failures

- [`tools/browser/examples.mjs`](../../tools/browser/examples.mjs), `npm run capture:examples`: dependency-free local screenshot/audit entry using the existing Firefox driver. Each visible manifest item is selected through its real Demo button. Save PNGs, node/guide geometry, zoom, execution errors and browser errors locally. Select page, viewport and example IDs. Run one step only where no service/device prerequisites are declared; preserve the intentional missing-node lesson.
- Before: the floating guide covered graph widgets. After: instructions dock beside the canvas, or below it on narrow screens. Opening/collapsing a guide recalculates the graph view; the canvas observes layout size changes. Wide graphs on narrow screens start at 60% minimum zoom, with their first controls visible, and require panning or zooming out.
- Remove the app's duplicate backing-store DPI adjustment. Use `LGraphCanvas.resize()` for both drawing and input geometry. Add responsive toolbar rows, focus outlines and viewport metadata.
- Before: mobile and plain source pages lacked undo, and applying a preset retained flags from previously applied presets. After: enable undo consistently and reset preset-owned flags, retaining automatic execution-slot policy when full defaults apply.
- Before: the event-based page logged a null `LGraphNode.isExecSlot` access while registering Sequence before runtime initialization. After: Sequence imports its helper class directly rather than reading a runtime-initialized alias. Source-preset acceptance constructs Sequence and executes/reopens a Number-to-Watch graph.
- Before: the debug page loaded Node-only system modules and logged an unavailable `child_process` error. Remove Node-only script imports from browser preset pages. Node and runner bundles retain their system nodes.
- The screenshots also exposed a missing-node report and an old load notice persisting over later demos. Workflow switching now closes old panels/notices. The reverb example contained two links to deleted nodes; remove them and structurally validate every visible example in the integration suite.
- Switching demos stops playback and asks before discarding unsaved changes. Cancel preserves the graph. Corrupt local saves show a notice; auto backups use the validated opening path.

## Verification

| Check | Result |
|---|---|
| `npm run capture:examples` | 41 visible examples opened at 1440 × 900. All nodes fit the canvas and no guide overlapped it. Zero browser errors. |
| `npm run capture:examples -- --mobile --output .lg/example-captures-mobile` | The same 41 examples opened at 390 × 844. Zero guide overlaps or browser errors. Wide graphs remain pannable. |
| Example execution | 34 workflows completed one step at each size. Six were opened only for their declared service/device needs. The missing-node lesson is tested by the replacement acceptance scenario. Every visible document passes structural validation without repairs. |
| `bun run check:bun` | 185 integration tests and launcher passed. |
| `npm run check` | Passed on December 3. All 12 builds, strict types, package and classic checks, 1,212 Jest tests, 185 Node integration tests, 28 Firefox scenarios and five browser/Node execution parity cases passed. |

## Left open

- Hardware audio/MIDI, GPU rendering, live network peers and physical touch gestures need their corresponding hosts. Loading those examples is not runtime acceptance.
- Screenshot capture plus one cycle does not exhaust every possible user interaction. Existing output snapshots, pointer/keyboard scenarios, registry contracts and browser/Node execution parity provide complementary checks.
- X-11/12/13, X-09 and FLW-28 remain proposals. Restoring an intentionally authored saved example viewport remains a follow-up; selecting a demo resets its view.
