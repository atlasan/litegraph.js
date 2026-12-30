# X-22: Canvas interaction hooks for extensions

| Field | Value |
|---|---|
| Purpose | P10 (see [purposes](../purposes.md)) |
| Kind | core hook |
| Area | [remaining platform gaps](../landscape/remaining-platform-gaps.md) |
| Inspiration | Direct human feedback, 2026-12-19 (reroute editing as an extension); Unreal Engine editor modes and Blender's operator/keymap model (design reference only) |
| License of the inspiration | — (own concept); the inspirations are design references only |
| Effort | M |
| Maturity | investigated (planned as step R5b.1 of [the reroute extension plan](../../plans/2026-12-19-reroutes-extension-and-settings-files.md)) |
| Depends on | `ExtensionRegistry` scopes, `CanvasPointer` gestures, `LGraphCanvas.hitTest` |
| Last reviewed | 2026-12-19 |

## Why

Extensions can listen to canvas events, but they can't take part in an interaction:
- claim a press on a wire;
- add a key while a link is dragged;
- offer a menu entry;
- be a drop target;
- draw an overlay.

So every editing feature ends up inside `LGraphCanvas`, where it can't be switched off as a whole or replaced by a host. The reroute plan's decision R-F needs these hooks first. Other features would use them too, such as autoconnect, quick connect, and a host's own wire UI.

## What it would look like here

There are seven small registrations on `LGraphCanvas`, each returning a disposer that an `ExtensionScope` tracks:
1. a press handler per hit kind (`reroute`, `wire`, `marker`, later `node`, `group`);
2. a key handler during a link drag;
3. a click-to-connect click handler;
4. a link drop target (hover, drop, draw);
5. menu entry providers (`link`, `link-release`, `connection`, later `canvas`, `node`);
6. an overlay draw hook;
7. a release settler for held link drops.

Handlers run in order, are isolated from errors, and are marked `@experimental` for one release. The design is in the plan's "Canvas interaction hooks".

## Prior art

- Unreal Engine's graph editor routes input through "graph actions" and schema hooks per pin and wire type [design reference].
- Blender separates operators from keymaps, so any add-on can bind a key in a given context [design reference].
- Rete.js plugins hook the area's pointer pipeline [design reference; check the license before reusing code].

## Open questions

- How should the hooks relate to the `processCallbackHandlers` callback system? They could become one more callback kind, or stay a separate, typed registration (as planned).
- Should hook handlers also receive touch and pen events, to fit X-09's touch gestures?
- Should a host be able to list and reorder the handlers from other extensions in a debug panel?

## Smallest experiment

Move only the R4 wire double click into a throwaway extension through a `wire` press handler. Check that switching the extension off gives the canvas double click back, and that the existing R4 test passes when the extension is on.

## History

- 2026-12-19: created with the reroute extension plan.
