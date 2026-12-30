# Audio authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed all 15 active [Audio registrations](../../src/nodes/audio.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). Kept IDs, saved property keys and defaults, port order and execution declarations. WaveShaper remains unregistered.

| Area | Finding and compatibility boundary |
|---|---|
| Shared routing | Connect audio links once and disconnect the corresponding native endpoints. Distinct graph links to one native destination share its route until the last disconnect. Mixer retains its separate native inputs. |
| Source and Convolver | Track the current load through download and decode. Discard outdated callbacks, clear the old buffer and release owned object URLs. Source still supports overlapping explicit Play actions and the playback events. Dropped files are session-local. |
| MediaSource | Release every track on graph stop or removal, including capture that resolves after either. Preserve mute and unmute actions. |
| Oscillator and Destination | Recreate the one-shot oscillator after a stop, restore its controls and reconnect the same graph links. Preserve destination selection through the shared context. |
| Gain, Mixer, Delay, Biquad, Compressor and ADSR | Keep existing parameter bindings, saved defaults and native processing. ADSR bounds negative times and still releases when an attack parameter is invalid. |
| Analyser, Visualization and Signal | Keep analyser byte buffers and spectrum mapping. Bound preview sampling, clamp spectrum edges and clear missing signal output. |
| Script | Honor live script permission, including after a callback was previously compiled. Use passthrough while disabled, stopped or paused. Keep the saved code and processing callback contract. |

The package still uses the host's ScriptProcessor when available. Hardware capture, audible output and vendor-prefixed implementations have no new coverage.

[Regression tests](../../test/audio-authoring.test.js) [Implementation record](../executions/2026-12-07-audio-authoring.md)
