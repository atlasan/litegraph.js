# Open work closed

> **Date** 2026-12-30 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `338cd15a` · **Plan** none (direct request)

Two fixes were finished but not merged, and the roadmap was behind the repository. Both fixes are in, the documents match git, and everything that waits for a person is in one table.

## Changes

- **Alt + drag clone** (`wt/fix/alt-drag-one-undo`): the copy, the input links kept with Shift and the drag are one undo step. It also holds for a click, a cancelled drag and with node dragging off.
- **Basic nodes first in search** (`wt/search-primitive-nodes-ff5efa`): [its record](2026-12-26-search-basic-nodes.md).
- **Install instructions** named the tag `v0.18.1`, which was never created. [Getting started](../../docs/getting-started.md) names `v0.18.3-rc.5`.
- **Roadmap:** rc.5 is shown as merged and tagged, committed work is no longer called uncommitted, and blocked work is in [Waiting for you](../plans/roadmap.md#waiting-for-you). The [writing rules](../README.md#writing-rules) keep it there.

## Verification

| Check | Result |
|---|---|
| Affected Jest suites: drag, search, settings, editor feedback | 273 tests in 11 suites pass |
| `node tools/bench-search.mjs --golden` | 65 of 65 cases pass |
| Local CI | `Local-CI: pass d16a68f node22.23.4 jest 2438/2440 int 324/324 browser 54/54 execution parity 5/5 snapshot ok` |
| `npm install` from the Git URL with the tag `v0.18.3-rc.5`, in an empty folder | pass in 85 seconds; `.`, `./core`, `./headless`, `./compile`, `./interop` and `./extensions` load with `require` |
| Editor in Chromium 156: Alt + drag and Alt + Shift + drag, with pointer events sent by script | one undo removes the copy with its links, one redo restores it |
| Editor in Chromium 156: search for *num* | Const Number is second; with `CommonFirst` off it is not in the first five |
| Ctrl+V of a Node-RED flow in Chromium | not tested: the automated browser blocks clipboard keys (I2) |

## Left open

Everything is in [Waiting for you](../plans/roadmap.md#waiting-for-you).
