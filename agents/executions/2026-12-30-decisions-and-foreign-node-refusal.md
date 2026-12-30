# Decisions recorded, and foreign nodes refused by the runner

> **Date** 2026-12-30 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `f79407d8` · **Plan** [compatibility editor and foreign packs](../plans/2026-12-25-compatibility-editor-and-packs.md), step C5

The user answered every open decision, rc.5 went into `master`, and the first accepted step is built.

## Decisions

| ID | Answer | Recorded in |
|---|---|---|
| CE-2, D13 | Each foreign system or other implementation has its own runner or compatibility layer; the C# port is one of them | [Decision 0017](../memories/decisions/0017-library-and-separate-implementations.md) |
| CE-4, CE-5 | Flowise stays as it is; both FBP JSON and KHR_interactivity are added | [Plan](../plans/2026-12-25-compatibility-editor-and-packs.md#history) |
| FLW-05/06 | As proposed on the card | [Card](../ideas/cards/FLW-05-lifecycle-and-custom-events.md) |
| HR-1, HR-2 | Accepted | [Decision 0014](../memories/decisions/0014-host-phases-and-error-policy.md) |
| HMD-15 | All six steps | [Plan](../plans/2026-12-18-node-class-hierarchy.md) |
| NB-1 | The example editor offers every pack | [Roadmap](../plans/roadmap.md#open-decisions), D14 |

## Changes

- `apps/runner/nodePolicy.js`: a node of another editor (`interop/<format>`) is refused by its format and own type, in subgraphs and definitions too, whatever the settings allow.
- `csharp/` moved to `apps/csharp/`, marked unmaintained.
- [PR #14](https://github.com/atlasan/litegraph.js/pull/14) merged into `master` as `a87f5564`; its files equal the tag `v0.18.3-rc.5`.
- Removed, with the user's approval: 12 worktrees and one branch contained in `master`, and the local branch `LG/dev_priorities_refresh`, whose commit `f8381078` is still on GitHub.

## Verification

| Check | Result |
|---|---|
| `tools/tests/runner-security.test.mjs`, `tools/tests/runner.test.mjs` | 18 pass; one sends a foreign node inside a subgraph definition to the real worker |
| Local CI | `Local-CI: pass 42ae8b9 node22.23.4 jest 2438/2440 int 325/325 browser 54/54 execution parity 5/5 snapshot ok` |

## Left open

The accepted work is ordered in the [roadmap](../plans/roadmap.md#current-priorities); what needs a person is in [Waiting for you](../plans/roadmap.md#waiting-for-you).
