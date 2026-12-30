# Editor feedback: menus, custom outputs, colour picker, link menu and Jump

> **Date** 2026-12-19 · **Kind** execution · **Status** final · **Base** `LG/dev_editor_feedback` @ `82d3eb0e`, merged with `LG/dev` @ `8dec5745` · **Plan** direct feedback (HMD-16 in the [catalog](../ideas/catalog.md))

Direct human feedback of 2026-12-19, with screenshots of the bundled editor. Work ran on `LG/dev_editor_feedback`, cut from `LG/dev` @ `82d3eb0e`, because other sessions were editing the same files in the main checkout at the same time.

## Feedback and what changed

| Feedback | Finding | Change |
|---|---|---|
| The mouse wheel does not move a long Add Node submenu; small monitors need it | Menus were capped at `100vh`, not at the space below their top edge, and the cap ignored `options.scale`. A menu opened low, or a scaled menu, could run past the bottom of the window with nothing to scroll | `ContextMenu` sets `max-height` from its top edge (and divides by the scale). A `wheel` listener scrolls the menu, closes a submenu whose anchor moved, and stops the wheel from reaching the canvas. CSS adds `overscroll-behavior: contain` and a thin scrollbar |
| No colour picker among the base widget nodes | Only `color/palette`; the `color` widget existed but there was no widget node for it | `widget/color`: a colour input, a colour output and `change`; it is the default node for a colour input (`slot_types_default_in.color`) |
| Output widgets and custom outputs should be off by default, or read-only | **Create output**, **Expose as output** and **Add typed widget** on any output were always offered; a widget on a computed output overwrote the computed value in `doUpdateBindedOutputProperties` | Setting `LiteGraph.Node.CustomOutputs` (off), class opt-in `static allowCustomOutputs` (`false` refuses). Disabled entries and the notice name the setting. Only custom outputs (`custom: true`, or property-bound) can have widgets; a widget on a computed output from an older document is display-only (not hit-tested, dimmed, shows `output._data`) and never overwrites the output. The node API is unchanged |
| A custom event output with a widget did not fire on click | `attachSlotWidget` refused event slots, so no widget was created | A custom event output gets a button; `ButtonWidget.onPointer` triggers the output it belongs to. It round-trips through save and load |
| The link menu still has the old entries | A left click on the marker showed the string menu `Add Node / Add Reroute / Delete`, titled by the data's constructor name; a right click on the marker opened the canvas menu | `getLinkMenuOptions`: **Insert node…**, **Add reroute**, **Remove reroutes**, **Go to source · Node.slot**, **Go to target · Node.slot**, **Delete link**, titled `Link · type`. `getLinkCenterOnPos` serves both the left-click gesture and a right click (6 px) |
| Find group or node must cope with hundreds of nodes | Speed was fine (3,200 items: 44 ms to open, ≤ 14 ms per keystroke), but results were in graph order, silently cut at 100, and same-named nodes were indistinguishable | Precomputed lowercase haystacks; ranking: whole title, title start, word start, anywhere; groups, then notes, then nodes within each. Each node shows the group it is in. A line says how many matches are beyond 100; arrow keys skip it. At 1,200 items: open 72 ms, ≤ 31 ms per keystroke |

An unrelated leak was fixed on the way: a group click logged the loop variable `link`, which only existed because of the removed `var link` loop.

## Verification

| Check | Result |
|---|---|
| `npm run check` | lint, 12 builds, types, 1,690 Jest, 224 integration, build and classic checks, browser smoke 44/44, execution parity 5/5 (see below for the one flaky run) |
| New tests | `test/custom-outputs.test.js` (gate, class override, read-only computed-output widget, event button fires before and after reload, Color node); `test/groups-ux.test.js` (Jump ranking and the "more" line, link menu entries on right click, menu fit and wheel) |
| Browser smoke | The link-menu step looks for **Add reroute**; the Details step checks that **Expose as output** is disabled and names the setting, then turns the setting on and exposes the output |
| Browser, `editor_build.html` | At 1024×420 the Add Node category submenu fits under its top edge and the wheel scrolls it. A Const node with a custom `fire` event output wired to Counter `inc`: two clicks on the `fire` button counted 2. A right click on the link marker opened the new link menu |

The first full gate run failed once in `tools/tests/runner.test.mjs` (a runner graph's iteration was still 0) while other sessions were busy on the machine. The file passed three times in a row on its own and in the second full run.

Local CI on the merge with `LG/dev` @ `8dec5745`:

```
Local-CI: pass 1af42aa node22.23.4 jest 1715/1715 int 231/231 browser 44/44 execution parity 5/5 snapshot ok
```

## Left open

- Existing documents that used **Create output** before 2026-12-19 have no `custom` flag: their output widgets are now display-only. Re-create the output, or set `custom: true` on the slot, to make the widget the value again.
