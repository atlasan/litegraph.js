# 0011: Explicit session lifetime compatibility (NBC-4)

> **Date** 2026-12-11 · **Kind** decision · **Status** accepted (maintainer) · **Base** `LG/dev` @ `fed4f71d`

## Context

The [measured ledger](../../plans/2026-12-10-node-base-result-session-ledger.md) distinguishes pre-node-base persistent WebSocket/WebRTC sessions from the checkpoint's graph-owned Stop cleanup. Both can occur in documents labelled 0.18.1; library version alone cannot identify intent. The maintainer approved the recommendation and explicit migration boundary.

## Decision

New graphs use current semantics: Stop closes node-owned WebSocket/WebRTC resources; Start permits reacquisition, with fresh WebRTC signaling. Pause and resource-releasing Stop are distinct concepts. A persistent service should have an explicit host owner; graph bridge removal releases subscriptions, while that host owner controls its transport's disposal. This does not introduce an implicit shared connection manager.

An explicitly selected legacy policy preserves the historical node-owned connection across ordinary Stop, including the established notification route. Removal/reconfiguration always disposes node-owned transports, invalidates late callbacks and cancels reconnect work. Live handles/callbacks are never serialized. Required ownership/security fixes remain under both policies.

Saved document/node markers carry a versioned `legacy` or `current` profile. An unmarked affected import requires explicit project/import selection when provenance cannot establish its semantics. A host may supply that selection; it must not infer it from 0.18.1 or silently reinterpret all unmarked graphs. The editor offers one choice for the import session and saves the chosen profile. Explicit saved markers take precedence over import defaults, including mixed/nested documents and clones. Unknown marker versions/policies are refused before changing the current graph.

## Consequences

Add persisted semantics and typed loader APIs, historical Stop/restart/removal fixtures, cancellation and nested/mixed round trips. Existing checkpoint and pre-node-base fixtures receive explicit provenance at their import boundary. Keep slots, IDs, positions and wiring intact. The linked nunuStudio host must forward a deliberate import selection and retain serialized markers; no service credentials or executable callbacks belong in documents.
