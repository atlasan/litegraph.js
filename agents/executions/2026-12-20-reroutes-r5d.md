# Reroutes R5d: fewer reroutes, reroute menu, safe Auto-connect

> **Date** 2026-12-20 · **Kind** execution · **Status** final · **Base** `LG/dev_reroutes` @ `48442dce` (with R5c, uncommitted at the time) · **Plan** [Reroute editing extension and settings files](../plans/2026-12-19-reroutes-extension-and-settings-files.md) (history entry; not a planned step)

User feedback after R5c: too many reroutes were created, a rerouted wire had extra circles that were not reroutes, a floating reroute should start a connection when dragged, a reroute's right click and hover should match a link's centre marker, Auto-connect should never replace links, and the zoomed-out group titles should also show at full zoom out. Each behaviour is a setting.

## Changes

- **Reroutes are added on purpose** (`src/extensions/reroutes.js`):
  - `LiteGraph.Canvas.Reroute.WireDrag` default `reroute` → `off`: a drag on a wire body pans and selects like empty canvas. `reroute` and `move-input` stay available.
  - New `MarkerDrag` (`reroute` default, `move-input`): a drag on a link's centre marker adds a reroute, the only drag that does.
  - A double click on a wire still adds a reroute (`WireDoubleClick`).
- **No extra circles** (`src/lgraphcanvas.js`): new core setting `LiteGraph.Canvas.Reroute.LinkMarkers`:
  - `reroutes` (default): a link with reroutes draws no centre marker;
  - `last`: one marker on the last segment;
  - `all`: one on every segment (the legacy drawing).
  - A hidden marker is skipped by `hitTest`, `getLinkCenterOnPos` and the hover loop (`link._markerHidden`).
- **Floating reroutes start a connection:**
  - New extension setting `FloatingDrag`:
    - `connect` (default): a drag on a reroute connected on one side starts a link through its whole chain;
    - `connect-here`: up to the dragged reroute only;
    - `move`.
  - Shift-drag still moves it.
  - `LinkConnector.startFromReroute(reroute, graph, {wholeChain})` and `rerouteEnd(…, {wholeChain})`:
    - start from the chain's free end;
    - from an output, the new link takes the chain;
    - from an input, the input is fed through the chain.
- **Reroute menu and hover card** (core):
  - **Menu.** A right click on a reroute opens the link menu for the link through it (`canvas.showRerouteMenu`, `getRerouteMenuOptions`).
    - The menu adds **Select chain** and **Remove reroute**.
    - A shared reroute gets one submenu per link.
  - **Hover card.** Hovering a reroute shows the link card at the reroute (`over_link_reroute`). The card ends when the pointer reaches a node or a link drag starts.
  - **Settings:** `LiteGraph.Canvas.Reroute.Menu` and `HoverCard`, both on.
  - The extension's `link` menu provider skips reroute menus, so **Add reroute here** is not offered on a reroute.
- **Auto-connect keeps links:**
  - `graph.autoConnectNodes(from, to, {keep_alredy_connected, replace, freeOutputsFirst})`:
    - orders free outputs first;
    - uses free inputs only unless `replace`;
    - returns the links made.
  - `node.connectByType(…, {doNotUseOccupied})`.
  - Extension settings `LiteGraph.AutoConnect.ReplaceLinks` (off), `FreeOutputsFirst` (on), `ConnectedOutputs` (on).
- **Group title overlay at every zoom out:** `LiteGraph.Group.TitleOverlayMinZoom` default 0.2 → 0.
- **Example settings file:** `apps/editor/settings/classic-reroute-gestures.lgsettings.json` also restores `MarkerDrag` `move-input`, `LinkMarkers` `all` and `FloatingDrag` `move`.
- **Declarations:** the `startFromReroute` and `rerouteEnd` options, `floating` in the `rerouteEnd` result, `showLinkMenu`'s `at.reroute`, `getRerouteMenuOptions`, `showRerouteMenu`, `over_link_reroute`.
- **Tests:**
  - `test/reroute-editing.test.js`:
    - new describes "R5d fewer reroutes…" (8 cases) and "autoconnect uses free inputs…";
    - the hover card is cleared by a link drag;
    - existing cases moved to the new defaults or set the old ones explicitly;
    - `afterEach` resets `LiteGraph.Canvas.Reroute.*`.
  - `test/groups-ux.test.js`: titles at zoom 0.1, and none with `TitleOverlayMinZoom` 0.2.
- **Docs:** guide (reroutes, adding reroutes, settings rows, Auto-connect), `CHANGES.md`, roadmap, plan history.

## Decisions

- **Wire-body drag off by default.** Grabbing a wire to pan or select was creating reroutes by accident. The marker drag is kept as the one deliberate drag, as the user asked.
- **Hidden markers on rerouted links.** The reroutes already are the link's handles. `last` and `all` remain for hosts that want them.
- **Whole chain by default for floating drags.** The user asked for "whole reroutes if not connected both sides"; `connect-here` covers a partial route.
- **Menu and hover card in the core.** They are basic, read-only conveniences, safe with the extension off, and each has a setting.

## Verification

| Check | Result |
|---|---|
| `test/reroute-editing.test.js`, `test/groups-ux.test.js` | 73 pass (2 todo), 44 pass |
| Full Jest | 105 suites, 1,824 pass (2 todo), before the hover-card fix; the gate reruns it |
| `npm run build`, `npm run check:types`, lint | pass, 0 errors |
| Browser, `editor_build.html` on the worktree | see below; no console errors |
| `npm run check` (after the hover-card fix) | pass: lint, 12 builds, types, Jest 1,824 (2 todo), 243 integration, browser smoke 45/45, execution parity 5/5 |

Browser checks:

- A drag on a rerouted wire body panned (offset 0 → 60) and added no reroute.
- A double click on the wire added a reroute in the right segment and selected it.
- A drag on the plain link's centre marker added a reroute.
- No centre circle was drawn on the rerouted links.
- A right click on a reroute opened "Reroute · link" with the link entries, **Select chain** and **Remove reroute**.
- Hovering a reroute showed the link card.
- After the top link was deleted, dragging its floating reroute to a Watch input made a link from the Const Number through that reroute. The reroute stayed in place.
- `autoConnectNodes` kept input A's existing link and used the free input B.
- The group title overlay showed at zoom 0.1.

**Found in the browser and fixed:** after a floating drag, the hover card stayed up until the next pointer move, because the hover loop is skipped while connecting. `_startLinkDrag` now clears it, and so does entering a node; a test covers the link drag.
