# WebGL Textures authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed the 40 registrations in [gltextures.js](../../src/nodes/gltextures.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md).

| Area | Finding and compatibility boundary |
|---|---|
| Texture source and preview | The editor dispatches a File to the drop hook. Keep the existing decoded-data overload and saved name, and supersede pending reads on replacement, name changes or removal. Read the optional texture input independently of the name output. Clear stale size and preview data when no source resolves. Keep host repository and filter behavior. |
| Color | Use transient sampled color components and keep the saved fallback. Fill a new texture even when its color matches the last sample. Preserve port names and update order. |
| Downsample | A prior output can be the current input. Hold it until the replacement publishes and release scratch allocations after failures. Preserve passes, precision, mipmaps and last-success behavior for missing inputs. |
| Shader filters, procedural nodes and capture | Keep existing sampler defaults, shader code, execution declarations and modes. Preserve preview opt-in for a regular Canvas2D host. WebGL context restoration, cross-host integration and capture hardware need dedicated fixtures. |

The shared `REUSE` target mode can return a sampled input as the render target. Audit its shader callers together with `glfx.js`; a rendered-pixel fixture should check output identity as well as avoiding framebuffer feedback.

[Public guide](../../docs/guide.md#webgl-textures) [Implementation record](../executions/2026-12-07-webgl-textures-authoring.md)
