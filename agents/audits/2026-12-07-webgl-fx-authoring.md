# WebGL FX authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed Lens, Bokeh, Generic FX and Vigneting in [glfx.js](../../src/nodes/glfx.js), and the shared target callers in [gltextures.js](../../src/nodes/gltextures.js), against the [contributor contracts](../plans/2026-12-06-node-authoring.md).

| Area | Finding and compatibility boundary |
|---|---|
| Texture target selection | Operation, Warp, LUT, Mix, Edges and Matte can select a sampled input as their output. Render into scratch before copying back to the original object. Keep borrowed inputs out of the copy cache when switching modes. |
| Lens, Generic FX, Vigneting and Texture Encode | Their saved reuse mode already takes the copy path. Keep that behavior and protect against feedback when the cached output returns as a sampler. |
| Bokeh | Check all four samplers for aliasing. Keep the prior output available while rendering a replacement. Restore the existing blend and depth state after the pass. |
| Persistence and execution | Preserve registered IDs, ports, control defaults, shader expressions, pass-through and execution modes. Depth of Field remains inactive. The shader graph module is a separate pass. |

[Public guide](../../docs/guide.md#webgl-effects-and-texture-reuse) [Implementation record](../executions/2026-12-07-webgl-fx-authoring.md)
