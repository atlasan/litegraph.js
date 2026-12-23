# Native shader resource lifecycle follow-up

> **Date** 2026-12-10 · **Kind** plan · **Status** proposed · **Base** `LG/dev` @ `15a53431`; parallel shader snapshot identified in [evidence](../executions/evidence/2026-12-10-node-base-follow-up/shader-snapshot.json)

The compatibility pass reproduced an existing native LiteGL restoration gap in both the integrated implementation and the parallel shader candidate. A constant shader renders red=255 before `WEBGL_lose_context`, then red=0 after native restoration on the same context in both WebGL 1 and 2. See the [bounded native probe and results](../executions/evidence/2026-12-10-node-base-follow-up/README.md). This is separate from successful shader schema/codegen and normal-context pixel checks; host material acceptance does not erase it.

## Ownership evidence

`LGShaderContext.getShader` caches a program by graph version and `shader.gl === globalThis.gl`. `LGraphShaderGraph.onExecute` similarly reuses its output texture when dimensions/format/type/context identity match. Same-object native restoration invalidates handles without changing those comparisons. `vendor/litegl.js` records context loss but has no corresponding restoration rebuild in the inspected wrapper. Screen quads, temporary framebuffers and default sampler textures also belong to context caches. Resetting only the shader program cannot establish complete recovery.

The shader graph node/context also lack an explicit owned-program/texture disposal path. That is an ownership audit finding, not a measured count of leaked native GPU bytes. A texture already passed to another node may still be borrowed there; removal policy must account for shared references rather than deleting arbitrary input textures.

## Bounded implementation proposal

1. Specify the native GL owner and restoration epoch. The owner rebuilds context caches and reuploads/reacquires external inputs; graph nodes must not install competing global restoration listeners or decide host renderer lifetime.
2. Add category-local owned shader/output-resource invalidation tied to that epoch. Keep saved graph JSON, dynamic ports, source names and uniforms unchanged. Preserve host codegen contexts that never own GL programs.
3. Release only node/context-owned handles on replacement/removal, once. Never dispose borrowed input textures or a host's supplied GL context. Preserve existing output texture identity within an uninterrupted context where feedback workflows depend on it.
4. Check native WebGL 1/2: loss during drawing, restoration on the same object, a new context object, repeated restore/remove, failed compile recovery and feedback sampling. Spy on handle deletion/rebuild in controlled tests and keep native pixel readback as separate acceptance.
5. Re-run nunuStudio and WebGLStudio relevant fixtures after changing ownership. Their three.js/LiteGL adapters and context caches have different responsibilities; no universal node superclass is required.

## Disposition

Keep the parallel shader work intact and identify it by source hash. Do not equate its normal-context acceptance with restoration/disposal approval, silently merge it, or remove production host workarounds on that basis. This follow-up does not reopen NBC-1/2's security or stale-peer fixes, and adds no blanket retention/session setting. It supplies the concrete remaining GPU work instead of folding a cross-context resource rewrite into metadata compatibility.
