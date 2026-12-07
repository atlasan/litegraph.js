# File persistence and execution status

> **Date** 2026-12-06 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with node base changes · **Plan** [Shared edits and Basics lifecycle](../plans/2026-12-06-node-base-lifecycle.md)

New dropped files save `properties.dropped_file` and an empty URL. The filename supports a re-drop prompt. Older readers see an empty URL. Unmarked URLs retain their original meaning because a relative URL and an older dropped filename can have the same spelling. A wire overrides the saved source without replacing it. The live File object and bytes are excluded from saves and clones.

File opts out of synchronous per-turn status using the constructor's `reportsExecutionStatus` flag. It publishes protocol v1 status while the current request is pending, then publishes success or failure after decoding. Stop and removal clear pending status. An obsolete request cannot publish a completion. Other node classes continue to use automatic turn status by default.

## Verification

The Node 22 focused run passed 60 tests and 26 snapshots across Basics lifecycle, execution lifecycle and the golden workflows. File tests cover reopen, re-drop, an explicit relative URL replacement, wired URL override, decode pending across four execution models, terminal errors and stop/restart with obsolete completion.

The full `npm run check` passed on Node 22.23.4. It covered all 12 builds, strict declarations, 1,253 Jest tests, 185 integration tests, 34 Firefox smoke scenarios and five browser-to-Node parity cases. `git diff --check` passed.
