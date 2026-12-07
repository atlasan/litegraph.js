# HTML authoring pass

> **Date** 2026-12-07 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Reviewed all 12 HTML nodes and updated the [public guide](../../docs/guide.md#built-in-html-nodes). The [audit](../audits/2026-12-07-html-authoring.md) records the node-by-node compatibility boundaries.

## Verification

- The [HTML regressions](../../test/html-lifecycle.test.js) cover stable preview children, JSON data as text, accessor avoidance, independent event listeners and DOM mutation results.
- Compared all 12 registrations with the previous source and verified that authored ports, property defaults, widgets and mode declarations match.
- The HTML, input guard and golden workflow suites passed 193 tests and 26 unchanged snapshots.
- In headless Firefox, reopened the shipped HTML Nodes workflow, checked its saved ports, property values and modes, and ran its create, append, CSS and remove actions against the DOM.
- `npm run check` passed on Node 22.23.4. It covered all 12 builds, strict declarations, 1,353 Jest tests and 46 snapshots, 187 integrations, package and classic entries, 34 Firefox smoke scenarios and five browser-to-Node parity cases. `git diff --check` passed.
