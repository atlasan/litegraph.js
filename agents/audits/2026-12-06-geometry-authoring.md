# Geometry authoring review

> **Date** 2026-12-06 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed the 12 active registrations in [geometry.js](../../src/nodes/geometry.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). The commented Displace and depth-of-field renderer recipes do not register types. [Focused regressions](../../test/geometry-authoring.test.js) supplement the late-registration, catalog and browser suites.

| Node | Evidence and compatibility boundary |
|---|---|
| Points 3D | Regular grids truncate point counts, so the normal buffer is trimmed to match positions. Analytic normal generation now uses plain arithmetic. Preserve sampler distributions, point order and the packed output format. |
| Points to Instances | Replace the LiteGL-only matrix translation helper with the same component writes. Use input identity and orientation for autoupdate invalidation. Retain the output array, multiplication conventions and autoupdate-off behavior. |
| Transform | Preserve indices and supported shared buffers, keep the same affine vertex transform with plain gl-matrix, and invalidate on source replacement. Skip normals for singular matrices and clear stale buffers. Preserve instance multiplication order and reusable output identity. |
| Polygon | Preserve dimensions, winding, port order and its line loop output. Its UV allocation does not implement mapping. Meaningful UV generation needs a documented orientation and separate verification. |
| Extrude | Read upstream identity and the standard revision while accepting the legacy version field. Publish both revision names and retain the established side-wall geometry, offset and cap settings. The cap switches have no existing implementation. |
| Geometry Eval | Gate compilation and execution with the host's script permission, discard invalid compiled bodies and advance the output revision on recompute. Preserve editable code, vertex indexing, disabled pass-through and frame execution settings. |
| Connect Points | Fix the one-extra-edge limit and recompute for unversioned replacement objects. Preserve distance, order and probability semantics. |
| Mesh to Geometry | Rebuild data references after mesh replacement or a version change so absent attributes disappear. Late registration and buffer shapes are exercised without GPU drawing. |
| Geometry to Mesh | Preserve buffer upload behavior. Removal of obsolete GPU buffers and disposal strategy need a dedicated GPU fixture. |
| Mesh Primitive | Preserve primitive IDs, dimensions, subdivisions and cache behavior. Texture and resource behavior require an active GL context. |
| Render Mesh and Render Points | Existing renderers check a module-local camera hook and share host GL state. Host hook access, texture binding and restoration of GL state need an integration contract and a real render fixture. Preserve existing draw behavior here. |

The pass preserves saved type IDs, port names and indices, property keys, conditional registration and execution declarations. [Implementation record](../executions/2026-12-06-geometry-authoring.md)
