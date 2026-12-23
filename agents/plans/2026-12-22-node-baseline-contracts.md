# Node baseline authoring, host controls and migration contracts

> **Date** 2026-12-22 · **Kind** plan · **Status** accepted · **Base** `LG/dev` @ `6453dd20`

Part of the [node baseline and pack authoring plan](2026-12-22-node-baseline.md). These are proposed contracts for the implementation review. Names marked proposed are design sketches. The current API is described in [`docs/guide.md`](../../docs/guide.md). Keep the dependency-free core and existing registration paths usable.

## One definition, two authoring styles

**Existing entry points.** Keep `LiteGraph.registerNodeType(type, Class)`, `wrapFunctionAsNode`, `getNodeDefinition(type)`, `listNodeDefinitions()` and `LiteGraph.packs.register(manifest, setup)`. Extend `static def` and `describeNodeType` in [`src/litegraph.js`](../../src/litegraph.js) as required by decision 0006. Avoid a parallel schema for the catalog.

**Declarative path, proposed.** `LiteGraph.defineNodeType(type, def, methods)` produces and registers a class whose `static def` is the definition. It builds declared slots, properties and bound controls exactly once before custom initialization. Normalize through the same registration code. Validate required names, duplicate keys and unsupported editor types at registration.

**Manual path.** A class declares metadata and calls `addInput`, `addOutput`, `addProperty` and `addWidget` explicitly. Allow custom construction, drawing and lifecycle code. A classic class with no definition must still work. Do not have the declarative initializer run again on a manual class.

**Shared implementation.** Prefer a small shared operation or base class when the behavior is genuinely shared. Use inheritance for a stable common lifecycle. Compose helpers for parsing, validation, math or rendering. Each registered derivative owns its identity, default settings and documentation. Copy mutable defaults per instance. Prevent accidental inheritance of an unrelated title, controls or slots.

**How to teach it.** Walk through the same Multiply node both ways, then show a configurable Operation and an event-driven node with a dynamic port. Include the manifest, registration, example graph, result, failure case, disposal and a test. Keep the two teaching implementations in isolated examples so discovery shows one Multiply.

### Proposed Multiply contract

| Surface | Expected behavior |
| --- | --- |
| Identity | Proposed `math/multiply`, displayed as Multiply under Math → Arithmetic. Parent family `math/operation`. |
| Description | Multiply two numbers. Use a constant factor or wire both inputs. |
| Search | Multiply, product, times, `*` and `×`. Show one primary result for this type. |
| Inputs | A and B are numbers. Each has a local value of 1, an inline number control and an optional wire. |
| Output | Product is a number. The fixed operation has no operator selector. |
| Example | A = 6 and B = 7 produce 42. Wire B to zero and expect 0. Disconnect it after saving and reopening and expect 42. |
| Failure | A wire with no value clears the result while waiting. A nonnumeric operand follows the effective invalid-data policy. |
| Execution | Pure data calculation with no clock, device or DOM dependency. Verify all declared execution models. |

Try each implementation in isolation. Compare definitions, slots, aliases, category, properties, widgets, typing, values and serialization. Assert the fixed node and Operation agree on numeric multiplication. Keep Operation’s array and object tests separate.

## Authoring checklist for every family

### Identity and discovery

- **Stable identifiers.** Preserve existing case-sensitive IDs, property keys and slot mappings. For new types use lowercase paths and `snake_case` leaves consistent within the family. Use short human-readable titles. Keep the ID, menu category, capability and owning pack independent.
- **Metadata.** Publish `display_name`, `description`, `usage`, `category`, `search_aliases`, `capabilities`, `execution`, `inputs` and `outputs`. Reuse the existing tags, keywords, pack visibility and namespaced `meta` fields. Extend the definition with family, optional and dynamic slot rules, property descriptions, widget bindings, examples and lifecycle information where missing. Preserve existing status flags.
- **Vocabulary.** Use a controlled list of task tags and common synonyms. Keep a single primary category per type. Use tags for secondary topics and aliases for old names, symbols, common verbs and alternate spellings. Explain units, bounds, defaults and state in tooltips. Give each description a verb and a result. Show one usage example with concrete values.
- **Search order.** Filter disallowed or unsupported choices first. Prefer exact names and IDs, then aliases, tokens, tags and description matches. Deduplicate presets that create the same fixed operation. Check normalized case and spaces, operator symbols, renamed paths, favorites, recent items, empty categories and keyboard navigation. Keep legacy search terms usable.

### Slots, controls and sizing

- Name every meaningful socket. Use registered data types and explicit action and event constants. Reserve wildcard and union types for genuine polymorphism. Describe nullability, units, direction, required status, optional ports and collection mutation. Use distinct labels for actions and data.
- Associate an existing property and input with `inputProperties` or the supported binding API. Read effective values through `getInputOrProperty` or `getWidgetValue`. Wire presence takes priority over truthiness. Editing Details must update the bound control. Do not overwrite the disconnected value with incoming data.
- Keep editable local values, property defaults, constraints, step, precision, enum choices and widget options consistent. Expose eligible advanced properties individually. No duplicate slots on re-exposure, paste, undo or reload. Register custom editors through the widget and value type registries.
- Derive initial and minimum size from title, labels, exposed rows and control widths. Respect explicit user sizing and host constraints. Check compact, expanded and collapsed modes, zoom, long text, keyboard editing, hit areas and optional rows. Prevent live data from repeatedly resizing the node.
- Dynamic nodes declare a fixed base and a repeatable port pattern. Preserve port identity and links when adding, deleting, renaming or reordering. Put structural edits in `graph.transact` with a clear label. Test undo, redo, clone, paste and nested graph reload.

### Code and lifecycle

- Keep constructors limited to setup. Separate conversion and calculation from UI and side effects. Name methods for their behavior. Document non-obvious invariants. Use named mode constants. Avoid assumptions that all registered classes inherit from `LGraphNode`.
- Declare supported models, modes, purity, clock requirements, event order and side effects. Cover `onExecute`, `onAction`, property validation, configuration, connection changes, start, stop and removal as applicable. Release listeners, timers, device handles and GPU resources. Ignore stale asynchronous completions after cancellation.
- Distinguish configuration, transient runtime state and intentionally persisted state. Document ownership of arrays and objects. Keep per-node state independent, including in two instances of a linked subgraph. Validate drafts before committing property changes and avoid half-applied edits.

## Pack registration and host control

**Manifest.** Extend the normalized manifest in [`src/packs.js`](../../src/packs.js). Use `id`, version, title, description, `requires.litegraph`, node ownership, libraries, extensions, templates and locales. Add purpose, maturity, host requirements, optional dependencies, examples and replacements as needed. Publish a reason when capability, host, version, dependency or policy prevents use.

**Registration.** Today many built-ins call `packs.open` and register immediately. The disabled list exempts built-ins. Introduce a predictable manifest discovery step and explicit setup and disposal for opt-in packs. Index type ownership without initializing devices or fetching resources. Preserve existing bundle entry points, global names and legacy registration behavior for hosts that have not opted into profiles.

**Proposed policy API.** Let a host supply an immutable policy before activation and attach a profile to a graph or editor. A proposed `resolveProfile(profile, hostPolicy)` returns effective enabled and visible sets, locks and reasons. A proposed `canPerform(action, context)` returns an allow decision and a user-facing reason. Treat names as reviewable and carry types through the declared public API.

**Scope.** Keep pack definitions discoverable centrally. Resolve permissions against the active graph and host, with canvas-specific restrictions allowed to narrow them. Never unregister a type globally just because one editor hides it. Test two canvases with different profiles. An empty profile still allows the graph infrastructure to exist without making node types available.

| Pack state | Discovery | Loading and execution |
| --- | --- | --- |
| Enabled and visible | Appears wherever valid for the host and current context | Load and run when the action is allowed |
| Enabled and hidden | Absent from ordinary creation menus and suggestions | Existing nodes can run when allowed |
| Disabled, incompatible or missing | Explain in the pack manager when permitted | Preserve the stored node as an inactive placeholder with its links and reason |
| Locked by host | Show restrictions when appropriate | Reject disallowed changes even after importing user settings |

**Defaults.** The standard editor offers Essential and Extended. Specialist packs are optional. Hosts can supply a subset, none or all. Omitted profile fields inherit defaults. Explicit empty lists stay empty. Visibility cannot activate a disabled pack. All still respects capability and host constraints.

**Dependencies.** Show missing or conflicting requirements before changing anything. Do not silently enable dependencies forbidden by the host. For a live profile change, pause affected work, explain the impact and preserve nodes before deactivation. Reject unsafe partial changes. Restore from saved data after re-enabling, with an explicit repair action when needed.

**Enforcement.** Cover setup, profile changes, create, delete, clone, connect, edit, expose, paste, drop, imports, exports, run, action dispatch, templates and nested graphs. Share checks across menu commands, keyboard routes, palette, Add Node, search extras and wire suggestions. Enforce at the action boundary too. User documents cannot grant permissions.

**Host boundary.** Keep runner Origin and Host checks, recursive node policy and script lockdown independent. Profiles govern LiteGraph actions. They cannot isolate arbitrary JavaScript already trusted by the host. Preserve server-side validation and check the same restrictions on subgraphs and replacement targets.

## Invalid data and compatibility

**Policy resolution.** A host lock wins. Otherwise use the allowed node override, graph policy, host default and finally explicit recovery. Validate imported overrides against host constraints. Normalize the effective choice once per change. Handle missing required data separately from a type or range violation. The existing root graph setting `config.on_error` governs execution failures through `getErrorPolicy()` with `stop`, `isolate` and `continue`. Keep that contract separate from invalid input handling. Check both policies together under the same graph and nested event dispatch.

- **Recover.** Clear the invalid output, suppress success events and expose an optional error or validity output. Report node, graph path, slot, expected type and reason without sensitive payloads. Coalesce repeated identical diagnostics and clear the warning on recovery.
- **Fallback.** Use a documented and validated replacement and signal the substitution. If no valid replacement exists, recover explicitly. Never invent credentials or replay a side effect.
- **Strict.** Stop the affected graph through its execution machinery and expose the offending node and path. Cover synchronous steps, nested actions and asynchronous completion. Keep unexpected exceptions consistent with `catch_errors`, `LiteGraph.throw_errors` and the selected execution model.

**Migration.** Load older documents using their original defaults and behavior. Preserve unknown fields, operator choices, saved titles, user sizes, links, input order, event modes and unrecognized types. Use the existing replacement machinery for equivalent renames. Add explicit schema markers where defaults or slot semantics differ. Do not assume built-in nodes carry a pack stamp.

**Upgrade flow.** Preview the affected nodes, changed behavior and unresolved requirements. Apply approved changes as a transaction, retain an undo path, and leave the original file alone until saved. Provide the same conversion rules to headless hosts. Reapplying a migration must have no further effect. Reject ambiguous conversions with actionable guidance.

## Implementation ownership

- [`src/litegraph.js`](../../src/litegraph.js), [`src/lgraphnode.js`](../../src/lgraphnode.js), [`src/widgets.js`](../../src/widgets.js) and [`src/valuetypes.js`](../../src/valuetypes.js) own definition normalization, initialization, value bindings and editors. Keep inherited metadata and classic statics compatible.
- [`src/packs.js`](../../src/packs.js), [`src/nodesearch.js`](../../src/nodesearch.js), [`src/palette.js`](../../src/palette.js), [`src/lgraphcanvas.js`](../../src/lgraphcanvas.js) and [`src/extensions/node_packs.js`](../../src/extensions/node_packs.js) own manifests, discovery, editor display and pack controls. Integrate with graph loading and execution in [`src/lgraph.js`](../../src/lgraph.js) and node dispatch.
- Keep family logic and teaching examples close to the owning pack. Add new runtime modules to [`build.py`](../../build.py) in dependency order. Update [`src/litegraph.d.cts`](../../src/litegraph.d.cts) and Node-specific declarations for public changes. Verify ESM, CommonJS, classic, browser and Node consumers.
- Extend [`tools/node-reference.mjs`](../../tools/node-reference.mjs) and existing catalog checks. Keep generated reference output local. Update [`docs/guide.md`](../../docs/guide.md), examples, compatibility guidance, `CHANGES.md`, the roadmap and the codebase map where ownership changes.
