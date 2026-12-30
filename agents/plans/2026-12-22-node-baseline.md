# Node baseline and pack authoring

> **Date** 2026-12-22 · **Kind** plan · **Status** accepted · **Base** `LG/dev` @ `6453dd20`

Make every LiteGraph node a clear example of how to build a pack. Graph authors should be able to find a node, understand its inputs and get a useful result with the defaults.

## Context

The [codebase map](../memories/codebase/README.md), [practical authoring proposal](2026-12-06-node-authoring.md) and [node-base closure review](../audits/2026-12-11-node-base-closure.md) describe the starting point. Extend those contracts and their regression fixtures. This track covers Q4 and Q8 from [merged priorities](2026-12-22-merged-priorities.md) and uses the [host runtime contract](2026-12-07-host-runtime-contract.md).

**Decision on variants.** This plan updates the recommendation in [Node families and class hierarchy](2026-12-18-node-class-hierarchy.md). Register common operations as dedicated types, backed by shared operator definitions and behavior. Preserve configurable nodes and their saved operators. Use presets for uncommon combinations. The extra IDs require a compatibility test for each family.

The scope and eight phases are accepted for planning. Candidate IDs, helper signatures, family assignments and example defaults are design proposals to validate in the pilot. This record makes no runtime or package changes.

## In scope

- Review all first-party nodes. Fill gaps in common low-level operations and fix poor defaults or missing properties.
- **Essential packs.** Support complete general-purpose visual programming. Authors should be able to build logic, process data and automate tasks with Essential packs alone, without scripts or specialist packs.
- Show pack authors how to write readable code, reuse behavior through inheritance where useful, and handle methods, events and state.
- **Node controls.** Show common parameters as editable inputs on the node. Keep advanced properties in Details and let users expose them individually. Size nodes for their slots, labels and widgets. Explain each slot’s type and purpose, how to use the node and how to implement it.
- Use consistent names, groups, paths, tags, tooltips and descriptions across search and pack metadata.
- Organize temporary, test, demo and specialist nodes into suitable packs. Show their intended use and compatibility requirements. The standard profile shows Essential and Extended packs, with specialist packs optional. Hosts can choose which packs are enabled and which are visible by default, including any subset, all packs or none.
- **Host control.** The embedding application has final authority over all user actions. Hosts can lock individual packs or the full profile. Users may change only what the host allows. Apply those rules to menus, keyboard shortcuts, paste, graph import and execution.
- **Dedicated nodes and configurable parents.** Give common operations such as Multiply a registered type, focused slots, useful defaults, widgets and search metadata. Share the behavior with a configurable parent such as Operation. Offer less common combinations as presets.

See the [node inventory and proposed pack coverage](2026-12-22-node-baseline-inventory.md) for the full ID list, proposed additions, ownership and family checks.

## Proposed coverage checks

Use an Essential-only profile for these examples. Each should work after saving and reopening the graph.

- **Data processing.** Read a list of objects, select matching items, trim names, join them and inspect the result. This checks collections, text, comparisons and data conversion.
- **Automation.** Count incoming events, branch at a threshold, emit a result once and reset. This checks state, timing and flow control.
- **Reusable logic.** Put a calculation in a subgraph. Multiply an input by an editable factor, clamp the result and expose the output. Test the same calculation with a wired factor.

## Input behavior

**Example.** A Clamp node could show Value, Minimum and Maximum inline, with precision in Details. The current Clamp in [`src/nodes/math.js`](../../src/nodes/math.js) exposes only one input. Its limits are properties. Verify that exposing a limit reuses the same property and that an incoming wire leaves the local setting intact.

For bound inputs, LiteGraph uses the saved local value until a wire connects. A connected wire takes precedence even for `0`, `false`, empty text, `null` or `undefined`. Disconnecting restores the local value. See [`docs/guide.md`](../../docs/guide.md) and [`test/math-widget-bindings.test.js`](../../test/math-widget-bindings.test.js).

## Invalid data

**Configurable policies.** Hosts, graphs and individual nodes can set a policy for invalid data. The host can enforce restrictions. Where the host permits changes, a node can override the graph default.

- **Recover explicitly (default).** Clear the invalid result, report the issue and continue execution. Offer optional error or validity outputs so a graph can handle the failure.
- **Use a fallback.** Substitute a documented value where possible and issue a warning.
- **Stop on error.** Halt graph execution when a node receives invalid data.

**Proposed test.** Parse valid JSON, then malformed JSON. Under explicit recovery, clear the old output, report the error and skip the success event. Confirm the next valid input succeeds. Test the same sequence with a configured fallback and with strict execution. Keep unexpected code exceptions under the existing execution rules in [`src/lgraph.js`](../../src/lgraph.js) and [`src/lgraphnode.js`](../../src/lgraphnode.js).

## Saved graphs

**Modernize in place.** Keep existing type identifiers working as names and menu paths improve. Use version markers and migrations on load to preserve saved values, connections and behavior. Offer an explicit upgrade when adopting the new behavior would change results. Follow [`docs/compatibility.md`](../../docs/compatibility.md) for older documents and hosts.

**Example.** An older graph using `basic/jsonparse` keeps the last successful result after malformed input. With the new recovery default, the node clears that result. Test an old graph before and after saving, then verify the changed result only after an explicit upgrade.

## Pack authoring

LiteGraph already reads a class’s `static def` through `getNodeDefinition` without creating a node. It also accepts classic classes. [Decision 0006](../memories/decisions/0006-node-metadata.md) makes this the common metadata format.

**Support both styles equally.** Document and validate both approaches with working examples. Pack authors can choose how to build a node while exposing the same information to search, tooltips, hosts and the node reference.

- **Declarative.** Describe standard slots, properties, defaults and widgets once. LiteGraph builds them from the definition. Class methods handle execution, events and custom behavior.
- **Manual.** Create slots, properties and widgets explicitly in the constructor. Publish matching metadata and explain how optional or dynamic slots change.

**Proposed teaching example.** Show Multiply both ways in the author guide. Register one production type. Both examples should expose two numeric inputs, a numeric result and the same search terms. Reuse the arithmetic from Operation without inheriting its operator selector or collection inputs.

**Proposed checks.** Compare both examples in isolation. Inspect their definitions before construction, then check actual slots, defaults, widget bindings, results and save/load behavior. Extend [`test/node-definitions.test.js`](../../test/node-definitions.test.js) and [`tools/tests/node-catalog.test.mjs`](../../tools/tests/node-catalog.test.mjs) to catch differences.

**Catalog coverage.** Include built-in browser and Node.js families, editor demos, debug-only registrations and test fixtures in the inventory. Record each type’s pack, purpose, supported hosts and visibility. Keep test fixtures out of user catalogs.

See the [authoring, host control and migration contracts](2026-12-22-node-baseline-contracts.md) for API proposals, the Multiply example and the checklist for pack authors.

## Implementation sequence

**1. Establish the inventory and preserve current behavior.** Compare fresh bundle registrations, sources, demos, fixtures and optional hosts. Record a disposition for every type and ownership for support packs. Capture older graphs, type IDs, slot order, defaults and results before editing behavior. Reconcile all differences from the measured inventory.

**2. Define both authoring paths.** Extend the common definition and validation rules before converting families. Build the declarative initializer and keep manual registration and classic statics. Check metadata before construction, then compare actual slots, defaults, binding and execution. Keep old third-party classes working.

**3. Apply profiles and host policy.** Separate discovery, registration and execution. Check standard, empty, custom and all-pack profiles, locked actions, two independent editors and unavailable dependencies. Save and reopen a graph with a disabled pack, then restore it with its values and connections intact.

**4. Prove the design on a small set.** Use Multiply and Operation to test both authoring styles, Clamp and Number for controls, Sequence for dynamic ports and JSON Parse for policies and migration. Exercise search → create → wire → edit → save → reopen → disconnect. Resolve discrepancies here before mass conversion.

**5. Complete Essential families.** Start with values, conversion and arithmetic. Add logic, text, collections and objects, then events, state, inspection and graph composition. For each family, apply the checklist below and run the relevant examples. Finish with all three Essential-only workflows.

**6. Review every remaining registration.** Apply the same checks to Extended, specialist, demo, development and legacy packs. Split mixed-purpose registrations without changing saved IDs. Verify late dependencies, unavailable capabilities, cleanup and old editor examples. Distinguish verified runtime support from source-only or untested integrations.

**7. Validate discovery and teaching materials.** Ship the two authoring tutorials, pack manifests, reusable examples, per-node usage and generated reference. Check Add Node, palette, search, wire suggestions, tooltips and Details against the same effective catalog. Find Multiply by name, product and `*`, then verify the same node is created.

**8. Verify compatibility and release readiness.** Run migrations twice, round-trip old and new fixtures, test rejected profile changes and compare supported browser and Node.js results. Update the guide, compatibility notes, changelog, roadmap and codebase map as each change lands. Publish an exception list with evidence for any unverified capability.

## Acceptance checklist

- **Every type is accounted for.** Reconcile each registration with its source, pack, lifecycle, platforms and compatibility path. No unexplained gaps, duplicate owners or test-only nodes in normal discovery.
- **Each production node teaches its use.** Require a meaningful description, usage, example, stable identity, category, relevant tags and aliases, capability and execution declarations, and typed slot descriptions or documented dynamic rules. Check defaults, inline editors, layout and behavior against the published definition.
- **Behavior survives editing.** Cover disconnected and wired inputs, false-like values, invalid data, recovery, each error policy, optional slots, undo, clone, paste, save and reload. Test lifecycle cleanup and state isolation where applicable. Verify host restrictions across all entry points.
- **Hosts are verified.** Compare source and bundled editors, classic, core, Node.js and supported specialist environments. Use `apps/editor/editor_build.html` for the integrated editor. Record which browser, device and library checks actually ran. A skipped check is not evidence of support.
- **Run the repository checks.** Use Node 22, `bun install --frozen-lockfile --ignore-scripts` (or `npm ci --ignore-scripts`) and `LG_BROWSER_SMOKE=require bun run check` (or `LG_BROWSER_SMOKE=require npm run check`). Confirm Firefox scenarios and execution parity ran. Run `bun run docs:nodes` (or `npm run docs:nodes`) after the build and inspect the generated catalog. Leave tracked bundles unchanged until an agreed milestone. Follow the repository’s clean-clone gate before any integration merge.

## Risks and limits

- Keep the [compatibility contract](../../docs/compatibility.md) when changing existing result retention, defaults or slot layouts. Validate old and upgraded fixtures separately. A profile must never grant a permission the host denied.
- The inventory is a measured starting point. Conditional integrations, generated nodes, fixtures and unavailable hardware need separate evidence. Report unverified coverage explicitly.

## History

- 2026-12-22 — Recorded the plan and its two supporting specifications. Implementation is pending.
