# 0012: Per-node output retention compatibility (NBC-5)

> **Date** 2026-12-11 · **Kind** decision · **Status** accepted (maintainer) · **Base** `LG/dev` @ `fed4f71d`

## Context

The [ledger](../../plans/2026-12-10-node-base-result-session-ledger.md) records real implicit-hold workflows alongside corrections to source identity and canceled async work. The maintainer approved preserving those workflows explicitly rather than imposing one sentinel/retention rule or rewriting old graphs into different wiring.

## Decision

Current/new graphs publish Selector's selected value even when undefined and propagate a missing object's actual null/undefined from Property Reader. The legacy profile preserves Selector's historical undefined hold and Property Reader's historical absent-object hold. False, zero and empty string remain valid values; no universal null conversion is introduced.

Image current semantics invalidate on replacement immediately. Legacy preserves only the historical edit-to-next-step output timing; both clear on execution while the replacement is pending. A true keep-visible-until-success preview is a separate feature, not historical behavior. Superseded image callbacks are always rejected and owned resources still release safely.

File retains last success while a valid replacement loads; canceled requests never publish and failure/missing-source handling remains explicit. JSON Parse and Script keep their existing last-success contracts; Script permissions remain mandatory. These nodes need no new retention switch where the two accepted profiles already agree.

New explicit capture workflows should use Data Store with deliberate assign events. Existing documents are not automatically rewired or given additional nodes. Versioned document/node profiles follow decision [0011](0011-session-lifetime-compatibility.md), preserve explicit mixed overrides, and require a one-time deliberate import choice for ambiguous unmarked affected documents. Neither flags from serialization/mode versions nor execution model names imply retention policy.

## Consequences

Add before/after historical fixtures, falsy/null/undefined cases, accepted legacy/current output traces, pending image timing and stale-callback cases, clone/save/reopen and nested/definition tests. Policy adoption changes metadata only, never IDs/ports/positions/wiring. Invalid/future markers fail before acquisition or destructive configure. A host/import default is runtime configuration, not executable serialized data.
