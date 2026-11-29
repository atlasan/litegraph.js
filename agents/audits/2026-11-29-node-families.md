# 0.18.1 built-in node family review

Reviewed the release worktree based on `6a4448e6`. The source inventory counts explicit registrations in each module, including wrapped functions and shader factory registrations. Runtime availability depends on the selected bundle and host libraries. The [base node ledger](../plans/2026-11-29-input-widgets.md#base-pack-audit) covers the 25 base nodes individually.

| Source under `src/nodes/` | Types | Port, execution and host considerations |
|---|---:|---|
| base | 25 | Constants own their values and computed outputs. Watches and polymorphic data routes accept arbitrary payloads. Preserve the console sink. |
| events | 14 | Sequence grows through the connection hook. Action and event ports carry dispatch and payloads. The log node deliberately prints events. |
| math | 30 | Operation accepts scalar, array and object A. B has a scalar default. The operator determines the computed output. Compare also needs separate local and linked operands. |
| math3d | 15 | Scalar blend factors and the degrees/angle alias need explicit associations. Quaternion operations depend on gl-matrix. |
| logic | 10 | Boolean/selection results come from execution. Branch, loop and other action ports retain dispatch order. |
| strings | 8 | Wrapped string functions derive ports from their signatures. Their outputs come from the underlying function. |
| interface | 10 | Native controls retain callbacks, property ownership and display position. Buttons dispatch actions. |
| objects | 10 | Dynamic object paths and returned values retain polymorphic types. Action payloads can be objects. |
| html | 12 | Element handles are host objects. Create-element takes independent content, class and ID, and the listener attaches through its event action. |
| graphics | 11 | Image, canvas and webcam handles come from the browser. Media access errors are warnings. |
| geometry | 12 | Points3D radius is a numeric input with a local property. Zero is a valid generated radius. Geometry and point buffers are computed. |
| gltextures | 40 | Textures and framebuffers require a GL context. Parameter sockets can have scalar values. GPU outputs retain their concrete resource types. |
| glshaders | 18 | Includes shaderGraph and 17 shader factory registrations. Nested graph expressions select type and GLSL output at compile time. |
| glfx | 4 | Shader effects produce textures and expose numeric effect parameters. |
| threejs | 21 | Debug-editor optional host. Scene, mesh and vector handles depend on Three.js. Native URL and interpolation slots have local fallbacks. |
| audio | 15 | Web Audio routing connects live audio nodes. Media and sample acquisition failures are visible. Connection details and callbacks use trace level. |
| midi | 12 | MIDI event and action slots drive device I/O. Connection messages use trace level. |
| input | 1 | Gamepad samples browser-supplied state. Its event output remains separate from data. |
| device | 2 | Optional browser orientation and browser-info sources. Permission failures go through the diagnostic threshold. |
| network | 3 | WebSocket, HTTP and WebRTC depend on external endpoints. Message traces and error records use separate severities. |
| libraries | 4 | Library names and URLs are local-or-linked values. Library registration and loading remain actions. |
| libraries/socketio | 1 | Socket.IO exchanges message payloads and events. Detail logging requires trace. |
| libraries/osc | 1 | Optional OSC browser bridge. Address and message have local properties and data inputs. SEND is an action. |
| litegraph_nodes | 2 | Node-introspection and graph actions work with graph-owned entities. |
| nodejs_only/nodejs_network | 5 | Server sockets and OSC depend on Node.js. Received values and event outlets retain separate roles. |
| nodejs_only/nodejs_sys | 12 | Filesystem and process I/O use Node.js. The explicit user log action keeps its console sink. |
| nodejs_only/process | 1 | Produces process information in the Node.js host. |
| core (`../litegraph.js`) | 4 | Graph input, output, function and subgraph are built in. Promoted widgets must preserve inner property and slot ownership. |
| watch, others | 0 | Extend the watch display and register connection suggestions. |
| libraries/udp, nodejs_only/nodejs_mysql | 0, 6 | Standalone UDP helper and unbundled SQL prototype. SQL classes declare their own data and action ports. |

## Findings and verification

- A normal graph opening exposed diagnostics only on the debug page. The release now reports recovered links, missing node IDs/types and rejected documents through the existing logging threshold. Detailed payloads require trace. The explicit log nodes retain their observable behavior.
- `html/create_element` previously copied its class into its content. The jsdom regression creates a div with different markup, ID and class, then checks all three on its output.
- `math3d/vec3-lerp` used a vector declaration for a scalar multiplier. Fresh nodes now accept a numeric factor at the original index. Rotation's degrees port reads its angle property when disconnected. Scale and quaternion interpolation propagate a connected nullish factor.
- `geometry/points3D` previously substituted its local radius for a connected zero. The generator now retains zero and clears its outputs for a connected nullish radius.
- The marker in audio visualization, effective source rate and gain, Web Audio controls, event delay and stepper, library lookup values, and UI display values previously retained incoming values or failed to restore the local setting. The shared readers preserve local state. Toggle, progress and text keep their native unnamed input. The regression exposes the toggle value, connects it, sends undefined, disconnects and checks its local value and original slot count.
- The catalog gate constructs each shipped type, resolves its automatic editors and compares its port order, links, persisted properties and widget order with its initial layout. It also checks reference metadata against each registered definition. The catalog uses jsdom, Web Audio and WebGL stand-ins. Device acquisition, hardware rendering and live network peers require their corresponding hosts.
- The [binding review](../plans/2026-11-29-automatic-input-widget-review.md) and fixtures for native math outputs, old documents, promoted subgraphs and menu/canvas widgets cover binding behavior. A constructor/metadata pass alone cannot exercise a device or external service.

- The GL parameter pass removed writes from wired values into saved color, transform, blend, exposure, luminance and blur parameters. The exposure regression exercises the shader uniform at zero, wired undefined and the restored local setting. Three.js transform interpolation has a host-adapter regression for its historical uppercase T socket.
