# Shader integration verification evidence

> **Date** 2026-12-10 · **Kind** execution evidence · **Status** final (bounded) · **Base** `LG/dev` @ `15a53431` and `nunu_litegraph` @ `95cfdb41` plus the uncommitted implementations

[Execution](../../2026-12-10-shader-integration.md) · [Earlier failed restoration evidence](../2026-12-10-node-base-follow-up/README.md)

`snapshot.json` identifies current source/host files and the exact dev/host bundle by SHA-256. It also retains the untouched parallel shader source/probe hashes. A branch name/base commit alone does not identify a dirty implementation.

`context-restored.json` records the simple native red-channel characterization after initial recovery implementation (255 before and after native restoration in WebGL 1 and 2). The permanent `tools/browser/shader-authoring-probe.mjs` then verified the final frozen source with stronger repeated restoration, feedback and ownership checks. The initial characterization is not relabeled as the final multi-case probe.

Reproduce from matching working trees with installed development dependencies:

```sh
# In LiteGraph:
npm run check
npm run check:shaders
node tools/tests/litegl.test.mjs
node tools/tests/shader-graph.test.mjs
# In nunuStudio, after preserving any unrelated work:
npm run sync-litegraph -- --local --source "$LITEGRAPH_CHECKOUT"
npm run test:e2e -- --workers=3 'test/e2e/(litegraph|shader)'
```

Firefox and local subprocess/socket access are required for native checks; `LG_FIREFOX` selects an installed executable. No raw workstation log or private path is needed for these records. The actual host's 142-case run includes material/texture reopen and exported player paths; its count overlaps earlier host runs and must not be summed as unique coverage. Manual UI evidence is described in the execution, separately from automated save/export/reopen acceptance.
