# Network authoring pass

> **Date** 2026-12-07 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Reviewed ten client and server registrations and documented their behavior in the [public guide](../../docs/guide.md#built-in-network-nodes). The [audit](../audits/2026-12-07-network-authoring.md) records the node-by-node compatibility boundaries.

## Verification

- The [Network regressions](../../test/network-authoring.test.js), [WebSocket lifecycle tests](../../test/network-websocket.test.js), and golden workflow suites passed 35 tests and 26 unchanged snapshots.
- The [Node loopback suite](../../tools/tests/network-lifecycle.test.mjs) includes a running WebSocket port edit, OSC datagram publication, and a single Socket.IO echo over both supported transports.
- The shipped WebSocket example round-tripped with its saved properties, execution mode, and port and link ordering intact.
- In headless Firefox, two WebRTC nodes exchanged offer and answer over graph wires, delivered a JSON message through a native data channel, and released both peers when the graph cleared.
- `npm run check` passed on Node 22.23.4. It covered all 12 builds, strict declarations, 1,348 Jest tests and 46 snapshots, 187 integrations, package and classic entries, 34 Firefox smoke scenarios and five browser-to-Node parity cases. `git diff --check` passed.
