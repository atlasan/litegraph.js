# X-12: Settings files and profiles

| Field | Value |
|---|---|
| Purpose | P10 (see [purposes](../purposes.md)) |
| Kind | extension / core hook |
| Area | [remaining platform gaps](../landscape/remaining-platform-gaps.md) |
| Inspiration | Direct human feedback, 2026-12-19 ("usable nicely in editor settings and by config files"); VS Code settings files (design reference only) |
| License of the inspiration | — (own concept); VS Code is a design reference only |
| Effort | S (files) / M (profiles) |
| Maturity | done (files in R5c, profiles on 2026-12-30; see History) |
| Depends on | `SettingsRegistry` ([`src/settings.js`](../../../src/settings.js)), the editor Settings tab ([`src/panels.js`](../../../src/panels.js)) |
| Last reviewed | 2026-12-19 |

## Why

Settings live only in the browser's `localStorage` today:
- you can't move them to another machine or browser;
- you can't keep them in a project;
- you can't hand a team a reviewed set, or start a host with a known configuration.

Every new behaviour now comes with a setting, and the reroute work alone adds 17, so this gap grows with each feature.

## What it would look like here

**Files (planned, R5c):**
- `settings.toJSON({prefix, changed})` and `settings.load(file, {strict})`, validated, with refusals that name the setting and its allowed values;
- Export / Import / Reset all in the Settings tab;
- `?settings=<url>` or `settings.json` for `apps/editor`.

**Profiles (this idea, later):**
- **Named sets you switch between:** "Unreal-like wires", "ComfyUI defaults", "Minimal / safe", "Teaching". Each is a settings file plus a name and a description.
- **Stacking:** built-in defaults, then a project profile, then user overrides. The Settings tab shows which layer a value comes from.
- **A host default:** a host can ship profiles and pick its default, for example a ComfyUI-compatible profile with `ClickToConnectClick` set to `end`.
- **Overlap with FLW-08:** graph profiles can reference a settings profile.

## Prior art

- VS Code layers default, user, workspace and folder settings in JSON, with a schema for validation and a UI that shows modified values [design reference].
- The ComfyUI frontend has a settings dialog backed by a server-side user settings file. It is GPL-3.0, so design reference only.

## Open questions

- Should a profile be allowed to switch extensions on and off (`LiteGraph.Extensions.*.Enabled`)? Likely yes, shown in the import summary.
- Where should a project's profile live: next to the workflow, or inside it (`extra.settings`)? Inside a workflow it would travel with ComfyUI documents, which could surprise people, so keep it opt-in.
- Should settings that only affect one machine (hit radii for a touch screen) be marked so profiles skip them?

## Smallest experiment

Export the 17 `LiteGraph.Canvas.Reroute.*` settings changed for an "Unreal-like" setup, import them in a fresh browser profile, and check that the Settings tab shows them modified and the gestures follow.

## History

- 2026-12-19: created from the catalog row; the files part is planned as step R5c.
- 2026-12-30: profiles built as the extension `litegraph.settings_profiles` ([record](../../executions/2026-12-30-tool-panels-and-trace.md)). A profile may switch other extensions, not its own. Not built: layers with a "which layer does this value come from" view, profiles inside documents, and marking settings that belong to one machine.
