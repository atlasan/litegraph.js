# Graphics authoring pass

> **Date** 2026-12-07 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Reviewed all ten Graphics nodes and updated [the public guide](../../docs/guide.md#built-in-graphics-nodes). The [audit](../audits/2026-12-07-graphics-authoring.md) records the node-by-node behavior and compatibility boundaries.

## Verification

- Six [focused checks](../../test/graphics-authoring.test.js) exercise media replacement, zero seeking, delayed camera permission, canvas reuse and drawing state, and the saved Image Fade workflow.
- The Graphics, input guard and golden workflow suites passed 182 tests and 26 unchanged snapshots.
- `npm run capture:examples -- --page index.html --only image-fade` opened the 11-node example from the editor picker and ran one graph step in Firefox without execution or page errors.
- `npm run check` passed on Node 22.23.4. It covered all 12 builds, strict declarations, 1,324 Jest tests and 46 snapshots, 185 integrations, package and classic entries, 34 Firefox smoke scenarios and five browser-to-Node parity cases. `git diff --check` passed.
- Camera permission, tracks and video lifecycle were simulated in the focused tests. Physical camera capture and video decoding were outside this verification.
