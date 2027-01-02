// The headless entry ("@litegraph/litegraph/headless"; build_node/litegraph.headless.cjs and
// build/litegraph.headless.js): the core runtime and the compute node families (basic, events,
// math, math3d, string, logic, objects), without the canvas, DOM and editor modules. It loads,
// validates and runs saved graphs; nothing draws. build.py HEADLESS_EXCLUDED lists what is left out.
// tools/check-types.mjs keeps this list equal to the bundle's runtime exports. Other types:
// `import type { ... } from "@litegraph/litegraph"` (type-only, so nothing more is loaded).
import type { LiteGraphClass, LGraphCanvas, DragAndScale, ContextMenu, RenderLink, LinkRouterRegistry, LinkStyleRegistry } from './litegraph.cjs';
export {
    CallbackHandler, CommandRegistry, DEFAULT_GESTURES, EVENT_DROP_REASONS, ExecutionDebugger, ExecutionEngine, ExecutionState, ExecutionTrace,
    ExtensionRegistry, FixedStepper, GESTURE_GROUPS, GestureTable, GraphDiagnostics, GraphInput, GraphLoader, GraphOutput, InvalidData, InvalidDataError,
    KeybindingRegistry, LEGACY_EXECUTION_FLAGS, LGraph, LGraphEvent, LGraphEventTarget, LGraphGroup, LGraphNode,
    LLink, LayoutRegistry, LibraryManager, ListenerList, LiteGraphClass, MenuRegistry, NamedEvents, NodeDefinitions, NodeFunction, NodePalette, NodeProfiles,
    NodeSearch, NodeSearchUsage, OperatorFamily, OperatorNode, PackRegistry, ReferenceKinds, Reroute, RerouteNode, SettingsRegistry, StepPacer, Subgraph, SubgraphDefs,
    ValueTypeRegistry, evaluateMathExpression, getGlobalObject, getGlobalVariable, getRuntime, installHooks,
    isBrowser, isBun, isNode, isRerouteNode, renderGestureTable, setGlobalVariable,
} from './litegraph.cjs';
/**
 * LiteGraph as the headless bundle sets it up. The canvas-side members are null unless another
 * bundle in the same realm set them first (all bundles share one LiteGraph). Widgets stay plain value
 * objects (`widget_types` is empty) and `registerWidgetType` registers nothing.
 */
export type HeadlessLiteGraph = Omit<LiteGraphClass, 'LGraphCanvas' | 'DragAndScale' | 'ContextMenu' | 'RenderLink' | 'linkRouters' | 'linkStyles'> & {
    LGraphCanvas: typeof LGraphCanvas | null;
    DragAndScale: typeof DragAndScale | null;
    ContextMenu: typeof ContextMenu | null;
    RenderLink?: typeof RenderLink;
    linkRouters?: LinkRouterRegistry;
    linkStyles?: LinkStyleRegistry;
};
export declare const LiteGraph: HeadlessLiteGraph;
