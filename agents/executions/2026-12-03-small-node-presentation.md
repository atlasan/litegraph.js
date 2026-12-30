# Small node presentation

> **Date** 2026-12-03 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `00df4e7a`

Added configurable presentation for nodes resized below their content size, preserving the existing default resize minimum and allowing a per-canvas zero minimum.

## Changes

- `src/lgraphcanvas.js`: title ellipsis with configurable reveal, content width threshold, bounded widget rows and matching hit tests. Slot labels fit half the node width and stay within the body's vertical range. Sockets keep their existing anchors.
- `src/litegraph.d.cts`: typed presentation properties and helpers.
- [Guide](../../docs/guide.md#small-node-presentation): defaults, tuning and custom drawing limits.

## Verification

| Check | Result |
|---|---|
| Focused small-node tests | 3 passed: content reveal, widget bounds, title truncation/reveal |
| `npm run check` stages | Lint, 12 builds, strict types and 1,215 Jest tests passed. Sandbox blocked integration ports/subprocesses; remaining stages rerun with access and passed. |
| `npm run test:integration` | 185 passed |
| Package and classic checks | Passed |
| Firefox browser smoke | 29/29 passed; numeric editing fixture explicitly sized for its controls |
| Execution parity | 5/5 cases passed in browser and Node |

## Left open

- Custom node foreground drawing can implement its own size policy. Socket anchors remain unchanged when shrinking below the slot layout.
