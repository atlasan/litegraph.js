# MIDI authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed all 12 [MIDI registrations](../../src/nodes/midi.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). Kept IDs, saved properties, authored ports, execution modes and pack registration. The legacy MIDI interface hook remains available.

| Area | Finding and compatibility boundary |
|---|---|
| MIDI Input and Output | Preserve saved port indices and support native IDs. Start input subscriptions only while listening, ignore late access after removal and close an owned port after its last subscriber leaves. Keep the legacy `midi` completion name and support the advertised `on_midi` port for a successful send. |
| MIDIEvent and MIDI Event | Decode zero-velocity note-on as note-off while keeping the raw status. Clear unused data bytes when reusing the three-byte storage. Send independent packets with a consistent status and zero-based channel. Optional note fields clear when the command does not supply them. |
| MIDI CC, Filter and Show | Keep the prior controller value when no sample exists. Learn saves the selected filter in one edit. Show refreshes its preview and remains a display node. |
| Generator | Preserve sequence starting position, random selection, note-on velocity and timer cadence. Skip unusable scales and cancel pending timers on removal. |
| Transpose, Quantize and Play | Recognize note messages on all channels. Preserve status and channel through transforms, keep note-on and note-off pitch pairing, and leave non-note messages as passthrough. |
| MIDI fromFile | Ignore results from superseded loads and encode the file event channel in the status byte. Preserve file clock and track cadence. Parsing requires the host's MidiParser. |
| Keys | Match releases to the original held pitch and ignore mouse-down outside a playable key. Keep saved keyboard layout and pass incoming messages through. |

Existing sampled-value latches, MIDI File tempo handling, and category-wide capabilities remain as before. Hardware, external synthesizer behavior and long System Exclusive messages have no new coverage.

[Regression tests](../../test/midi-authoring.test.js) [Implementation record](../executions/2026-12-07-midi-authoring.md)
