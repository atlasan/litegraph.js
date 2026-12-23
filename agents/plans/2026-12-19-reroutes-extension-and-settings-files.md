# Reroute editing extension and settings files

> **Date** 2026-12-19 · **Kind** plan · **Status** accepted · **Base** `LG/dev_reroutes` @ `3349f796` + R5 (uncommitted at writing) · **Parent** [Reroutes and wire editing](2026-12-19-reroutes-and-wire-editing.md), decision R-F

Split the reroute work into a basic, native and compatible core that is safe with every extension off, and a `litegraph.reroutes` extension that holds the advanced editing and all its customization (step R5b). Then make settings complete, documented and portable: every setting checked for a name, tooltip, type and valid default, plus settings files that the editor can export and import and a host can load at startup (step R5c). Both come before R6, so the drawing and command work of R6–R7 goes straight into the extension and nothing moves twice.

## Context

**The trigger:** R-F, accepted 2026-12-19. The user's words:
- "whole reroute system could be an extension, while core keep abilities to handle and expose";
- "should support basic native and compatible reroutes and safe off, and have advanced and customization in dedicated extension";
- "should ensure extensions settings and nice and structured and complete and tooltip-usage filled and usable nicely in editor settings and by config files".

**What exists** (see the [codebase map](../memories/codebase/README.md)):
- **Data and API, in the core:**
  - `LGraph` reroutes and floating links: `addReroute(pos, link, {segment})`, `removeReroute`, `routeLink`, `addFloatingLink`, `getRerouteChain`, `getFloatingLinksThrough`, ComfyUI 0.4 and version 1 load and save;
  - `Reroute`, `LinkConnector` (moves, `planRerouteDrop`, `dropOnReroute`, waypoints, `holdMove`);
  - `LGraphCanvas.hitTest` / `wireAt`, and the `linkrender` geometry helpers.
- **Advanced gestures, inside `LGraphCanvas` today:**
  - R2: drag and double-click modes, Alt+click, `selectRerouteChain`, `deleteSelected({withLinks})`;
  - R3: drop on a reroute, the ring and hint;
  - R4: `_wireGesture`, `_insertRerouteDrag`, `insertRerouteOnWire`, the wire right-click menu, `_dropNodeOnWire`;
  - R5: the waypoint key and click, the waypoint preview, **Add reroute here**, the route a menu node takes.
- **Settings:** 17 `LiteGraph.Canvas.Reroute.*` settings in one block of [`src/litegraph.js`](../../src/litegraph.js), plus `litegraph.edit.deleteWithLinks` in `src/commands.js`.
- **The extension system** ([`src/extensionregistry.js`](../../src/extensionregistry.js)) already has:
  - `settings` and `commands` arrays per extension, defined in its scope;
  - `toggleable` extensions, with an enable setting `LiteGraph.Extensions.<name>.Enabled`;
  - `ctx.onCanvas` / `scope.onEvent`, and scope disposers.

  It has no hooks for pointer presses, keys during a link drag, menu entries or link-drop targets: extensions such as `quick_connect` only listen to events.
- **The Settings tab** ([`src/panels.js`](../../src/panels.js)) renders definitions by `category` with tooltip, description, examples, min/max/step/unit and combo labels. `SettingsRegistry` ([`src/settings.js`](../../src/settings.js)) persists through a storage adapter (`localStorage`). There is no file export or import, and no check that definitions are documented. The extension enable settings carry no tooltip.
- **Related ideas:**
  - GRP-07, the reroute audit (investigated);
  - X-12, settings export, import and profiles (seed; [card](../ideas/cards/X-12-settings-files-and-profiles.md));
  - X-22, canvas interaction hooks for extensions (new; [card](../ideas/cards/X-22-canvas-interaction-hooks.md)).

## Scope

**In:**
- Canvas interaction hooks.
- The `litegraph.reroutes` extension holding the R2–R5 editing and its settings and commands.
- The core's basic reroute behaviour with the extension off.
- Loading the extension in both editors.
- Settings quality: a contract, a test, and tooltips for extension enable settings.
- Settings files: `toJSON` / `load`, editor Export / Import, a startup file.
- Docs, records and the codebase map.

**Out:**
- R6–R9 (they follow, inside the extension).
- Settings profiles (named sets you switch between) and syncing settings to a server: they stay in X-12.
- Moving other canvas features into extensions.
- Changing any document format.

## Design

### The core: basic, native, compatible, safe off

With `litegraph.reroutes` off or not loaded:

| Where | Behaviour (as before R2) |
|---|---|
| Reroute, press | Click selects (Shift/Ctrl adds); drag moves it, with the selection; Shift-drag starts a new link from the output that feeds it |
| Reroute, double click | Nothing beyond the click: no removal, so a misclick can't lose a reroute |
| Link centre marker | Click opens the link menu (**Insert node…**, **Add reroute**, **Remove reroutes**, **Go to source**, **Go to target**, **Delete link**); drag moves the target end |
| Wire body | Empty canvas: pan and select |
| Link drag over a reroute | Empty canvas: no ring, and a drop there is a drop on empty space |
| Link drag keys | Escape cancels; no waypoint key |
| Selection | Delete removes selected reroutes; their links stay |
| Documents | Reroutes, floating chains and ComfyUI 0.4 / version 1 load and save unchanged; a moved link keeps its reroutes |

The core keeps the data API (above), `hitTest` and its two hit-radius settings, `LinkConnector` and its route and waypoint methods (usable from code without the extension), and the plain reroute drawing.

### Canvas interaction hooks (X-22)

These are small, ordered, disposable registrations on `LGraphCanvas`. Each returns a disposer that an `ExtensionScope` tracks, and is documented in the guide and `litegraph.d.cts`.

| Hook | Signature | Called |
|---|---|---|
| Press on a hit kind | `canvas.addPressHandler(kind, handler, {order})`, kind `reroute` / `wire` / `marker`; `handler(hit, e, {isDoubleClick, canvas}) => boolean` | In `processMouseDown` after `hitTest`, before the core's basic behaviour. Returning true claims the press: the handler has set `pointer.onClick` / `onDragStart` / … |
| Key during a link drag | `canvas.addLinkDragKeyHandler(handler)`; `handler(e, connector) => boolean` | In `processKey` while `linkConnector.isConnecting`, after Escape |
| Click during click-to-connect | `canvas.addClickConnectHandler(handler)`; `handler(e, hit, connector) => boolean` | Before the click ends the link |
| Link drop target | `canvas.addLinkDropTarget({hover(hit, connector) => state|null, drop(hit, connector, e) => boolean, draw(ctx, state)})` | `updatePreview` (hover), `_dropLink` (drop), drawing the reroutes (draw) |
| Menu entries | `canvas.addMenuProvider(menu, provider)`, menu `link` / `link-release` / `connection`; `provider(entries, context)` adds or removes entries | `getLinkMenuOptions`, `_showLinkDropChoices`, `showConnectionMenu` |
| Overlay drawing | `canvas.addOverlay(fn, {layer: "links" | "front"})` | After the links or at the end of `drawFrontCanvas`, in graph space |
| After a held drop settles | `canvas.addReleaseSettler(fn)`; `fn(dropped, addedLinks)` | `_holdMovedLink` finish |

The order is by `order`, then registration. Errors in a handler are logged with the extension's name and treated as "not claimed". The hooks know nothing about reroutes, so other extensions (autoconnect, a host's own UI) can use them too.

### The `litegraph.reroutes` extension

The file is `src/extensions/reroutes.js`, added to `lib_extensions_files` in `build.py` and loaded by `apps/editor/index.html`, which loads no other extension today, so this is a deliberate exception. The definition is `{name: "litegraph.reroutes", label: "Reroute editing", description, toggleable: true, settings, commands, setup}`.

| Moves from the canvas | Through |
|---|---|
| R2: drag mode `link`, double click (chain or remove), Alt+click, `selectRerouteChain` | press handler `reroute` |
| R2: `deleteWithLinks` command (Shift+Delete) and `deleteSelected({withLinks})` | extension `commands`; `deleteSelected` keeps the option as API |
| R3: drop on a reroute, ring and hint, refusal notice | link drop target |
| R4: wire drag, double click and Alt+click, marker drag modes | press handlers `wire`, `marker` |
| R4: wire right-click menu with **Add reroute here** | menu provider `link` + the context-menu path |
| R4: node on wire | `onEvent("node-moved")` or a drag-end hook (decided in step 1) |
| R5: waypoint key, waypoint click, waypoint preview | key handler, click-connect handler, overlay |
| R5: **Add reroute here** in release menus, route of a menu node | menu provider `link-release` / `connection`, release settler |
| All `LiteGraph.Canvas.Reroute.*` settings except `HitRadius` / `WireHitRadius` | extension `settings` |

**Settings and stored values:**
- The ids stay `LiteGraph.Canvas.Reroute.*`, so values users already stored keep working and the Settings tab still shows them under Canvas / Reroute.
- The extension's own switch is `LiteGraph.Extensions.litegraph.reroutes.Enabled`.
- Switched off, its settings leave the tab (the scope disposes them), but their stored values stay for when it comes back.

### Settings quality (R5c)

A setting is complete when it has:
- `id`: dotted, with a group;
- `type`: `boolean`, `combo` (every option `{text, value}`), `number` (with `min` / `max` / `step`, and `unit` when it has one) or `text`;
- `name`: a short label;
- `tooltip`: what each value does, how to use it, and what "off" means;
- a valid `default`;
- optional `description` and `examples` for longer help.

**Enforcement:**
- **A Jest check** over `LiteGraph.settings.list()`, after `initialize()` and with every bundled extension active, fails on a missing name, tooltip or type, a combo default outside its options, or an option without text. A small allowlist covers legacy settings, tracked so it only shrinks.
- **`ExtensionRegistry`:** the enable setting of a toggleable extension takes `tooltip: def.description` (required for toggleable extensions) and lands under **Extensions**.
- **The guide:** a generated table of settings (`tools/docs-settings.mjs` writes it from the definitions) replaces the hand-written rows, so the docs can't drift.

### Settings files (R5c, part of X-12)

**API:**
- `settings.toJSON({prefix, changed = true})` returns `{litegraph_settings: 1, values: {id: value}}`. `changed` leaves defaults out.
- `settings.load(file, {strict = false, prefix})` returns `{applied: [ids], refused: [{id, value, reason}]}`.
  - Each entry is validated: unknown ids, wrong types and values outside a combo (the reason names the allowed values) are refused.
  - `strict` throws on the first refusal.
  - Settings defined later (an extension that loads afterwards) are kept as pending values and applied when defined, as `setStorage` already does.

**File:**
- JSON, extension `.lgsettings.json`.
- `values` holds only settings ids. A `$schema`-free comment field `about` is allowed.
- No code and no functions: loading never runs anything.

**Editor:**
- The Settings tab gets **Export…** (choice: changed only / all), **Import…** (file picker) and **Reset all**.
- Import shows a summary: applied, and refused with reasons.

**Startup:**
- A host or app calls `LiteGraph.settings.load(json)` before creating canvases.
- `apps/editor` reads `?settings=<url>` (same origin only) or a `settings.json` beside the page when present, in that order.
- The runner ignores editor settings.

**Safety:**
- Settings files can't switch on what safe defaults keep off unless the setting itself allows it. Runner `RUNNER_*` variables stay environment-only.
- `load` never touches `LiteGraph.allow_scripts`.

## Compatibility

- **Documents:** unchanged; extension off or on, ComfyUI round trips stay byte-identical (the R0 tests run in both states).
- **API:** additive.
  - `LGraphCanvas.insertRerouteOnWire`, `selectRerouteChain`, `addLinkWaypoint` and `wireAt` stay on the canvas as methods. They work without the extension: they are code paths, not gestures.
  - `deleteSelected({withLinks})` stays.
- **Behaviour:** with the extension on (the default), nothing changes from R5. Off, the editor behaves as before R2, which is what the plain `src/` editor did until the R0–R4 merge.
- **Stored values:** same setting ids, so nothing to migrate.

## Steps

| # | Step | Acceptance check |
|---|---|---|
| 1 | **Hooks.** The seven canvas registrations, with ordering, error isolation and disposers; declared in `litegraph.d.cts`; a guide section "Canvas interaction hooks" | `test/canvas-hooks.test.js`: claim and pass-through per hook, order, a throwing handler is skipped and logged, a disposer removes it, and `ExtensionScope` disposal removes all of them |
| 2 | **Extension skeleton.** `src/extensions/reroutes.js` with the definition, `description`, and the settings block moved from `src/litegraph.js`; `build.py` lists it; `apps/editor/index.html` loads it | `check:types`; the setting ids and defaults are unchanged; the Settings tab shows them; disabling removes them and re-enabling restores the stored values |
| 3 | **Move R2–R3** (press handler `reroute`, drop target, ring, refusal notice, `deleteWithLinks` command) | Existing R2–R3 tests pass with the extension on; new "extension off" cases: a double click does nothing, Alt+click does nothing, a drop on a reroute is an empty drop, Shift+Delete is inactive |
| 4 | **Move R4** (press handlers `wire`, `marker`, wire menu, node on wire) | R4 tests on; off: a wire drag pans, the marker drag moves the target end, a right click on the wire opens the canvas menu |
| 5 | **Move R5** (key, click-connect, overlay, menu providers, release settler) | R5 and the settings-toggle tests on; off: R does nothing, a click on empty canvas ends the link, no **Add reroute here** |
| 6 | **Core basics audit.** Remove the dead branches from `LGraphCanvas`; the basic table above holds | A "core only" describe that runs the basic table against `LGraphCanvas` without registering the extension; the R0 ComfyUI round trips in both states |
| 7 | **Settings quality.** The contract test, tooltips for every extension's enable setting, `description` required for toggleable extensions, `tools/docs-settings.mjs` and the generated guide table | The test passes with a tracked allowlist; `bun run check` fails when a new setting has no tooltip |
| 8 | **Settings files.** `toJSON` / `load` with validation and pending values; editor Export / Import / Reset all; `?settings=` and `settings.json` in `apps/editor` | `test/settings-files.test.js`: round trip, changed-only, unknown id and bad combo refused with their reasons, strict mode, pending values for a later extension; browser: export, edit, import shows the summary |
| 9 | **Docs and records.** Guide (reroutes split, hooks, settings files), `CHANGES.md`, codebase map (extension row, hooks), roadmap, idea catalog (X-12, X-22, GRP-07), execution records per step | `bun run check`; the browser smoke covers a reroute gesture with the extension on and the basic drag with it off |

Steps 1 and 7–8 don't depend on each other. Steps 2–6 need step 1. Step 8 needs step 7 only for the docs table.

## Risks and open questions

- **Hook surface:** seven hooks is a real API. Keep each minimal, mark them `@experimental` in `litegraph.d.cts` for one release, and use them in this extension before promising them to others.
- **Order with other extensions:** `quick_connect` also handles link release. The release settler and menu providers must compose with its `link-dropped-on-empty` handling: the order is documented and tested.
- **The plain editor loads an extension:** `apps/editor/index.html` has loaded `src/` without extensions until now. The alternative is a `basic` editor flag. Loading only `reroutes.js` keeps the documented gotcha true for the other extensions.
- **Node on wire hook:** the node drag is a pointer gesture in the canvas. It needs either a "drag ended" event with the moved items or a press-handler kind `node`. Decide in step 1, preferring the event.
- **Settings file location:** `settings.json` beside the editor page could surprise hosts that serve the folder. It is only read when present, and documented. A host can turn it off with `?settings=none`.
- **Allowlist growth:** the quality test starts with an allowlist for older settings. Shrink it in the same step where possible.

## History

- 2026-12-19: proposed, after R-F was accepted in the parent plan.
- 2026-12-19: accepted ("Accept, start R5b"); R5b started on `LG/dev_reroutes` @ `1afd9929`.
- 2026-12-19: R5b (steps 1–6) done ([record](../executions/2026-12-19-reroutes-r5b.md)). Differences from the design: menu entries use the `MenuRegistry` locations `link` and `link-release` instead of a canvas `addMenuProvider`; `addOverlay` has one layer (after the reroutes); node on wire and the wire right click use two more hooks, `addNodeDragEndHandler` and `addContextMenuHandler`. R5c (steps 7–8) is next.
- 2026-12-19: LG/dev (groups commit) fast-forwarded in at `48442dce`; R5c (steps 7–8) done ([record](../executions/2026-12-19-reroutes-r5c.md)). Differences: every setting was completed instead of allowlisted (the allowlist is empty); the startup file loads as defaults (`asDefaults`) so the user's changes win; the editor fetches `settings.json` only with `?settings`, so a page without it makes no extra request; the generated settings table (`tools/docs-settings.mjs`) is left for R9.
- 2026-12-20: R5d, from user feedback after R5c ([record](../executions/2026-12-20-reroutes-r5d.md)): fewer reroutes by default (`WireDrag` `off`, new `MarkerDrag`, `LinkMarkers`, `FloatingDrag`, `Menu`, `HoverCard`), Auto-connect free inputs only, group title overlay at every zoom out. Not a step of this plan; recorded here because it changes the extension's defaults.
