# WebRTC and WebSocket host compatibility adapters

> **Date** 2026-12-10 · **Kind** execution · **Status** verified (P1 host/protocol slice) · **Base** `LG/dev` @ `15a53431` plus the uncommitted P0 compatibility work · **Plan** [Node-base compatibility consolidation](../plans/2026-12-10-node-base-compatibility-consolidation.md)

Implemented the P1 WebRTC helper and safe remote-decoder slice, addressing NBC-1/2 from the [compatibility audit](../audits/2026-12-08-node-base-compatibility.md). Earlier Basics/shared fixes, host seams, pack flavours and the separate unfinished shader checkout were preserved. All changes remain uncommitted.

## Review and support boundary

Read `c19e52f4:src/nodes/network.js`, the current node implementation, existing network/lifecycle fixtures, the compatibility charter and proposal. Earlier WebRTC `handleOffer`/`handleAnswer` were asynchronous methods that caught signaling errors. `setupDataChannel()` attached handlers to the host-assigned `dataChannel`. The node-base implementation removed the first two names and required an argument for the last, while fixing stale-peer ownership and signaling over graph inputs.

No production caller of the removed WebRTC names was found in the repository or the inspected nunuStudio source outside its vendored runtime. The adapters preserve the concrete callable contract demonstrated by a minimal old host caller; this is not a claim that every external host was exercised. The inspected nunuStudio `GraphCode` object_class marker belongs to material serialization and does not establish a need for automatic network reconstruction. No additional global constructors were implicitly approved.

## Changes

| Area | Result and compatibility choice |
|---|---|
| WebRTC old helper names | `handleOffer(json)` and `handleAnswer(json)` delegate to the current signaling queue and return its Promise. Warnings occur once per helper per loaded runtime, name the replacement, and specify no removal date. Errors remain caught/reported as before. |
| Replacement helper completion | `applyDescription` now returns its queued task, or a settled Promise when there is no work; duplicate descriptions share the current task. Previously it returned undefined. This deliberate return enhancement makes the replacement directly awaitable as well as supporting the old helpers; current in-repo callers ignored its return. No synchronous graph scheduling is made awaitable. |
| ICE versus SDP | A Promise covers queued remote SDP, answer creation and local SDP. ICE gathering still owns description output publication. Incomplete descriptions are not published early merely to reproduce an older trace. |
| Channel binding | Both `setupDataChannel()` and `setupDataChannel(channel)` work. Rebinding the same channel does not close it. The node tracks its bound channel independently of public host assignment, so replacing `dataChannel` before the no-argument call still releases the previously owned channel. Stop/remove/replacement keep their stale-callback checks. |
| Safe object compatibility path | `network/websocket.registerObjectDecoder(name, decode)` is an explicit synchronous host conversion for one marker on one live node. Registrations use a module-private WeakMap, with identity-checked, idempotent disposers. There is no process-wide constructor registry or executable document setting. |
| Decoder eligibility and precedence | Only type-1 data with its own string object_class is eligible, after room filtering. An exact host registration overrides the default converter for that marker. Without one, MIDIEvent keeps its built-in handling and other markers remain plain data, even if a same-named constructor exists on LiteGraph. |
| Decoder failure/lifetime | Throws and Promise/thenable results fall back to original data with one bounded warning per registration. Invalid async results are observed to prevent unhandled rejections and never published later. Null/undefined/false/zero/empty string remain legitimate synchronous results. Stop/reconnect retains registrations; removal clears them; clone/load does not copy or restore them. |
| Type consumers | Catalog entries export type-only `RemoteObjectDecoder`, `WebSocketClientNode`, `WebRTCNode` instance interfaces. They work with the existing generic createNode call. No runtime constructor exports, core remote-decoder facility, dependency or build-list module was added. |

Default ports, type IDs, modes, saved property names, serialization versions, connection lifetime policies and action/data ordering remain unchanged. The new decoder path restores supported host object behavior only through explicit host validation; it does not restore arbitrary remote constructor lookup or compile packet/workflow strings as code. Runner/script permissions were not broadened.

Public usage and migration guidance: [Network host helpers](../../docs/guide.md#webrtc-host-helpers) and [host-approved objects](../../docs/guide.md#host-approved-websocket-objects). Internal owners are linked in the [runtime map](../memories/codebase/node-runtime-catalog.md#network-host-compatibility).

## Verification

[New compatibility tests](../../test/network-compatibility.test.js) add **22 cases** covering:

- Old Promise-returning helper calls, duplicate work and once-per-helper deprecation across instances; explicitly deferred remote SDP, answer creation and local SDP.
- Late success and failure after stop, removal or replacement; caught malformed signaling; ICE publication still waits for the current peer.
- No-argument host channel assignment, same-channel rebinding, replacement cleanup, retained stale callbacks and real graph data-before-action observation.
- A validated host decoder restores a class instance and its method while a global same-named constructor is never invoked. Registrations are per-node, disposable and replaceable; invalid registrations are rejected.
- Falsy outputs, exact type/room eligibility, inherited-looking unapproved markers, failure fallback, rejected/resolved async results with no late publication, Stop retention and document/clone/removal isolation.

| Check | Result |
|---|---|
| Focused network plus P0 compatibility run | **55/55 passed**, five suites (22 new + nine existing network + 24 P0 cases) |
| Strict ESM/CJS source consumers | Passed, including positive and negative checks for instance interfaces, decoder functions and SDP kinds |
| `npm run check` with required local socket/subprocess access and Firefox selected | Passed end to end: lint, 12 builds, strict declarations/export parity, **92 Jest suites / 1,588 tests / 46 snapshots**, **194/194 integration**, package/classic checks, **38/38 Firefox** and **5/5 browser/Node execution parity** |
| Final focused run after strengthening the approved-class assertion | **55/55 passed**; runtime source unchanged after the full gate |
| Documentation links, `git diff --check`, unchanged HEAD | Passed |

The full gate ran with `LG_BROWSER_SMOKE=require` and an explicitly selected installed Firefox executable, so browser checks did not silently skip. There was no timeout increase or test skip. Ignored local artifacts were refreshed; tracked milestone bundles were not. No clean-commit local CI, commit, push or merge was requested or performed.

Reproduce focused acceptance:

```sh
npm test -- --runInBand test/network-compatibility.test.js test/network-authoring.test.js test/network-websocket.test.js test/node-base-compatibility.test.js test/shared-edit-compatibility.test.js
npm run check
```

## Remaining scope

WebRTC ordering/ownership tests use controlled peer/channel adapters, not real native ICE or external STUN/TURN sessions. Existing browser and loopback suites ran separately and do not establish native remote-peer acceptance. No deployed host-specific decoder catalog is asserted.

Gamepad metadata support (NBC-3), result-retention/session policy decisions, native remote-peer acceptance, remaining host runtime work and the parallel shader implementation remain separate. The current Stop/retention policies were preserved rather than decided anew in this slice.
