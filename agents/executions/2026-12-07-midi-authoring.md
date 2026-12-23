# MIDI authoring pass

> **Date** 2026-12-07 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Reviewed all 12 MIDI nodes, added node help and updated the [public guide](../../docs/guide.md#built-in-midi-nodes). The [audit](../audits/2026-12-07-midi-authoring.md) records the node-by-node compatibility boundaries.

## Verification

- Five [focused regressions](../../test/midi-authoring.test.js) cover message ownership, non-default channels, mocked I/O and shared subscriptions, file replacement, note timer cleanup and keyboard release.
- The focused and golden workflow suites passed 31 tests and 26 unchanged snapshots, including MIDI Generation.
- Compared all 12 registrations with the previous source and verified that authored ports, optional slots and saved property defaults match.
- A dropped standard MIDI file also ran through the repository's bundled parser. The node emitted the expected program change, note-on and note-off bytes on non-default channels.
- `npm run check` passed on Node 22.23.4. It covered all 12 builds, strict declarations, 1,336 Jest tests and 46 snapshots, 185 integrations, package and classic entries, 34 Firefox smoke scenarios and five browser-to-Node parity cases. `git diff --check` passed.
- The device and synthesizer checks use simulated hosts. Physical MIDI hardware and synthesizer audio output were outside this verification.
