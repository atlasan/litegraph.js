# Canonical host behavior compatibility (R1)

> **Date** 2026-12-11 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `e1b32ca7`; host `92b05c54d`

The host source repair is [e328fd3ec](https://github.com/atlasan/nunuStudio_LiteGraph/commit/e328fd3ecd114aef61b76da5a4567c5c8716cfa2), with its [verification record](https://github.com/atlasan/nunuStudio_LiteGraph/blob/e328fd3ecd114aef61b76da5a4567c5c8716cfa2/source/lib/litegraph/2026-12-11-canonical-behavior-compatibility.md). All canonical graph sources are adopted before resource construction: direct scripts, shared/unused definitions and local definitions. The helper is pure, validates markers before prompting, applies one deliberate choice and preserves explicit graph/node overrides.

The expanded, already-authorized historical editor case saves before Play, reopens and initializes a fresh clone without another prompt. All three compatibility cases pass with the normal minified runtime; host static checks pass (481 files), and the new helper passes targeted lint. A pure probe verifies unsupported later definitions refuse before asking a question. The first server startup timed out before running cases; the unchanged retry passed. Runtime/fixture formats, saved IDs/ports/positions and library permissions remain intact.

R1 source persistence is closed. R2 will separately verify generated tracked editor/runtime output and actual export payloads. R3 remains its own core ownership repair. The [review](../audits/2026-12-11-rc0-independent-review.md) and [closure proposal](../plans/2026-12-11-rc0-review-closure.md) retain the original findings; RC0 tags stay immutable.
