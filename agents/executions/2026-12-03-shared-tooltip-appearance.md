# Shared canvas tooltip appearance

> **Date** 2026-12-03 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `00df4e7a` plus working-tree editor fixes

The socket tooltip now supplies its content and pointer position to the same canvas tooltip path used for nodes and widgets. All three use the original Classic style by default and follow the existing tooltip visibility setting. The same Settings search exposes Neutral and High contrast presets, font size, and maximum width. Socket value display still controls inline values separately.

The Firefox interaction scenario checks that selecting a style, width, and font size produces the same rendering parameters for node and socket tooltips. See the [editor guide](../../docs/guide.md#node-titles-controls-and-tooltips).

Validation passed across lint, builds, types, 1,212 Jest tests, 185 integration tests, and package and classic checks. The first gate stopped at two console errors while opening the source presets. A separate Firefox rerun passed all 29 scenarios, and browser/Node execution parity passed all five cases. Firefox captures confirmed Classic and High contrast with different widths and font sizes.
