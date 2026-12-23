# Node baseline phase 3: node profiles and host policy

> **Date** 2026-12-23 · **Kind** execution · **Status** implemented · **Base** `LG/dev_node_baseline` @ `f2c90181` · **Plan** [Node baseline and pack authoring](../plans/2026-12-22-node-baseline.md) · **Contract** [Pack registration and host control](../plans/2026-12-22-node-baseline-contracts.md#pack-registration-and-host-control)

A host decides which packs a graph or a canvas uses, which it offers, and which actions are locked. It is off until a host attaches a profile or sets a policy. [Guide](../../docs/guide.md#node-profiles-and-host-policy).

## Changes

- **`src/profiles.js`** (`LiteGraph.profiles`, `NodeProfiles`): `resolveProfile`, `canPerform`, `attach`, `setHostPolicy`, `preview`, `change`, `refresh`, `describe`, `asHost`. Built-in profiles `standard`, `essential`, `all`, `empty`.
- **Manifests:** `tier` on every built-in pack, equal to the inventory (tested), and `requires.packs`.
- **Loading:** a type that is off uses the existing missing-node placeholder, so its values and links survive a save. `getMissingNodes()` and the diagnostics say why.
- **Enforcement** sits in the graph and node methods (`add`, `remove`, `clear`, `clone`, `connect`, disconnects, reroutes, `setProperty`, `changeMode`, `exposeSlotValue`, `transact`, history, validated loading, execution). Menus, search, palette, quick keys, wire suggestions, paste, drop and link drags also hide or refuse early.
- **Example editor:** `?profile=<id>` attaches a profile. Save, Download and Demos ask the policy.

## Decisions taken here

- **Flavours stay.** A flavour is the user's page-wide preference for what is offered. A profile is per graph or canvas and can switch types off. Both apply. `LiteGraph.Packs.Tunings` also works on a profile, except for locked packs.
- **`edit: false` means read-only** and covers create, delete, clone, connect, expose, paste, drop and templates.
- **A live change reloads the document** when nodes are affected. This uses the undo path, so unsaved runtime values are lost, history is kept, and a running graph stays stopped.
- **`configure()` and `serialize()` stay open.** They are the host's calls; `import` guards validated loading. `export` and `template` have no library entry point to guard, so hosts ask `canPerform` in their own buttons.

## Findings

- A document could set graph runtime fields through `configure`: `_configuring`, `_subgraph_node`, `status` and others were copied from the file. With a policy active these could have lifted a lock. They are now skipped (`LGraph.HOST_RUNTIME_FIELDS`).
- Node context menus change nodes directly, also on a `read_only` canvas. That is unchanged for `read_only`; under `edit: false` the menu does not open.

## Verification

| Check | Result |
|---|---|
| Lint, build, strict type consumers, package check, classic script | pass |
| Jest | 2,031 passed, 2 todo; `test/node-profiles.test.js` adds 34 |
| node:test integration | 262 passed, none failed |
| Firefox smoke | 47 of 47, with a new scenario: Essential editor, inactive node kept and restored, read-only canvas |
| Execution parity | 5 of 5 |
| Cost on 1,000 executing nodes | a step and a load with a policy active are within the run-to-run spread of the inactive case |

The first integration run failed two runner tests on their time limits while other work loaded the machine; the runner file then passed three times alone, and the full stage was repeated for the result above. One earlier smoke run failed an unrelated step on icon requests aborted by a page reload, and did not repeat.

Not covered:

- No clean-clone `ci:local` run; it is required before a merge into `LG/dev`.
- The stages ran separately, not as one `check` command.
- The example editor still starts with every pack offered. The plan's Standard default for it is an open choice.
