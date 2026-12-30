# Gamepad, result/session and shader compatibility evidence

> **Date** 2026-12-10 · **Kind** execution evidence · **Status** final (bounded) · **Base** `LG/dev` @ `15a53431` plus uncommitted compatibility work

[Execution](../../2026-12-10-node-base-follow-up.md) · [Policy choices](../../../plans/2026-12-10-node-base-result-session-ledger.md)

- `result-session.mjs <checkout-root>` imports that checkout's source and prints controlled Selector/property-reader/Image/File/WebSocket traces. `before.json` uses `c19e52f4`; `current.json` uses this working source. The inputs/callbacks are stand-ins, not live service acceptance. `<undefined>` preserves undefined in JSON. No user policy is chosen by this script.
- `shader-snapshot.json` identifies the parallel shader source and its existing regression/pixel probes by SHA-256. Apply those exact files to a disposable copy of the current dev source; also compose the topic's optional third `addFunction` declaration argument with current catalog declarations. Build the disposable copy without altering either original checkout.
- `shader-context.mjs <checkout-root>` serves that checkout's fresh local build and prints native Firefox WebGL 1/2 red-channel readback before/after `WEBGL_lose_context`. It characterizes recovery and fails on probe/infrastructure errors; inspect each `restored` field, rather than treating process success as shader acceptance. `context-integrated.json` and `context-candidate.json` both reproduce the same pre-existing restoration gap.
- `webrtc-loopback.mjs <checkout-root>` runs two actual browser RTC peers through graph offer/answer links, observes delivered actions on a connected consumer, exchanges false/zero/null/object payloads, stops, invokes a captured obsolete handler, and restarts with a new peer. `webrtc-loopback.json` records the successful native Firefox run. It waits for native channel-close completion; it does not count the dispatcher's recursive helper entries as delivered actions. No external signaling, STUN or TURN service is used.
- `nunu-n18-candidate.patch` is a **temporary experiment**, based on host `nunu_litegraph` @ `95cfdb41618156f73a3a515e7be9cdd7704c408d`. It removes the overlapping math/func, cubemap and addFunction workarounds, delegates the stage helper to the candidate core, and preserves host-only material nodes. It is not applied to the production host or presented as a completed migration. The execution records its observed acceptance limits.

- `nunu-n18-label-adapter.patch` is a second isolated experiment: the overlapping code generators are removed, while a small host adapter keeps historical argument labels through configure/add/property-change hooks. It forwards those hooks and preserves their results; the core still owns signatures, slot layout and shader generation. The execution records its focused acceptance separately from the original unpatched run.

Historical source extraction:

```sh
mkdir before
git archive c19e52f4 src package.json | tar -x -C before
node agents/executions/evidence/2026-12-10-node-base-follow-up/result-session.mjs before
node agents/executions/evidence/2026-12-10-node-base-follow-up/result-session.mjs .
```

Gamepad's old tables are directly reproducible with `git show ff7b82fe^:src/nodes/input.js`. `test/input-authoring.test.js` asserts their contents without copying the old implementation or its native-device mutation behavior. No production caller is inferred from this minimal host UI use case.

Native shader probes require a working Firefox, subprocess access, local sockets and a fresh build. Set `LG_FIREFOX` to the installed executable when discovery needs it. Never compare stale milestone bundles or relabel patched host acceptance as proof that the upstream replacements were used.
