# Node behavior and authoring investigation

> **Date** 2026-12-06 · **Kind** execution · **Status** final (investigation only) · **Base** `LG/dev_node_base` @ `921b9047` plus existing uncommitted node-base work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

## Deliverables

- [Investigation](../memories/research/2026-12-06-node-authoring-investigation.md): source/fixture/workflow review, hypothesis assessment, evidence levels, compatibility ledger NAI-1–NAI-11 and staged recommendations.
- [Coverage matrix](../memories/research/node-authoring-2026-12-06/coverage.md): 317 distinct literal IDs at 321 sites (273 observed registry, five conditional geometry, 30 source-only, nine app demo IDs); seven open-ended/dynamic sites; ten replacement declarations; the unregistered UDP implementation and zero-type display/suggestion files.
- [Proposal](../plans/2026-12-06-node-authoring.md): contributor contracts and worked pure/stateful/event/resource/display examples, with a runnable source-level harness.
- Indexed records and corrected the living runtime catalog's observed counts/process-info identity; roadmap links this investigation without accepting its compatibility choices. Existing dated plans/audit/execution remain unchanged.

## Method and preservation

Commands ran explicitly in the existing node-base checkout. Existing changes to runtime, declarations, tests, guide, changelog, plans and indexes were preserved. Runtime/declaration/base-test hashes were checked before/after this investigation's record work. No implementation, commit, merge, publishing, external service control or tracked milestone bundle refresh was performed. The required validation gate regenerated only ignored local build artifacts.

Source inventory uses espree to exclude commented registrations and expand literal wrapper/shader registrations, then `tools/node-reference.mjs` for construction. It also scans app demo implementations; external/vendor and test-local types are separate compatibility inputs. Exact quoted test references and recursive example membership are fixture leads, not per-node behavioral coverage. GL-conditional registration was probed with a minimal stand-in, without GPU construction/rendering.

Characterizations against current `src/` reproduced: property event before widget sync; rejected widget proposed-value event; configure ignoring interactive veto; reversed File completion publishing old data; Script executing cached code while disabled and direct disabled compilation; Console action-name logging; cyclic Watch formatter failure while auto preview stays bounded and skips getters; stopped removal cleanup; synchronous done status while pending work remains. The [JSON](../memories/research/node-authoring-2026-12-06/characterize.json) contains bounded observations, not local logs.

## Verification

| Check | Result |
|---|---|
| Node runtime | Node 22.23.4 available; no installation/dependency changes |
| `npm run check` | Passed: lint, 12 builds, strict declarations/export parity, 68 Jest suites / 1,238 tests / 46 snapshots, 185 integration tests, package/classic checks, Firefox 34/34 and browser/Node parity 5/5. |
| Inventory instrument | 273/273 registry types construct with reference stand-ins; 321 literal sites/317 distinct IDs; all observed runtime types map to a source registration |
| No-gl-matrix entry probes | Main 247; Node full 265; with gl-matrix Node full 273. Counts describe these environments only. |
| Conditional geometry source probe | Five additional types register with a GL stand-in; no GPU operation claimed |
| Characterization instrument | Observations captured; diagnoses existing behavior, not a passing correctness suite |
| Example harness | Legacy and ancestors: connected Gain/Readout, wire undefined/fallback, saved property, Counter publication/options and reopen reset, Gate falsy payloads, draw without serialized mutation. Request: reverse completion, ignored abort after removal and resource serialization exclusion. |
| Record links / JSON / preservation / `git diff --check` | Passed: every record link resolves, all evidence JSON parses, runtime/declaration/base-test hashes unchanged, and diff whitespace check clean. |

## Limits and next step

No real device, native service, database, external endpoint, audio/MIDI output, GPU pipeline, clipboard permission or external WebGLStudio/nunuStudio suite was exercised. The browser smoke result covers its existing scenarios; it does not cover every node or every newly proposed acceptance criterion. No clean-commit local CI was run because no commit/merge was requested.

Start implementation later with shared edit/hydration fixtures and Basics lifecycle compatibility decisions, then one category at a time. The investigation rejects blanket output clearing, blanket purity, constructor-style rewrites and universal stop cleanup assumptions; it does not silently amend the accepted execution or compatibility decisions.
