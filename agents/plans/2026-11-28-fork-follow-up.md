# Fork follow-up roadmap cards

> **Date** 2026-11-28 · **Kind** plan · **Status** 0.18 regression checks passed on the working tree, later cards proposed · **Base** `LG/dev_release_0.18.0` @ `69385a3e`

The [fork comparison](../memories/research/ecosystem-study/2026-11-28-fork-reuse-and-compatibility.md) supplies the evidence. The 0.18 work covers regressions in existing authoring features. The [release pipeline](2026-11-27-pipeline-priority-review.md) still tracks the native Windows and macOS launcher checks and full local CI on the exact candidate. Create the release tag only after explicit approval.

## 0.18 release candidate

| Order | Card | Acceptance |
| --- | --- | --- |
| 1 | **Shared reroute reconnect** | Reconnect one branch of a shared route. Keep the sibling endpoint, shared reroute and branch-specific parent chain. Restore the previous endpoint and route with one undo. Reopen the saved edit and verify the moved endpoint and the same route. Cover both the connector and the modern editor's Shift-drag gesture. [Connector fixture](../../test/link-connector.test.js), [editor smoke](../../tools/browser/smoke.mjs). |
| 2 | **Linked subgraph port identity** | Rename and reorder exposed inputs and outputs, and commit the definition to two linked instances. Preserve stable port IDs, outside wire endpoints, promoted widget values specific to each instance and the resulting outputs. Reopen the definitions-format document and repeat the assertions. [Regression fixture](../../test/subgraph-promotion.test.js). |
| 3 | **Repeat release validation** | Run the working-tree check during development, then run full local CI on the committed candidate before release review. Keep ComfyUI fixture compatibility offline and record the schema count and content-difference count. Use the WebGLStudio fixture as an optional check when classic output changes. [CI commands](../../docs/development.md#local-ci), [ecosystem checks](../../docs/ecosystem.md#optional-checks). |

## Working-tree results

- The connector and Firefox editor checks preserved both reroute chains across reconnect, undo and reopen.
- The linked-subgraph check reproduced a value reset when a promoted input was renamed. The implementation now matches promoted values by interface slot ID. Both instances retained their links, distinct control values and computed outputs after reopen.
- `npm run check` passed with 1,162 Jest tests, 177 integration tests, 15 Firefox smoke checks and five browser/Node execution parity cases. The offline ComfyUI probes passed 79/79 cases and reported zero differences in the fields checked across 41 files.
- WebGLStudio passed all six code, shader and integration suites across both runtimes. The captured results matched, including painted tiles and ridged ceramic samples through edit, reopen and export.
- Full local CI on the committed candidate, native launcher smoke tests and tag approval are still open.

## After 0.18

| Priority | Card | First deliverable and acceptance |
| --- | --- | --- |
| 1, next editor track | **DOM widget lifecycle** | Prototype one rich text or select control in the modern editor, with a canvas fallback. Verify focus and clipping through pan/zoom, saved and effective linked values, and cleanup after node removal or graph replacement. Open two canvases to prove that widget elements and listeners belong to the right editor. Use lenML as a design reference. |
| 1, parallel flow track | **Report stale link endpoints** | Review the existing loader, link validator and execution diagnostics first. Expose a focused diagnostic carrying the node ID and port, then test a malformed saved link and a valid numeric flow. Characterize a separate event/feedback trace before broadening the contract. Use the litegraph-fp probe as the comparison fixture. |
| 2, compatibility track | **Broaden reroute interchange** | Continue GRP-07 with fixtures for old Reroute nodes, floating branches and reroutes inside subgraphs in ComfyUI 0.4 and 1.0. Record topology and field fidelity independently of Atlasan's editor gesture checks. Carry forward the current offline fixture baseline. |
| 2, parallel host track | **One shared 3D behavior fixture** | Run the same saved parameter-and-event flow in WebGLStudio and nunuStudio, verify ordered effects across save/reopen and playback, and retain each host's existing harness. Extend host coverage under the [3D integration plan](2026-11-27-legacy-projects-and-editor-integration.md). |
| 3, packaging track | **Compare build entry contracts** | Use the LiteGraph-TSX build as a reference when revising tooling after the additive headless entry. Verify ESM import, CommonJS require, type consumers and one classic-script registration case against the current package. Include the WebGLStudio host fixture before changing classic output. |

No new fork dependencies are needed for these cards. Use the existing [source provenance rules](../../AGENTS.md#rules) if a card graduates to source adaptation.
