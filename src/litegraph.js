import { LLink } from "./llink.js";
import { LGraph } from "./lgraph.js";
import { LGraphNode } from "./lgraphnode.js";
import { LGraphGroup } from "./lgraphgroup.js";
import { LGraphCanvas } from "./lgraphcanvas.js";
import { Subgraph, GraphInput, GraphOutput, NodeFunction } from "./subgraph.js";
import { RerouteNode } from "./reroutenode.js";
import { SubgraphDefs } from "./subgraphdefs.js";
import { GraphLoader } from "./graphloader.js";
import { DragAndScale } from "./dragandscale.js";
import { ContextMenu } from "./contextmenu.js";
import { CallbackHandler, installHooks } from "./callbackhandler.js";
import { LGraphEventTarget, ListenerList } from "./eventtarget.js";
import { getGlobalObject, setGlobalVariable, getGlobalVariable, isBrowser, isNode, isBun, getRuntime } from './global.js';
import { LibraryManager } from "./librarymanager.js";
import { CommandRegistry } from "./commands.js";
import { KeybindingRegistry } from "./keybindings.js";
import { SettingsRegistry } from "./settings.js";
import { ExtensionRegistry } from "./extensionregistry.js";
import { MenuRegistry } from "./menus.js";
import { BaseWidget, defaultWidgetTypes } from "./widgets.js";
import { ValueTypeRegistry } from "./valuetypes.js";
import { PanelBuilder, defaultPanelEditors } from "./panels.js";
import { NodeSearch } from "./nodesearch.js";
import { PackRegistry } from "./packs.js";
import { ReferenceKinds } from "./references.js";
import { NodeDefinitions } from "./nodedefs.js";
import { OperatorFamily, OperatorNode } from "./operators.js";
import { NodeProfiles } from "./profiles.js";
import { ExecutionState } from "./executionstate.js";
import { ExecutionTrace } from "./executiontrace.js";
import { ExecutionDebugger } from "./executiondebugger.js";
import { ExecutionEngine, FixedStepper } from "./execution.js";
import { StepPacer } from "./steppacer.js";
import { LinkRouterRegistry, LinkStyleRegistry, RenderLink } from "./linkrender.js";
import { LayoutRegistry } from "./layout.js";
import { NodePalette } from "./palette.js";

/** read once: in Node the global is a getter, and every node turn asks for the time */
const monotonicClock = typeof performance !== "undefined" && typeof performance.now === "function" ? performance : null;

/**
 * @class LiteGraph
 *
 * @NOTE:
 * Try to avoid adding things to this class.
 * https://dzone.com/articles/singleton-anti-pattern
 */

/**
 * Node badges: small labels drawn in node title bars. Providers return a badge (or an array, or
 * null) for a node: `{text, fgColor?, bgColor?}`. Nodes may also list their own in `node.badges`.
 */
function createNodeBadgeRegistry() {
    const providers = new Set();
    return {
        /** @returns {() => void} disposer */
        register(provider) {
            if (typeof provider !== "function") throw new TypeError("badge provider must be a function");
            providers.add(provider);
            return () => providers.delete(provider);
        },
        /** badges for a node: its own (`node.badges`, entries may be functions of the node), then the providers' */
        collect(node) {
            const badges = [];
            const add = (value) => {
                for (const badge of Array.isArray(value) ? value : [value]) {
                    if (badge && typeof badge === "object" && badge.text !== undefined && badge.text !== "") badges.push(badge);
                }
            };
            for (const entry of node?.badges ?? []) {
                try { add(typeof entry === "function" ? entry(node) : entry); } catch (error) { console.error?.("node badge failed", error); }
            }
            for (const provider of providers) {
                try { add(provider(node)); } catch (error) { console.error?.("node badge provider failed", error); }
            }
            return badges;
        },
    };
}

/** the meta of a definition without host metadata (B1) */
const EMPTY_META = Object.freeze({});

/** built-in runtime capabilities (B2), registered like host ones */
const BUILTIN_CAPABILITIES = [
    { name: "browser", description: "a web browser", probe: () => isBrowser() },
    { name: "node", description: "Node.js or Bun", probe: () => isNode() || isBun() },
    { name: "sys", description: "system access (files, processes): Node.js or Bun", probe: () => isNode() || isBun() },
    { name: "dom", description: "a DOM document", probe: () => typeof document !== "undefined" && !!document?.createElement },
    { name: "webgl", description: "WebGL", probe: () => typeof WebGLRenderingContext !== "undefined" || typeof WebGL2RenderingContext !== "undefined" },
    { name: "audio", description: "Web Audio", probe: () => typeof AudioContext !== "undefined" || typeof globalThis.webkitAudioContext !== "undefined" },
    { name: "midi", description: "Web MIDI", probe: () => typeof navigator !== "undefined" && typeof navigator.requestMIDIAccess === "function" },
    { name: "network", description: "network requests", probe: () => true },
];

export class LiteGraphClass {

    VERSION = "0.18.3-rc.7";
    /** numeric graph-document schema version written by LGraph.serialize (LiteGraph 0.4 layout, array links) */
    SERIALIZATION_VERSION = 0.4;
    /** size canvases for window.devicePixelRatio in LGraphCanvas.resize */
    canvas_high_dpi = true;

    LLink = null; //LLink;
    LGraph = null; //LGraph;
    LGraphNode = null; //LGraphNode;
    LGraphGroup = null; //LGraphGroup;
    LGraphCanvas = null; //LGraphCanvas;
    Subgraph = null; //Subgraph;
    GraphInput = null; //GraphInput;
    GraphOutput = null; //GraphOutput;
    DragAndScale = null; //DragAndScale;
    ContextMenuClass = null; //ContextMenuClass;
    ContextMenu = null;
    // ContextMenu = function(){ return new ContextMenuClass(...arguments); };
    CallbackHandler = null; //CallbackHandler;
    OperatorFamily = null; //OperatorFamily;
    OperatorNode = null; //OperatorNode;

    CANVAS_GRID_SIZE = 10;
    NODE_TITLE_HEIGHT = 30;
    NODE_TITLE_TEXT_Y = 20;
    NODE_SLOT_HEIGHT = 20;
    NODE_WIDGET_HEIGHT = 20;
    NODE_WIDTH = 140;
    NODE_MIN_WIDTH = 50;
    NODE_MIN_SIZE = [50, 0];
    NODE_COLLAPSED_RADIUS = 10;
    NODE_COLLAPSED_WIDTH = 80;
    NODE_TITLE_COLOR = "#999";
    NODE_SELECTED_TITLE_COLOR = "#FFF";
    NODE_TEXT_SIZE = 14;
    NODE_TEXT_COLOR = "#AAA";
    NODE_SUBTEXT_SIZE = 12;
    NODE_DEFAULT_COLOR = "#333";
    NODE_DEFAULT_BGCOLOR = "#353535";
    NODE_DEFAULT_BOXCOLOR = "#666";
    NODE_BGCOLOR_LOADINGLIB = "#353565";
    NODE_BGCOLOR_WRONGENV = "#653535";
    NODE_BGCOLOR_ERROR = "#F33";
    NODE_DEFAULT_SHAPE = 2; // ROUND_SHAPE; honoured by the canvas (shape constant or "box"/"round"/"card"/"circle")
    NODE_BOX_OUTLINE_COLOR = "#FFF";
    DEFAULT_SHADOW_COLOR = "rgba(0,0,0,0.5)";
    DEFAULT_GROUP_FONT = 24;

    WIDGET_BGCOLOR = "#222";
    WIDGET_OUTLINE_COLOR = "#666";
    WIDGET_TEXT_COLOR = "#DDD";
    WIDGET_SECONDARY_TEXT_COLOR = "#999";
    WIDGET_SWITCH_ON_COLOR = "#6f9bd1"; // the accent of the panels
    WIDGET_SWITCH_OFF_COLOR = "#4a4b4e";

    LINK_COLOR = "#9A9";
    EVENT_LINK_COLOR = "#A86";
    CONNECTING_LINK_COLOR = "#AFA";

    MAX_NUMBER_OF_NODES = 1000; // avoid infinite loops
    DEFAULT_POSITION = [100, 100]; // default node position
    VALID_SHAPES = ["default", "box", "round", "card"]; // ,"circle"

    // shapes are used for nodes but also for slots
    BOX_SHAPE = 1;
    ROUND_SHAPE = 2;
    CIRCLE_SHAPE = 3;
    CARD_SHAPE = 4;
    ARROW_SHAPE = 5;
    GRID_SHAPE = 6; // intended for slot arrays

    // enums
    INPUT = 1;
    OUTPUT = 2;

    EVENT = -1; // for outputs
    ACTION = -1; // for inputs

    NODE_MODES = ["Always", "On Event", "Never", "On Trigger", "Bypass", "On Request"]; // names by mode number
    NODE_MODES_COLORS = ["#666","#422","#333","#224","#535","#626"]; // use with node_box_coloured_by_mode
    ALWAYS = 0;
    ON_EVENT = 1;
    NEVER = 2;
    ON_TRIGGER = 3;
    BYPASS = 4; // passes inputs to outputs of a matching type and forwards events; 4 as in ComfyUI
    ON_REQUEST = 5; // runs only when a consumer needs its data (pull); was 4 before mode numbering 2
    /** the mode numbering this runtime writes as `litegraph_modes` (2: BYPASS = 4, ON_REQUEST = 5) */
    MODES_VERSION = 2;

    UP = 1;
    DOWN = 2;
    LEFT = 3;
    RIGHT = 4;
    CENTER = 5;

    LINK_RENDER_MODES = ["Straight", "Linear", "Spline"]; // helper
    STRAIGHT_LINK = 0;
    LINEAR_LINK = 1;
    SPLINE_LINK = 2;

    NORMAL_TITLE = 0;
    NO_TITLE = 1;
    TRANSPARENT_TITLE = 2;
    AUTOHIDE_TITLE = 3;
    VERTICAL_LAYOUT = "vertical"; // arrange nodes vertically

    showCanvasOptions = false; // the canvas menu offers "Options": graph info (execution model) and canvas switches
    // canvas flags the graph Options panel offers as on/off switches
    availableCanvasOptions = [
        "allow_addOutSlot_onExecuted", "free_resize", "highquality_render", "use_gradients",
        "pause_rendering", "clear_background", "read_only", "live_mode", "show_info",
        "allow_dragcanvas", "allow_dragnodes", "allow_interaction", "allow_searchbox",
        "move_destination_link_without_shift", "set_canvas_dirty_on_mouse_event",
        "always_render_background", "render_shadows", "render_canvas_border",
        "render_connections_shadows", "render_connections_border", "render_connection_arrows",
        "render_collapsed_slots", "render_execution_order", "render_title_colored", "render_link_tooltip",
    ];

    proxy = null; // used to redirect calls
    node_images_path = "";

    catch_exceptions = true;
    throw_errors = true;
    allow_scripts = false; // nodes should be check this value before executing unsafe code :: does not prevent anything in the main library, implement in nodes :: if set to true some nodes like Formula would be allowed to evaluate code that comes from unsafe sources (like node configuration), which could lead to exploits
    // use_deferred_actions and the other legacy execution flags are accessors (LEGACY_EXECUTION_FLAGS below)
    _legacy_flag_values = Object.fromEntries(Object.entries(LEGACY_EXECUTION_FLAGS).map(([name, flag]) => [name, flag.value]));
    _legacy_flags_assigned = new Set(); // flags a project assigned: the default execution model resolves to "legacy"
    _default_execution_model = "ancestors";
    _default_execution_model_set = false;
    _debug_gate = null; // runtime: what the engine asks while a debugger is active (src/executiondebugger.js)
    _host_frames = 0; // runtime: nesting of runHostFrame
    _dispatch_depth = 0; // runtime: nesting of runStep and event entry points (node-error reporting)
    registered_node_types = {}; // nodetypes by string
    node_types_by_file_extension = {}; // used for dropping files in the canvas
    Nodes = {}; // node types by classname
    Globals = {}; // used to store vars between graphs

    searchbox_extras = {}; // used to add extra features to the search box
    node_definitions = {}; // metadata per registered type, readable without creating a node (see getNodeDefinition)
    capability_rules = []; // [{match, capabilities}] from declareCapabilities, also applied to later registrations
    /** runtime capabilities by name (B2): {name, probe, description, builtin}; see registerCapability */
    capabilities = new Map(BUILTIN_CAPABILITIES.map((entry) => [entry.name, Object.freeze({ ...entry, builtin: true })]));
    /** host phases by name (A2): {name, order, fixed, description}; see registerPhase */
    phases = new Map();
    _node_slots = new Map(); // getNodeSlots cache, by type
    _builtin_execute = new Map(); // onExecute of each built-in type as registered (src/compile/plan.js)
    auto_sort_node_types = false; // [true!] If set to true, will automatically sort node types / categories in the context menus

    node_box_coloured_when_on = false; // [true!] this make the nodes box (top left circle) coloured when triggered (execute/action), visual feedback
    node_box_coloured_by_mode = false; // [true!] nodebox based on node mode, visual feedback

    dialog_close_on_mouse_leave = true; // [false on mobile] better true if not touch device, TODO add an helper/listener to close if false
    dialog_close_on_mouse_leave_delay = 500;

    shift_click_do_break_link_from = true; // [false!] prefer false if too easy to break links - implement with ALT or TODO custom keys
    click_do_break_link_to = false; // [false!]prefer false, way too easy to break links

    search_filter_enabled = false; // [true!] enable filtering slots type in the search widget, !requires auto_load_slot_types or manual set registered_slot_[in/out]_types and slot_types_[in/out]
    search_hide_on_mouse_leave = false; // retained for hosts that set the former search preference
    search_hide_on_mouse_leave_time = 1200;
    search_show_all_on_open = true; // [true!] opens the results list when opening the search widget

    show_node_tooltip = false; // [true!] show a tooltip with node property "tooltip" over the selected node
    show_node_tooltip_use_descr_property = false; // enabled tooltip from desc when property tooltip not set

    auto_load_slot_types = false; // [if want false, use true, run, get vars values to be statically set, than disable] nodes types and nodeclass association with node types need to be calculated, if dont want this, calculate once and set registered_slot_[in/out]_types and slot_types_[in/out]

    // set these values if not using auto_load_slot_types
    registered_slot_in_types = {}; // slot types for nodeclass
    slot_types_version = 0; // bumped when a type joins a slot-type list (node search caches slot types until it changes)
    registered_slot_out_types = {}; // slot types for nodeclass
    slot_types_in = []; // slot types IN
    slot_types_out = []; // slot types OUT
    slot_types_default_in = []; // specify for each IN slot type a(/many) default node(s), use single string, array, or object (with node, title, parameters, ..) like for search
    slot_types_default_out = []; // specify for each OUT slot type a(/many) default node(s), use single string, array, or object (with node, title, parameters, ..) like for search

    graphDefaultConfig = {
        align_to_grid: true,
        links_ontop: false,
    };

    alt_drag_do_clone_nodes = null; // ALT drag on a node clones it and drags the copy. null follows the setting LiteGraph.Canvas.AltDragClone (on); true or false overrides it
    alt_shift_drag_connect_clone_with_input = null; // with SHIFT too, the copy keeps the original's input links. null follows LiteGraph.Canvas.AltDragCloneKeepInputs (on)

    /**
     * Create the exec slots (`onTrigger`, `onExecuted`) when an event link is dropped on a node, and
     * switch the target to ON_TRIGGER. Unassigned (the default), the setting LiteGraph.Node.ExecSlots
     * and the document's execution model decide (ExecutionEngine.execSlotsFor: on under `ancestors`);
     * an assigned value wins over the model.
     */
    get do_add_triggers_slots() { return this._do_add_triggers_slots ?? false; }
    set do_add_triggers_slots(value) { this._do_add_triggers_slots = value === undefined ? undefined : !!value; }

    /**
     * The exec-slot layout for every node, a name (LiteGraph.execSlotLayouts) or a spec; when null
     * (the default) the setting LiteGraph.Node.ExecSlotLayout decides ("title" by default).
     */
    exec_slot_layout = null;

    // records of nodes and graphs that every copy of the core in a page reads (a page may load a bundle and `src/`)
    /** @private InvalidData: node -> its issues, root graph -> its nodes with one */
    _invalid_data = { issues: new WeakMap(), nodes: new WeakMap() };
    /** @private NamedEvents: graph -> the nodes that receive events by name */
    _named_event_receivers = new WeakMap();

    allow_multi_output_for_events = true; // [false!] being events, it is strongly reccomended to use them sequentially, one by one

    middle_click_slot_add_default_node = false; // [true!] allows to create and connect a ndoe clicking with the third button (wheel)

    keep_floating_reroutes = true; // removing a routed link keeps its reroutes, attached to the end that remains (ComfyUI floating links)
    subgraph_format = "definitions"; // root serialize: "definitions" (ComfyUI form, instances reference definitions.subgraphs) or "inline" (instances keep their inner graph, for older readers)
    subgraph_max_depth = 32; // nesting limit for subgraph definitions (load) and calls
    subgraph_components = new Map(); // registerSubgraphType: type -> {type, id, revision, definitions}
    snap_link_to_slot = true; // dragging a link over a node body highlights (and a drop connects to) the slot it would use
    release_link_on_empty_shows_menu = false; // [true!] dragging a link to empty space will open a menu, add from list, search or defaults
    two_fingers_opens_menu = false; // [true!] using pointer event isPrimary, when is not simulate right click

    backspace_delete = true; // [false!] delete key is enough, don't mess with text edit and custom

    ctrl_shift_v_paste_connect_unselected_outputs = false; // [true!] allows ctrl + shift + v to paste nodes with the outputs of the unselected nodes connected with the inputs of the newly pasted nodes

    actionHistory_enabled = false; // cntrlZ, cntrlY
    actionHistoryMaxSave = 300;


    // if true, all newly created nodes/links will use string UUIDs for their id fields instead of integers.
    // use this if you must have node IDs that are unique across all graphs and subgraphs.
    use_uuids = false;

    // enable filtering elements of the context menu with keypress (+ arrows for navigation, escape to close)
    context_menu_filter_enabled = false; // FIX event handler removal

    // ,"editor_alpha" //= 1; //used for transition

    canSetSlotsLabels = true; // setting the label should be safe

    canRemoveSlots = false; // use removable = true in specific slot
    canRenameSlots = false; // use nameLocked = false in specific slot



    reprocess_slot_while_node_configure = false; // reprocess inputs and output node slots comparing by name, will fix index changes, works on dynamics

    properties_allow_input_binding = false; // [true!] allow create and bind inputs, will update binded property value on node execute 
    properties_allow_output_binding = false; // [true!] allow create and bind outputs, will update output slots when node executed 
    properties_input_binding_check_ancestors = false; // [true!] when executing a node it will update binding, there when getting data will ensure data is updated

    allow_action_widget_button = true; // [true!] allow linking an action to a button widget to call it

    log_methods = ['error', 'warn', 'info', 'log', 'debug'];

    debug = true; // enable/disable logging :: in this.debug_level is stored the actual numeric value
    debug_level = 1; // warnings and errors by default

    /** quality level options by setting id (addQualityOptions): {low, high} */
    _qualityOptions = new Map();

    constructor(){
        // if exporting stripping include for a bundle will trow error because not yet instantiated other classes
        // this.initialize();
    }

    /**
     * initialize LiteGraph, call when other classes are instantiated
     */
    initialize(){
        // hooks: the registry is created when a handler is first registered (installHooks)

        this.LLink = LLink;
        this.LGraph = LGraph;
        this.LGraphNode = LGraphNode;
        this.LGraphGroup = LGraphGroup;
        // the headless bundles (build.py HEADLESS_EXCLUDED) leave the canvas, DOM and editor modules out:
        // their names are undeclared there, `typeof` reads them without a ReferenceError, and these stay null
        this.LGraphCanvas = typeof LGraphCanvas === "undefined" ? null : LGraphCanvas;
        this.Subgraph = Subgraph;
        this.GraphInput = GraphInput;
        this.GraphOutput = GraphOutput;
        this.DragAndScale = typeof DragAndScale === "undefined" ? null : DragAndScale;
        if (typeof ContextMenu !== "undefined") {
            this.ContextMenuClass = ContextMenu;
            this.ContextMenu = function(){ return new ContextMenu(...arguments); };
        }
        this.CallbackHandler = CallbackHandler;
        this.OperatorFamily = OperatorFamily;
        this.OperatorNode = OperatorNode;
        // here, because the modules import each other: LGraphNode may not exist yet when OperatorNode does
        Object.setPrototypeOf(OperatorNode.prototype, LGraphNode.prototype);
        this.ExecutionState = ExecutionState;
        this.ExecutionTrace = ExecutionTrace;
        this.ExecutionDebugger = ExecutionDebugger;
        this.ExecutionEngine = ExecutionEngine;
        this.FixedStepper = FixedStepper;
        this.StepPacer = StepPacer;
        this.LibraryManager ??= new LibraryManager();

        this.setupPlatform();
        this.registerBuiltinLibraries();

        // base inclusion
        this.includeBasicNodes();
    }

    /** Optional libraries the core uses on demand (loaded only when needed). */
    registerBuiltinLibraries() {
        const manager = this.LibraryManager;
        if (!manager || manager.libraries_known?.dagre) return;
        manager.registerLibrary({
            key: "dagre",
            version: "3.1.3",
            globalObject: "dagre",
            description: "Graph layout for the \"dagre\" auto-layout engine (graph.autoLayout)",
            optional: true,
            browser: { remote: ["https://cdn.jsdelivr.net/npm/@dagrejs/dagre@3.1.3/dist/dagre.min.js"] },
            server: { npm: ["@dagrejs/dagre"] },
        });
    }

    includeBasicNodes(){
        this.packs.open({ id: "litegraph/core", version: this.VERSION, title: "Subgraphs", description: "Subgraphs and functions: the subgraph node, its graph inputs and outputs, and the function node that runs an inner graph per call; also the legacy Reroute node of ComfyUI documents.", tags: ["subgraph"], tier: "essential", builtin: true });
        try {
            this.registerNodeType("graph/subgraph", Subgraph);
            this.registerNodeType("graph/input", GraphInput);
            this.registerNodeType("graph/output", GraphOutput);
            this.registerNodeType("graph/function", NodeFunction);
            // legacy Reroute nodes (ComfyUI documents); a host may register its own under the same type
            if (!this.registered_node_types?.Reroute) this.registerNodeType("Reroute", RerouteNode);
        } finally {
            this.packs.close("litegraph/core");
        }
    }

    /**
     * Typed library events: node-type-registered, node-type-replaced, node-type-unregistered,
     * graph-created, canvas-created ("*" receives all). See LGraphEventTarget.
     */
    get events() {
        return this._events ??= new LGraphEventTarget(this, (error, event) =>
            this.log_error("litegraph", "event listener failed", event.type, error));
    }

    /**
     * Sets the process-wide dispatch tap, for tracing and profiling (e.g. a per-node execution
     * trace: phase "hook", name "onExecute", owner the node). `fn({owner, name, phase, ms, error})`
     * runs after every hook dispatch (phase "hook", error: what the chain threw) and every typed
     * event dispatch (phase "event", error: the first listener error). Dispatches made inside the
     * tap are not reported, and a throwing tap is only logged. null removes it.
     * @param {Function|null} fn
     * @returns {Function|null} the previous tap
     */
    setDispatchTap(fn) {
        const previous = ListenerList.tap;
        ListenerList.tap = typeof fn === "function" ? fn : null;
        return previous;
    }

    /**
     * Runs what belongs to one frame of a host, such as several graphs, or `runPhase` and then `step()`.
     * A debugger pauses after it and not between its parts, so that no part of the frame is skipped.
     * @template T
     * @param {() => T} run synchronous
     * @returns {T} what `run` returns
     */
    runHostFrame(run) {
        this._host_frames++;
        try {
            return run();
        } finally {
            this._host_frames--;
            if (this._debug_gate && !this._host_frames && !this._dispatch_depth) this._debug_gate.settle();
        }
    }

    /** dispatch only when someone listens (no allocation otherwise) */
    _emit(type, detail) {
        return this._events?.has(type) ? this._events.dispatch(type, detail) : null;
    }

    /**
     * Builds the metadata of a node type without creating a node.
     * Sources, in order: an optional `static def = {...}` on the class, then the classic static
     * fields (`title`, `desc`/`description`, `usage`, `search_aliases`, `capabilities`, `deprecated`,
     * `experimental`, `skip_list`), then capability rules from {@link declareCapabilities}.
     * `def.inputs` / `def.outputs` / `def.properties` describe the node when the class declares them
     * (otherwise null: they are only known after construction).
     * @param {string} type
     * @param {Function} base_class
     * @returns {Readonly<object>} definition
     */
    describeNodeType(type, base_class) {
        const own = (base_class.def && typeof base_class.def === "object") ? base_class.def : {};
        const list = (value) => Array.isArray(value) ? [...value] : (value ? [value] : []);
        const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
        const capabilities = new Set([...list(own.capabilities), ...list(base_class.capabilities)]);
        for (const rule of this.capability_rules) {
            if (rule.match(type)) rule.capabilities.forEach((capability) => capabilities.add(capability));
        }
        const slots = (value) => Array.isArray(value) ? value.map((slot) => Object.freeze({ ...slot })) : null;
        const words = (value) => [...new Set(list(value).filter((v) => typeof v === "string").map((v) => v.trim().toLowerCase()).filter(Boolean))];
        const execution = ExecutionEngine.normalizeDeclaration(own.execution ? { ...own.execution, ...(Object.hasOwn(base_class, "execution") ? base_class.execution : null) } : base_class.execution);
        const packOf = this.packs?.packOf(type) ?? null;
        const packTags = packOf ? (this.packs.get(packOf.id)?.tags ?? []) : [];
        return Object.freeze({
            type,
            title: own.display_name ?? own.title ?? base_class.title ?? type,
            description: own.description ?? base_class.desc ?? base_class.description ?? "",
            // how to use the node: a short how-to for the node reference (docs/nodes) and tooltips
            usage: own.usage ?? base_class.usage ?? "",
            category: own.category ?? base_class.category ?? "",
            search_aliases: Object.freeze([...list(own.search_aliases), ...list(base_class.search_aliases)]),
            // searchable labels, shown in search results: the type's own, its pack's, and derived ones (see deriveNodeTags)
            tags: Object.freeze(words([...list(own.tags), ...list(base_class.tags), ...packTags, ...this.deriveNodeTags(own, execution)])),
            // more searchable words (synonyms), never shown
            keywords: Object.freeze(words([...list(own.keywords), ...list(base_class.keywords)])),
            // how basic the node is for search: 1 a primitive, 0.25 an everyday node, 0 the rest
            common: this.normalizeCommon((Object.hasOwn(base_class, "common") ? base_class.common : null) ?? own.common),
            capabilities: Object.freeze([...capabilities]),
            deprecated: !!(own.deprecated ?? base_class.deprecated),
            experimental: !!(own.experimental ?? base_class.experimental),
            hidden: !!(own.hidden ?? base_class.skip_list) || (!!packOf && this.packs.get(packOf.id)?.hidden === true),
            source: own.source ?? base_class.source ?? null,
            icon: own.icon ?? base_class.icon ?? null,
            pack: packOf ? Object.freeze(packOf) : null,
            inputs: slots(own.inputs),
            outputs: slots(own.outputs),
            // properties by name, {default, type, description, ...editor options}; null when not declared
            properties: own.properties ? NodeDefinitions.freeze(NodeDefinitions.copyValue(NodeDefinitions.normalizeProperties(own.properties))) : null,
            // the configurable type this one is a fixed variant of, e.g. "math/operation"
            family: own.family ?? null,
            // worked examples as text or {title, inputs, outputs}
            examples: NodeDefinitions.freeze(NodeDefinitions.copyValue(list(own.examples))),
            // how the slot list grows, e.g. {inputs: {type: "number", pattern: "In #", min: 2}}; null when fixed
            dynamic: isObject(own.dynamic) ? NodeDefinitions.freeze(NodeDefinitions.copyValue(own.dynamic)) : null,
            // execution needs (Wave 6): models, modes, emit, ticks, rate, pure (see ExecutionEngine.normalizeDeclaration)
            execution,
            // open host metadata by namespace (B1): plain JSON, frozen
            meta: LiteGraphClass.freezeMeta(type, own.meta, base_class.meta),
        });
    }

    /**
     * The `meta` of a definition (B1): the class's `def.meta` and static `meta` merged by namespace
     * (`def.meta` wins), as a frozen plain-JSON copy. Values that are not JSON are dropped with a warning.
     */
    static freezeMeta(type, ...sources) {
        const merged = {};
        for (const source of sources.reverse()) {
            if (!source || typeof source !== "object") continue;
            for (const [namespace, value] of Object.entries(source)) merged[namespace] = value;
        }
        if (!Object.keys(merged).length) return EMPTY_META;
        let copy;
        try { copy = JSON.parse(JSON.stringify(merged)); }
        catch (error) {
            console.warn(`LiteGraph: ${type}: def.meta is not JSON (${error?.message ?? error}); ignored`);
            return EMPTY_META;
        }
        const freeze = (value) => {
            if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); }
            return value;
        };
        return freeze(copy);
    }

    /**
     * Sets host metadata on registered node types without editing their classes (B1): the value is
     * stored under `namespace` (`def.meta.<namespace>` is the in-class form) and the definitions are
     * recomputed. `undefined` removes the namespace.
     * @param {string|string[]} types
     * @param {string} namespace - e.g. "nunu"
     * @param {object|undefined} value - plain JSON
     */
    declareNodeMeta(types, namespace, value) {
        if (typeof namespace !== "string" || !namespace) throw new TypeError("declareNodeMeta: a namespace is required");
        for (const type of Array.isArray(types) ? types : [types]) {
            const base_class = this.registered_node_types[type];
            if (!base_class) continue;
            const meta = Object.prototype.hasOwnProperty.call(base_class, "meta") && base_class.meta ? { ...base_class.meta } : {};
            if (value === undefined) delete meta[namespace];
            else meta[namespace] = value;
            base_class.meta = meta;
            this.refreshNodeDefinition(type);
        }
    }

    /**
     * The slots and default properties of a node type (B1): from `def.inputs`/`def.outputs` when the
     * class declares them, else from one node built for the purpose (never added to a graph),
     * cached until the type is registered again.
     * @param {string} type
     * @returns {{inputs: Array<{name: string, type: *}>, outputs: Array<{name: string, type: *}>, properties: object, declared: boolean}|null}
     */
    getNodeSlots(type) {
        const def = this.getNodeDefinition(type);
        if (!def) return null;
        const cached = this._node_slots.get(type);
        if (cached?.def === def) return cached.slots;
        const port = (slot) => ({ name: slot.name ?? "", type: slot.type });
        let inputs = def.inputs?.map(port) ?? null;
        let outputs = def.outputs?.map(port) ?? null;
        let properties = {};
        const declared = !!(inputs && outputs);
        try {
            const node = this.createNode(type);
            inputs ??= (node?.inputs ?? []).map(port);
            outputs ??= (node?.outputs ?? []).map(port);
            properties = JSON.parse(JSON.stringify(node?.properties ?? {}));
        } catch {
            inputs ??= [];
            outputs ??= [];
        }
        const slots = Object.freeze({ inputs: Object.freeze(inputs), outputs: Object.freeze(outputs), properties: Object.freeze(properties), declared });
        this._node_slots.set(type, { def, slots });
        return slots;
    }

    /**
     * Tags a definition earns from what it declares: `pure` / `volatile` / `ticks` / `loop` /
     * `branches` from its execution declaration, and `event` when a declared slot carries events.
     * @param {object} def - the class's `static def` (or {})
     * @param {object|null} execution - the normalized execution declaration
     * @returns {string[]}
     */
    deriveNodeTags(def, execution) {
        const tags = [];
        if (execution) {
            if (execution.volatile) tags.push("volatile");
            else if (execution.pure) tags.push("pure");
            for (const flag of ["ticks", "loop", "branches"]) if (execution[flag]) tags.push(flag);
        }
        const eventTypes = [this.EVENT, this.ACTION, String(this.EVENT), "_event_", "event", "action"];
        const slots = [...(Array.isArray(def.inputs) ? def.inputs : []), ...(Array.isArray(def.outputs) ? def.outputs : [])];
        if (slots.some((slot) => eventTypes.includes(typeof slot?.type === "string" ? slot.type.toLowerCase() : slot?.type))) tags.push("event");
        return tags;
    }

    /**
     * Declares the execution needs of registered node types without editing their classes
     * (`static def.execution` is the in-class form; what is declared here is added to it, and wins).
     * Recomputes their definitions.
     * @param {string|string[]} types
     * @param {object} execution - {models, modes, default_mode, emit, ticks, pure, loop, immediate_inputs}
     */
    declareNodeExecution(types, execution) {
        for (const type of Array.isArray(types) ? types : [types]) {
            const base_class = this.registered_node_types[type];
            if (!base_class) continue;
            base_class.execution = { ...(base_class.execution ?? {}), ...execution };
            this.refreshNodeDefinition(type);
        }
    }

    /** A definition's `common` as a number from 0 to 1 (`true` is 1; anything else is 0). */
    normalizeCommon(value) {
        const number = value === true ? 1 : typeof value === "number" ? value : 0;
        return number > 0 ? Math.min(number, 1) : 0;
    }

    /**
     * Adds search tags and keywords to registered node types without editing their classes
     * (`static tags` / `static keywords`, or the same fields of `static def`, are the in-class form).
     * They are appended to what the class declares, then the definitions are recomputed. `common`
     * replaces what it declares: 1 for a primitive, 0.25 for an everyday node, 0 for the rest.
     * @param {string|string[]} types
     * @param {{tags?: string[], keywords?: string[], common?: number|boolean}} search
     */
    declareNodeSearch(types, { tags = [], keywords = [], common } = {}) {
        for (const type of Array.isArray(types) ? types : [types]) {
            const base_class = this.registered_node_types[type];
            if (!base_class) continue;
            base_class.tags = [...[].concat(base_class.tags ?? []), ...tags];
            base_class.keywords = [...[].concat(base_class.keywords ?? []), ...keywords];
            if (common !== undefined) base_class.common = common;
            this.refreshNodeDefinition(type);
        }
    }

    /** Display-only slot label. String icons are glyphs/emoji, not URLs or HTML. */
    getSlotLabel(node, slot, canvasMode = "icon+text") {
        const label = String(slot.label ?? slot.name ?? "");
        const icon = typeof slot.label_icon === "string" ? slot.label_icon : "";
        const mode = slot.label_mode ?? node.properties?.slot_label_mode ?? canvasMode;
        if (!icon || mode === "text") return label;
        return mode === "icon" ? icon : icon + (label ? " " + label : "");
    }

    /**
     * Node pin styles (the title box), chosen by the setting LiteGraph.Node.PinStyle; "classic" is
     * built in (LGraphCanvas.classicNodePinStyle). A style is `(node, canvas, {shape}) => spec | null`
     * (null: classic), spec `{shape: "circle"|"square"|"diamond"|"triangle", fill, stroke, lineWidth,
     * alpha, size, glow: {color, radius, alpha}, mark: "slash"|"bar"|"dot", markColor, redraw}`.
     */
    nodePinStyles = new Map();

    /** @returns {() => void} disposer */
    registerNodePinStyle(name, style) {
        if (typeof name !== "string" || !name || name === "classic") throw new TypeError("node pin style: a name other than \"classic\" is required");
        if (typeof style !== "function") throw new TypeError(`node pin style ${name}: a function is required`);
        const previous = this.nodePinStyles.get(name);
        this.nodePinStyles.set(name, style);
        return () => {
            if (this.nodePinStyles.get(name) !== style) return;
            if (previous) this.nodePinStyles.set(name, previous);
            else this.nodePinStyles.delete(name);
        };
    }

    /**
     * Named exec-slot layouts. A layout places the built-in `onTrigger` and `onExecuted` slots
     * (LGraphNode.getExecSlotPos) instead of putting them in the slot rows:
     * `{normal: {trigger, executed}, vertical: {trigger, executed}}`, each `{x, y, dx, dy, dir}`
     * (vertical: nodes with `horizontal` slots, on top and bottom). "rows" is the classic look.
     */
    execSlotLayouts = new Map([
        ["title", Object.freeze({
            normal: { trigger: { x: "left", y: "title", dir: 3 /* LEFT */ }, executed: { x: "right", y: "title", dir: 4 /* RIGHT */ } },
            vertical: { trigger: { x: "pin", y: "top", dir: 1 /* UP */ }, executed: { x: "right", y: "title", dir: 4 /* RIGHT */ } },
        })],
        ["edges", Object.freeze({
            // on the line between title and body, at both ends; arrows point the way the flow goes
            normal: { trigger: { x: "left", y: "body", dir: 3 /* LEFT */ }, executed: { x: "right", y: "body", dir: 4 /* RIGHT */ } },
            // above the pin, and at the bottom at the same offset
            vertical: { trigger: { x: "pin", y: "top", dir: 1 /* UP */ }, executed: { x: "pin", y: "bottom", dir: 2 /* DOWN */ } },
        })],
    ]);

    /**
     * Registers a named exec-slot layout (see execSlotLayouts), for the setting LiteGraph.Node.ExecSlotLayout,
     * `LiteGraph.exec_slot_layout`, `node.exec_slot_layout` or a node class's static `exec_slot_layout`.
     * @returns {() => void} disposer
     */
    registerExecSlotLayout(name, spec) {
        if (typeof name !== "string" || !name || name === "rows") throw new TypeError("exec slot layout: a name other than \"rows\" is required");
        if (!spec || typeof spec !== "object") throw new TypeError(`exec slot layout ${name}: a spec object is required`);
        const previous = this.execSlotLayouts.get(name);
        this.execSlotLayouts.set(name, spec);
        return () => {
            if (this.execSlotLayouts.get(name) !== spec) return;
            if (previous) this.execSlotLayouts.set(name, previous);
            else this.execSlotLayouts.delete(name);
        };
    }

    /** @returns {object|null} the layout spec for a name or spec; null for "rows", null or unknown names */
    resolveExecSlotLayout(nameOrSpec) {
        if (!nameOrSpec || nameOrSpec === "rows") return null;
        if (typeof nameOrSpec === "object") return nameOrSpec;
        return this.execSlotLayouts.get(nameOrSpec) ?? null;
    }

    /** the layout every node uses unless it has its own: `exec_slot_layout`, else the setting */
    execSlotLayoutName() {
        if (this.exec_slot_layout) return this.exec_slot_layout;
        try {
            return this.settings?.get("LiteGraph.Node.ExecSlotLayout") ?? "title";
        } catch {
            return "title";
        }
    }

    /** @returns {number[]} the modes a node may use under its graph's execution model */
    getValidNodeModes(node) {
        return ExecutionEngine.validModes(node, ExecutionEngine.modelNameFor(node?.graph));
    }

    /** @returns {Readonly<object>|null} the metadata of a registered node type */
    getNodeDefinition(type) {
        return this.node_definitions[type] ?? null;
    }

    /** Recomputes the stored metadata of a registered type (after its pack or capabilities changed). */
    refreshNodeDefinition(type) {
        const base_class = this.registered_node_types[type];
        if (base_class) this.node_definitions[type] = this.describeNodeType(type, base_class);
    }

    /**
     * Registers how to replace a node type by another, as data (see PackRegistry.registerReplacement).
     * @returns {() => void} disposer
     */
    registerNodeReplacement(mapping) {
        this.setupPlatform();
        return this.packs.registerReplacement(mapping);
    }

    /**
     * Registers a named execution model (Wave 6): a set of rules a document can choose in its
     * `config.execution` (see ExecutionEngine.registerModel).
     */
    registerExecutionModel(name, rules) {
        return ExecutionEngine.registerModel(name, rules);
    }

    /** @returns {object|null} the rules of an execution model ("legacy" included) */
    getExecutionModel(name) {
        return ExecutionEngine.getModel(name);
    }

    /** @returns {object[]} every execution model, "legacy" first */
    listExecutionModels() {
        return ExecutionEngine.listModels();
    }

    /** @returns {object|null} the replacement mapping registered for a node type */
    getNodeReplacement(type) {
        return this.packs?.getReplacement(type) ?? null;
    }

    /**
     * Registers a subgraph definition as a node type (a component): it appears in search and menus
     * like any node. Inserting one gives the document the definition; instances of it link to it.
     * Documents save them as plain subgraph instances (properties.component = {type, revision}), so
     * they load without the registration. Registering a higher revision offers "update" on
     * instances made from an older one.
     * @param {string} type - e.g. "my/blur"
     * @param {object} definition - a subgraph definition (ComfyUI shape), with an id
     * @param {{revision?: number, title?: string, description?: string, category?: string, source?: string, definitions?: object[]}} [options]
     *   definitions: nested definitions it uses
     * @returns {{type: string, id: string, revision: number, definitions: Map<string, object>}}
     */
    registerSubgraphType(type, definition, options = {}) {
        if (typeof type !== "string" || !type) throw new TypeError("registerSubgraphType: type must be a non-empty string");
        if (typeof definition?.id !== "string" || !definition.id) throw new TypeError(`registerSubgraphType ${type}: the definition needs an id`);
        const definitions = SubgraphDefs.collectDefinitions({ definitions: { subgraphs: [definition, ...(options.definitions ?? [])] } });
        if (SubgraphDefs.findCycles(definitions).size) throw new Error(`registerSubgraphType ${type}: the definition contains itself`);
        const entry = { type, id: definition.id, revision: Number(options.revision ?? definition.revision ?? 0), definitions };
        this.subgraph_components.set(type, entry);
        this.registerNodeType(type, Subgraph.componentClass(entry, options));
        return entry;
    }

    /**
     * Lists node definitions.
     * @param {{category?: string, capability?: string, includeDeprecated?: boolean, includeHidden?: boolean, supportedOnly?: boolean}} [filter]
     *   category matches the category and its subcategories; supportedOnly drops types this runtime cannot run
     * @returns {Readonly<object>[]}
     */
    listNodeDefinitions({ category, capability, includeDeprecated = true, includeHidden = true, supportedOnly = false, meta } = {}) {
        const runtime = supportedOnly ? this.getRuntimeCapabilities() : undefined;
        const metaMatch = meta === undefined ? null
            : typeof meta === "function" ? meta
            : (value) => Object.prototype.hasOwnProperty.call(value, meta);
        return Object.values(this.node_definitions).filter((def) =>
            (category === undefined || def.category === category || def.category.startsWith(category + "/"))
            && (!metaMatch || !!metaMatch(def.meta ?? EMPTY_META))
            && (capability === undefined || def.capabilities.includes(capability))
            && (includeDeprecated || !def.deprecated)
            && (includeHidden || !def.hidden)
            && (!supportedOnly || this.isNodeTypeSupported(def.type, runtime)));
    }

    /**
     * Declares what node types need from their runtime ("browser", "node", "webgl", "audio", "midi",
     * "dom", "network", "sys", or any custom name). Applies to registered types and to types
     * registered later with a matching name.
     * @param {string|string[]|((type: string) => boolean)} selector - exact type, a prefix ending in
     *   "/" or "::", a list of those, or a predicate
     * @param {string[]} capabilities
     */
    declareCapabilities(selector, capabilities) {
        const toMatcher = (entry) => typeof entry === "function" ? entry
            : (entry.endsWith("/") || entry.endsWith("::")) ? (type) => type.startsWith(entry)
            : (type) => type === entry;
        const matchers = (Array.isArray(selector) ? selector : [selector]).map(toMatcher);
        const rule = { match: (type) => matchers.some((match) => match(type)), capabilities: [...capabilities] };
        this.capability_rules.push(rule);
        for (const type of Object.keys(this.registered_node_types)) {
            if (rule.match(type)) this.node_definitions[type] = this.describeNodeType(type, this.registered_node_types[type]);
        }
    }

    /**
     * Registers a runtime capability (B2): `probe()` says whether this runtime provides it (checked
     * on each `getRuntimeCapabilities` call; a probe that throws counts as false). Node types that
     * need a registered capability the runtime lacks are unsupported (`supportedOnly`,
     * `getMissingCapabilities`, `graph.checkCapabilities`). The built-ins (browser, node, sys, dom,
     * webgl, audio, midi, network) are registered the same way; registering one of them replaces it.
     * @param {string} name
     * @param {{probe: () => boolean, description?: string}} spec
     * @returns {() => void} disposer (restores the previous registration)
     */
    registerCapability(name, { probe, description = "" } = {}) {
        if (typeof name !== "string" || !name) throw new TypeError("registerCapability: a name is required");
        if (typeof probe !== "function") throw new TypeError(`registerCapability ${name}: a probe function is required`);
        const entry = Object.freeze({ name, probe, description: String(description), builtin: false });
        const previous = this.capabilities.get(name);
        this.capabilities.set(name, entry);
        return () => {
            if (this.capabilities.get(name) !== entry) return;
            if (previous) this.capabilities.set(name, previous);
            else this.capabilities.delete(name);
        };
    }

    /** @returns {Readonly<{name: string, description: string, builtin: boolean}>[]} the registered capabilities */
    listCapabilities() {
        return [...this.capabilities.values()];
    }

    /** The capabilities this runtime provides, by the registered probes (computed on each call: environments can change). */
    getRuntimeCapabilities() {
        const has = new Set();
        for (const entry of this.capabilities.values()) {
            let provided = false;
            try { provided = !!entry.probe(); } catch { provided = false; }
            if (provided) has.add(entry.name);
        }
        return has;
    }

    /** Registered capabilities a type needs that this runtime lacks (unregistered names are not checked). */
    getMissingCapabilities(type, runtime = this.getRuntimeCapabilities()) {
        return (this.getNodeDefinition(type)?.capabilities ?? []).filter((capability) => this.capabilities.has(capability) && !runtime.has(capability));
    }

    /**
     * Registers a host phase (A2). Nodes declare the phases they run in (`def.execution.phases`) and
     * implement `onPhase(name, {dt, time, phase, graph})`; the host runs one with `graph.runPhase`.
     * @param {string} name
     * @param {{order?: number, fixed?: boolean, description?: string}} [options] - order sorts
     *   `listPhases`; fixed marks a fixed-rate phase (see FixedStepper)
     * @returns {() => void} disposer
     */
    registerPhase(name, { order = 0, fixed = false, description = "" } = {}) {
        if (typeof name !== "string" || !name) throw new TypeError("registerPhase: a name is required");
        if (!Number.isFinite(order)) throw new TypeError(`registerPhase ${name}: order must be a finite number`);
        const entry = Object.freeze({ name, order, fixed: !!fixed, description: String(description), index: this._phase_index = (this._phase_index ?? 0) + 1 });
        const previous = this.phases.get(name);
        this.phases.set(name, entry);
        return () => {
            if (this.phases.get(name) !== entry) return;
            if (previous) this.phases.set(name, previous);
            else this.phases.delete(name);
        };
    }

    /** @returns {Readonly<{name: string, order: number, fixed: boolean, description: string}>[]} the phases, in order (then registration) */
    listPhases() {
        return [...this.phases.values()].sort((a, b) => a.order - b.order || a.index - b.index);
    }

    /** @returns {ReferenceKinds} what properties can point at outside the graph (C1) */
    get referenceKinds() {
        return this._referenceKinds ??= new ReferenceKinds();
    }

    /**
     * Registers a kind of reference (C1): what a property points at outside the graph, such as an
     * object of the host's scene. A property opts in with `reference: name` in its definition or in
     * `addProperty(name, value, type, {reference})`. Every function is optional; `about` is `{node, name}`.
     * - `remap(value, map, about)`: the value after ids changed. Default: `map.get(value)`, also for
     *   each entry of a list; what the map does not know stays as it is.
     * - `validate(value, host, about)`: nothing or true when it is fine; else false, a sentence, or
     *   `{message, severity?, fix?}` (`graph.checkReferences`, `graph.diagnostics`). Empty values are not asked about.
     * - `resolve(value, host, about)`: what it stands for (`node.getReference(name)`).
     * - `describe(value, host, about)`: a name for people.
     * - `pick(ctx)`: lets the user choose one, in the panel editor of `resource` properties.
     * @param {string} name
     * @param {{remap?: Function, validate?: Function, resolve?: Function, describe?: Function, pick?: Function, description?: string}} [spec]
     * @returns {() => void} disposer (restores the previous registration)
     */
    registerReferenceKind(name, spec) {
        return this.referenceKinds.register(name, spec);
    }

    /** @returns {Readonly<object>[]} the registered reference kinds */
    listReferenceKinds() {
        return this.referenceKinds.list();
    }

    /** @returns {boolean} true when the type is registered and this runtime has what it needs */
    isNodeTypeSupported(type, runtime) {
        return !!this.registered_node_types[type] && this.getMissingCapabilities(type, runtime).length === 0;
    }

    /**
     * Lower-case text the search box matches against: type, title, aliases, tags, keywords and description.
     * @returns {string}
     */
    getNodeSearchText(type) {
        const def = this.node_definitions[type];
        if (!def) return String(type).toLowerCase();
        return [type, def.title, ...def.search_aliases, ...def.tags, ...def.keywords, def.description].filter(Boolean).join(" \n").toLowerCase();
    }

    /**
     * Registers an extension (see ExtensionRegistry): commands, key bindings, settings and hooks
     * that are all removed again by the returned disposer.
     * @param {object} def
     * @returns {() => void} disposer
     */
    /**
     * Adds options to the drawing quality levels (`LiteGraph.Canvas.Quality`). Each entry gives the
     * value at `low` and `high`; balanced is the setting's default. Options added while a level other
     * than balanced is chosen take that level now, unless they were already changed.
     * @param {Record<string, {low?: *, high?: *}>} options - by setting id
     * @returns {() => void} disposer
     */
    addQualityOptions(options) {
        const added = Object.entries(options ?? {});
        for (const [id, levels] of added) this._qualityOptions.set(id, levels);
        const level = this.settings?.get?.("LiteGraph.Canvas.Quality");
        if (level && level !== "balanced") {
            for (const [id] of added) {
                const def = this.settings.getDefinition?.(id);
                if (def && JSON.stringify(this.settings.get(id)) === JSON.stringify(this._settingDefault(def))) this._applyQualityOption(id, level);
            }
        }
        return () => {
            for (const [id, levels] of added) if (this._qualityOptions.get(id) === levels) this._qualityOptions.delete(id);
        };
    }

    /** Sets every quality option to its value at a level ("low", "balanced", "high"). */
    applyQuality(level) {
        for (const id of this._qualityOptions.keys()) this._applyQualityOption(id, level);
    }

    _settingDefault(def) {
        return typeof def.default === "function" ? def.default() : def.default;
    }

    _applyQualityOption(id, level) {
        const def = this.settings?.getDefinition?.(id);
        if (!def) return;
        const levels = this._qualityOptions.get(id);
        const value = level === "balanced" || !levels || !(level in levels) ? this._settingDefault(def) : levels[level];
        try {
            this.settings.set(id, typeof value === "object" && value !== null ? JSON.parse(JSON.stringify(value)) : value);
        } catch (error) {
            console.error?.(`quality option ${id}: ${error.message}`);
        }
    }

    registerExtension(def) {
        this.setupPlatform();
        return this.extensions.register(def);
    }

    /**
     * Registers a value type: how values of that type are edited on the canvas (widget) and in
     * panels (editor), with default options, coercion, validation and help (see ValueTypeRegistry).
     * @param {string} name
     * @param {object} def
     * @param {{replace?: boolean}} [options] - replace: allow replacing a registered type
     * @returns {() => void} disposer (restores a replaced definition)
     */
    registerValueType(name, def, options) {
        this.setupPlatform();
        return this.valueTypes.register(name, def, options);
    }

    /** @returns {object|null} the resolved value type for a name or alias */
    getValueType(name) {
        this.setupPlatform();
        return this.valueTypes.get(name);
    }

    /**
     * Registers (or replaces) a panel editor: how a value is edited in side panels.
     * `editor.create(ctx)` returns `{element, set(value), focus?(), destroy?()}`; ctx has
     * {doc, name, value, options, info, type, readonly, row, label, panel, target, commit(v), preview(v)}.
     * Value types name their editor (`editor`), and property info can name one (`editor` / `widget`).
     * @param {string} name
     * @param {{create: Function}} editor
     * @returns {() => void} disposer (restores the previous editor)
     */
    registerPanelEditor(name, editor) {
        this.setupPlatform();
        if (typeof name !== "string" || !name) throw new TypeError("panel editor name must be a non-empty string");
        if (!editor || typeof editor.create !== "function") throw new TypeError(`panel editor ${name}: needs create(ctx)`);
        const previous = this.panel_editors[name];
        this.panel_editors[name] = editor;
        return () => {
            if (this.panel_editors[name] !== editor) return;
            if (previous) this.panel_editors[name] = previous; else delete this.panel_editors[name];
        };
    }

    /**
     * Adds a section to a side panel: `panel` "node" (node details), "selection" (the panel for
     * several selected items; ctx.items holds them) or "options" (graph options;
     * `tab` "graph", "canvas", "settings" (default) or a new tab id with `tabTitle`).
     * `render(section, ctx)` fills it: ctx = {panel, section, node?, graph, canvas, tab?}; use
     * ctx.panel.addRow / addWidget / addNote, which add to this section.
     * @param {{id: string, panel: "node"|"selection"|"options", title?: string, tab?: string, tabTitle?: string,
     *   order?: number, collapsed?: boolean, when?: Function, render: Function}} def
     * @returns {() => void} disposer
     */
    registerPanelSection(def) {
        this.setupPlatform();
        if (!def || typeof def.id !== "string" || !def.id) throw new TypeError("panel section id must be a non-empty string");
        if (!["node", "selection", "options"].includes(def.panel)) throw new TypeError(`panel section ${def.id}: panel must be "node", "selection" or "options"`);
        if (typeof def.render !== "function") throw new TypeError(`panel section ${def.id}: needs render(section, ctx)`);
        const entry = { ...def };
        this.panel_sections.set(def.id, entry);
        return () => {
            if (this.panel_sections.get(def.id) === entry) this.panel_sections.delete(def.id);
        };
    }

    /**
     * Registers (or replaces) the class implementing a canvas widget type.
     * @param {string} type - e.g. "slider", or a custom name used with node.addWidget(type, ...)
     * @param {typeof BaseWidget} widgetClass - a BaseWidget subclass with draw() and onPointer()
     */
    registerWidgetType(type, widgetClass) {
        this.setupPlatform();
        if (typeof type !== "string" || !type) throw new TypeError("widget type must be a non-empty string");
        if (typeof BaseWidget === "undefined") {
            // headless bundles draw nothing: widgets stay plain value objects, so a widget class has no use
            this.log_debug?.("registerWidgetType", `${type}: ignored, the headless build has no widget classes`);
            return;
        }
        if (typeof widgetClass !== "function" || !(widgetClass.prototype instanceof BaseWidget)) {
            throw new TypeError(`widget type ${type}: class must extend BaseWidget`);
        }
        this.widget_types[type.toLowerCase()] = widgetClass;
    }

    /**
     * Persists settings and the user key-binding layer through a storage adapter
     * (default: localStorage under "litegraph.settings"). The Editor calls this unless created
     * with `{ skip_persistence: true }`; embedders can call it with their own adapter.
     * Calling it again only switches the storage.
     * @param {{load(): object, save(values: object): void}} [storage]
     */
    persistPlatformState(storage = SettingsRegistry.localStorageAdapter()) {
        this.setupPlatform();
        this.settings.setStorage(storage);
        const id = "LiteGraph.Keybindings.UserLayer";
        if (!this.settings.has(id)) {
            this.settings.define({
                id,
                type: "json",
                name: "Key bindings changed by the user",
                default: () => ({ bindings: {}, unset: [] }),
                onChange: (value) => this.keybindings.importUserLayer(value),
            });
            this.keybindings.onUserLayerChange = (layer) => this.settings.set(id, layer);
        }
    }

    /**
     * Creates the platform registries once: shared operations (commands), key bindings,
     * settings and extensions. Called by initialize(); safe to call earlier.
     */
    setupPlatform() {
        this.commands ??= new CommandRegistry();
        if (!this.keybindings) {
            this.keybindings = new KeybindingRegistry(this.commands);
            this.commands.installCanvasCommands(this.keybindings, this);
        }
        this.settings ??= new SettingsRegistry();
        this.menus ??= new MenuRegistry(this.commands);
        // headless bundles: no widget classes (widgets stay plain value objects) and no panel editors
        this.widget_types ??= typeof defaultWidgetTypes === "undefined" ? {} : defaultWidgetTypes();
        this.valueTypes ??= new ValueTypeRegistry();
        this.panel_editors ??= typeof PanelBuilder === "undefined" ? {} : { ...defaultPanelEditors(), ...PanelBuilder.extraEditors() };
        this.panel_sections ??= new Map();
        if (!this.settings.has(CallbackHandler.STRICT_HANDLED)) {
            this.settings.define({ id: CallbackHandler.STRICT_HANDLED, name: "Hooks: only true or {return_value: true} counts as handled", default: false, tooltip: "Off: each hook site keeps its own rule and warns once when another truthy result decided it. On: every site uses the strict rule (decision 0007)." });
        }
        if (!this.settings.has("LiteGraph.Panel.Side")) {
            // side panels (options, node details): where they dock, their width, remembered state
            this.settings.define({ id: "LiteGraph.Panel.Side", name: "Side panels dock on the", type: "combo", options: [{ text: "Left", value: "left" }, { text: "Right", value: "right" }], default: "left", tooltip: "Where the options and node panels open. The ⇆ button in a panel switches it." });
            this.settings.define({ id: "LiteGraph.Panel.Width", name: "Side panel width (px)", type: "number", default: null, hidden: true, min: 160, max: 2000, step: 10, unit: "px", tooltip: "The side panel's width, set by dragging its edge. Empty: the default width." });
            this.settings.define({ id: "LiteGraph.Panel.Collapsed", type: "json", name: "Collapsed panel sections", default: () => ({}), hidden: true, tooltip: "Which side panel sections are collapsed, remembered between visits." });
            this.settings.define({ id: "LiteGraph.Menu.Keyboard", name: "Context menu keyboard controls", type: "combo", options: [{ text: "Type to filter, arrows to move", value: "search" }, { text: "Arrows only, no filter", value: "navigate" }, { text: "Off: pointer only", value: "off" }], default: "search", tooltip: "Search and navigate menus, navigate without a filter, or use pointer controls only." });
            this.settings.define({ id: "LiteGraph.Panel.NodeRemoved", name: "Node panel when its node is removed", type: "combo", default: "keep", options: [
                { text: "Stay open for the next node", value: "keep" }, { text: "Close", value: "close" },
            ], tooltip: "Removing the node shown in the details panel leaves the panel open and empty until you select another node, or closes it." });
            this.settings.define({ id: "LiteGraph.Panel.FollowSelection", name: "The node panel follows the selection", default: false, tooltip: "Selecting another node shows it in the open node panel. The ⌖ button in the panel toggles it." });
            this.settings.define({
                id: "LiteGraph.Panel.AutoHide", name: "Panel auto-hide", type: "combo", default: "none",
                options: [
                    { text: "Manual close", value: "none" },
                    { text: "Click outside", value: "outside-click" },
                    { text: "After losing focus", value: "focus-loss" },
                ], tooltip: "When a side panel closes by itself: never (its close button), on a click outside it, or a moment after the focus leaves it (the timeout below)." });
            this.settings.define({ id: "LiteGraph.Panel.AutoHideDelay", name: "Panel focus-loss timeout", type: "number", default: 1200, min: 0, max: 60000, step: 100, unit: "ms", tooltip: "With After losing focus: how long a panel waits before it closes. 0 closes it at once." });
            this.settings.define({ id: "LiteGraph.Panel.PropertySort", name: "Node panel property order", type: "combo", options: [{ text: "As the node type declares them", value: "declared" }, { text: "Alphabetical", value: "az" }, { text: "Changed values first", value: "modified" }], default: "declared", tooltip: "declared: as the node type lists them; az: alphabetical; modified: changed values first." });
            this.settings.define({ id: "LiteGraph.Canvas.Defaults", type: "json", name: "Canvas option defaults", default: () => ({}), hidden: true, tooltip: "Written by \"Save canvas as defaults\" in the options panel; applied to new canvases." });
        }
        if (!this.nodeSearch) {
            this.nodeSearch = new NodeSearch();
            // definition filters: deprecated nodes are hidden unless a setting shows them
            this.settings.define({ id: "LiteGraph.Search.ShowDeprecated", name: "Show deprecated nodes in search", default: false, tooltip: "Deprecated node types are left out of search, Add Node and the palette unless this is on. They still load and run." });
            this.settings.define({ id: "LiteGraph.Search.ShowUnsupported", name: "Offer nodes this host cannot run", default: false, tooltip: "On: search, Add Node, the palette and the wire suggestions also list types that need something this host lacks, such as MIDI or WebGL. Off: they are left out, but still load and save." });
            this.settings.define({ id: "LiteGraph.Search.ShowExperimental", name: "Show experimental nodes in search", default: true, tooltip: "Experimental node types appear in search, Add Node and the palette. Off: they are left out, but still load and run." });
            this.settings.define({ id: "LiteGraph.Search.Fuzzy", name: "Forgiving node search", type: "combo", options: [{ text: "Typos and letters in order", value: "typo" }, { text: "Letters in order only", value: "subsequence" }, { text: "Off: prefixes, words and initials", value: "off" }], default: "typo", tooltip: "typo: also match one or two wrong letters and letters in order; subsequence: letters in order only; off: prefixes, words, initials and substrings only." });
            this.settings.define({ id: "LiteGraph.Search.Synonyms", name: "Search with synonyms", default: true, tooltip: "A word that matches nothing directly is also tried as its synonyms (text and string, list and array, float and number, bool and toggle, ...), ranked below direct matches. NodeSearch.registerSynonyms adds groups. Off: only the words typed." });
            this.settings.define({ id: "LiteGraph.Search.Operators", name: "Search operators as symbols", default: true, tooltip: "\">\", \"<=\", \"a>b\" find comparisons and other nodes with that operator (not \"->\"); words such as greater, less and not equal find them too. Off: symbols are plain text, as before." });
            this.settings.define({ id: "LiteGraph.Search.TypeWords", name: "Understand \"gives\" and \"takes\" in search", default: true, tooltip: "\"gives boolean\" and \"returns number\" filter by output type (like o:), \"takes string\" by input type (like i:)." });
            this.settings.define({ id: "LiteGraph.Search.Weights", name: "Node search ranking", type: "combo", options: Object.keys(NodeSearch.PRESETS).map((value) => ({ text: { balanced: "Balanced", strict: "Strict: text only", habit: "Habit: favourites and recents weigh more" }[value] ?? value, value })), default: "balanced", tooltip: "balanced: text first, then favourites, recents and frequency; strict: text only, no typo or subsequence matching; habit: favourites, recents and frequency weigh more." });
            this.settings.define({ id: "LiteGraph.Search.Sort", name: "Node search order", type: "combo", options: NodeSearch.SORT_MODES.map((value) => ({ text: { relevance: "Best match", az: "Title A–Z", category: "Category, then best match", recent: "Recently inserted", frequent: "Most inserted" }[value] ?? value, value })), default: "relevance", tooltip: "relevance: best match first; az: by title; category: by category, then relevance; recent: recently inserted first; frequent: most inserted first." });
            this.settings.define({ id: "LiteGraph.Search.StrongFirst", name: "Matching names first in every search order", default: true, tooltip: "Whatever the order (A-Z, category, recent, most inserted), a node named what you typed comes first, then names that contain it, then matches in descriptions and the like. Off: the order alone decides." });
            this.settings.define({ id: "LiteGraph.Search.CommonFirst", name: "Basic nodes first in search", default: true, tooltip: "Primitives such as Const Number, Const String and Variable, then everyday nodes such as Add and If, rank higher when what you type matches their name. A better match, or a node you use often, can still come first. Off: all nodes rank alike." });
            this.settings.define({ id: "LiteGraph.Search.Variables", name: "Offer variables in search", default: true, tooltip: "Search lists Get and Set for each variable of the open document. Off: only the Variable node." });
            this.settings.define({ id: "LiteGraph.Search.RememberUsage", name: "Remember inserted nodes for search ranking", default: true, tooltip: "Off: inserted types are not recorded, and recents and frequency no longer rank. Favourites still do." });
            // the search box (src/searchbox.js)
            this.settings.define({ id: "LiteGraph.Search.Limit", name: "Node search: results shown", type: "number", default: 100, min: 0, max: 2000, step: 10, tooltip: "0 shows every result. LGraphCanvas.search_limit, when set (not -1), takes precedence." });
            this.settings.define({ id: "LiteGraph.Search.Debounce", name: "Node search: delay after typing", type: "number", default: 60, min: 0, max: 1000, step: 10, unit: "ms", tooltip: "How long the search box waits after the last key before it refreshes the results. 0 refreshes on every key." });
            this.settings.define({ id: "LiteGraph.Search.ShowDetails", name: "Node search: show the details pane", default: true, tooltip: "The search box shows a pane with the highlighted node's description, slots and pack. Off: results only." });
            this.settings.define({ id: "LiteGraph.Search.ShowSlots", name: "Node search: show slot types in results", default: true, tooltip: "Each result lists its input and output types. Off: titles and categories only." });
            this.settings.define({ id: "LiteGraph.Search.GroupBy", name: "Node search: group results", type: "combo", options: [{ text: "One list", value: "none" }, { text: "By category", value: "category" }, { text: "By pack", value: "pack" }], default: "none", tooltip: "Results in one list, or in sections by category or by pack." });
            this.settings.define({ id: "LiteGraph.Search.ProbeSlots", name: "Node search: learn undeclared slots", type: "combo", options: [{ text: "Safe nodes only", value: "safe" }, { text: "All nodes", value: "all" }, { text: "Never", value: "off" }], default: "safe", tooltip: "To rank nodes for a dragged link, the search may create a node once to learn the slots its type does not declare. safe: only nodes without audio, MIDI, network or custom capabilities; all: every node (one may open a device or an audio context); off: never, so such nodes are not ranked." });
            this.settings.define({ id: "LiteGraph.Search.TypeSelects", name: "Node search: type lists instead of chips", default: false, tooltip: "With type filtering on (search_filter_enabled), show the two slot-type lists of earlier versions instead of the connection chips." });
            this.settings.define({ id: "LiteGraph.Search.Usage", type: "json", name: "Node search usage counts", default: () => ({ version: 1, types: {} }), hidden: true, tooltip: "How often each node type was inserted, for search ranking (Remember inserted nodes). Stored state." });
            this.nodeSearch.registerFilter({ id: "core.deprecated", name: "Deprecated", predicate: (def) => !def.deprecated, lift: "deprecated", enabled: () => !this.settings.get("LiteGraph.Search.ShowDeprecated") });
            this.nodeSearch.registerFilter({ id: "core.experimental", name: "Experimental", predicate: (def) => !def.experimental, lift: "experimental", enabled: () => !this.settings.get("LiteGraph.Search.ShowExperimental") });
            // more kinds of results: search box extras (presets) and the document's subgraph definitions
            this.nodeSearch.registerSearchProvider(NodeSearch.presetsProvider());
            this.nodeSearch.registerSearchProvider(NodeSearch.subgraphsProvider());
        }
        if (!this.nodeBadges) {
            this.nodeBadges = createNodeBadgeRegistry();
            // built-in badges, off unless a setting shows them
            this.settings.define({ id: "LiteGraph.Node.IdBadge", name: "Show node id badges", default: false, tooltip: "A #id badge in each node's title bar, as in ComfyUI: useful when a report or a log names node ids." });
            this.settings.define({ id: "LiteGraph.Node.SourceBadge", name: "Show node source badges", default: false, tooltip: "A badge with the pack a node comes from, for nodes outside the core." });
            this.settings.define({ id: "LiteGraph.Node.LifecycleBadge", name: "Show deprecated and experimental badges", default: true, tooltip: "Deprecated and experimental nodes show a badge in their title bar. Off: no badge; they work the same." });
            this.settings.define({ id: "LiteGraph.Group.HeaderToggle", name: "Show group actions in headers", default: true, tooltip: "Open the group menu from the ellipsis in its title." });
            this.settings.define({ id: "LiteGraph.Canvas.SnapToItems", name: "Snap to nodes and groups", default: true, tooltip: "Align nearby edges and centres during a drag. Hold Shift to move freely." });
            this.settings.define({ id: "LiteGraph.Canvas.SnapRange", name: "Snap only to items within (px)", type: "number", default: 300, min: 20, max: 4000, step: 10, unit: "px",
                tooltip: "Screen distance from the dragged item; farther nodes and groups are not aligned to." });
            this.settings.define({ id: "LiteGraph.Canvas.SnapMaxItems", name: "Snap to at most the nearest", type: "number", default: 12, min: 0, max: 200, step: 1,
                tooltip: "When more items are within range, only the nearest are compared. 0: no limit." });
            this.settings.define({ id: "LiteGraph.Group.BodyDrag", name: "Dragging a group's empty body", type: "combo", options: [{ text: "Pans the view", value: "pan" }, { text: "Moves the group (legacy)", value: "move" }], default: "pan", tooltip: "pan: moves the view; the title bar or Alt+drag moves the group. move: moves the group (legacy LiteGraph)." });
            this.settings.define({ id: "LiteGraph.Group.TitleScale", name: "Keep group titles readable at every zoom", default: true, tooltip: "The title's on-screen size stays between the min and max px below. Off: the title scales with the canvas (legacy)." });
            this.settings.define({ id: "LiteGraph.Group.TitleOverflow", name: "Allow group titles to extend past their bounds", default: false, tooltip: "A long group title may extend past the group's right edge. Off: it stays within the group's width." });
            this.settings.define({ id: "LiteGraph.Group.MenuPosition", name: "Group entries in the canvas menu", type: "combo", options: [{ text: "At the top", value: "top" }, { text: "At the bottom", value: "bottom" }], default: "top",
                tooltip: "Right-clicking a group's body: top puts Edit Group and Select nodes first; bottom puts them after the canvas entries (as before)." });
            this.settings.define({ id: "LiteGraph.Group.MultilineTitle", name: "Edit group titles on several lines", default: true,
                tooltip: "On: the group title editor is a text box where Enter adds a line and Ctrl+Enter accepts; each line is drawn on its own line and the title band grows with it. Off: a one-line field (Enter accepts)." });
            this.settings.define({ id: "LiteGraph.Group.TitleMaxLines", name: "Most group title lines drawn", type: "number", default: 0, min: 0, max: 20, step: 1,
                tooltip: "0: all lines (wrapped titles as before). A number: lines past it are not drawn, and the title band never grows beyond it." });
            this.settings.define({ id: "LiteGraph.Node.MultilineTitle", name: "Edit node titles on several lines", default: false,
                tooltip: "On: the node title editor is a text box where Enter adds a line and Ctrl+Enter accepts. Off: a one-line field (legacy). Node titles are still drawn on one line." });
            this.settings.define({ id: "LiteGraph.Widget.ToggleStyle", name: "On/off widgets look like", type: "combo", default: "switch", options: [
                { text: "A switch", value: "switch" }, { text: "A light and on/off (classic)", value: "classic" },
            ], tooltip: "How a boolean is drawn on nodes: a switch, as in Details, or the classic light with its text. A click anywhere on the row changes it either way." });
            this.settings.define({ id: "LiteGraph.Widget.TextLines", name: "Lines shown by multi-line text widgets", type: "number", default: 1, min: 1, max: 20, step: 1,
                tooltip: "For text widgets marked multi-line (such as the 'text' and 'code' value types) that don't set their own line count. 1: one line, as before; the full text opens in a text box when clicked. More: the label on the first row and the wrapped text below. Nodes saved with a smaller size may need resizing." });
            this.settings.define({ id: "LiteGraph.Group.TitleTooltip", name: "Show full group title on hover", default: true, tooltip: "Hovering a group title that does not fit shows it in full." });
            this.settings.define({ id: "LiteGraph.Group.TitleMinPx", name: "Smallest group title on screen (px)", type: "number", default: 12, min: 6, max: 96, step: 1, unit: "px", tooltip: "With readable group titles on: the smallest a group title gets on screen when zoomed out." });
            this.settings.define({ id: "LiteGraph.Group.TitleMaxPx", name: "Largest group title on screen (px)", type: "number", default: 48, min: 8, max: 200, step: 1, unit: "px", tooltip: "With readable group titles on: the largest a group title gets on screen when zoomed in." });
            this.settings.define({ id: "LiteGraph.Canvas.LiveShow", name: "Live mode shows", type: "combo", default: "controls", options: [
                { text: "Controls and displays", value: "controls" }, { text: "Displays only", value: "displays" }, { text: "Only nodes marked Show in Live mode", value: "marked" },
            ], tooltip: "Controls are nodes with a widget to operate, such as Const Number or Counter; displays draw their own content. A node's own Show in Live mode choice always wins." });
            this.settings.define({ id: "LiteGraph.Canvas.LiveClassDefaults", name: "Show display nodes in Live mode", default: true,
                tooltip: "Node types that declare it (such as Watch) are drawn whole in Live mode. A node's own Show in Live mode choice always wins. Off: only the node's choice and the legacy rule (nodes that draw content)." });
            this.settings.define({ id: "LiteGraph.Group.TitleOverlay", name: "Draw group titles over their nodes when zoomed out", default: false,
                tooltip: "Between the two zoom levels below, each group's title is drawn centred over the nodes it contains. Whether a press on it moves the group is the next setting." });
            this.settings.define({ id: "LiteGraph.Group.TitleOverlayDrag", name: "Drag a group by its zoomed-out title", default: true,
                tooltip: "On: pressing a big group title drawn over the nodes moves the group with its contents (Ctrl is box selection as usual). Off: the title is display only and presses go to what is underneath." });
            this.settings.define({ id: "LiteGraph.Group.FarBodyDrag", name: "Drag groups by their body when zoomed out", default: false,
                tooltip: "On: below the zoom level of the next setting, pressing a group's empty body (not a node) moves the group, as its title does, whatever 'Dragging a group's empty body' says. Off: the body behaves as at every zoom." });
            this.settings.define({ id: "LiteGraph.Group.FarZoom", name: "Zoomed out means below zoom", type: "number", default: 0.5, min: 0.05, max: 4, step: 0.05,
                tooltip: "Used by 'Drag groups by their body when zoomed out'. 1 is 100%; 0.5 is half size." });
            this.settings.define({ id: "LiteGraph.Group.TitleOverlayMinZoom", name: "Group title overlay from zoom", type: "number", default: 0, min: 0, max: 4, step: 0.05, tooltip: "The title overlay shows from this zoom level up (smaller numbers are further zoomed out). 0: at every zoom out, however far." });
            this.settings.define({ id: "LiteGraph.Group.TitleOverlayMaxZoom", name: "Group title overlay up to zoom", type: "number", default: 0.6, min: 0, max: 4, step: 0.05, tooltip: "The title overlay shows up to this zoom level; zoomed in further, the normal group title shows." });
            this.settings.define({ id: "LiteGraph.Subgraph.PasteLinked", name: "Pasted or duplicated subgraphs share their definition", default: true, tooltip: "Pasted or duplicated subgraph nodes share one definition, so an edit inside one changes all of them. Off: each copy gets its own definition." });
            // the last word when neither the node, the document nor the host chose (src/invaliddata.js)
            this.settings.define({ id: "LiteGraph.Execution.InvalidData", name: "When a node gets data it cannot use", type: "combo", options: [{ text: "Clear its result and go on", value: "recover" }, { text: "Use its fallback value", value: "fallback" }, { text: "Stop the graph", value: "stop" }], default: "recover", tooltip: "recover: the node publishes nothing until it gets a usable value; fallback: it goes on with its documented replacement; stop: the graph stops. A graph (config.on_invalid_data) or a node (on_invalid) can choose for itself, within what the host allows." });
            this.settings.define({ id: "LiteGraph.Execution.MaxEventDepth", name: "Deepest nesting of actions and executions in one event chain", default: 256, type: "number", min: 1, max: 100000, step: 1, tooltip: "An event chain (actions that trigger actions) nested deeper than this is stopped and reported, so a loop cannot freeze the page." });
            this.settings.define({ id: "LiteGraph.Execution.MaxEventPasses", name: "Passes that deliver queued inner events at a subgraph or function boundary", default: 64, type: "number", min: 1, max: 100000, step: 1, tooltip: "Events sent inside a subgraph or function are delivered in passes; after this many passes with events still queued, the rest are dropped and reported." });
            this.settings.define({ id: "LiteGraph.Execution.AlwaysValues", name: "When Always nodes show a changed value", type: "combo", options: [{ text: "As the graph says (new graphs: at once)", value: "document" }, { text: "At once, in all graphs", value: "at-once" }, { text: "In the next step, in all graphs", value: "next-step" }], default: "document", onChange: () => ExecutionEngine._unsettle(), tooltip: "An event can change a value in the middle of a step: a Data Store in a loop, for example. At once: what reads it after that gets the new value. In the next step: it gets the old one until the node has its next turn. Each graph keeps its own choice (Options, Graph tab); graphs saved before this choice existed show values in the next step." });
            this.settings.define({ id: "LiteGraph.Execution.AllowAnyMode", name: "Allow node modes their type declares invalid", default: false, tooltip: "Each node type declares the modes it supports under each execution model; others are refused with the reason. On: any mode is accepted, for experiments." });
            this.settings.define({ id: "LiteGraph.Execution.SkipUnchanged", name: "Skip On Request nodes that nothing before them changed", default: false, onChange: (on) => { ExecutionEngine.skipUnchanged = on; }, tooltip: "On: a step does not look at such nodes at all, so large graphs in which little changes step faster. A number, text or boolean set again is no change. For code that changes nodes with setProperty and changeMode; after a direct write to node.properties or node.mode it has to call LiteGraph.ExecutionEngine.touch(node)." });
            this.settings.define({ id: "LiteGraph.Node.PinStyle", name: "Node pin (title box) style", type: "combo", options: [{ text: "Classic", value: "classic" }, { text: "By mode and run state", value: "modes" }], default: "classic", tooltip: "classic: as before. modes: shape and colour by node mode, with run state rings (needs the node_pin extension; otherwise classic)." });
            this.settings.define({ id: "LiteGraph.Node.TitleQuickMenu", name: "Right-click on a node title opens the pin quick menu", default: false, tooltip: "The pin (title box) always opens it when an extension contributes items; \"More…\" opens the full node menu." });
            this.settings.define({ id: "LiteGraph.Node.ExecSlots", name: "Create onTrigger / onExecuted slots when an event link is dropped on a node", type: "combo", options: [{ text: "As the execution model says", value: "auto" }, { text: "Always", value: "on" }, { text: "Never", value: "off" }], default: "auto", tooltip: "auto: as the document's execution model says (on under ancestors), unless code assigned LiteGraph.do_add_triggers_slots." });
            this.settings.define({ id: "LiteGraph.Node.ExecSlotLayout", name: "Where the onTrigger / onExecuted slots sit", type: "combo", options: [{ text: "High on the node, by the title", value: "title" }, { text: "In the slot rows", value: "rows" }, { text: "At the upper and lower edges", value: "edges" }], default: "title", tooltip: "Title: high on the node. Rows: alongside the data slots. Edges: at the upper and lower edges of the body." });
            this.settings.define({ id: "LiteGraph.Compat.UnmarkedMode4", name: "Mode 4 in documents without a LiteGraph version means", type: "combo", options: [{ text: "Bypass (ComfyUI, current LiteGraph)", value: "bypass" }, { text: "On Request (LiteGraph before 2026-11-18)", value: "on_request" }], default: "bypass", tooltip: "bypass: as in ComfyUI and current LiteGraph. on_request: for files saved by LiteGraph builds older than 2026-11-18, where mode 4 was On Request (tools/migrate-modes.mjs rewrites such files)." });
            this.settings.define({ id: "LiteGraph.Compat.RerouteNodesOnLoad", name: "Legacy Reroute nodes in loaded documents", type: "combo", options: [{ text: "Stay nodes (as saved)", value: "keep" }, { text: "Become native reroutes", value: "convert" }], default: "keep", tooltip: "ComfyUI documents made with Reroute nodes. keep: they load and run as pass-through nodes and save unchanged; convert them later with the command Convert Reroute nodes to native reroutes. convert: on load, each becomes a native reroute on the same route (saving then writes native reroutes)." });
            this.settings.define({ id: "LiteGraph.Node.ExecutionBadge", name: "Show execution problems (graph.checkExecution) as node badges", default: false, tooltip: "Nodes that graph.checkExecution reports (a mode or a link the execution model cannot run) get a warning badge with the reason." });
            // execution problems (graph.checkExecution), refreshed at most twice a second per document
            this.nodeBadges.register((node) => {
                if (!this.settings.get("LiteGraph.Node.ExecutionBadge")) return null;
                const root = node.graph?.rootGraph;
                if (!root?.checkExecution) return null;
                const now = Date.now();
                if (!root._execution_issues || now - (root._execution_issues_time ?? 0) > 500) {
                    root.checkExecution();
                    root._execution_issues_time = now;
                }
                const issue = root._execution_issues.get(node);
                return issue ? { text: "⚠ exec", title: issue.message, fgColor: "#FED", bgColor: "rgba(150,80,20,0.85)" } : null;
            });
            this.nodeBadges.register((node) => {
                if (!this.settings.get("LiteGraph.Node.LifecycleBadge")) return null;
                const def = this.getNodeDefinition?.(node.type) ?? node.constructor ?? {};
                if (def.deprecated) return { text: "deprecated", fgColor: "#FDD", bgColor: "rgba(140,40,40,0.8)" };
                if (def.experimental) return { text: "experimental", fgColor: "#FFE", bgColor: "rgba(120,100,30,0.8)" };
                return null;
            });
            // library state: a node waiting for its libraries, or whose libraries failed to load
            this.settings.define({ id: "LiteGraph.Node.LibraryBadge", name: "Show library loading and error badges", default: true, tooltip: "Nodes whose libraries are loading, or failed to load, show it in their title bar." });
            this.nodeBadges.register((node) => {
                if (!this.settings.get("LiteGraph.Node.LibraryBadge")) return null;
                if (!node.libraries?.length && !node.requiredLibraries?.length) return null;
                if (node.initialization_state === "loading") return { text: "loading libraries", fgColor: "#DDE", bgColor: "rgba(40,60,110,0.85)" };
                if (node.initialization_state === "error" && !node.wrong_environment) {
                    const message = node.initialization_error?.message ?? String(node.initialization_error ?? "");
                    return { text: "library error", title: message, fgColor: "#FDD", bgColor: "rgba(140,40,40,0.85)" };
                }
                return null;
            });
            this.nodeBadges.register((node) => this.settings.get("LiteGraph.Node.IdBadge") ? { text: `#${node.id}` } : null);
            this.settings.define({ id: "LiteGraph.Subgraph.UpdateBadge", name: "Show an update badge on components with a newer registered revision", default: true, tooltip: "A component node whose registered source has a newer revision shows an update badge; its menu updates it." });
            this.nodeBadges.register((node) => (this.settings.get("LiteGraph.Subgraph.UpdateBadge") && node.hasSourceUpdate?.())
                ? { text: "update", fgColor: "#EFE", bgColor: "rgba(40,110,60,0.85)" } : null);
            this.nodeBadges.register((node) => {
                if (!this.settings.get("LiteGraph.Node.SourceBadge")) return null;
                const source = node.constructor?.source ?? this.getNodeDefinition?.(node.type)?.source;
                return source && source !== "core" ? { text: String(source) } : null;
            });
        }
        this.extensions ??= new ExtensionRegistry(this);
        this.keybindings.isCommandInactive ??= (id) => this.extensions.isCommandInactive?.(id) === true;
        this.layout ??= new LayoutRegistry();
        this.palette ??= new NodePalette(this);
        if (!this.settings.has("LiteGraph.Palette.Favorites")) {
            this.settings.define({ id: "LiteGraph.Palette.Favorites", type: "json", name: "Favourite node types (palette)", default: () => [], hidden: true, tooltip: "Node types starred as favourites in the Nodes palette and search. Stored state." });
            this.settings.define({ id: "LiteGraph.Palette.Recent", type: "json", name: "Recently inserted node types (palette)", default: () => [], hidden: true, tooltip: "Node types inserted recently, for the palette's Recent list. Stored state." });
        }
        // limits of the validated loader (graph.configureValidated, graph.load, the runner)
        GraphLoader.defineSettings(this.settings);
        if (!this.settings.has("LiteGraph.Layout.Engine")) {
            this.settings.define({ id: "LiteGraph.Layout.Engine", name: "Auto-layout engine (dagre, layered, or a registered one)", default: "dagre", tooltip: "The engine Auto layout uses: dagre (built in), layered, or the name of one a host registered with LiteGraph.layout." });
        }
        if (typeof LinkStyleRegistry !== "undefined") { // link drawing: not in the headless bundles
            this.linkRouters ??= new LinkRouterRegistry();
            this.linkStyles ??= new LinkStyleRegistry();
            LinkStyleRegistry.defineSettings(this); // the "activity" style's settings and quality option (M4 note)
            this.RenderLink ??= RenderLink;
        }
        if (!this.settings.has("LiteGraph.Canvas.ValueTypeColors")) {
            this.settings.define({ id: "LiteGraph.Canvas.ValueTypeColors", name: "Color values by slot type", default: true, tooltip: "Widget and socket values are coloured by their slot type, like the sockets. Off: the plain text colour." });
            this.settings.define({ id: "LiteGraph.Canvas.ValueTextTone", name: "Value text shade", type: "number", default: 0.25, min: -1, max: 1, step: 0.05, tooltip: "Zero matches the socket. Positive values lighten text and negative values darken it." });
            this.settings.define({ id: "LiteGraph.Canvas.ValuePreviewZoom", name: "Minimum zoom for compact widgets", type: "number", default: 0.45, min: 0, max: 4, step: 0.05, tooltip: "Zoomed out below this, nodes show an overview instead of widget values. 0: always values." });
            this.settings.define({ id: "LiteGraph.Canvas.OverviewNodeType", name: "Show node type in the centre when zoomed out", default: false, tooltip: "In the zoomed-out overview, nodes show their type in the centre instead of their title." });
            this.settings.define({ id: "LiteGraph.Canvas.SocketValueDisplay", name: "Socket value display", type: "combo", default: "hover", options: [
                { text: "On socket hover", value: "hover" }, { text: "Tooltip only", value: "tooltip" },
                { text: "Always beside socket", value: "always" }, { text: "Hide values", value: "off" },
            ], tooltip: "Where a socket's current value shows: beside the socket on hover, only in its tooltip, always beside it, or nowhere." });
            this.settings.define({ id: "LiteGraph.Canvas.ConnectedValues", name: "Show connected standalone widget values", default: true, tooltip: "A widget whose input is connected still shows the incoming value. Off: it shows only that it is connected." });
            this.settings.define({ id: "LiteGraph.Canvas.ValueDetailZoom", name: "Minimum zoom for widget controls and type colors", type: "number", default: 1, min: 0, max: 4, step: 0.1, tooltip: "1 is normal zoom. Below this zoom widgets use compact controls." });
        }
        if (!this.settings.has("LiteGraph.Node.AutoInputWidgets")) {
            this.settings.define({ id: "LiteGraph.Node.AutoInputWidgets", name: "Show automatic input widgets", default: true, tooltip: "Inputs of value types get an inline editor while they are not connected (a number field, a toggle…). Off: plain sockets." });
        }
        if (!this.settings.has("LiteGraph.Node.ResizeLimit")) {
            this.settings.define({ id: "LiteGraph.Node.ResizeLimit", name: "Smallest node size when resizing", type: "combo", default: "free", options: [
                { text: "Any size", value: "free" }, { text: "Keep sockets visible", value: "slots" }, { text: "Keep all content visible", value: "content" },
            ], tooltip: "How far a node can be shrunk by dragging its corner. A node can have its own choice: Appearance, Smallest size in its menu." });
        }
        if (!this.settings.has("LiteGraph.Node.VariableScope")) {
            this.settings.define({ id: "LiteGraph.Node.VariableScope", name: "Who shares a new variable", type: "combo", default: "litegraph", options: [
                { text: "All graphs", value: "litegraph" }, { text: "The graph and the graphs around it", value: "graph and its parents" }, { text: "The graph only", value: "graph" },
            ], tooltip: "The container a new Variable node starts with. All graphs also shares names between documents open in one page. Saved nodes keep their own." });
        }
        if (!this.settings.has("LiteGraph.Node.CollapsedShow")) {
            this.settings.define({ id: "LiteGraph.Node.CollapsedShow", name: "Collapsed nodes show", type: "combo", default: "auto", options: [
                { text: "Automatic: editor or value for basic nodes, title for the rest", value: "auto" }, { text: "Title", value: "title" }, { text: "Value", value: "value" },
                { text: "Title and value", value: "title-value" }, { text: "Editor", value: "editor" },
            ], tooltip: "What a collapsed node shows. A node without a value or an editor shows its title. A node can have its own choice: Appearance, When collapsed, show in its menu." });
        }
        if (!this.settings.has("LiteGraph.Node.CustomOutputs")) {
            this.settings.define({ id: "LiteGraph.Node.CustomOutputs", name: "Allow custom outputs and output widgets", default: false,
                tooltip: "Offers Create output, Expose as output and widgets on your own outputs. A widget on a computed output only shows its value." });
        }
        if (!this.settings.has("LiteGraph.Node.TooltipMode")) {
            this.settings.define({ id: "LiteGraph.Node.TooltipMode", name: "Node tooltip shows on", type: "combo", default: "hover", options: [
                { text: "Node hover", value: "hover" }, { text: "Title hover", value: "title" }, { text: "Selected node hover", value: "selected" },
                { text: "Selected node title hover", value: "selected-title" }, { text: "Off", value: "off" },
            ], tooltip: "Widget and socket tooltips follow this unless set on their own." });
            this.settings.define({ id: "LiteGraph.Node.TooltipWidgets", name: "Widget tooltips", type: "combo", default: "node", options: [
                { text: "Like the node tooltip", value: "node" }, { text: "On hover", value: "hover" }, { text: "Off", value: "off" },
            ], tooltip: "Hovering a widget shows its description: as the node tooltip setting says, always on hover, or never." });
            this.settings.define({ id: "LiteGraph.Node.TooltipSockets", name: "Socket tooltips", type: "combo", default: "node", options: [
                { text: "Like the node tooltip", value: "node" }, { text: "On hover", value: "hover" }, { text: "Off", value: "off" },
            ], tooltip: "Hovering a socket shows its name and type: as the node tooltip setting says, always on hover, or never." });
            this.settings.define({ id: "LiteGraph.Node.TooltipContent", name: "Node tooltip content", type: "combo", default: "full", options: [
                { text: "Description and usage", value: "full" }, { text: "Short: title and type", value: "short" }, { text: "Short, then description", value: "short-full" },
            ], tooltip: "What the node tooltip shows: the description and usage, a short card (title, type, category), or the short card, then the description." });
            this.settings.define({ id: "LiteGraph.Node.TooltipInteractive", name: "Interactive node tooltip", default: false,
                tooltip: "The node card can be hovered into, its text selected, and its title and description edited." });
            this.settings.define({ id: "LiteGraph.Node.TooltipShowMode", name: "Show the node mode in short tooltips", default: false, tooltip: "Short node tooltips also show the node's mode (Always, Never, Bypass…)." });
            this.settings.define({ id: "LiteGraph.Node.TooltipHelpButton", name: "Show a ? in node titles for the description", default: false,
                tooltip: "Hovering the ? shows the full description, whatever the tooltip settings." });
            this.settings.define({ id: "LiteGraph.Node.SocketCard", name: "Socket hover card", type: "combo", default: "value", options: [
                { text: "Value card, like the link centre", value: "value" }, { text: "Plain tooltip", value: "tooltip" },
            ], tooltip: "The card shown on socket hover: the name in a larger font, the type tag and the coloured value (only the name before a value exists), or the plain text tooltip." });
            this.settings.define({ id: "LiteGraph.Canvas.LinkTooltip", name: "Link tooltips", type: "combo", default: "hover", options: [
                { text: "On link centre hover", value: "hover" }, { text: "Off", value: "off" },
            ], tooltip: "Hovering a link's centre shows a card with the output name, its type and a sample of the value. Off: no card." });
            this.settings.define({ id: "LiteGraph.Canvas.LinkTooltipStyle", name: "Link tooltip style", type: "combo", default: "card", options: [
                { text: "Value card", value: "card" }, { text: "Like node tooltips", value: "shared" },
            ], tooltip: "The link card's look: its own value card, or the style of node tooltips (Tooltip style)." });
            this.settings.define({ id: "LiteGraph.Node.TooltipSlotHelp", name: "Include slot descriptions in socket cards", default: true, tooltip: "A socket's hover card also says what the slot is for, when its node type describes it. Off: only its name, type and value." });
            this.settings.define({ id: "LiteGraph.Node.TooltipUsage", name: "Include usage in node tooltips", default: true, tooltip: "Node tooltips include the usage text a node type declares, after its description." });
            this.settings.define({ id: "LiteGraph.Node.TooltipFontSize", name: "Tooltip font size", type: "number", default: 12, min: 9, max: 18, step: 1, unit: "px", tooltip: "The text size of node, widget, socket and link cards." });
            this.settings.define({ id: "LiteGraph.Node.TooltipStyle", name: "Tooltip style", type: "combo", default: "classic", options: [
                { text: "Classic", value: "classic" }, { text: "Neutral", value: "neutral" }, { text: "High contrast", value: "high-contrast" },
            ], tooltip: "The colours of the cards: classic, neutral or high contrast." });
            this.settings.define({ id: "LiteGraph.Node.TooltipMaxWidth", name: "Tooltip maximum width", type: "number", default: 310, min: 140, max: 480, step: 10, unit: "px", tooltip: "The widest a card gets; longer text wraps. A card is as narrow as its text allows." });
        }
        if (!this.settings.has("LiteGraph.Canvas.LinkDropChoices")) {
            this.settings.define({ id: "LiteGraph.Canvas.LinkDropChoices", name: "Link dropped from a connected slot", type: "combo", default: "ask", options: [
                { text: "Ask: new node or insert into a link", value: "ask" }, { text: "Insert into its link", value: "insert" },
            ], tooltip: "While choosing, hovering a link entry highlights the node it would connect to." });
            this.settings.define({ id: "LiteGraph.Canvas.ReconnectChoice", name: "Shift-drag of a connected input", type: "combo", default: "ask", options: [
                { text: "Ask: move, keep both or cancel", value: "ask" }, { text: "Move the link", value: "move" },
            ], tooltip: "Shift-dragging a connected input onto another input asks whether to move the link, keep both or cancel; or it moves the link without asking." });
        }
        if (!this.settings.has("LiteGraph.Canvas.MovedLinkOnDismiss")) {
            this.settings.define({ id: "LiteGraph.Canvas.MovedLinkOnDismiss", name: "Moved link dropped on empty space, menu dismissed", type: "combo", default: "restore", options: [
                { text: "Put the link back", value: "restore" }, { text: "Remove the link", value: "remove" },
            ], tooltip: "A link dragged by its centre (or moved from a socket) and released on empty space opens the new-node menu. Closing it without adding a node puts the link back, or removes it." });
        }
        if (!this.settings.has("LiteGraph.Canvas.LinkDropOnWidget")) {
            this.settings.define({ id: "LiteGraph.Canvas.LinkDropOnWidget", name: "Create an input when a link is dropped on a widget", default: false,
                tooltip: "A link dropped on a widget without a socket gives the widget an input and connects it, when the types match. Off: the drop connects to a matching socket of the node." });
            this.settings.define({ id: "LiteGraph.Canvas.NewNodeTakesValue", name: "A node added for an input takes its value", default: true,
                tooltip: "A constant or control added from an input (middle click, a dropped link or the search) starts with the value the input had. Off: it starts with its own default." });
            this.settings.define({ id: "LiteGraph.Canvas.SelectAddedNode", name: "Select a node when you add it", default: true,
                tooltip: "A node added from the menu, the search, a socket or a dropped file becomes the selection. Off: the selection stays as it was. Nodes added by code are never selected." });
            this.settings.define({ id: "LiteGraph.Canvas.ValueEditorClickOutside", name: "Click outside an open value editor", type: "combo", default: "apply", options: [
                { text: "Apply and close", value: "apply" }, { text: "Close without applying", value: "discard" }, { text: "Stay open", value: "stay" },
            ], tooltip: "What a click outside the popup that edits a value does with what you typed. A value that is not valid is never applied. Escape always cancels." });
        }
        if (!this.settings.has("LiteGraph.Canvas.SlotHitMargin")) {
            this.settings.define({ id: "LiteGraph.Canvas.SlotHitMargin", name: "Socket click margin", type: "number", default: 2, min: 0, max: 12, step: 1,
                tooltip: "How far around a drawn socket a click, right click or hover still counts as on it, in graph units (it grows with the zoom). 0: exactly the drawing." });
            this.settings.define({ id: "LiteGraph.Canvas.SlotHitMarginTouch", name: "Socket touch margin", type: "number", default: 6, min: 0, max: 20, step: 1,
                tooltip: "The same margin for a finger on a touch screen. The socket click margin is the minimum." });
        }
        // reroutes and wire editing (plan 2026-12-19-reroutes-and-wire-editing): one block, one category
        if (!this.settings.has("LiteGraph.Canvas.Reroute.WireHitRadius")) {
            this.settings.define({ id: "LiteGraph.Canvas.Reroute.WireHitRadius", name: "Wire grab distance", type: "number", default: 6, min: 2, max: 20, step: 1, unit: "px",
                tooltip: "How close to a wire, in screen pixels, the pointer counts as on it, at any zoom." });
            this.settings.define({ id: "LiteGraph.Canvas.Reroute.HitRadius", name: "Reroute grab distance", type: "number", default: 9, min: 4, max: 24, step: 1, unit: "px",
                tooltip: "How close to a reroute, in screen pixels, the pointer counts as on it. Zoomed in, the reroute's drawn size is the minimum." });
            this.settings.define({ id: "LiteGraph.Canvas.Reroute.LinkMarkers", name: "Centre circles on a rerouted wire", type: "combo", default: "reroutes", options: [
                { text: "None: its reroutes are the markers", value: "reroutes" },
                { text: "The link's marker on its last segment", value: "last" },
                { text: "A circle on every segment (legacy)", value: "all" },
            ], tooltip: "A wire through reroutes draws no extra circles by default: its reroutes take the marker's role (right click for the link menu, hover for the value card), so every circle on it is a real reroute. A direct link always keeps its centre marker." });
            this.settings.define({ id: "LiteGraph.Canvas.Reroute.Menu", name: "Right click on a reroute opens the link menu", type: "boolean", default: true,
                tooltip: "The same menu as a link's centre marker (Insert node, Add reroute, Go to source or target, Delete link), plus Select chain and Remove reroute; a submenu per link when several share the reroute. Off: the canvas menu." });
            this.settings.define({ id: "LiteGraph.Canvas.Reroute.HoverCard", name: "Hovering a reroute shows the link's value card", type: "boolean", default: true,
                tooltip: "The card a link's centre marker shows (output name, type and a sample of the value) appears on a reroute the link runs through. Needs Link tooltips on." });
        }
        if (!this.settings.has("LiteGraph.Canvas.ClickToConnect")) {
            this.settings.define({ id: "LiteGraph.Canvas.ClickToConnect", name: "Click to connect", default: true,
                tooltip: "Click a socket to pick up a wire, then click to connect or press Escape to cancel. A click on empty canvas drops a waypoint; a double click ends the wire there. Dragging still works." });
        }
        if (!this.settings.has("LiteGraph.Canvas.LinkPan.Enabled")) {
            this.settings.define({ id: "LiteGraph.Canvas.LinkPan.Enabled", name: "Pan at the edge while dragging a link", default: true, tooltip: "While a link is dragged near the canvas edge, the view pans, so nodes off screen can be reached." });
            this.settings.define({ id: "LiteGraph.Canvas.LinkPan.Distance", name: "Link pan edge distance", type: "number", default: 48, min: 0, max: 240, step: 1, unit: "px", tooltip: "How close to the edge, in screen pixels, the pointer must be for the view to pan." });
            this.settings.define({ id: "LiteGraph.Canvas.LinkPan.Acceleration", name: "Link pan acceleration", type: "number", default: 1800, min: 0, max: 10000, step: 50, unit: "px/s²", tooltip: "Zero reaches the target speed immediately." });
            this.settings.define({ id: "LiteGraph.Canvas.LinkPan.MaxSpeed", name: "Link pan maximum speed", type: "number", default: 640, min: 0, max: 3000, step: 10, unit: "px/s", tooltip: "How fast the view pans with the pointer at the edge while a link is dragged. Past the edge the speed grows, up to twice this one edge distance outside." });
        }
        if (!this.settings.has("LiteGraph.Canvas.DragPan.Enabled")) {
            this.settings.define({ id: "LiteGraph.Canvas.DragPan.Enabled", name: "Pan at the edge while dragging nodes", default: true,
                tooltip: "While nodes, reroutes or a group are dragged near or past the canvas edge, the view pans that way and keeps panning while the pointer stays there. The dragged items stay under the pointer." });
            this.settings.define({ id: "LiteGraph.Canvas.DragPan.Distance", name: "Drag pan edge distance", type: "number", default: 48, min: 0, max: 240, step: 1, unit: "px",
                tooltip: "How close to the canvas edge, in screen pixels, the pointer must be while dragging items for the view to pan. Zero turns edge panning off." });
            this.settings.define({ id: "LiteGraph.Canvas.DragPan.Acceleration", name: "Drag pan acceleration", type: "number", default: 1800, min: 0, max: 10000, step: 50, unit: "px/s²",
                tooltip: "How quickly edge panning reaches its speed while dragging items. Zero reaches it immediately." });
            this.settings.define({ id: "LiteGraph.Canvas.DragPan.Speed", name: "Drag pan speed at the edge", type: "number", default: 640, min: 0, max: 3000, step: 10, unit: "px/s",
                tooltip: "How fast the view pans with the pointer at the canvas edge while dragging items. Closer in it is slower; past the edge it grows, up to twice this one edge distance outside." });
            this.settings.define({ id: "LiteGraph.Canvas.DragPan.SpacePan", name: "Hold Space to pan while dragging nodes", default: true,
                tooltip: "Holding Space during a drag of nodes, reroutes or a group pans the view with the pointer; the dragged items stay under the pointer. Release Space to move them again. Off: Space does nothing during the drag." });
        }
        if (!this.settings.has("LiteGraph.Canvas.Quality")) {
            this.settings.define({ id: "LiteGraph.Canvas.Quality", name: "Drawing quality and visual aids", type: "combo", default: "balanced",
                options: [{ text: "Low: fewer aids, cheapest to draw", value: "low" }, { text: "Balanced (default)", value: "balanced" }, { text: "High: more aids, some cost", value: "high" }],
                tooltip: "Choosing a level sets the visual options it covers (link labels and styles, value colours, reroute looks, overview titles) once; each stays tunable on its own afterwards. Balanced is the defaults. Low suits large graphs or slow machines; High adds aids such as fading unrelated links.",
                onChange: (value, previous) => {
                    if (previous !== undefined && previous !== value) this.applyQuality(value);
                } });
        }
        if (!this._coreQualityOptions) {
            // the core's visual aids by level (balanced: each setting's default)
            this._coreQualityOptions = this.addQualityOptions({
                "LiteGraph.Canvas.LinkStyles": { low: [], high: ["labelled", "dim-by-type", "spotlight"] },
                "LiteGraph.Canvas.ValueTypeColors": { low: false, high: true },
                "LiteGraph.Canvas.ConnectedValues": { low: false, high: true },
                "LiteGraph.Canvas.OverviewNodeType": { low: false, high: true },
                "LiteGraph.Group.TitleOverlay": { low: false, high: true },
                "LiteGraph.Canvas.Reroute.LinkMarkers": { low: "reroutes", high: "last" },
            });
        }
        if (!this.settings.has("LiteGraph.Canvas.SlotTypeColors")) {
            this.settings.define({ id: "LiteGraph.Canvas.SlotTypeColors", name: "Colour slots by their type", default: true,
                tooltip: "Slots are filled with the colour of their type, the same as its links (LGraphCanvas.link_type_colors): the declared type, or for a slot that takes any type (a Variable set to any, a Watch) the type of its link, else of the value it holds. Unconnected slots are a darker shade. A slot's own color_on / color_off and the canvas palettes by type still win. Off: the classic grey and green slots." });
        }
        if (!this.settings.has("LiteGraph.Canvas.AltDragClone")) {
            this.settings.define({ id: "LiteGraph.Canvas.AltDragClone", name: "Alt + drag a node to clone it", default: true,
                tooltip: "Holding Alt while pressing on a node adds a copy of it and drags the copy, as in classic LiteGraph and ComfyUI. Off: Alt + drag moves the node itself. The legacy flag LiteGraph.alt_drag_do_clone_nodes, when set to true or false, overrides this. Some desktops use Alt + drag to move windows; turn that off in the system to use this." });
            this.settings.define({ id: "LiteGraph.Canvas.AltDragCloneKeepInputs", name: "Alt + Shift + drag keeps the clone's input links", default: true,
                tooltip: "With Shift held as well, the copy is connected to the same sources as the original's inputs (event links excepted). Off: the copy starts unconnected. The legacy flag LiteGraph.alt_shift_drag_connect_clone_with_input, when set to true or false, overrides this." });
        }
        if (!this.settings.has("LiteGraph.Canvas.PanKey")) {
            this.settings.define({ id: "LiteGraph.Canvas.PanKey", name: "Hold to pan", type: "combo", default: "space",
                options: [{ text: "Space", value: "space" }, { text: "Space or Ctrl", value: "space,ctrl" }, { text: "Space or Shift", value: "space,shift" }, { text: "Space or Alt", value: "space,alt" }],
                tooltip: "The key that pans the view while held: move the pointer, drag, or drag nodes, reroutes or a group. A modifier also pans where the system turns the touchpad off while other keys are held (Linux \"disable while typing\"). While a modifier pans, its own clicks and drags (Ctrl or Shift to select, Alt to clone) pan instead." });
        }
        if (!this.settings.has("LiteGraph.Canvas.LinkStyles")) {
            this.settings.define({ id: "LiteGraph.Canvas.LinkStyles", type: "json", name: "Active link styles, in order (spotlight, dim-by-type, hidden, labelled, or registered ones)", default: () => ["labelled"], tooltip: "The link styles in use, in order: spotlight, dim-by-type, hidden, labelled, or one an extension registers. The View Tools commands add and remove them." });
            this.settings.define({ id: "LiteGraph.Canvas.HiddenLinkTypes", type: "json", name: "Slot types whose links the \"hidden\" link style does not draw", default: () => [], tooltip: "With the hidden link style on, links of these slot types are not drawn, for example [\"number\"]. They still connect and run." });
            this.settings.define({ id: "LiteGraph.Canvas.Minimap", name: "Show a minimap on canvases (Editor)", default: false, tooltip: "New canvases show a minimap. Alt+M (View Tools) shows or hides it and remembers the choice here." });
        }
        if (!this.settings.has("LiteGraph.Canvas.ExecutionOverlays")) {
            this.settings.define({ id: "LiteGraph.Canvas.ExecutionOverlays", name: "Show node status, progress and errors on the canvas", default: true, tooltip: "Nodes show their run status, progress and errors on the canvas. Off: no overlays; the reports still arrive." });
        }
        if (!this.packs) {
            this.packs = new PackRegistry(this);
            this.settings.define({ id: "LiteGraph.Packs.Stamp", name: "Stamp the pack and its version on nodes of non-builtin packs", default: true, tooltip: "Nodes from packs outside the core record their pack and its version when saved, so a missing-nodes report can say which pack to install." });
            this.settings.define({ id: "LiteGraph.Packs.AutoReplace", name: "Apply automatic node replacements when loading", default: true, tooltip: "Node types a pack maps to newer ones are replaced while loading, keeping ids and links. Off: they load as missing nodes." });
            this.settings.define({ id: "LiteGraph.Packs.AllowIncompatible", name: "Register packs whose litegraph requirement does not match", default: false, tooltip: "A pack that requires another LiteGraph version is refused. On: it is registered anyway, and may fail." });
            this.settings.define({ id: "LiteGraph.Packs.Disabled", type: "json", name: "Packs whose setup does not run", default: () => [], tooltip: "Pack ids whose setup does not run, for example [\"my-pack\"]. Their nodes are not registered; documents that use them show missing nodes." });
            // flavours: which packs the palette, the search box and the Add Node menu offer (src/packs.js)
            this.settings.define({ id: "LiteGraph.Packs.Flavor", type: "text", name: "Node flavour: the packs offered when adding nodes", default: () => this.packs._defaultFlavor, tooltip: "A registered flavour (all, scripting, media, web, or one the host adds). Packs outside it still load and run; is:all in a search lists them.", onChange: () => this.packs._offersChanged() });
            this.settings.define({ id: "LiteGraph.Packs.Tunings", type: "json", name: "Packs turned on or off over the flavour", default: () => ({}), onChange: () => this.packs._offersChanged(), tooltip: "Per-pack overrides of the node flavour, for example {\"audio\": true}: true offers a pack the flavour leaves out, false hides one it includes." });
            // node profiles and host policy: inactive until a host attaches one (src/profiles.js)
            this.profiles = new NodeProfiles(this);
            this.nodeSearch?.registerFilter({ id: "core.packs", name: "Packs outside the flavour", predicate: (def) => this.packs.offersType(def.type), lift: "all" });
        }
    }

    // set logging debug_level
    // from -1 (none), 0 (error), .. to 5 (debug) based on console methods 'error', 'warn', 'info', 'log', 'debug'
    // could be set higher to enable verbose logging
    logging_set_level(v) {
        this.debug_level = Number(v);
    }

    /** Report a library diagnostic through the host's existing level-controlled logging sink. */
    logDiagnostic(severity, source, message, ...details) {
        const level = severity === "error" ? 0 : severity === "warn" ? 1 : 4;
        if (level > (this.debug ? this.debug_level : Math.min(this.debug_level, 0))) return;
        const record = { severity, source, message: typeof message === "string" ? message : message?.message ?? source };
        // Traces may contain node values. Keep them out of normal warning and error reports.
        if (this.debug && this.debug_level >= 4) record.details = typeof message === "string" ? details : [message, ...details];
        this.logging(level, record);
    }

    // entrypoint to debug log
    // pass 0 (error) to 4 (debug), (or more for verbose logging)
    logging(lvl/**/) { // arguments

        if (lvl > (this.debug ? this.debug_level : Math.min(this.debug_level, 0))) {
            return; // -- break, log only below or equal current --
        }

        function clean_args(args) {
            let aRet = [];
            if(lvl<0 || lvl>4)
                aRet.push("loglvl:"+lvl); // include not standard log level
            for(let iA=1; iA<args.length; iA++) {
                if(typeof(args[iA])!=="undefined") aRet.push(args[iA]);
            }
            return aRet;
        }

        let lvl_txt = "debug";
        if(lvl>=0 && lvl<=4) lvl_txt = ['error', 'warn', 'info', 'log', 'debug'][lvl];

        if(typeof(console[lvl_txt])!=="function") {
            console.warn("[LG-log] invalid console method",lvl_txt,clean_args(arguments));
            throw new RangeError;
        }

        console[lvl_txt]("[LG]",...clean_args(arguments));
    }
    log_error() {
        this.logging(0,...arguments);
    }
    log_warn() {
        this.logging(1,...arguments);
    }
    log_info() {
        this.logging(2,...arguments);
    }
    log_log() {
        this.logging(3,...arguments);
    }
    log_debug() {
        if (!this.debug || this.debug_level < 4) return; // called on every slot write: no argument copy when off
        this.logging(4,...arguments);
    }
    log_verbose() {
        if (!this.debug || this.debug_level < 5) return; // called on every slot write: no argument copy when off
        this.logging(5,...arguments);
    }

    /**
     * Register a node class so it can be listed when the user wants to create a new one
     * @method registerNodeType
     * @param {String} type name of the node and path
     * @param {Class} base_class class containing the structure of a node
     */
    registerNodeType(type, base_class) {
        if (!base_class.prototype) {
            throw new Error("Cannot register a simple object, it must be a class with a prototype");
        }
        base_class.type = type;

        this.log_debug("registerNodeType","start",type);

        const classname = base_class.name;

        const pos = type.lastIndexOf("/");
        base_class.category = type.substring(0, pos);

        if (!base_class.title) {
            base_class.title = classname;
        }
        // hosts from before definitions read the help from the class
        if (Object.hasOwn(base_class, "def") && base_class.def && Object.isExtensible(base_class)) {
            for (const [field, text] of [["desc", base_class.def.description], ["usage", base_class.def.usage]]) {
                if (typeof text === "string" && !Object.hasOwn(base_class, field)) base_class[field] = text;
            }
        }

        // WIP BAD
        // extend constructor instead of copy properties :: WANTED to have originalconstructor too
        // using manual constructor (?)
        // if(base_class.prototype.hasOwnProperty("constructor")){
        //     var base_constructor = base_class.prototype.constructor;
        //     function extendedConstructor(that){
        //         LGraphNode.prototype.constructor.bind(that);
        //         base_constructor.bind(that);
        //     }
        //     base_class.prototype.constructor = extendedConstructor(this);
        //     base_class.constructor = extendedConstructor(this);
        // }

        // a class that extends LGraphNode already has its methods; any other gets a copy of those it lacks
        if (!(base_class.prototype instanceof LGraphNode)) copyMissingProperties(LGraphNode.prototype, base_class.prototype);

        const prev = this.registered_node_types[type];
        if(prev) {
            this.log_debug("registerNodeType","replacing node type",type,prev);
        }
        if( !Object.prototype.hasOwnProperty.call( base_class.prototype, "shape") ) {
            Object.defineProperty(base_class.prototype, "shape", {
                set: function(v) {
                    switch (v) {
                        case "default":
                            delete this._shape;
                            break;
                        case "box":
                            this._shape = LiteGraph.BOX_SHAPE;
                            break;
                        case "round":
                            this._shape = LiteGraph.ROUND_SHAPE;
                            break;
                        case "circle":
                            this._shape = LiteGraph.CIRCLE_SHAPE;
                            break;
                        case "card":
                            this._shape = LiteGraph.CARD_SHAPE;
                            break;
                        default:
                            this._shape = v;
                    }
                },
                get: function() {
                    return this._shape;
                },
                enumerable: true,
                configurable: true,
            });


            // used to know which nodes to create when dragging files to the canvas
            if (base_class.supported_extensions) {
                for (let i in base_class.supported_extensions) {
                    const ext = base_class.supported_extensions[i];
                    if(ext && ext.constructor === String) {
                        this.node_types_by_file_extension[ext.toLowerCase()] = base_class;
                    }
                }
            }
        }

        this.registered_node_types[type] = base_class;
        if (classname) {
            this.Nodes[classname] = base_class;
        }
        const pack = this.packs?._onTypeRegistered(type);
        // the compile entry trusts its form of a built-in type only while it runs this code
        if (pack && this.packs.get(pack)?.builtin) this._builtin_execute.set(type, base_class.prototype.onExecute);
        else this._builtin_execute.delete(type);
        this.node_definitions[type] = this.describeNodeType(type, base_class);

        CallbackHandler.fireHookThenEvent(this, "onNodeTypeRegistered", [type, base_class], this, "node-type-registered", { type, ctor: base_class, previous: prev ?? null });
        if (prev) {
            CallbackHandler.fireHookThenEvent(this, "onNodeTypeReplaced", [type, base_class, prev], this, "node-type-replaced", { type, ctor: base_class, previous: prev });
        }

        // warnings
        if (base_class.prototype.onPropertyChange) {
            LiteGraph.log_warn("LiteGraph node class " +
                    type +
                    " has onPropertyChange method, it must be called onPropertyChanged with d at the end");
        }

        // used to know which nodes create when dragging files to the canvas
        if (base_class.supported_extensions) {
            for (var i=0; i < base_class.supported_extensions.length; i++) {
                var ext = base_class.supported_extensions[i];
                if(ext && ext.constructor === String)
                    this.node_types_by_file_extension[ext.toLowerCase()] = base_class;
            }
        }

        this.log_debug("registerNodeType","type registered",type);

        if (this.auto_load_slot_types){
            // auto_load_slot_types should be used when not specifing slot type to LiteGraph
            // good for testing: this will create a temporary node for each type
            this.log_debug("registerNodeType","auto_load_slot_types, create empy tmp node",type);
            let tmpnode = new base_class(base_class.title ?? "tmpnode");
            tmpnode.post_constructor(); // could not call, but eventually checking for errors in the chain ?
        }
    }

    /**
     * Registers a node type from its definition: LiteGraph builds the declared slots, properties and
     * bound controls, and `methods` holds the behaviour (`onExecute`, `onAction`, ...). The class it
     * makes is an ordinary node class whose `static def` is the definition, so everything that reads
     * definitions treats both kinds alike. For custom construction, write a class and register it
     * with {@link registerNodeType}.
     *
     * An input with `property` edits that property on the node; a wire takes precedence, and the
     * local value returns when it is disconnected. `widget: false` hides the control, `widget: "type"`
     * picks one. Inputs and outputs with `optional: true` are offered in the slot menus instead of
     * being built. `methods.setup(title)` runs once, after the declared parts exist.
     * @param {string} type
     * @param {object} def - a `static def` with at least `display_name`
     * @param {object} [methods] - methods and accessors of the node
     * @returns {Function} the registered class
     * @throws {TypeError} naming every problem, before anything is registered
     */
    defineNodeType(type, def, methods = {}) {
        const base_class = NodeDefinitions.createClass(this, type, def, methods);
        // it inherits the node methods, so registerNodeType has none of them to copy
        Object.setPrototypeOf(base_class.prototype, LGraphNode.prototype);
        this.registerNodeType(type, base_class);
        return base_class;
    }

    /**
     * Compares what a type publishes with a node of it: slot names, order and types, property
     * defaults, bound controls. For the tests of a node pack; it creates one node.
     * @param {string} type
     * @returns {string[]} the differences, empty when the definition matches
     */
    checkNodeDefinition(type) {
        return NodeDefinitions.compare(this, type);
    }

    /**
     * removes a node type from the system
     * @method unregisterNodeType
     * @param {String|Object} type name of the node or the node constructor itself
     */
    unregisterNodeType(type) {
        const base_class =
            type.constructor === String
                ? this.registered_node_types[type]
                : type;
        if (!base_class) {
            throw new Error("node type not found to unregister: " + type);
        }
        delete this.registered_node_types[base_class.type];
        delete this.node_definitions[base_class.type];
        this.packs?._onTypeUnregistered(base_class.type);
        // Nodes is keyed by class name (base_class.constructor is always Function)
        if (base_class.name && this.Nodes[base_class.name] === base_class) {
            delete this.Nodes[base_class.name];
        }
        this._emit("node-type-unregistered", { type: base_class.type, ctor: base_class });
    }

    /**
    * Save a slot type and his node
    * @method registerSlotType
    * @param {String|Object} type name of the node or the node constructor itself
    * @param {String} slot_type name of the slot type (variable type), eg. string, number, array, boolean, ..
    */
    registerNodeAndSlotType(type, slot_type, out = false) {
        const base_class =
            type.constructor === String &&
            this.registered_node_types[type] !== "anonymous"
                ? this.registered_node_types[type]
                : type;

        // a node instance knows its type through its class; a class (or a type string) carries it itself
        // (it used to read base_class.constructor.type, which is Function.type: undefined for classes)
        const class_type = typeof base_class === "function" ? base_class.type : base_class.constructor.type;

        let allTypes = [];
        if (typeof slot_type === "string") {
            allTypes = slot_type.split(",");
        } else if (slot_type == this.EVENT || slot_type == this.ACTION) {
            allTypes = ["_event_"];
        } else {
            allTypes = ["*"];
        }

        for (let i = 0; i < allTypes.length; ++i) {
            let slotType = allTypes[i];
            if (slotType === "") {
                slotType = "*";
            }
            const registerTo = out
                ? "registered_slot_out_types"
                : "registered_slot_in_types";
            if (this[registerTo][slotType] === undefined) {
                this[registerTo][slotType] = { nodes: [] };
            }
            if (!this[registerTo][slotType].nodes.includes(class_type)) {
                this[registerTo][slotType].nodes.push(class_type);
                // node search caches slot types per type until this changes
                this.slot_types_version = (this.slot_types_version ?? 0) + 1;
            }

            // check if is a new type
            if (!out) {
                if (!this.slot_types_in.includes(slotType.toLowerCase())) {
                    this.slot_types_in.push(slotType.toLowerCase());
                    this.slot_types_in.sort();
                }
            } else {
                if (!this.slot_types_out.includes(slotType.toLowerCase())) {
                    this.slot_types_out.push(slotType.toLowerCase());
                    this.slot_types_out.sort();
                }
            }
        }
    }

    /**
     * Create a new nodetype by passing an object with some properties
     * like onCreate, inputs:Array, outputs:Array, properties, onExecute
     * @method buildNodeClassFromObject
     * @param {String} name node name with namespace (p.e.: 'math/sum')
     * @param {Object} object methods expected onCreate, inputs, outputs, properties, onExecute
     */
    buildNodeClassFromObject(
        name,
        object,
    ) {
        var ctor_code = "";
        if(object.inputs)
            for(let i=0; i < object.inputs.length; ++i) {
                let _name = object.inputs[i][0];
                let _type = object.inputs[i][1];
                if(_type && _type.constructor === String)
                    _type = '"'+_type+'"';
                ctor_code += "this.addInput('"+_name+"',"+_type+");\n";
            }
        if(object.outputs)
            for(let i=0; i < object.outputs.length; ++i) {
                let _name = object.outputs[i][0];
                let _type = object.outputs[i][1];
                if(_type && _type.constructor === String)
                    _type = '"'+_type+'"';
                ctor_code += "this.addOutput('"+_name+"',"+_type+");\n";
            }
        if(object.properties)
            for(let i in object.properties) {
                let prop = object.properties[i];
                if(prop && prop.constructor === String)
                    prop = '"'+prop+'"';
                ctor_code += "this.addProperty('"+i+"',"+prop+");\n";
            }
        ctor_code += "if(this.onCreate)this.onCreate()";
        var classobj = Function(ctor_code);
        for(let i in object)
            if(i!="inputs" && i!="outputs" && i!="properties")
                classobj.prototype[i] = object[i];
        classobj.title = object.title || name.split("/").pop();
        classobj.desc = object.desc || "Generated from object";
        this.registerNodeType(name, classobj);
        return classobj;
    }

    /**
     * Create a new nodetype by passing a function, it wraps it with a proper class and generates inputs according to the parameters of the function.
     * Useful to wrap simple methods that do not require properties, and that only process some input to generate an output.
     * @method wrapFunctionAsNode
     * @param {String} name node name with namespace (p.e.: 'math/sum')
     * @param {Function} func
     * @param {Array} param_types [optional] an array containing the type of every parameter, otherwise parameters will accept any type
     * @param {String} return_type [optional] string with the return type, otherwise it will be generic
     * @param {Object} properties [optional] properties to be configurable
     */
    wrapFunctionAsNode(name, func, param_types, return_type, properties) {
        const names = LiteGraph.getParameterNames(func);

        const code = names.map((name, i) => {
            const paramType = param_types?.[i] ? `'${param_types[i]}'` : "0";
            return `this.addInput('${name}', ${paramType});`;
        }).join("\n");

        const returnTypeStr = return_type ? `'${return_type}'` : 0;
        const propertiesStr = properties ? `this.properties = ${JSON.stringify(properties)};` : "";

        const classObj = new Function(`
            ${code}
            this.addOutput('out', ${returnTypeStr});
            ${propertiesStr}
        `);

        classObj.title = name.split("/").pop();
        classObj.desc = `Generated from ${func.name}`;

        classObj.prototype.onExecute = function() {
            const params = names.map((name, i) => this.getInputData(i));
            const result = func.apply(this, params);
            this.setOutputData(0, result);
        };
        // TODO: should probably set onConfigure or INIT too the value set ??

        this.registerNodeType(name, classObj);

        return classObj;
    }

    wrapObjectAsNodeCollection(obj, objectNameId){
        if(typeof(obj)!=="object"){ // && typeof(obj)!=="function"){
            return;
        }
        const propsDescr = Object.getOwnPropertyDescriptors(obj);
        Object.keys(propsDescr).forEach((propertyName) => {
            console.debug("cyclingProps", objectNameId, propertyName, obj, typeof(obj[propertyName]));
            if(typeof(obj[propertyName])=="function"){
                // .arguments
                try{
                    console.info("**",obj[propertyName]["arguments"]);
                }catch(e){
                    // Strict-mode functions do not expose their arguments property.
                }
                this.wrapFunctionAsNode(objectNameId+"/"+propertyName, obj[propertyName]);
            }else{
                // GETTER SETTER
            }
        });
    }

    /**
     * Removes all previously registered node's types
     */
    clearRegisteredTypes() {
        this.registered_node_types = {};
        this.node_definitions = {};
        this.node_types_by_file_extension = {};
        this.Nodes = {};
        this.searchbox_extras = {};
    }

    /**
     * Adds this method to all nodetypes, existing and to be created
     * (You can add it to LGraphNode.prototype but then existing node types wont have it)
     * @method addNodeMethod
     * @param {Function} func
     */
    addNodeMethod(name, func) {
        LGraphNode.prototype[name] = func;
        for (var i in this.registered_node_types) {
            var type = this.registered_node_types[i];
            if (type.prototype[name]) {
                type.prototype["_" + name] = type.prototype[name];
            } // keep old in case of replacing
            type.prototype[name] = func;
        }
    }

    /**
     * Create a node of a given type with a name. The node is not attached to any graph yet.
     * @method createNode
     * @param {String} type full name of the node class. p.e. "math/sin"
     * @param {String} name a name to distinguish from other nodes
     * @param {Object} options to set options
     */

    createNode(type, title, options = {}) {
        const base_class = this.registered_node_types[type] ?? null;

        if (!base_class) {
            this.log_warn(`GraphNode type "${type}" not registered.`);
            return null;
        }

        LiteGraph.log_verbose("createNode",type,title,options,base_class);

        title = title ?? base_class.title ?? type;

        let node = null;

        if (LiteGraph.catch_exceptions) {
            try {
                node = new base_class(title);
            } catch (err) {
                this.logDiagnostic("error", "graph/create", `Failed to construct node type ${type}`, err);
                return null;
            }
        } else {
            node = new base_class(title);
        }

        // basic size, before computing
        node.size_basic = node.size;

        node.type = type;
        node.title ??= title;
        node.properties ??= {};
        node.properties_info ??= [];
        node.flags ??= {};
        node.size ??= node.computeSize();
        node.pos ??= LiteGraph.DEFAULT_POSITION.concat();
        node.mode ??= LiteGraph.ALWAYS;
        // the constructor's mode: when still unchanged at graph.add, a declared type gets its model's default
        node._constructed_mode = node.mode;

        // provenance: nodes of non-builtin packs remember their pack (a loaded node keeps its stored stamp)
        const stamp = this.packs?.stampFor(type);
        if (stamp) Object.assign(node.properties, stamp);

        // extra options
        Object.assign(node, options);
        node.post_constructor();

        LiteGraph.log_verbose("createNode","created",node,node.processCallbackHandlers);

        // callback node event entrypoint
        node.processCallbackHandlers("onNodeCreated",{
            def_cb: node.onNodeCreated
        });
        return node;
    }


    /**
     * Returns a registered node type with a given name
     * @method getNodeType
     * @param {String} type full name of the node class. p.e. "math/sin"
     * @return {Class} the node class
     */
    getNodeType(type) {
        return this.registered_node_types[type];
    }

    /**
     * Returns a list of node types matching one category
     * @method getNodeType
     * @param {String} category category name
     * @return {Array} array with all the node classes
     */

    getNodeTypesInCategory(category, filter) {
        const filteredTypes = Object.values(this.registered_node_types).filter((type) => {
            if (type.filter !== filter || this.getNodeDefinition(type.type)?.hidden) {
                return false;
            }

            if (category === "") {
                return type.category === null;
            } else {
                return type.category === category;
            }
        });

        if (this.auto_sort_node_types) {
            filteredTypes.sort((a, b) => a.title.localeCompare(b.title));
        }

        return filteredTypes;
    }


    /**
     * Returns a list with all the node type categories
     * @method getNodeTypesCategories
     * @param {String} filter only nodes with ctor.filter equal can be shown
     * @return {Array} array with all the names of the categories
     */
    getNodeTypesCategories(filter) {
        const categories = { "": 1 };

        Object.values(this.registered_node_types).forEach((type) => {
            if (type.category && !this.getNodeDefinition(type.type)?.hidden && type.filter === filter) {
                categories[type.category] = 1;
            }
        });

        const result = Object.keys(categories);

        return this.auto_sort_node_types ? result.sort() : result;
    }


    // debug purposes: reloads all the js scripts that matches a wildcard
    reloadNodes(folder_wildcard) {
        var tmp = document.getElementsByTagName("script");
        // weird, this array changes by its own, so we use a copy
        var script_files = [];
        for (let i=0; i < tmp.length; i++) {
            script_files.push(tmp[i]);
        }

        var docHeadObj = document.getElementsByTagName("head")[0];
        folder_wildcard = document.location.href + folder_wildcard;

        for (let i=0; i < script_files.length; i++) {
            var src = script_files[i].src;
            if (
                !src ||
                src.substr(0, folder_wildcard.length) != folder_wildcard
            ) {
                continue;
            }

            try {
                this.log_debug("Reloading: " + src);
                var dynamicScript = document.createElement("script");
                dynamicScript.type = "text/javascript";
                dynamicScript.src = src;
                docHeadObj.appendChild(dynamicScript);
                docHeadObj.removeChild(script_files[i]);
            } catch (err) {
                if (LiteGraph.throw_errors) {
                    throw err;
                }
                this.log_debug("Error while reloading " + src);
            }
        }
        this.log_debug("Nodes reloaded");
    }

    /**
     * Validates a serialized graph before any node is constructed (untrusted files, pushed graphs).
     * Checks the bounds in the settings `LiteGraph.Loader.*`, drops runtime-only fields, reports
     * malformed links and asks `options.allowType` about every node type. See GraphLoader.
     * @param {*} data serialized graph; never changed
     * @param {{repair?: boolean, limits?: object, allowType?: Function}} [options]
     * @returns {{ok: boolean, data: (object|null), report: object}} `data` is a cleaned copy, null when not ok
     */
    validateGraphData(data, options) {
        return GraphLoader.validate(data, options);
    }

    /**
     * This is a cleaner helper to .configure methods that rely on json import
     * Happens that arrays are sometimes (strangely) exported as object with keyed strings: eg. [v0, v1] to {"0": v0, "1": v1}
     * This method successfully convert those to back to accessible by key numbers {0: v0, 1:v1} - note this is an object not an array as eventually was in origin
     * This eg. happens with groups ._bounding and nodes .position, but could happen anywere, advised implementation of parseStringifyObject to sanitize
     * @param {object} obj the object to parse clean
     * @returns the cleaned object
     */
    parseStringifyObject(obj, target) {
        // method 1: not working
        // return JSON.parse(JSON.stringify(obj));

        // method 2: working
        // for (const key in obj) {
        //     if (Object.prototype.hasOwnProperty.call(obj, key)) {
        //         target[key] = obj[key];
        //     }
        // }
        // return target;

        // just use cloneObject, original solution
        return this.cloneObject(obj, target);
    }

    cloneObject(obj, target) {
        if (obj == null) {
            return null;
        }
        const clonedObj = JSON.parse(JSON.stringify(obj));
        if (!target) {
            return clonedObj;
        }
        // copying a shorter array over a longer one must not keep the old tail
        // (e.g. node.inputs after removeInput, then clone/configure)
        if (Array.isArray(target) && Array.isArray(clonedObj)) {
            target.length = clonedObj.length;
        }
        for (const key in clonedObj) {
            if (Object.prototype.hasOwnProperty.call(clonedObj, key)) {
                target[key] = clonedObj[key];
            }
        }
        return target;
    }


    /**
     * A new id for graphs, subgraph definitions, boundary slots and remapped fragments: a random
     * RFC 4122 v4 UUID, or the next value of the source set with setIdSource.
     * https://gist.github.com/jed/982883?permalink_comment_id=852670#gistcomment-852670
     * @returns {string}
     */
    uuidv4() {
        const id = this._id_source?.();
        if (typeof id === "string" && id) return id;
        return ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g,(a) => (a^Math.random()*16>>a/4).toString(16));
    }

    /**
     * Sets where uuidv4() takes new ids from, for reproducible documents (generators, tests).
     * The source returns a unique string per call; anything else falls back to a random UUID.
     * Ids already in a document never change.
     * @param {(() => string)|null} source the id source, or null for random UUIDs
     * @returns {(() => string)|null} the previous source
     */
    setIdSource(source) {
        if (source !== null && typeof source !== "function") throw new TypeError("setIdSource: source must be a function or null");
        const previous = this._id_source ?? null;
        this._id_source = source;
        return previous;
    }

    /**
     * Returns if the types of two slots are compatible (supports multiple types per slot, wildcards, and events)
     * @method isValidConnection
     * @param {String} type_a
     * @param {String} type_b
     * @return {Boolean} true if they can be connected
     */
    isValidConnection(type_a, type_b) {
        type_a = type_a===0?"*":type_a;
        type_b = type_b===0?"*":type_b;
        if (!type_a || !type_b) return true; // Empty types are universal

        // Handle wildcard cases
        if ((type_a === "*" && type_b != LiteGraph.EVENT) || (type_b === "*" && type_a != LiteGraph.EVENT)) return true;
        if (type_a === LiteGraph.EVENT && type_b === LiteGraph.ACTION) return true;

        // Normalize type strings (lowercase, split multiple types by `|` or `,`)
        let typesA = String(type_a).toLowerCase().split(/[|,]/);
        let typesB = String(type_b).toLowerCase().split(/[|,]/);

        // Check if any type in `typesA` matches any type in `typesB`
        return typesA.some(a => typesB.includes(a));
    }


    /**
     * Register a string in the search box so when the user types it it will recommend this node
     * @method registerSearchboxExtra
     * @param {String} node_type the node recommended
     * @param {String} description text to show next to it
     * @param {Object} data it could contain info of how the node should be configured
     *   (`properties`, `inputs` / `outputs` as [name, type] pairs, `title`, `json`; see NodeSearch.applyPresetData)
     *
     * The search ranks extras with node types through the `presets` search provider
     * (NodeSearch.presetsProvider): the description is the title, and the node type gives the slots.
     */
    registerSearchboxExtra(node_type, description, data) {
        this.searchbox_extras[description.toLowerCase()] = {
            type: node_type,
            desc: description,
            data: data,
        };
    }

    /**
     * Wrapper to load files (from url using fetch or from file using FileReader)
     * @method fetchFile
     * @param {String|File|Blob} url the url of the file (or the file itself)
     * @param {String} type an string to know how to fetch it: "text","arraybuffer","json","blob"
     * @param {Function} on_complete callback(data)
     * @param {Function} on_error in case of an error
     * @return {FileReader|Promise} returns the object used to
     */
    fetchFile( url, type, on_complete, on_error ) {
        if(!url)
            return null;

        type = type || "text";
        if( url.constructor === String ) {
            if (url.substr(0, 4) == "http" && LiteGraph.proxy) {
                url = LiteGraph.proxy + url.substr(url.indexOf(":") + 3);
            }
            return fetch(url)
                .then((response) => {
                    if(!response.ok)
                        throw new Error("File not found"); // it will be catch below
                    if(type == "arraybuffer")
                        return response.arrayBuffer();
                    else if(type == "text" || type == "string")
                        return response.text();
                    else if(type == "json")
                        return response.json();
                    else if(type == "blob")
                        return response.blob();
                })
                .then((data) => {
                    if(on_complete)
                        on_complete(data);
                })
                .catch((error) => {
                    this.log_error("error fetching file:",url);
                    if(on_error)
                        on_error(error);
                });
        } else if( url.constructor === File || url.constructor === Blob) {
            var reader = new FileReader();
            reader.onload = (e) => {
                var v = e.target.result;
                if( type == "json" )
                    v = JSON.parse(v);
                if(on_complete)
                    on_complete(v);
            }
            if(type == "arraybuffer")
                return reader.readAsArrayBuffer(url);
            else if(type == "text" || type == "json")
                return reader.readAsText(url);
            else if(type == "blob")
                return reader.readAsBinaryString(url);
        }
        return null;
    }

    // @TODO These weren't even directly bound, so could be used as free functions
    compareObjects(a, b) {
        const aKeys = Object.keys(a);

        if (aKeys.length !== Object.keys(b).length) {
            return false;
        }

        return aKeys.every((key) => a[key] === b[key]);
    }

    distance(a, b) {
        const [xA, yA] = a;
        const [xB, yB] = b;

        return Math.sqrt((xB - xA) ** 2 + (yB - yA) ** 2);
    }

    colorToString(c) {
        return (
            "rgba(" +
            Math.round(c[0] * 255).toFixed() +
            "," +
            Math.round(c[1] * 255).toFixed() +
            "," +
            Math.round(c[2] * 255).toFixed() +
            "," +
            (c.length == 4 ? c[3].toFixed(2) : "1.0") +
            ")"
        );
    }

    textCalculateMaxWidth(text){
        // TODO RESTART FROM HERE
        // const retCalc = this.canvasFillTextMultiline();
        // USING ctx.measureText directly
    }

    /**
     * helper function to write text to a canvas calculating multiline and returning info on final sizes 
     * @param {*} context 
     * @param {*} text 
     * @param {*} x 
     * @param {*} y 
     * @param {*} maxWidth 
     * @param {*} lineHeight 
     * @param {number} [maxLines] - draw at most this many lines (default: all)
     * @returns {Object} `{lines, height}`: the lines drawn and the total height (`max`: the width of the last wrapped line)
     * Line breaks ("\n") start a new line; each paragraph then wraps on spaces at maxWidth.
     */
    canvasFillTextMultiline(context, text, x, y, maxWidth, lineHeight, maxLines = Infinity) {
        var ret = {lines: [], maxW: 0, height: 0};
        const limit = maxLines > 0 ? maxLines : Infinity;
        const emit = (line) => {
            if (ret.lines.length >= limit) return false;
            context.fillText(line, x, y + (lineHeight * ret.lines.length));
            ret.lines.push(line);
            return true;
        };
        const paragraphs = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
        // legacy: a single paragraph is trimmed
        if (paragraphs.length === 1) paragraphs[0] = paragraphs[0].trim();
        for (const paragraph of paragraphs) {
            var words = paragraph.split(' ');
            var line = '';
            if (words.length > 1) {
                for (var n = 0; n < words.length; n++) {
                    var testLine = line + words[n] + ' ';
                    var testWidth = context.measureText(testLine).width;
                    if (testWidth > maxWidth && n > 0) {
                        ret.max = testWidth;
                        if (!emit(line)) break;
                        line = words[n] + ' ';
                    } else {
                        line = testLine;
                    }
                }
            } else {
                line = words[0];
            }
            if (!emit(line)) break;
        }
        ret.height = lineHeight*ret.lines.length || lineHeight;
        return ret;
    }

    isInsideRectangle(x, y, left, top, width, height) {
        return x > left && x < left + width && y > top && y < top + height;
    }

    isBoundingInsideRectangle(bounding, left, top, width, height) {
        let x = bounding[0];
        let y = bounding[1];
        if(!(x > left && x < left + width && y > top && y < top + height))
            return false;
        x = bounding[0] + bounding[2];
        y = bounding[1] + bounding[3];
        if(!(x > left && x < left + width && y > top && y < top + height))
            return false;
        return true;
    }

    // [minx,miny,maxx,maxy]
    growBounding(bounding, x, y) {
        if (x < bounding[0]) {
            bounding[0] = x;
        } else if (x > bounding[2]) {
            bounding[2] = x;
        }

        if (y < bounding[1]) {
            bounding[1] = y;
        } else if (y > bounding[3]) {
            bounding[3] = y;
        }
    }

    // point inside bounding box
    isInsideBounding(p, bb) {
        return p[0] >= bb[0][0] && p[1] >= bb[0][1] && p[0] <= bb[1][0] && p[1] <= bb[1][1];
    }

    /** A position lock also applies to the members of a locked frame. */
    isPositionLocked(item, includeGroups = true) {
        const fixed = (entry) => entry?.flags?.pinned || entry?.flags?.locked || entry?.locked === true ||
            entry?.extra_fields?.locked || entry?.extra_fields?.flags?.locked || entry?.extra_fields?.flags?.pinned;
        if (fixed(item)) return true;
        const graph = item?.graph;
        if (!includeGroups || !graph?._groups?.some(fixed)) return false;
        // Keep ordinary spatial lock checks proportional to the frame count during drags.
        if (!graph._groups.some(group => group._memberIds)) return graph._groups.some(group => {
            if (group === item || !fixed(group)) return false;
            if (item instanceof this.LGraphGroup) return this.isBoundingInsideRectangle(item._bounding, ...group._bounding);
            if (!item.getBounding) return !!item.pos && this.isInsideRectangle(...item.pos, ...group._bounding);
            return this.overlapBounding(group._bounding, item.getBounding(), -this.LGraphGroup.opts.inclusion_distance);
        });
        return this.LGraphGroup.resolveMembership(graph).isLocked(item);
    }

    // bounding overlap, format: [ startx, starty, width, height ]
    overlapBounding(a, b, add) {
        add = add || 0;
        const A_end_x = a[0] + a[2] + add;
        const A_end_y = a[1] + a[3] + add;
        const B_end_x = b[0] + b[2] + add;
        const B_end_y = b[1] + b[3] + add;

        return !(a[0] > B_end_x || a[1] > B_end_y || A_end_x < b[0] || A_end_y < b[1]);
    }

    // Convert a hex value to its decimal value - the inputted hex must be in the
    //	format of a hex triplet - the kind we use for HTML colours. The function
    //	will return an array with three values.
    hex2num(hex) {
        if (hex.charAt(0) == "#") {
            hex = hex.slice(1);
        } // Remove the '#' char - if there is one.
        hex = hex.toUpperCase();
        var hex_alphabets = "0123456789ABCDEF";
        var value = new Array(3);
        var k = 0;
        var int1, int2;
        for (var i = 0; i < 6; i += 2) {
            int1 = hex_alphabets.indexOf(hex.charAt(i));
            int2 = hex_alphabets.indexOf(hex.charAt(i + 1));
            value[k] = int1 * 16 + int2;
            k++;
        }
        return value;
    }

    // Give a array with three values as the argument and the function will return
    //	the corresponding hex triplet.
    num2hex(triplet) {
        var hex_alphabets = "0123456789ABCDEF";
        var hex = "#";
        var int1, int2;
        for (var i = 0; i < 3; i++) {
            int1 = triplet[i] / 16;
            int2 = triplet[i] % 16;

            hex += hex_alphabets.charAt(int1) + hex_alphabets.charAt(int2);
        }
        return hex;
    }

    extendClass = (target, origin) => {
        for (let i in origin) {
            // copy class properties
            if (Object.hasOwn(target, i)) {
                continue;
            }
            target[i] = origin[i];
        }

        if (origin.prototype) {
            // copy prototype properties
            for (let i in origin.prototype) {
                // only enumerable
                if (!Object.hasOwn(origin.prototype, i)) {
                    continue;
                }

                if (Object.hasOwn(target.prototype, i)) {
                    // avoid overwriting existing ones
                    continue;
                }

                // copy getters
                if (origin.prototype.__lookupGetter__(i)) {
                    target.prototype.__defineGetter__(
                        i,
                        origin.prototype.__lookupGetter__(i),
                    );
                } else {
                    target.prototype[i] = origin.prototype[i];
                }

                // and setters
                if (origin.prototype.__lookupSetter__(i)) {
                    target.prototype.__defineSetter__(
                        i,
                        origin.prototype.__lookupSetter__(i),
                    );
                }
            }
        }
    }

    // used to create nodes from wrapping functions
    getParameterNames = function(func) {
        return (func + "")
            .replace(/[/][/].*$/gm, "") // strip single-line comments
            .replace(/\s+/g, "") // strip white space
            .replace(/[/][*][^/*]*[*][/]/g, "") // strip multi-line comments  /**/
            .split("){", 1)[0]
            .replace(/^[^(]*[(]/, "") // extract the parameters
            .replace(/=[^,]+/g, "") // strip any ES6 defaults
            .split(",")
            .filter(Boolean); // split & filter [""]
    };

    clamp = (v, a, b) => {
        return a > v ? a : b < v ? b : v;
    };

    // @BUG checking
    /* pointerAddListener = () => {
        console.error?.("Removed and being re-integrated sorta");
    };
    pointerRemoveListener = () => {
        console.error?.("Removed and being re-integrated sorta");
    };
    set pointerevents_method(v) {
        console.error?.("Removed and being re-integrated sorta");
    }
    get pointerevents_method() {
        console.error?.("Removed and being re-integrated sorta");
    } */

    closeAllContextMenus = () => {
        LiteGraph.log_verbose('LiteGraph.closeAllContextMenus is deprecated in favor of ContextMenu.closeAll()');
        if (typeof ContextMenu !== "undefined") ContextMenu.closeAll();
    };

    /** @returns {number} milliseconds, from the monotonic clock where there is one */
    getTime(){
        return monotonicClock ? monotonicClock.now() : Date.now();
    }

    /**
     * 
     * @param {number} n number to be formatted
     * @param {*} precision decimal positions
     * @returns formatted number to precision witouth trailing zeros
     */ 
    formatNumber(n, precision = 3){
        n = Number(n);
        if(Number.isNaN(n)){
            return "";
        }else{
            return n.toFixed(precision).replace(/(\.\d*[1-9])0+$|\.0*$/, '$1');
        }
    }

    getGlobalObject = getGlobalObject; 
    setGlobalVariable = setGlobalVariable; 
    getGlobalVariable = getGlobalVariable; 
    isBrowser = isBrowser;
}

// !¿ TODO MOVE THESE HELPERS ?!
// timer that works everywhere
// if (typeof performance != "undefined") {
//     LiteGraphClass.getTime = performance.now.bind(performance);
// } else if (typeof Date != "undefined" && Date.now) {
//     LiteGraphClass.getTime = Date.now.bind(Date);
// } else if (typeof process != "undefined") {
//     LiteGraphClass.getTime = () => {
//         var t = process.hrtime();
//         return t[0] * 0.001 + t[1] * 1e-6;
//     };
// } else {
//     LiteGraphClass.getTime = function getTime() {
//         return new Date().getTime();
//     };
// }

// @BROWSERONLY
if (typeof window != "undefined" && !window["requestAnimationFrame"]) {
    window.requestAnimationFrame =
        window.webkitRequestAnimationFrame ||
        window.mozRequestAnimationFrame ||
        ((callback) => {
            window.setTimeout(callback, 1000 / 60);
        });
}

// the hook API (registerCallbackHandler, processCallbackHandlers, onHook, ...)
installHooks(LiteGraphClass);

// if(typeof(root) == "undefined" || !root){
//     var root = getGlobalObject();
// }

// export var getGlobalObject = getGlobalObject;
// export var setGlobalVariable = setGlobalVariable;
// export var getGlobalVariable = getGlobalVariable;


/**
 * The legacy execution flags (Wave 6). Each is an accessor: assigning one notes it, and the default
 * execution model of new graphs then resolves to "legacy" (see LiteGraph.default_execution_model).
 * Reading and writing keeps working; they are deprecated and removed no earlier than 0.20.
 */
export const LEGACY_EXECUTION_FLAGS = Object.freeze({
    use_deferred_actions: { value: true, replacement: 'the "step" execution model (graph.setExecutionModel("step"))' },
    refreshAncestorsOnTriggers: { value: false, replacement: 'the "ancestors" execution model' },
    refreshAncestorsOnActions: { value: false, replacement: 'the "ancestors" execution model' },
    ensureUniqueExecutionAndActionCall: { value: false, replacement: 'the "ancestors" execution model (memo per frame and call)' },
    ensureNodeSingleExecution: { value: false, replacement: 'the "strict" execution model' },
    ensureNodeSingleAction: { value: false, replacement: 'the "strict" execution model' },
    preventAncestorRecalculation: { value: false, replacement: 'the "ancestors" execution model (memo per frame and call)' },
});
for (const name of Object.keys(LEGACY_EXECUTION_FLAGS)) {
    Object.defineProperty(LiteGraphClass.prototype, name, {
        configurable: true,
        enumerable: true,
        get() { return this._legacy_flag_values[name]; },
        set(value) {
            this._legacy_flag_values[name] = value;
            if (!this._legacy_flags_assigned.has(name)) {
                this._legacy_flags_assigned.add(name);
                // deprecated: said once per flag (removal no earlier than 0.20)
                this.log_warn?.("deprecated", `LiteGraph.${name} is deprecated (removal no earlier than 0.20); use ${LEGACY_EXECUTION_FLAGS[name].replacement}. Assigning it makes new graphs run under the "legacy" execution model unless LiteGraph.default_execution_model is set.`);
            }
        },
    });
}
Object.defineProperty(LiteGraphClass.prototype, "default_execution_model", {
    configurable: true,
    enumerable: true,
    /** the model of new graphs ("ancestors"); "legacy" when a legacy flag was assigned and this was not */
    get() { return this._default_execution_model_set ? this._default_execution_model : ExecutionEngine.resolveDefaultModel(); },
    set(value) {
        this._default_execution_model = value;
        this._default_execution_model_set = true;
    },
});

/**
 * Copies the properties `target` does not have, own or inherited. Adding them one by one is most of
 * the cost of loading hundreds of node types: V8 makes a new hidden class for each. Removing a
 * property first switches the object to a hash table, where adding is cheap; V8 makes it fast again
 * when the first node is created. Other engines only do one add and one delete more.
 */
function copyMissingProperties(source, target) {
    target._copying = target._copying2 = undefined;
    delete target._copying;
    delete target._copying2;
    for (const name of Object.getOwnPropertyNames(source)) {
        if (!(name in target)) Object.defineProperty(target, name, Object.getOwnPropertyDescriptor(source, name));
    }
}

if(!getGlobalVariable("LiteGraph")){
    setGlobalVariable("LiteGraph", new LiteGraphClass());
    let LGInst = getGlobalVariable("LiteGraph");
    LGInst.log_info("LiteGraph instantiated",LGInst.getTime());
    LGInst.root = getGlobalObject();
    // ? Initialize LiteGraph to set up core classes
    // LGInst.initialize();
    // LGInst.log_info("LiteGraph initialized",LGInst.getTime());
}
export const LiteGraph = getGlobalVariable("LiteGraph");
// every bundle and module of a page shares that one object, so an older copy would lack what this one needs
if (typeof LiteGraph.defineNodeType !== "function") {
    throw new Error(`An older LiteGraph (${LiteGraph.VERSION ?? "unknown version"}) is already loaded here, and two versions cannot share a page or process. Load only one.`);
}
