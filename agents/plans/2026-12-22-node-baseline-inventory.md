# Node baseline inventory and proposed pack coverage

> **Date** 2026-12-22 · **Kind** plan · **Status** accepted · **Base** `LG/dev` @ `6453dd20`

Part of the [node baseline and pack authoring plan](2026-12-22-node-baseline.md). Use this as the planning inventory for the all-node review. The family assignments and new nodes below are proposals. Retain every existing saved type until its replacement and compatibility path have been verified.

## What the inventory covers

The original planning snapshot at `ec5b93c4` contained 273 types in 25 packs plus two support packs. Nine definitions supplied usage, one supplied search aliases and none declared nonempty slots. The integration branch has since added `Reroute` and `widget/color`. All 273 original IDs remain in their original packs.

At `6453dd20`, the tracked and freshly built full Node.js bundles each register **275 types in 25 packs** plus two support packs. The IDs and pack assignments match. Of these definitions, 202 include usage, two supply search aliases and 36 supply keywords. None declares nonempty inputs or outputs before construction. Nodes still create slots at runtime.

**Reproduce the counts.** From a clean checkout run `bun run build` (or `npm run build`) for current sources. The following probe uses the local build when present and otherwise the tracked snapshot. For the historical comparison, run it against each named commit before building.

```sh
node --input-type=module <<'JS'
import { loadCatalog } from './tools/node-reference.mjs'
const { LiteGraph } = await loadCatalog()
const defs = LiteGraph.listNodeDefinitions()
const packs = LiteGraph.packs.describe()
console.log({
  types: defs.length,
  manifests: packs.length,
  withTypes: packs.filter(p => p.types.length).length,
  usage: defs.filter(d => d.usage).length,
  aliases: defs.filter(d => d.search_aliases?.length).length,
  keywords: defs.filter(d => d.keywords?.length).length,
  slots: defs.filter(d => d.inputs?.length || d.outputs?.length).length
})
for (const pack of packs) console.log(pack.id, pack.types)
JS
```

**Review each type.** Track existing ID, source, owning pack, proposed home, visibility, supported hosts, dependencies, execution modes, old behavior, target behavior, examples, migration and test status. Choose keep, improve, move with compatibility, derive, or deprecate with a replacement. Explain every exclusion. Count dynamic registrations by family and fixture, separate from fixed IDs.

## Proposed Essential catalog

These are user-facing names. Reuse an existing implementation where it meets the contract. Add dedicated types for the common variants below, keep general nodes configurable and reserve presets for uncommon combinations. The acceptance example in each family is a minimum check.

### Values and conversion

- **Build on** Number, Boolean, String, Object, Array, Data, Variable, Cast, To Number, To String and JSON Parse. Add Null, Type Of, Is Defined, Is Null, Is Valid, Coalesce, To Boolean and JSON Stringify.
- **Check** that `0`, `false` and empty text survive conversions and fallback checks. Distinguish an absent value from JSON `null`. Preserve precision, step and bounds in Number after editing and reopening. Test negative numbers and old numeric strings.

### Arithmetic and comparisons

- **Keep** Operation, Compare, Condition, Trigonometry, Clamp, Range, Random, Absolute, Floor, Fraction, Scale, Lerp and Accumulate. Expose familiar names such as Remap for Range when the behavior matches.
- **Derive** Add, Subtract, Multiply, Divide, Modulo, Power, Minimum, Maximum, Increment, Decrement, Negate, Equal, Not Equal, Less Than, Less Than or Equal, Greater Than, Greater Than or Equal, Sine, Cosine and Tangent. Fill gaps with Round, Ceiling, Square Root, Sign, Normalize and In Range.
- **Check** the output type, operand order, negative values, division by zero, reversed limits, equal range endpoints and radians. Propose 0 for additive operands and 1 for factors and divisors. Test disconnected, wired and restored values. Preserve collection behavior on Operation.

### Logic and control flow

- **Build on** AND, OR, NOT, Compare Boolean, Select, If, Switch, Sequence, For, For Each and While. Add XOR, All, Any and a two-way value Select when the existing selector cannot cover it directly.
- **Check** truth tables, dynamic input ordering, empty lists, early exit, bounds and branch exclusivity. Distinguish selecting a value from triggering an event. Exercise existing execution models and nested subgraphs.

### Text

- **Build on** Compare, Concatenate, Contains, Split, Uppercase, To Fixed and To Table. Add Lowercase, Trim, Join, Replace, Starts With, Ends With, Index Of, Slice and Format. Make Length discoverable from text and array searches.
- **Check** that splitting and joining preserve empty fields, Unicode text and literal delimiters. Document index units, missing placeholders and whether Replace affects one or all matches. Show separators and format strings inline.

### Lists and tables

- **Build on** Array, Length, Get Item, Set Item, Append and Table Cell. Add Make List with dynamic inputs, Insert, Remove At, Slice, Concat, Includes, Index Of, Reverse, Sort, First, Last, Filter by Field and Pluck Field.
- **Check** empty lists, missing fields, out-of-bounds indices, numeric versus text sort and row/column order. Prefer fresh results for new transformations. Label nodes that mutate their input and preserve existing mutation behavior in older graphs.

### Objects and structured data

- **Build on** Get Property, Set Property, Keys, Merge and property inspection. Add Make Object, Has Key, Values, Entries, Remove Key and Get Path. Keep invocation, evaluation and host-specific editors in separate opt-in packs.
- **Check** missing versus present-but-empty fields, merge order, own properties and nested paths. Avoid invoking getters during preview. Show which operations return copies. Exercise the data workflow with ordinary JSON and no custom script.

### Events, time and state

- **Build on** Trigger, Branch, Sequence, Wait All, Stepper, Filter, Counter, Delay, Timer, Semaphore, Once, Switch, Time, Variable and Store. Add Change, Rising Edge, Falling Edge, Toggle State, Previous Value, Debounce and Throttle. Cover reset through named actions where appropriate.
- **Check** first emission, retriggering, ordering, cancellation, pause, restart, removal and restoration. Publish data before firing its event. State belongs to each instance unless a node explicitly documents shared storage. Specify time units in labels and tooltips.

### Graphs and inspection

- **Keep** Subgraph, Graph Input, Graph Output, Function, Watch, Log and data inspection. Add a reasoned Fallback and Assert where the existing nodes cannot report validation results. Keep graph interface nodes in their valid editing context.
- **Check** nested graph inputs, linked instances, optional slots, port rename and reorder, shared definitions, independent state and round trips. Watch should explain an invalid value without changing it. Keep core inspection useful without a browser.

## Proposed Extended and optional packs

**Extended, visible by default.** Group smoothing, noise, interpolation helpers, statistics, vector and matrix math, quaternions, extra collection tools, advanced formatting and ordinary editor widgets by task. Check vector dimensions, interpolation endpoints, widget constraints, keyboard access and layout at different zoom levels. Gate dependent features by available libraries.

**Specialist, opt-in.** Split mixed packs by actual needs. File and download, browser dialogs, DOM, graphics, canvas, WebGL, geometry, shaders, device input, audio, MIDI, networking, scripting, external libraries, reflection, system and process nodes must declare their host requirements. Preserve old IDs even if ownership changes.

- **Media and devices.** Test missing devices, denied permissions, interrupted streams and cleanup. Verify DOM listeners are removed. A catalog preview must not acquire a device or create a live connection.
- **Graphics and 3D.** Cover missing and late GL availability, texture size and format, shader errors, context loss and resource cleanup. Use a real supported host for rendering checks and mark untested hardware explicitly.
- **Network and system.** Use isolated doubles or local fixtures for timeouts, retry, cancellation, invalid payloads and blocked access. Keep scripts, external libraries and privileged actions behind existing host and runner restrictions. Do not execute side effects while indexing.

**Demo, development and compatibility.** Separate teaching examples from stress tests, fixtures, experiments and legacy entry points. Give temporary types an owner, purpose and removal condition. Keep fixture packs out of normal builds and menus. Load examples with their declared dependencies subject to host permission.

## Types outside the measured list

- [`apps/editor/js/demos.js`](../../apps/editor/js/demos.js) registers nine `features/*` nodes in the hidden `litegraph/editor-demos` pack. Separate widget, shape, slot and property teaching examples from large-editor and many-slot stress cases. Four names overlap `upstream-demo-nodes.js`. Test the legacy editor separately and preserve existing example IDs.
- [`src/nodes/device.js`](../../src/nodes/device.js) and [`src/nodes/libraries/osc.js`](../../src/nodes/libraries/osc.js) add device and browser OSC types. [`src/nodes/threejs.js`](../../src/nodes/threejs.js) contains 21 registration sites. Audit the debug editor, dependency readiness, inheritance and ownership before claiming support.
- [`src/nodes/geometry.js`](../../src/nodes/geometry.js) conditionally registers To Geometry, To Mesh, Render Mesh, Mesh Primitive and Render Points with LiteGL. Test early and late registration. Exclude commented prototypes from counts.
- [`src/nodes/nodejs_only/nodejs_mysql.js`](../../src/nodes/nodejs_only/nodejs_mysql.js) contains six registrations outside the standard Node.js bundle. Classify them as source-only pending an explicit dependency, compatibility and support review. The baseline does not implicitly ship them.
- Track generated subgraph and imported placeholder types by producer. Check [`src/extensions/comfy_interop.js`](../../src/extensions/comfy_interop.js), app fixtures, test helpers and examples. Preserve imported unknown data without promoting placeholders to general search results.

## Measured registration list by pack

The IDs below are from the tracked bundle at `6453dd20`, including historical case and spelling. Use them as the reconciliation checklist for new assignments.

### litegraph/core · 5

`Reroute`, `graph/function`, `graph/input`, `graph/output`, `graph/subgraph`

### litegraph/basic · 25

`basic/CompareValues`, `basic/alert`, `basic/array`, `basic/array[]`, `basic/array_append`, `basic/array_length`, `basic/boolean`, `basic/cast`, `basic/console`, `basic/const`, `basic/data`, `basic/download`, `basic/empty`, `basic/file`, `basic/jsonparse`, `basic/length`, `basic/not`, `basic/object`, `basic/script`, `basic/set_array`, `basic/string`, `basic/table[][]`, `basic/time`, `basic/variable`, `basic/watch`

### litegraph/events · 14

`basic/data_store`, `events/branch`, `events/counter`, `events/delay`, `events/filter`, `events/log`, `events/once`, `events/semaphore`, `events/sequence`, `events/stepper`, `events/switch`, `events/timer`, `events/trigger`, `events/waitAll`

### litegraph/interface · 11

`widget/button`, `widget/color`, `widget/combo`, `widget/hslider`, `widget/internal_slider`, `widget/knob`, `widget/number`, `widget/panel`, `widget/progress`, `widget/text`, `widget/toggle`

### litegraph/input · 1

`input/gamepad`

### litegraph/math · 30

`math/abs`, `math/accumulate`, `math/average`, `math/branch`, `math/bypass`, `math/clamp`, `math/compare`, `math/condition`, `math/converter`, `math/floor`, `math/formula`, `math/frac`, `math/gate`, `math/lerp`, `math/noise`, `math/operation`, `math/rand`, `math/range`, `math/scale`, `math/smoothstep`, `math/spikes`, `math/tendTo`, `math/to_number`, `math/trigonometry`, `math3d/vec2-to-xy`, `math3d/vec3-to-xyz`, `math3d/vec4-to-xyzw`, `math3d/xy-to-vec2`, `math3d/xyz-to-vec3`, `math3d/xyzw-to-vec4`

### litegraph/math3d · 15

`math3d/euler_to_quat`, `math3d/mat4`, `math3d/mult-quat`, `math3d/operation`, `math3d/quat-slerp`, `math3d/quat_to_euler`, `math3d/quaternion`, `math3d/remap_range`, `math3d/rotate_vec3`, `math3d/rotation`, `math3d/vec3-dot`, `math3d/vec3-length`, `math3d/vec3-lerp`, `math3d/vec3-normalize`, `math3d/vec3-scale`

### litegraph/strings · 8

`string/compare`, `string/concatenate`, `string/contains`, `string/split`, `string/toFixed`, `string/toString`, `string/toTable`, `string/toUpperCase`

### litegraph/logic · 10

`logic/AND`, `logic/CompareBool`, `logic/CycleFOR`, `logic/CycleForEach`, `logic/CycleWHILE`, `logic/IF`, `logic/NOT`, `logic/OR`, `logic/selector`, `logic/sequence`

### litegraph/graphics · 11

`color/palette`, `graphics/canvas`, `graphics/cropImage`, `graphics/drawImage`, `graphics/drawRectangle`, `graphics/frame`, `graphics/image`, `graphics/imagefade`, `graphics/plot`, `graphics/video`, `graphics/webcam`

### litegraph/gltextures · 40

`texture/LUT`, `texture/average`, `texture/blur`, `texture/canvas2D`, `texture/channelsTexture`, `texture/color`, `texture/copy`, `texture/cubemapToTexture2D`, `texture/curve`, `texture/depth_range`, `texture/downsample`, `texture/edges`, `texture/encode`, `texture/exposition`, `texture/fromdata`, `texture/glow`, `texture/gradient`, `texture/imageToTexture`, `texture/kuwahara`, `texture/lensfx`, `texture/linear_avg_smooth`, `texture/linear_depth`, `texture/matte`, `texture/minmax`, `texture/mix`, `texture/operation`, `texture/perlin`, `texture/preview`, `texture/resize`, `texture/save`, `texture/scaleOffset`, `texture/shader`, `texture/temporal_smooth`, `texture/texture`, `texture/textureChannels`, `texture/tonemapping`, `texture/toviewport`, `texture/warp`, `texture/webcam`, `texture/xDoG`

### litegraph/glshaders · 17

`shader::const/const`, `shader::const/vec2`, `shader::const/vec3`, `shader::const/vec4`, `shader::input/attribute`, `shader::input/rand`, `shader::input/time`, `shader::input/uniform`, `shader::math/dither`, `shader::math/func`, `shader::math/noise`, `shader::math/operation`, `shader::math/remap`, `shader::output/fragcolor`, `shader::texture/sampler2D`, `shader::utils/snippet`, `texture/shaderGraph`

### litegraph/geometry · 7

`geometry/connectPoints`, `geometry/eval`, `geometry/extrude`, `geometry/points3D`, `geometry/points_to_instances`, `geometry/polygon`, `geometry/transform`

### litegraph/glfx · 4

`fx/bokeh`, `fx/generic`, `fx/lens`, `fx/vigneting`

### litegraph/midi · 12

`midi/cc`, `midi/event`, `midi/filter`, `midi/fromFile`, `midi/generator`, `midi/input`, `midi/keys`, `midi/output`, `midi/play`, `midi/quantize`, `midi/show`, `midi/transpose`

### litegraph/audio · 15

`audio/adsr`, `audio/analyser`, `audio/biquadfilter`, `audio/convolver`, `audio/delay`, `audio/destination`, `audio/dynamicsCompressor`, `audio/gain`, `audio/media_source`, `audio/mixer`, `audio/oscillator`, `audio/script`, `audio/signal`, `audio/source`, `audio/visualization`

### litegraph/network · 3

`network/httprequest`, `network/webrtc`, `network/websocket`

### litegraph/objects · 10

`objects/evaluate`, `objects/event_function`, `objects/get_property`, `objects/json_editor`, `objects/merge_objects`, `objects/method_widget`, `objects/object_keys`, `objects/properties`, `objects/property_widget`, `objects/set_property`

### litegraph/libraries · 4

`libraries/load`, `libraries/register`, `libraries/search_CDN_lib`, `libraries/selector`

### litegraph/html · 12

`html/append_child`, `html/apply_element_css`, `html/create_element`, `html/dom_selector`, `html/dom_selector_all`, `html/element_value`, `html/element_value_set`, `html/event_listener`, `html/event_listener_remove`, `html/json_viewer`, `html/node_html`, `html/remove_element`

### litegraph/watch · 0

Support for Watch displays.

### litegraph/meta · 2

`litegraph/graph`, `litegraph/litegraph`

### litegraph/socketio · 1

`network/socketio`

### litegraph/others · 0

Default suggestions for compatible wire types.

### litegraph/nodejs-network · 5

`network/server/osc`, `network/server/osc_bridge`, `network/server/socketio`, `network/server/udp`, `network/server/websocket`

### litegraph/nodejs-process · 1

`sys/processInfo`

### litegraph/nodejs-sys · 12

`sys/fileDelete`, `sys/fileExists`, `sys/fileList`, `sys/fileRead`, `sys/fileWrite`, `sys/info`, `sys/log`, `sys/processControl`, `sys/processList`, `sys/runCommand`, `sys/serviceList`, `sys/serviceManager`

## Reconciliation

**Completion check.** Reconcile each list against the fresh browser, Node.js, classic and core entries. Record source-only, conditional, generated and fixture registrations separately. Each production type needs an owner, a verified contract, a useful usage example and a compatibility result.
