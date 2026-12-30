# RC0 review closure proposal

> **Date** 2026-12-11 · **Kind** plan · **Status** proposed · **Base** `LG/dev` @ `ffc8b58c`; `nunu_litegraph` @ `d9dc5d645`

Close the concrete gaps in the [independent review](../audits/2026-12-11-rc0-independent-review.md), keeping the accepted policies and verified fixes. This is a closure proposal, not a claim that the follow-ups are implemented.

## Scope and order

| Part | Classification | Recommended action | Acceptance |
|---|---|---|---|
| R1: canonical behavior adoption | Must fix; host compatibility | Adopt profiles on the serialized graphs in `Program.behaviors` and script `localBehavior`, alongside instance graphs, before the project becomes active. Use the existing pure graph preparation helper and one explicit import choice; retain saved node/document overrides, reject unsupported markers and avoid mutating caller data. Persist the adopted canonical documents. Do not repair only the temporary runtime instance or install a silent global default. | Open an unmarked affected shared/local definition, choose once, save without first playing, reopen, attach/instantiate and play/export without a new choice. Include an unused definition and mixed explicit policies. IDs, ports, positions and wiring remain unchanged; cancel leaves the active project untouched. Manually exercise host import/play/export. The already-authorized historical compatibility coverage can include this missing case; avoid expanding unrelated host test infrastructure. |
| R2: host output publication | Must for shipping host artifacts; existing packaging work | After R1, use the narrow runtime/editor build commands at an agreed host milestone. Review generated files separately; do not infer their freshness from in-memory tests. Keep the host version independent of the embedded library version. | Serve the resulting tracked `docs/editor` files directly, open/save/reopen representative projects, export a ZIP, and play its actual copied runtime. Verify payload hashes and policy APIs. Preserve notices. Record the generated-artifact commit separately from source. |
| R3: kept graph ownership | Needed restructuring; pre-existing core debt | First characterize the intended public `keep_old` contract and callers. Reconcile `_nodes`, ID lookup and resource ownership together. Ensure displaced owners retire and asynchronous cleanup remains observable; do not silently turn the option into append semantics or remove it. | Controlled old transport closes once; no orphan ID lookup or attached old owner; pending cleanup settles. Exercise normal replacement, kept configuration and the chosen restart behavior without moving slots or rewriting graphs. |
| R4: off-path evidence | Nice to have; proof precision | Make the existing test actually select `LiteGraph.Loader.OnOpen=off`, or narrow its title. The direct off-path probe currently works. | The intended branch is exercised and refusal preserves the original graph. |

## Release and compatibility boundaries

Keep `v0.18.3-rc.0` and the earlier checkpoint tags fixed. Land executable fixes in separate source/host parts and use a successor candidate after its required checks. Keep current defaults, explicit legacy policies, safe remote decoders, permission enforcement and native-resource fixes. No cosmetic changes, universal hold-last behavior, automatic version guessing or port/geometry migration are needed.

R1 is the immediate source compatibility blocker. R2 is required when publishing the host's generated application, not evidence that the upstream package failed. R3 needs a narrow compatibility review rather than being hidden in R1. Manual hardware/service checks remain capability-specific follow-ups, not a prerequisite invented for every core change.

Operational note: the host's AGENTS paragraph describing `npm run build` as a version-bumping command is stale relative to package.json; `release` bumps the version while `build` calls the two builds. Correct that living guidance with the packaging work. No dependency or runtime baseline change is proposed.

## History

- 2026-12-11: proposed from fresh source review, 60 focused tests, host static checks and direct counterexamples.
