# Color authoring pass

> **Date** 2026-12-07 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Reviewed and updated Palette, the only Color node. The [audit](../audits/2026-12-07-color-authoring.md) records the saved schema and execution behavior. The [public guide](../../docs/guide.md#built-in-color-nodes) explains accepted stops and both outputs.

## Verification

- The [Color regressions](../../test/color-authoring.test.js) load the saved Palette from the repository's all-nodes workflow and cover factor defaults, clamping, output ownership, single and malformed stops, and output clearing.
- The Color, input guard and golden workflow suites passed 179 tests and 26 unchanged snapshots.
- 3,036 samples across two-, three- and four-stop palettes matched the prior implementation's RGB arrays, CSS text and preview tint. The comparison covered the full factor range and existing fallback and clamping cases.
- `npm run check` passed on Node 22.23.4. It covered all 12 builds, strict declarations, 1,327 Jest tests and 46 snapshots, 185 integrations, package and classic entries, 34 Firefox smoke scenarios and five browser-to-Node parity cases. `git diff --check` passed.
