# Basics lifecycle fixes

> **Date** 2026-12-06 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with the preceding node base changes · **Plan** [Shared edits and Basics lifecycle](../plans/2026-12-06-node-base-lifecycle.md)

The five priorities from the [node authoring investigation](../memories/research/2026-12-06-node-authoring-investigation.md) are implemented in the working tree. The [guide](../../docs/guide.md#editing-and-running-basics-nodes) describes the runtime behavior and saved-document defaults.

## Verification

The [regression suite](../../test/basics-lifecycle.test.js) exercises permission changes, bound-widget normalization and veto, reversed File completions and removal, dropped Blob decoding, cyclic Watch values with an accessor, exact Console arguments and pending browser callbacks. The existing hook-order and catalog fixtures cover dialog ordering, migrated Watch nodes, numeric formatting and menu names.

The Console golden snapshots add only the default `include_payload: false`, with identical link values and outputs in both presets. The execution-modes example also relies on Watch refreshing its data input when an optional action socket connects. That connection behavior is covered by the existing example snapshot.

The complete `npm run check` passed on Node 22.23.4. The gate validated all 12 builds, strict declarations, 1,247 Jest tests and 46 snapshots, 185 integrations, the package and classic entries, 34 Firefox smoke scenarios and five browser/Node execution parity cases. `git diff --check` passed.

## Remaining compatibility decisions

Dropped bytes are transient. Older documents use the URL field for filenames and URLs. A persisted distinction needs a migration decision. Scheduler reporting for pending I/O also remains open. Property-event timing, File output retention and Script error-output behavior follow their earlier contracts.
