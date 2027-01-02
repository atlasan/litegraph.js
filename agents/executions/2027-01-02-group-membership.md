# Group membership

> **Date** 2027-01-02 · **Kind** execution · **Status** implemented · **Base** `LG/dev_layout_organization` @ `5029efd3` · **Plan** [Layout and organization, A4](../plans/2027-01-01-layout-organization.md#later-cards-and-dependencies)

The [group menu](../../docs/guide.md#layout-and-the-node-palette) previews a change in either direction. A persistent group stores direct IDs by item kind. Each child retains its own mode. Explicit assignments precede spatial overlap, and traversal counts descendants once. On load, the first valid owner wins and missing or cyclic references are discarded. Paste remaps copied items only.

The core resolves the same membership for group actions, position locks and layout validation, even with Layout disabled. Layout supplies the editor controls. Recursive arrangement and automatic restructuring remain separate cards.

## Verification

- [Layout tests](../../test/layout-organization.test.js) exercise overlap, mixed nesting, conversion, transfer, cancellation, undo, redo, locks, save, reload, malformed IDs and paste.
- Chromium exercised the group menu and added an outside node from a mixed selection. The headless CommonJS build saved and reopened a persistent frame.
- In the headless build, 20 rows of 20 nodes alternated between persistent and spatial frames. Moving each persistent frame onto its next spatial neighbor and reloading retained 20 members per frame and 400 unique nodes.
- `bun run check` (or `npm run check`) passed lint, builds, types, 2,675 Jest tests (two todo), 382 integration tests, package and classic checks, 55 Firefox scenarios and five browser/Node parity cases across 163 node types.
