# Editor feedback from nunuStudio (second batch)

> **Date** 2026-12-24 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `45a5186f` · **Plan** none (direct feedback, [HMD-19](../ideas/catalog.md))

The user tested the LiteGraph Script editor in nunuStudio (LiteGraph `LG/dev` after 0.18.3-rc.5) and reported a crash and four wishes. Work is on `LG/dev_editor_feedback_2`; the nunuStudio side (spawn limit, re-vendoring) is on its own branch in that repository.

## Changes

1. **Crash: `choices.map is not a function`.** Right click → Properties → `varname` on a `basic/variable` opened `canvas.prompt` with `choices`, a function (`Variable["@varname"].choices`). `prompt` checked `options.choices?.length`, which is the function's arity (1), and `PanelBuilder.suggest` called `.map` on it. Now `PanelBuilder.normalizeChoices(source, ctx)` turns every shape (array of texts or `{value, label}`, enum object, `Set`/`Map`, function of `{target, name, options}`, built-in source name) into `[{value, label}]` and never throws; `suggest`, the panel text editor, the structured editors and `showEditPropertyValue`'s enum select all use it. The enum select is built with DOM nodes (no HTML string), takes function `values`, and preselects an enum object's stored value (the `container` property showed `litegraph` while it held another value). A leftover `console.warn("**showeditproperty**")` was removed.
2. **Alt + drag clone.** The core had it (`processMouseDown`) behind `LiteGraph.alt_drag_do_clone_nodes`, `false` by default; only `apps/editor/js/defaults.js` set it, so nunuStudio never had it. New settings `LiteGraph.Canvas.AltDragClone` and `LiteGraph.Canvas.AltDragCloneKeepInputs` (both on, read once per press). The legacy flags default to `null` (follow the settings); `true` / `false` override, so code that sets them behaves as before. New gesture row `node.clone.alt`.
3. **Slot colours by type.** Slots used only `slot.color_on/off` and the canvas palettes by type, which are empty by default, so every slot was grey or green. `LGraphCanvas.slotFillColor` keeps those first, then (setting `LiteGraph.Canvas.SlotTypeColors`, on) uses `LGraphCanvas.link_type_colors` for the declared type; for a slot of any type (`0`, `""`, `"*"`: a Variable set to *any*, Watch) the type of its link, else of the value it holds. Unconnected slots get a darker shade (`LGraphCanvas.dimColor`, cached hex arithmetic, no `color-mix` in the canvas). Event and exec slots keep their look. The setting is read once per node draw.
4. **Socket hover card.** `drawHoverCard` takes `largeTitle`: socket cards draw the name 3 px larger than the type tag. Without a value the card and the plain tooltip show only the name and type, no "no value yet".

The fifth item (spawn copy limit) and the re-vendoring are in nunuStudio. The sixth (copy values out of a running graph) is idea [HMD-20](../ideas/cards/HMD-20-copy-values-out.md).

## Verification

| Check | Result |
|---|---|
| `test/property-choices.test.js` (new) | 5 pass: every choices shape; Variable `varname` prompt, `type` and `container` selects; function enum values |
| `test/drag-pan.test.js` (3 new) | pass: Alt + drag clones by default; Shift keeps input links, KeepInputs off does not; setting off moves the node; legacy flag overrides |
| `test/slot-type-colors.test.js` (new) | 3 pass: declared type, resolved by link and by value, explicit colours and setting off |
| `test/groups-ux.test.js` | updated: socket card and tooltip without a placeholder |
| `bun run check` | pass: lint (0 errors), 20 builds, types, Jest 130 suites / 2332 tests (2 todo), node:test 317, package check, execution parity 5/5 |
| nunuStudio editor, by hand (dev server, LiteGraph re-vendored from the local build) | pass, see below |

**nunuStudio, by hand** (a new LiteGraph Script with two Variables, Const Number, Watch, Spawn Primitive and a Timer):

- Right click a Variable → Properties → `type`: a select with the six types, no error in the console; choosing *number* saves it. `varname`: the text prompt suggests the names in use. `container`: preselects *litegraph*.
- Slot colours: a *string* Variable's slots are the string colour, dim while unconnected; an *any* Variable fed by Const Number takes the number colour from its link.
- Socket card: on an input without a value, the name in a larger font, the type tag and the slot help, no placeholder; after a run step, the output card shows the value `1`.
- Alt + drag: the browser pane's drag tool sends no Alt key, so real `PointerEvent`s with `altKey` were dispatched on the canvas: the node got a copy, the copy was dragged and the original stayed. With `LiteGraph.Canvas.AltDragClone` off, the same events moved the node and added none.
- Spawn limit: Spawn Primitive with `limit` 0, driven by a 5 ms Timer, reached 153 live objects (more than the old 128) with each spawn reporting success; with `limit` 3 it stopped at 3 with "Live limit reached (3)…". The widget and property info carry the tooltip and the 0–10000 range.

## Left open

- Alt + drag was not tried with a physical Alt key in nunuStudio (the tool cannot hold it); the same handler runs for real and synthetic pointer events.
- The per-script safety bound of 10000 live objects was not driven to its end.
- The socket card still shows the slot's help text under the name (`LiteGraph.Node.TooltipSlotHelp`, on); only the "no value yet" placeholder was removed.
- Some desktops (many Linux window managers) take Alt + drag to move windows; the setting's tooltip says so. Nothing the page can do about it.
- `docs/settings.md` and the gesture tables are regenerated from the local build; the tracked `build/` is not refreshed (milestone only).
