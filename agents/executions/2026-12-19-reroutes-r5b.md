# Reroutes R5b: the Reroute editing extension and canvas interaction hooks

> **Date** 2026-12-19 · **Kind** execution · **Status** final · **Base** `LG/dev_reroutes` @ `1afd9929` · **Plan** [Reroute editing extension and settings files](../plans/2026-12-19-reroutes-extension-and-settings-files.md), steps 1–6

Decision R-F in code: the core keeps basic, native and compatible reroutes, safe with every extension off. The advanced editing from R2–R5 and its settings move into the `litegraph.reroutes` extension, which is built only on new canvas interaction hooks. The extension is on by default, so behaviour does not change until it is switched off.

## Changes

- **Canvas interaction hooks** (`src/lgraphcanvas.js`, idea [X-22](../ideas/cards/X-22-canvas-interaction-hooks.md)):
  - `_addHook` / `_runHooks`: ordered by `{order}` (default 0), then registration. Each registration returns a disposer. A throwing handler is logged and skipped.
  - `addPressHandler(kind, handler)` for `reroute`, `wire` and `marker`. It runs in `processMouseDown` after `hitTest`, before the basic gesture. A handler claims the press by returning true after setting `pointer` handlers.
  - `addLinkDragKeyHandler`: runs in `processKey` while a link is dragged, after Escape.
  - `addClickConnectHandler`: runs before a click-to-connect click ends the link.
  - `addLinkDropTarget({hover, drop, draw})`: `_updateLinkDropTarget` keeps `_linkDropTarget`; `_dropLink` runs `drop`; `_drawOverlays` draws it after `drawReroutes`.
  - `addContextMenuHandler`: a right click outside nodes, before the canvas menu.
  - `addOverlay`: draws in graph space after the reroutes.
  - `addReleaseSettler`: `_holdMovedLink` uses it to route the links made from the release menus.
  - `addNodeDragEndHandler`: the end of a node drag, inside its undo step.
- **Menus** (`src/menus.js`): the locations `link` (spliced into `getLinkMenuOptions`; `ctx.at` is the clicked point and segment) and `link-release` (the link-drop choices and `showConnectionMenu`, through `_releaseMenuContributions`; `ctx.dropped`).
- **The core's basic gestures:**
  - `_basicReroutePress`: a click selects; a drag moves the reroute with the selection; Shift-drag starts a link; a double click only selects.
  - `_basicWirePress`: on the marker only, a click opens the link menu and a drag moves the target end. The wire body is empty canvas.
  - Removed from the canvas: `_wireGesture`, `_insertRerouteDrag`, `_dropNodeOnWire`, `_waypointClick`, `_addReleaseReroute`, `_updateRerouteDropTarget`, the ring drawing, the R key block and `rerouteSetting`. `addLinkWaypoint` stays as API and no longer reads a setting.
- **`src/extensions/reroutes.js`** (new; in `build.py` after `node_pin.js`; loaded by `apps/editor/index.html` and `editor_build.html`):
  - `reroutesExtension`: `{name: "litegraph.reroutes", label: "Reroute editing", description, toggleable: true}`.
  - `REROUTE_SETTINGS`: the 13 `LiteGraph.Canvas.Reroute.*` settings, with the same ids and defaults. `DoubleClick` gains `none`.
  - The `litegraph.edit.deleteWithLinks` command with Shift+Delete.
  - Menu providers for `link` (**Add reroute here**, per `WireMenu`) and `link-release` (per `ReleaseMenuReroute`).
  - `setup` registers the press handlers, drop target, waypoint key, click-to-connect waypoints, wire context menu, release settler (`MenuNodeRoute`) and node on wire for each canvas.
  - `registerExtension_reroutes(canvas?)` runs at load.
- **`src/litegraph.js`** keeps only `WireHitRadius` and `HitRadius`. `src/commands.js` loses `deleteWithLinks`.
- **`src/extensionregistry.js`:** an extension's enable setting is `type: "boolean"`, and its tooltip is the extension's `description`.
- **Declarations:**
  - `litegraph.d.cts`: the hook methods, `CanvasHit`, and the `link` / `link-release` locations in `MenuLocation`.
  - `litegraph.node.d.cts`: `registerExtension_reroutes`, `reroutesExtension`, `REROUTE_SETTINGS`.
- **Tests:**
  - `test/canvas-hooks.test.js` (new, no extension loaded), 5 cases: order and claim, a throwing handler and disposers, refused registrations, a drop target that hovers, draws and takes the drop, and link-drag keys, overlays and context-menu handlers.
  - `test/reroute-editing.test.js` imports the extension, reads `_linkDropTarget`, draws through `_drawOverlays`, and expects the extension's settings order.
  - New describe "R5b the reroute extension switched off", 11 cases:
    - the enable setting and its tooltip;
    - the settings leave the tab and keep their stored values;
    - the ComfyUI 0.4 and version 1 round trips;
    - drag and double click, Shift-drag link;
    - Alt+click, wire double click and drag;
    - the marker;
    - a drop on a reroute and R;
    - click-to-connect;
    - menus and Shift+Delete;
    - switched back on.
  - `test/pointer-gestures.test.js`: back to the menu without **Add reroute here** (that file loads no extension).
- **Browser smoke** (`tools/browser/smoke.mjs`):
  - the new step "Reroute editing on: a wire double click adds a reroute; off: the basic drag still moves it";
  - the extension-coverage check expects 10 extensions.
- **Reroutes lesson:** `apps/editor/examples/index.json` lists `litegraph.reroutes`, with a step for the wire double click and R, and the settings to find.
- **Docs:**
  - guide: the basic reroutes and the extension, the hooks under Extensions, the `none` option;
  - `CHANGES.md`;
  - codebase map;
  - the `AGENTS.md` gotcha on `index.html`;
  - roadmap, plan history, idea catalog (X-22 done), plans and executions index.

## Decisions

- **Menu entries go through the `MenuRegistry`,** with new locations, instead of a canvas `addMenuProvider`: extensions already contribute to `canvas`, `node` and `node-pin` that way.
- **Node on wire and the wire right click use hooks** (`addNodeDragEndHandler`, `addContextMenuHandler`), not events: both must run inside the gesture (the drag's undo step; before the canvas menu opens).
- **One overlay layer** (after the reroutes). The plan's `front` layer waits for a user.
- **The plain editor loads `reroutes.js`** so the reroute lesson works there; the other extensions stay out.

## Verification

| Check | Result |
|---|---|
| `npm run check:types` (after `npm run build`) | pass |
| `npm run lint` | 0 errors |
| Jest, all suites | 1,782 pass, 2 todo (before the two added off cases) |
| `test/reroute-editing.test.js` | 64 pass, 2 todo |
| Browser: `editor_build.html` on the worktree, real pointer events | On: a wire double click added a reroute. Off: a wire double click added none; with `DoubleClick` `remove`, a reroute double click only selected it. Settings tab: the 15 `Canvas / Reroute` settings with tooltips and **Reroute editing** under Extensions; no console errors |
| `node tools/browser/smoke.mjs` | 45/45 (Firefox) |
| `npm run check` (worktree, `1afd9929` + R5b) | pass: lint, 12 builds, types, 1,784 Jest (2 todo), 243 integration, build/classic checks, browser smoke 45/45 (Firefox), execution parity 5/5 |

## Left open

- R5c: the settings quality test, settings files (export, import, startup file), then R6–R9 inside the extension.
- The hooks are experimental for one release; `quick_connect` does not use them yet.
