# Layout and organization

> **Date** 2027-01-02 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `b813b2d0` · **Plan** [Layout and organization](../plans/2027-01-01-layout-organization.md)

The first pass adds [Layout](../../docs/guide.md#layout-and-the-node-palette) as an optional bundled extension. The shared canvas enforces position locks even when Layout is off. The Groups, keyboard and layout lesson exercises selection, alignment and locking.

## Verification

- `bun run check` (or `npm run check`) passed lint, the 20 builds, strict consumers, 146 Jest suites (2,646 passed and two TODO), 356 integration tests, the package and classic script checks. Browser checks ran separately. The five skipped Node-RED cases passed with the installed runtime.
- Firefox exposed a host calling the canvas menu without selection fields and a missing guided lesson entry. Both were corrected. The focused [layout suite](../../test/layout-organization.test.js) passed all 24 cases, including the additional host-context regression. The [pointer suite](../../test/pointer-gestures.test.js) covers fixed nodes as initiators and snap references.
- `bun run check:browser` (or `npm run check:browser`) passed 55/55 in Firefox. `bun run check:execution-parity` (or `npm run check:execution-parity`) passed 5/5 cases across 162 node types.
- In Chromium, dragging a pinned or locked node in a mixed selection and nudging fixed nodes triggered no guide search, drawing, graph change or history. For two disconnected Const → Watch branches, unchecking one suggestion and applying created exactly one frame.
- A layered layout of 22 reversed chains of 16 nodes with six additional pins preserved all 330 links, produced no overlaps and moved zero items on a second pass.

## Later work

Keep persistent membership, recursive layout, restructuring and hierarchy navigation in the [later cards](../plans/2027-01-01-layout-organization.md#later-cards-and-dependencies).
