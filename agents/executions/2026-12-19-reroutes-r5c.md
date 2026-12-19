# Reroutes R5c: complete settings and settings files

> **Date** 2026-12-19 · **Kind** execution · **Status** final · **Base** `LG/dev_reroutes` @ `48442dce` (LG/dev with the groups commit and R5b, fast-forwarded) · **Plan** [Reroute editing extension and settings files](../plans/2026-12-19-reroutes-extension-and-settings-files.md), steps 7–8

The user asked that extension settings be "structured and complete and tooltip-usage filled and usable nicely in editor settings and by config files". R5c does that for every setting, not only the reroute ones.

## Changes

- **Every setting is complete.** With the core initialized and every bundled extension active:
  - **Before:** 87 of 135 settings had a gap: a missing tooltip, combo options without display text, or a number without a range.
  - **After:** none. The groups commit adds settings, for 144 in all.
  - **Where:**
    - `src/litegraph.js` (71 settings);
    - `src/graphloader.js` (loader limits: tooltip and range; `OnOpen` option texts);
    - `src/extensions/quick_connect.js` (option texts and tooltips);
    - `node_packs.js` and `graph_status.js` (tooltips);
    - `src/litegraph-editor.js` (`Canvas.GraphStatus`).
  - `LiteGraph.Palette.Favorites` and `Recent` are stored state: now `hidden`, like `Search.Usage`.
  - `Execution.MaxEventDepth` and `MaxEventPasses` are declared `number`, with a range.
- **Extension descriptions:** Auto Connect, Graph Status, Node Packs, Quick Connect and View Tools now have a `description`. Their enable switch shows it as its tooltip, as R5b did for Reroute editing.
- **`test/settings-quality.test.js`:** loads the core and every bundled extension, then checks:
  - each setting's id, name, type (`boolean`, `number`, `text`, `combo`, `json`, `color`), tooltip (12 characters or more) and default (`settings.check`);
  - combo options are `{text, value}`;
  - visible numbers have `min` and `max`;
  - toggleable extensions have a description shown on their switch;
  - the allowlist is empty, and checked;
  - a file of all the settings round trips;
  - the example settings files load in strict mode;
  - the panel helpers work.
- **`src/settings.js`:**
  - `check(id, value)` gives the reason a value is wrong, naming what is allowed.
  - `toJSON({prefix, changed, includeHidden, about})` writes `{litegraph_settings: 1, about?, values}`.
  - `load(file, {strict, prefix, pending, asDefaults})` applies a file:
    - it returns `{applied, unchanged, pending, refused}`;
    - JSON values are compared by content;
    - a value for a setting not defined yet is checked when it is defined;
    - `fromFile: false` and bindings to `allow_scripts` are refused.
  - `asDefaults` replaces the defaults (`_setDefault`); a value the user stored still wins, and nothing is stored.
  - `resetAll(prefix)`.
- **`src/panels.js`:**
  - **Export settings…** (changed only / all), **Import settings…** (a file picker, then a summary notice with the refusal reasons) and **Reset settings…** (keeps hidden state) in the Settings tab;
  - `PanelBuilder.exportSettings`, `importSettings`, `resetSettings`.
- **`apps/editor/js/code.js`:** `?settings=<url>` (same origin) or `?settings` (for `settings.json`) loads a host file as defaults after the editor starts, with a notice.
- **Example:** `apps/editor/settings/classic-reroute-gestures.lgsettings.json`.
- **Declarations** (`litegraph.d.cts`):
  - `SettingsFile`, `SettingsLoadResult`;
  - the new `SettingsRegistry` methods;
  - the `SettingDefinition` fields (`hidden`, `fromFile`, `min`, `max`, `step`, `unit`, `description`, `examples`);
  - the `PanelBuilder` helpers.
- **Tests:** `test/settings-files.test.js`, 8 cases:
  - toJSON with changed, all, hidden and prefix;
  - a round trip through JSON text;
  - refusals and their reasons;
  - strict mode;
  - values for settings defined later;
  - bad files and a prefix;
  - storage and `resetAll`;
  - startup defaults.
- **Docs:**
  - the guide (Settings tab, settings files, writing settings);
  - `CHANGES.md`;
  - the codebase map;
  - roadmap and plan history;
  - catalog (X-12 partly done);
  - executions and plans index.

## Decisions

- **Complete everything instead of an allowlist.** The plan allowed a shrinking allowlist for older settings. Filling all of them was the user's request; the allowlist starts and stays empty.
- **A startup file gives defaults** (`asDefaults`). Loading it like an import would store its values and override the user's later choices on every reload.
- **`settings.json` only with `?settings`.** Fetching it on every page load would log a 404 wherever no file is served.
- **The generated settings table** (`tools/docs-settings.mjs`) moves to R9, with the reroute docs.

## Verification

| Check | Result |
|---|---|
| `test/settings-quality.test.js`, `test/settings-files.test.js` | 6 and 8 pass |
| `npm run check:types` (after `npm run build`), `npm run lint` | pass; 0 errors |
| Browser: `editor_build.html?settings=settings/classic-reroute-gestures.lgsettings.json` on the worktree | Notice "Settings file classic-reroute-gestures.lgsettings.json: 4 applied". `DoubleClick` is `remove` as the default and nothing is stored (`toJSON()` empty). The Settings footer shows Export, Import and Reset; Export offers *Changed settings only* / *All settings*. No console errors |
| `npm run check`, first run | fail: `tools/tests/examples.test.mjs` refused the example settings file under `apps/editor/examples/` (every file there must be a listed workflow); it moved to `apps/editor/settings/` and the browser check above was rerun at the new path |
| `npm run check` (worktree, `48442dce` + R5c) | pass: lint, 12 builds, types, 1,815 Jest (2 todo), 243 integration, build/classic checks, browser smoke 45/45 (Firefox), execution parity 5/5 |

## Left open

- Named profiles (X-12) and the generated settings table (R9).
- R6–R9 inside the extension.
