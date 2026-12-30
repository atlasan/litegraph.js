# Network authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed nine `network/*` nodes and the separately loaded `browser/network/osc_client` against the [contributor contracts](../plans/2026-12-06-node-authoring.md). Keep type IDs, aliases, port order, property keys, and execution modes. No runner or library-loading policy changes were made.

| Area | Finding and compatibility boundary |
|---|---|
| WebSocket client | Preserve message envelopes, rooms, channel data, named and numeric event outputs, and MIDIEvent decoding. Other class markers remain ordinary data. Retry follows the configured interval. Old sockets cannot publish after replacement. |
| HTTP Request | Publish successful text before ready. Failures emit error once. Current request ownership covers body reads as well as the initial response. |
| WebRTC | Use the saved offer and answer inputs, publish gathered descriptions, and discard stale peer callbacks. The saved signalingServer key remains available. Signaling travels over the graph ports. |
| Socket.IO and browser OSC clients | Preserve explicit sends, the Socket.IO payload shape and the browser boundary. Close obsolete connections and ignore their callbacks. OSC receives addressed packets. |
| Node WebSocket and Socket.IO | Use the existing endpoint and broadcast settings. Publish data before the receive event. Socket.IO echoes message once and preserves the existing argument array for other event names. |
| Node OSC Bridge, OSC Server and UDP | Use the existing transports and saved settings. OSC Server publishes to dataOut. UDP honors autoconnect and retry settings, and explicit OSC stop holds until start. |

Socket.IO's legacy auto_send_input and runOnServerToo settings keep their existing behavior. External TURN, remote OSC bridges and hosted Socket.IO services were outside the regression scope.

[Regression tests](../../test/network-authoring.test.js) [Node loopback tests](../../tools/tests/network-lifecycle.test.mjs) [Implementation record](../executions/2026-12-07-network-authoring.md)
