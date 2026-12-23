# Audio authoring pass

> **Date** 2026-12-07 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Reviewed the Audio registrations, added per-node help and updated the [public guide](../../docs/guide.md#built-in-audio-nodes). The [audit](../audits/2026-12-07-audio-authoring.md) records the node-by-node compatibility boundaries.

## Verification

- Six [focused regressions](../../test/audio-authoring.test.js) cover fan-out and shared destinations, oscillator restart, outdated decodes, voice cleanup, microphone capture, script permission and missing or out-of-range spectrum values.
- The Audio, input guard and golden workflow suites passed 182 tests and 26 unchanged snapshots.
- Compared all 15 active registrations with the previous source and verified that authored ports, optional slots and saved property defaults match.
- In headless Firefox, loaded the Audio, Audio delay and Audio reverb workflows with the source modules. Each decoded its local assets and rendered through a one-channel `OfflineAudioContext` at 44,100 Hz for 22,050 frames. All three produced finite, nonzero output.
- `npm run check` passed on Node 22.23.4. It covered all 12 builds, strict declarations, 1,342 Jest tests and 46 snapshots, 185 integrations, package and classic entries, 34 Firefox smoke scenarios and five browser-to-Node parity cases. `git diff --check` passed.
- Device input and audible output were outside verification.
