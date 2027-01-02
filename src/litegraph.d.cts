// Public declarations for this fork. ESM and CommonJS share this canonical module.
// Project: litegraph.js
// Definitions by: NateScarlet <https://github.com/NateScarlet>

export type GraphId = number | string;
export type SlotType = string | number;
export type Vector2 = [number, number] | Float32Array;
export type Vector4 = [number, number, number, number];
export type widgetTypes =
    | "number"
    | "slider"
    | "combo"
    | "text"
    | "toggle"
    | "button";
export type SlotShape =
    | typeof LiteGraph.BOX_SHAPE
    | typeof LiteGraph.CIRCLE_SHAPE
    | typeof LiteGraph.ARROW_SHAPE
    | number; // For custom shapes

/** https://github.com/jagenjo/litegraph.js/tree/master/guides#node-slots */
export interface INodeSlot {
    name: string;
    type: SlotType;
    label?: string;
    /** Optional display-only glyph or emoji; never interpreted as a URL or markup. */
    label_icon?: string;
    label_mode?: "text" | "icon+text" | "icon";
    /** Set to false when the node body already displays this socket's connected value. */
    showValue?: boolean;
    dir?:
        | typeof LiteGraph.UP
        | typeof LiteGraph.RIGHT
        | typeof LiteGraph.DOWN
        | typeof LiteGraph.LEFT;
    color_on?: string;
    color_off?: string;
    shape?: SlotShape;
    locked?: boolean;
    nameLocked?: boolean;
    /** a built-in exec slot (addOnTriggerInput / addOnExecutedOutput) */
    exec?: 'trigger' | 'executed';
}

/** how a node pin is drawn (LGraphCanvas.drawNodePin) */
export interface NodePinSpec {
    shape?: 'circle' | 'square' | 'diamond' | 'triangle';
    fill?: string | null;
    stroke?: string | null;
    lineWidth?: number;
    alpha?: number;
    size?: number;
    glow?: { color: string; radius?: number; alpha?: number };
    mark?: 'slash' | 'bar' | 'dot' | null;
    markColor?: string;
    /** keep redrawing (an animation such as a fading glow) */
    redraw?: boolean;
}
/** a node pin style: the spec for a node, or null for the classic look */
export type NodePinStyle = (node: LGraphNode, canvas: LGraphCanvas, info: { shape: number | string | undefined }) => NodePinSpec | null;

/** where an exec slot sits: anchors plus offsets (canvas units or "N%"), and the side links attach */
export interface ExecSlotPlacement {
    x?: 'left' | 'center' | 'right' | 'pin' | number;
    y?: 'top' | 'title' | 'body' | 'middle' | 'bottom' | number;
    dx?: number | string;
    dy?: number | string;
    dir?: number;
}
/** an exec-slot layout; `vertical` applies to nodes with `horizontal` slots (top and bottom) */
export interface ExecSlotLayout {
    normal?: { trigger?: ExecSlotPlacement; executed?: ExecSlotPlacement };
    vertical?: { trigger?: ExecSlotPlacement; executed?: ExecSlotPlacement };
}

export interface SlotWidgetBinding {
    name: string;
    type?: string;
    options?: Record<string, unknown>;
    value?: unknown;
    fallback?: boolean;
    visibility?: "value" | "hide-connected" | "hide-unconnected";
}

export interface INodeInputSlot extends INodeSlot {
    autoInputWidget?: string | false;
    localValue?: unknown;
    link: LLink["id"] | null;
    /** set on an input attached to a widget (see LGraphNode.addWidgetInput) */
    widget?: SlotWidgetBinding;
    property?: string;
    /** an ACTION input that re-runs the node and restamps its outputs (ExecutionEngine.addRefreshInput) */
    refresh?: boolean;
}
export interface INodeOutputSlot extends INodeSlot {
    /** Optional graph-local alias used by Link tools. */
    linkName?: string;
    links: LLink["id"][] | null;
    widget?: SlotWidgetBinding;
    property?: string;
}

export type WidgetCallback<T extends IWidget = IWidget> = (
    this: T,
    value: T["value"],
    graphCanvas: LGraphCanvas,
    node: LGraphNode,
    pos: Vector2,
    event?: MouseEvent
) => void;

export interface IWidget<TValue = any, TOptions = any> {
    name: string | null;
    value: TValue;
    options?: TOptions;
    type?: widgetTypes;
    y?: number;
    property?: string;
    last_y?: number;
    clicked?: boolean;
    marker?: boolean;
    callback?: WidgetCallback<this>;
    /** Called by `LGraphCanvas.drawNodeWidgets` */
    draw?(
        ctx: CanvasRenderingContext2D,
        node: LGraphNode,
        width: number,
        posY: number,
        height: number
    ): void;
    /**
     * Called by `LGraphCanvas.processNodeWidgets`
     * https://github.com/jagenjo/litegraph.js/issues/76
     */
    mouse?(
        event: MouseEvent,
        pos: Vector2,
        node: LGraphNode
    ): boolean;
    /** Called by `LGraphNode.computeSize` */
    computeSize?(width: number): [number, number];
}
export interface IButtonWidget extends IWidget<null, {}> {
    type: "button";
}
export interface IToggleWidget
    extends IWidget<boolean, { on?: string; off?: string }> {
    type: "toggle";
}
export interface ISliderWidget
    extends IWidget<number, { max: number; min: number }> {
    type: "slider";
}
export interface INumberWidget extends IWidget<number, { precision: number }> {
    type: "number";
}
export interface IComboWidget
    extends IWidget<
        string[],
        {
            values:
                | string[]
                | ((widget: IComboWidget, node: LGraphNode) => string[]);
        }
    > {
    type: "combo";
}

export interface ITextWidget extends IWidget<string, {}> {
    type: "text";
}

export interface IContextMenuItem {
    content: string;
    callback?: ContextMenuEventListener;
    /** Used as innerHTML for extra child element */
    title?: string;
    tooltip?: string;
    disabled?: boolean;
    has_submenu?: boolean;
    submenu?: {
        options: ContextMenuItem[];
    } & IContextMenuOptions;
    className?: string;
    /** stable item id ("canvas.add-node", "node.rename"…): filter by id, not by label; shown as data-menu-id */
    id?: string;
}
export interface IContextMenuOptions {
    callback?: ContextMenuEventListener;
    ignore_item_callbacks?: Boolean;
    /** Receives the first printable key when a keyboard menu filter would open. */
    onType?: (key: string) => void;
    event?: MouseEvent | CustomEvent;
    parentMenu?: ContextMenu;
    autoopen?: boolean;
    title?: string;
    extra?: any;
}

export type ContextMenuItem = IContextMenuItem | null;
export type ContextMenuEventListener = (
    value: ContextMenuItem,
    options: IContextMenuOptions,
    event: MouseEvent,
    parentMenu: ContextMenu | undefined,
    node: LGraphNode
) => boolean | void;

export interface LiteGraphAPI extends CallbackHost<LiteGraphHooks> {
    VERSION: string;
    /** library events: node types registered, replaced or unregistered; graphs and canvases created */
    readonly events: LGraphEventTarget<LiteGraphEventMap, LiteGraphAPI>;
    /** numeric graph-document schema version written by LGraph.serialize */
    SERIALIZATION_VERSION: number;

    CANVAS_GRID_SIZE: number;

    NODE_TITLE_HEIGHT: number;
    NODE_TITLE_TEXT_Y: number;
    NODE_SLOT_HEIGHT: number;
    NODE_WIDGET_HEIGHT: number;
    NODE_WIDTH: number;
    NODE_MIN_WIDTH: number;
    NODE_COLLAPSED_RADIUS: number;
    NODE_COLLAPSED_WIDTH: number;
    NODE_TITLE_COLOR: string;
    NODE_TEXT_SIZE: number;
    NODE_TEXT_COLOR: string;
    NODE_SUBTEXT_SIZE: number;
    NODE_DEFAULT_COLOR: string;
    NODE_DEFAULT_BGCOLOR: string;
    NODE_DEFAULT_BOXCOLOR: string;
    /** default node shape: a shape constant or "box" | "round" | "card" | "circle" */
    NODE_DEFAULT_SHAPE: number | string;
    /** size canvases for window.devicePixelRatio in LGraphCanvas.resize (default true) */
    canvas_high_dpi: boolean;
    DEFAULT_SHADOW_COLOR: string;
    DEFAULT_GROUP_FONT: number;

    LINK_COLOR: string;
    EVENT_LINK_COLOR: string;
    CONNECTING_LINK_COLOR: string;

    MAX_NUMBER_OF_NODES: number; //avoid infinite loops
    DEFAULT_POSITION: Vector2; //default node position
    VALID_SHAPES: ["default", "box", "round", "card"]; //,"circle"

    //shapes are used for nodes but also for slots
    BOX_SHAPE: 1;
    ROUND_SHAPE: 2;
    CIRCLE_SHAPE: 3;
    CARD_SHAPE: 4;
    ARROW_SHAPE: 5;
    GRID_SHAPE: 6;

    //enums
    INPUT: 1;
    OUTPUT: 2;

    EVENT: -1; //for outputs
    ACTION: -1; //for inputs

    ALWAYS: 0;
    ON_EVENT: 1;
    NEVER: 2;
    ON_TRIGGER: 3;
    /** passes inputs to outputs of a matching type and forwards events (4 as in ComfyUI) */
    BYPASS: 4;
    /** runs only when a consumer needs its data; was 4 before mode numbering 2 */
    ON_REQUEST: 5;
    /** the mode numbering written as `litegraph_modes` (2: BYPASS = 4, ON_REQUEST = 5) */
    MODES_VERSION: number;

    UP: 1;
    DOWN: 2;
    LEFT: 3;
    RIGHT: 4;
    CENTER: 5;

    STRAIGHT_LINK: 0;
    LINEAR_LINK: 1;
    SPLINE_LINK: 2;

    NORMAL_TITLE: 0;
    NO_TITLE: 1;
    TRANSPARENT_TITLE: 2;
    AUTOHIDE_TITLE: 3;

    node_images_path: string;

    debug: boolean;
    catch_exceptions: boolean;
    throw_errors: boolean;
    /** if set to true some nodes like Formula would be allowed to evaluate code that comes from unsafe sources (like node configuration), which could lead to exploits */
    allow_scripts: boolean;
    /** node types by string */
    registered_node_types: Record<string, LGraphNodeConstructor>;
    /** used for dropping files in the canvas */
    node_types_by_file_extension: Record<string, LGraphNodeConstructor>;
    /** node types by class name */
    Nodes: Record<string, LGraphNodeConstructor>;

    /** used to add extra features to the search box */
    searchbox_extras: Record<
        string,
        {
            data: { outputs: string[][]; title: string };
            desc: string;
            type: string;
        }
    >;


    /** Register a node class so it can be listed when the user wants to create a new one */
    registerNodeType(type: string, base: new (...args: any[]) => object): void;
    /** registers a node type from its definition; `methods` holds the behaviour, `methods.setup` runs after the declared parts are built */
    defineNodeType(type: string, def: NodeTypeDefinition, methods?: NodeTypeMethods): new (title?: string) => LGraphNode;
    /** differences between a type's published definition and a node of it (creates one node); empty when they match */
    checkNodeDefinition(type: string): string[];
    /** removes a node type from the system */
    unregisterNodeType(type: string): void;
    /** Removes all previously registered node's types. */
    clearRegisteredTypes(): void;
    /**
     * Create a new node type by passing a function, it wraps it with a proper class and generates inputs according to the parameters of the function.
     * Useful to wrap simple methods that do not require properties, and that only process some input to generate an output.
     * @param name node name with namespace (p.e.: 'math/sum')
     * @param func
     * @param param_types an array containing the type of every parameter, otherwise parameters will accept any type
     * @param return_type string with the return type, otherwise it will be generic
     * @param properties properties to be configurable
     * @return {LGraphNode}
     */
    wrapFunctionAsNode(
        name: string,
        func: (...args: any[]) => any,
        param_types?: string[],
        return_type?: string,
        properties?: object
    ): LGraphNode;

    /**
     * Adds this method to all node types, existing and to be created
     * (You can add it to LGraphNode.prototype but then existing node types wont have it)
     */
    addNodeMethod(name: string, func: (...args: any[]) => any): void;

    /**
     * Create a node of a given type with a name. The node is not attached to any graph yet.
     * @param type full name of the node class. p.e. "math/sin"
     * @param name a name to distinguish from other nodes
     * @param options to set options
     */
    createNode<T extends LGraphNode = LGraphNode>(
        type: string,
        title?: string,
        options?: Partial<T>
    ): T | null;

    /**
     * Returns a registered node type with a given name
     * @param type full name of the node class. p.e. "math/sin"
     */
    getNodeType<T extends LGraphNode>(type: string): LGraphNodeConstructor<T>;

    /**
     * Returns a list of node types matching one category
     * @method getNodeTypesInCategory
     * @param {String} category category name
     * @param {String} filter only nodes with ctor.filter equal can be shown
     * @return {Array} array with all the node classes
     */
    getNodeTypesInCategory(
        category: string,
        filter: string
    ): LGraphNodeConstructor[];

    /**
     * Returns a list with all the node type categories
     * @method getNodeTypesCategories
     * @param {String} filter only nodes with ctor.filter equal can be shown
     * @return {Array} array with all the names of the categories
     */                           
    getNodeTypesCategories(filter?: string): string[];

    /** debug purposes: reloads all the js scripts that matches a wildcard */
    reloadNodes(folder_wildcard: string): void;

    getTime(): number;
    LLink: typeof LLink;
    LGraph: typeof LGraph;
    DragAndScale: typeof DragAndScale;
    compareObjects(a: object, b: object): boolean;
    distance(a: Vector2, b: Vector2): number;
    colorToString(c: string): string;
    isInsideRectangle(
        x: number,
        y: number,
        left: number,
        top: number,
        width: number,
        height: number
    ): boolean;
    growBounding(bounding: Vector4, x: number, y: number): Vector4;
    isInsideBounding(p: Vector2, bb: Vector4): boolean;
    hex2num(hex: string): [number, number, number];
    num2hex(triplet: [number, number, number]): string;
    ContextMenu: typeof ContextMenu;
    extendClass(target: object, origin: object): void;
    getParameterNames(func: Function): string[];
    initialize(): void;
    LibraryManager: LibraryManager;
    commands: CommandRegistry;
    keybindings: KeybindingRegistry;
    settings: SettingsRegistry;
    extensions: ExtensionRegistry;
    menus: MenuRegistry;
    /** widget type name -> class (see registerWidgetType) */
    widget_types: Record<string, typeof BaseWidget>;
    /** value types: how a value of each type is edited on the canvas (widget) and in panels (editor) */
    valueTypes: ValueTypeRegistry;
    /** panel editor name -> editor (see registerPanelEditor) */
    panel_editors: Record<string, PanelEditor>;
    /** sections added to side panels (see registerPanelSection) */
    panel_sections: Map<string, PanelSectionDefinition>;
    /** node search: parsing, ranking and definition filters */
    nodeSearch: NodeSearch;
    /** node badges drawn in title bars; providers return badges for a node (settings LiteGraph.Node.IdBadge, LiteGraph.Node.SourceBadge) */
    nodeBadges: {
        register(provider: (node: LGraphNode) => NodeBadge | NodeBadge[] | null | undefined): () => void;
        collect(node: LGraphNode): NodeBadge[];
    };
    /** removing a routed link keeps its reroutes as a floating link (default true) */
    keep_floating_reroutes: boolean;
    /** root serialize: "inline" keeps each instance's inner graph; "definitions" writes the ComfyUI form */
    subgraph_format: "inline" | "definitions";
    /** nesting limit for subgraph definitions (load) and calls */
    subgraph_max_depth: number;
    /** registered components (registerSubgraphType) by node type */
    subgraph_components: Map<string, SubgraphComponentEntry>;
    /** registers a subgraph definition as a node type (a component); instances save as plain subgraph instances */
    registerSubgraphType(type: string, definition: SubgraphDefinition, options?: { revision?: number; title?: string; description?: string; category?: string; source?: string; definitions?: SubgraphDefinition[] }): SubgraphComponentEntry;
    /** a link dragged over a node body highlights, and a drop connects, the slot it would use (default true) */
    snap_link_to_slot: boolean;
    registerWidgetType(type: string, widgetClass: typeof BaseWidget): void;
    /** registers a value type (widget, editor, options, coercion, help); returns a disposer that restores a replaced one */
    registerValueType(name: string, def: ValueTypeDefinition, options?: { replace?: boolean }): () => void;
    /** the resolved value type for a name or alias (case-insensitive), or null */
    getValueType(name: string): Readonly<ResolvedValueType> | null;
    /** registers (or replaces) a panel editor; returns a disposer that restores the previous one */
    registerPanelEditor(name: string, editor: PanelEditor): () => void;
    /** adds a section to the node panel or the options panel; returns a disposer */
    registerPanelSection(def: PanelSectionDefinition): () => void;
    /** Adds options to the drawing quality levels (LiteGraph.Canvas.Quality): their value at low and high; balanced is each default. */
    addQualityOptions(options: Record<string, { low?: unknown; high?: unknown }>): () => void;
    /** Sets every quality option to its value at a level. */
    applyQuality(level: "low" | "balanced" | "high"): void;
    registerExtension(def: ExtensionDefinition): () => void;
    setupPlatform(): void;
    persistPlatformState(storage?: SettingsStorage): void;
    node_definitions: Record<string, Readonly<NodeDefinition>>;
    describeNodeType(type: string, base: Function): Readonly<NodeDefinition>;
    getSlotLabel(node: LGraphNode, slot: INodeSlot, canvasMode?: "text" | "icon+text" | "icon"): string;
    getNodeDefinition(type: string): Readonly<NodeDefinition> | null;
    /** recomputes the stored metadata of a registered type */
    refreshNodeDefinition(type: string): void;
    /** node packs: manifests, attribution of node types, provenance, replacement mappings */
    packs: PackRegistry;
    /** node profiles and host policy: which packs a graph or a canvas may use; inactive until a host attaches one */
    profiles: NodeProfiles;
    /** registers how to replace a node type by another, as data; returns a disposer */
    registerNodeReplacement(mapping: NodeReplacementMapping): () => void;
    getNodeReplacement(type: string): Readonly<NodeReplacementMapping> | null;
    /**
     * Validates a serialized graph before any node is constructed: bounds (settings
     * `LiteGraph.Loader.*`), runtime-only fields dropped, malformed links reported, the type hook.
     * The input is never changed; `data` is a cleaned copy, or null when not ok.
     */
    validateGraphData(data: unknown, options?: GraphValidationOptions): GraphValidationResult;
    /** meta: a predicate over `def.meta`, or a namespace the definition must have (B1) */
    listNodeDefinitions(filter?: { category?: string; capability?: string; includeDeprecated?: boolean; includeHidden?: boolean; supportedOnly?: boolean; meta?: string | ((meta: Readonly<Record<string, unknown>>) => boolean) }): Readonly<NodeDefinition>[];
    /** sets `def.meta.<namespace>` on registered types without editing their classes; undefined removes it (B1) */
    declareNodeMeta(types: string | string[], namespace: string, value: unknown): void;
    /** slots and default properties of a type: from def.inputs/outputs when declared, else from one probe node (cached) (B1) */
    getNodeSlots(type: string): Readonly<{ inputs: readonly { name: string; type: unknown }[]; outputs: readonly { name: string; type: unknown }[]; properties: Readonly<Record<string, unknown>>; declared: boolean }> | null;
    declareCapabilities(selector: string | string[] | ((type: string) => boolean), capabilities: string[]): void;
    /** runtime capabilities by name, built-ins included (B2) */
    capabilities: Map<string, Readonly<CapabilityEntry>>;
    /** registers a runtime capability probe (B2); a built-in name replaces the built-in; returns a disposer */
    registerCapability(name: string, spec: { probe: () => boolean; description?: string }): () => void;
    listCapabilities(): Readonly<CapabilityEntry>[];
    /** the registered capabilities whose probe returns true now */
    getRuntimeCapabilities(): Set<string>;
    /** registered capabilities the type needs that the runtime lacks (unregistered names are not checked) */
    getMissingCapabilities(type: string, runtime?: Set<string>): string[];
    /** host phases by name (A2) */
    phases: Map<string, Readonly<PhaseEntry>>;
    /** registers a host phase that nodes declare in def.execution.phases (A2); returns a disposer */
    registerPhase(name: string, options?: { order?: number; fixed?: boolean; description?: string }): () => void;
    /** the phases, by order then registration */
    listPhases(): Readonly<PhaseEntry>[];
    /** what properties can point at outside the graph (C1) */
    readonly referenceKinds: ReferenceKinds;
    /** registers a kind that properties declare with `reference: "<name>"` (C1); returns a disposer */
    registerReferenceKind<V = any, H = any>(name: string, spec?: ReferenceKindSpec<V, H>): () => void;
    listReferenceKinds(): Readonly<ReferenceKind>[];
    /** fixed-step accumulator for hosts (A2) */
    FixedStepper: typeof FixedStepper;
    /** a steady timer for graph steps, its presets and the "auto" rate */
    StepPacer: typeof StepPacer;
    isNodeTypeSupported(type: string, runtime?: Set<string>): boolean;
    getNodeSearchText(type: string): string;
    LGraphNode: typeof LGraphNode;
    OperatorFamily: typeof OperatorFamily;
    OperatorNode: typeof OperatorNode;
    LGraphCanvas: typeof LGraphCanvas;
    LGraphGroup: typeof LGraphGroup;
    isPositionLocked(item: LGraphNode | LGraphGroup | Reroute, includeGroups?: boolean): boolean;
    Subgraph: typeof Subgraph;
    GraphInput: typeof GraphInput;
    GraphOutput: typeof GraphOutput;
    CallbackHandler: typeof CallbackHandler;
    /** runs what belongs to one frame of a host (several graphs, or runPhase and step): a debugger pauses after it, not inside */
    runHostFrame<T>(run: () => T): T;
    /**
     * Sets the process-wide dispatch tap (null removes it): called after every hook dispatch and
     * typed event dispatch. Dispatches made inside the tap are not reported. Returns the previous tap.
     */
    setDispatchTap(tap: DispatchTap | null): DispatchTap | null;
    ExecutionState: typeof ExecutionState;
    ExecutionTrace: typeof ExecutionTrace;
    ExecutionDebugger: typeof ExecutionDebugger;
    RenderLink: typeof RenderLink;
    /** link routers by name: "spline", "linear", "straight", and registered ones */
    linkRouters: LinkRouterRegistry;
    /** link style resolvers by name: "spotlight", "dim-by-type", "hidden", "labelled", and registered ones */
    linkStyles: LinkStyleRegistry;
    /** auto-layout engines: "dagre" (loaded on demand), "layered", and registered ones */
    layout: LayoutRegistry;
    /** the node palette's data: groups, search, favourites, recent */
    palette: NodePalette;
    /** registers the optional libraries the core loads on demand (dagre) */
    registerBuiltinLibraries(): void;
    use_uuids: boolean;
    /**
     * Legacy execution flag, read by the "legacy" model; assigning it makes new graphs default to "legacy".
     * @deprecated use the "step" execution model (graph.setExecutionModel("step")); removal no earlier than 0.20
     */
    use_deferred_actions: boolean;
    /**
     * Legacy execution flag, read by the "legacy" model; assigning it makes new graphs default to "legacy".
     * @deprecated use the "strict" execution model; removal no earlier than 0.20
     */
    ensureNodeSingleExecution: boolean;
    /**
     * Legacy execution flag, read by the "legacy" model; assigning it makes new graphs default to "legacy".
     * @deprecated use the "strict" execution model; removal no earlier than 0.20
     */
    ensureNodeSingleAction: boolean;
    /**
     * Legacy execution flag, read by the "legacy" model; assigning it makes new graphs default to "legacy".
     * @deprecated use the "ancestors" execution model (memo per frame and call); removal no earlier than 0.20
     */
    ensureUniqueExecutionAndActionCall: boolean;
    /**
     * Legacy execution flag, read by the "legacy" model; assigning it makes new graphs default to "legacy".
     * @deprecated use the "ancestors" execution model; removal no earlier than 0.20
     */
    refreshAncestorsOnActions: boolean;
    /**
     * Legacy execution flag, read by the "legacy" model; assigning it makes new graphs default to "legacy".
     * @deprecated use the "ancestors" execution model; removal no earlier than 0.20
     */
    refreshAncestorsOnTriggers: boolean;
    /**
     * Legacy execution flag, read by the "legacy" model; assigning it makes new graphs default to "legacy".
     * @deprecated use the "ancestors" execution model (memo per frame and call); removal no earlier than 0.20
     */
    preventAncestorRecalculation: boolean;
    /** the canvas menu offers "Options" (graph info: the execution model; canvas switches) */
    showCanvasOptions: boolean;
    /** the execution model of new graphs: "ancestors", or "legacy" once a legacy flag was assigned (unless this was set) */
    default_execution_model: string;
    /** the execution engine and model registry (Wave 6) */
    ExecutionEngine: typeof ExecutionEngine;
    /** Available when the WebGL shader node pack is loaded. */
    Shaders?: {
        ShaderContext: new () => {
            computeCodeBlocks(graph: LGraph, extraUniforms?: Record<string, string>): Record<string, string> | null;
        };
    };
    registerExecutionModel(name: string, rules?: ExecutionModelRules): ExecutionModel;
    getExecutionModel(name: string): ExecutionModel | null;
    /** create exec slots when an event link is dropped on a node; unassigned, the setting and the model decide (ExecutionEngine.execSlotsFor) */
    do_add_triggers_slots: boolean;
    /** the exec-slot layout of every node (a name or a spec); null: the setting LiteGraph.Node.ExecSlotLayout */
    exec_slot_layout: string | ExecSlotLayout | null;
    /** named exec-slot layouts ("edges" built in; "rows" is the classic look) */
    execSlotLayouts: Map<string, ExecSlotLayout>;
    registerExecSlotLayout(name: string, spec: ExecSlotLayout): () => void;
    /** node pin (title box) styles for the setting LiteGraph.Node.PinStyle; "classic" is built in */
    nodePinStyles: Map<string, NodePinStyle>;
    registerNodePinStyle(name: string, style: NodePinStyle): () => void;
    resolveExecSlotLayout(nameOrSpec: string | ExecSlotLayout | null | undefined): ExecSlotLayout | null;
    execSlotLayoutName(): string | ExecSlotLayout;
    /** declares the execution needs of registered types (in-class form: static def.execution) */
    declareNodeExecution(types: string | string[], execution: NodeExecutionDeclaration): void;
    /** appends search tags and keywords to registered types (the in-class form is `static tags` / `static keywords`); `common` sets how basic they are */
    declareNodeSearch(types: string | string[], search?: { tags?: string[]; keywords?: string[]; common?: number | boolean }): void;
    /** a definition's `common` as a number from 0 to 1 */
    normalizeCommon(value: unknown): number;
    /** tags a definition earns from its declarations: pure, volatile, ticks, loop, branches, event */
    deriveNodeTags(def: object, execution: Readonly<NodeExecutionDeclaration> | null): string[];
    /** the modes a node may use under its graph's model */
    getValidNodeModes(node: LGraphNode): number[];
    listExecutionModels(): ExecutionModel[];
    properties_allow_input_binding: boolean;
    properties_allow_output_binding: boolean;
    formatNumber(value: number | string, precision?: number): string;
    logging_set_level(level: number): void;
    logDiagnostic(severity: "trace" | "warn" | "error", source: string, message: unknown, ...details: unknown[]): void;
    uuidv4(): string;
    /** where uuidv4() takes new ids from (null: random UUIDs); returns the previous source */
    setIdSource(source: (() => string) | null): (() => string) | null;
    isBrowser: typeof isBrowser;
    getGlobalVariable: typeof getGlobalVariable;
    setGlobalVariable: typeof setGlobalVariable;
}
export declare class LiteGraphClass {}
export interface LiteGraphClass extends LiteGraphAPI {}
export declare const LiteGraph: LiteGraphClass;

export type CompatibilityProfile = "legacy" | "current";
export interface CompatibilityMarker { version: 1; profile: CompatibilityProfile; }
export interface CompatibilityRequest { code: "compatibility-required"; profiles: CompatibilityProfile[]; paths: string[]; }
export interface CompatibilityImportOptions { compatibilityProfile?: CompatibilityProfile; }

export type serializedLGraph<
    TNode = ReturnType<LGraphNode["serialize"]>,
    // https://github.com/jagenjo/litegraph.js/issues/74
    TLink = SerializedLLink,
    TGroup = ReturnType<LGraphGroup["serialize"]>
> = {
    last_node_id: LGraph["last_node_id"];
    last_link_id: LGraph["last_link_id"];
    nodes: TNode[];
    links: TLink[];
    groups: TGroup[];
    config: LGraph["config"];
    extra?: object;
    /** numeric document schema version (0.4) */
    version: number;
    /** library version that wrote the document */
    litegraph_version?: string;
    /** mode numbering of the document (2: BYPASS = 4, ON_REQUEST = 5); absent before numbering 2 */
    litegraph_modes?: number;
    /** fields from other editors are preserved verbatim */
    [foreignField: string]: unknown;
};

export interface LGraphState {
    lastNodeId: number;
    lastLinkId: number;
    lastGroupId: number;
    lastRerouteId: number;
}

export declare class LGraph {
    static readonly compatibilityNodeTypes: readonly string[];
    static compatibilityMarker(marker: unknown): CompatibilityMarker;
    static prepareCompatibility<T>(data: T, options?: CompatibilityImportOptions & { resolve?: (request: CompatibilityRequest) => CompatibilityProfile | null | undefined }): T;
    unmarkedCompatibilityProfile?: CompatibilityProfile;
    compatibilityResolver?: (request: CompatibilityRequest) => CompatibilityProfile | null | undefined;
    getCompatibilityProfile(): CompatibilityProfile;
    /** Resource-only cleanup; Stop and clear remain separate. Pending work is observed by whenIdle. */
    releaseResources(): Promise<this>;
    static supported_types: string[];
    static STATUS_STOPPED: 1;
    static STATUS_RUNNING: 2;

    constructor(o?: object);

    /** fresh id counters */
    static createState(): LGraphState;
    /**
     * Brings a document's node modes to the current numbering, in place (configure calls it):
     * `litegraph_version` without `litegraph_modes` means the old numbering (4 was ON_REQUEST);
     * an unmarked document keeps 4 as BYPASS unless `unmarked` (or LiteGraph.Compat.UnmarkedMode4) is "on_request".
     */
    static migrateModes(data: object, options?: { unmarked?: 'bypass' | 'on_request' }): { numbering: 'current' | 'old' | 'unmarked'; changed: number };
    /** document identity (uuid) */
    id: string;
    /** number of saved changes to the document */
    revision: number;
    /** id counters; last_node_id/last_link_id are accessors over these */
    state: LGraphState;
    /** typed graph events */
    readonly events: LGraphEventTarget<LGraphEventMap, LGraph>;
    /** reroutes by id */
    reroutes: Map<number, Reroute>;
    /** add a reroute to a link (nearest the target) */
    /** segment: which piece of the link's path, from the origin (default: the last, nearest the target). */
    setLinkPresentation(link: LLink, patch: { label?: string | null; hidden?: boolean | null }): boolean;
    addReroute(pos: ArrayLike<number>, link?: LLink, options?: { segment?: number }): Reroute;
    /** remove a reroute; links and reroutes through it reconnect to its parent */
    removeReroute(id: number): boolean;
    getRerouteOnPos(x: number, y: number, radius?: number, excluded?: ReadonlySet<Reroute>): Reroute | null;
    /** reroutes of a link, origin to target */
    getRerouteChain(link: LLink): Reroute[];
    /** reroute id -> link ids, for reroutes in use */
    getRerouteLinkIds(): Map<number, GraphId[]>;
    /** floating links: reroute chains attached to one end only (ComfyUI floatingLinks; origin or target is -1) */
    floating_links: Map<number, FloatingLink>;
    /** routes a link through a reroute chain; floating links whose reroutes it now uses are dropped */
    routeLink(link: LLink, parentId: number | undefined): void;
    /** lines reroutes up with the point before them (to "source") or after them ("target"); returns the moved ids */
    straightenReroutes(ids: Iterable<number>, options?: { to?: 'source' | 'target' }): number[];
    /** makes links direct again; removes reroutes nothing else uses; returns their ids */
    unrouteLinks(links: Iterable<LLink>): number[];
    /** turns legacy Reroute nodes (default: all) into native reroutes on the same routes; returns the new reroute ids */
    convertRerouteNodes(nodes?: Iterable<LGraphNode>): number[];
    /** turns native reroutes into legacy Reroute nodes; returns the nodes made */
    convertReroutesToNodes(reroutes: Iterable<Reroute | number>): LGraphNode[];
    getFloatingLinkEnd(floating: FloatingLink): { node: LGraphNode; slot: number; isOutput: boolean } | null;
    /** attaches a reroute chain to one slot as a floating link; floating links within the chain are replaced */
    addFloatingLink(end: { node: LGraphNode; slot: number; isOutput: boolean }, parentId: number): FloatingLink | null;
    getFloatingLinksThrough(rerouteId: number): FloatingLink[];
    /** start (or nest) a transaction: saved changes until the outermost commit make one history entry */
    beginTransaction(label?: string): number;
    /** end the innermost transaction; true when the outermost one ended with changes */
    commitTransaction(): boolean;
    /** true while a transaction is open */
    readonly isInTransaction: boolean;
    /** run fn as one transaction; with rollback, restore the previous graph if fn throws */
    transact<T>(label: string, fn: () => T, options?: { rollback?: boolean }): T;

    filter: string;
    catch_errors: boolean;
    /** custom data */
    config: { litegraph_compatibility?: CompatibilityMarker; autoInputWidgets?: boolean; [key: string]: any };
    elapsed_time: number;
    fixedtime: number;
    fixedtime_lapse: number;
    globaltime: number;
    inputs: any;
    iteration: number;
    last_link_id: GraphId;
    last_node_id: number;
    last_update_time: number;
    links: Record<GraphId, LLink>;
    list_of_graphcanvas: LGraphCanvas[];
    outputs: any;
    runningtime: number;
    starttime: number;
    status: typeof LGraph.STATUS_RUNNING | typeof LGraph.STATUS_STOPPED;

    private _nodes: LGraphNode[];
    private _groups: LGraphGroup[];
    private _nodes_by_id: Record<GraphId, LGraphNode>;
    /** nodes that are executable sorted in execution order */
    private _nodes_executable:
        | (LGraphNode & { onExecute: NonNullable<LGraphNode["onExecute"]> })[]
        | null;
    /** nodes that contain onExecute */
    private _nodes_in_order: LGraphNode[];
    private _version: number;

    getSupportedTypes(): string[];
    /** Removes all nodes from this graph */
    clear(): void;
    /** Attach Canvas to this graph */
    attachCanvas(graphCanvas: LGraphCanvas): void;
    /** Detach Canvas to this graph */
    detachCanvas(graphCanvas: LGraphCanvas): void;
    /**
     * Starts running this graph every interval milliseconds.
     * @param interval amount of milliseconds between executions, if 0 then it renders to the monitor refresh rate
     */
    /** Basic graphs start immediately; graphs with dependencies return a readiness promise. */
    /** With manual scheduling the host calls runStep() for each frame. */
    /** interval: milliseconds between two steps (0: every animation frame, or as often as timers fire); rate: steps per second instead */
    start(interval?: number, options?: GraphStartOptions): void | Promise<boolean>;
    startAsync(interval?: number, options?: GraphStartOptions): Promise<boolean>;
    /** the steps per second of a graph started with a `rate`; null otherwise */
    readonly step_rate: number | 'max' | null;
    /** changes the rate of a running graph started with one ("auto" looks at the nodes again); returns the rate it runs at, or null */
    setStepRate(rate: StepRate): number | 'max' | null;
    whenReady(): Promise<this>;
    hasPendingInitialization(): boolean;
    /** true while the document is paused */
    readonly paused: boolean;
    /** holds the steps and the clock of a running document; events still work */
    pause(): boolean;
    /** goes on after pause(), with the time where it stood */
    resume(): boolean;
    /** calls an event of this graph, or of the graphs around it, by name; returns how many nodes have the name */
    callEvent(name: string, values?: Record<string, any>, param?: any): number;
    /** Stops the execution loop of the graph */
    /** dropQueued: clear actions queued for deferred delivery (here and in inner graphs) */
    /** reason: what `graph-stopped` reports (default "stop"; errors report "error") */
    stop(options?: { dropQueued?: boolean; reason?: string; error?: unknown; node?: LGraphNode | null }): void;
    /** returned by a visitNodes callback: ends the walk */
    static readonly VISIT_STOP: unique symbol;
    /** runtime fields a host sets; never read from a document */
    static readonly HOST_RUNTIME_FIELDS: readonly string[];
    /** sets the clock this graph and its inner graphs read (`now()` in ms); null: LiteGraph.getTime (A1) */
    setClock(clock: { now(): number } | null): this;
    /** the clock of this graph or the nearest outer graph, or null */
    getClock(): { now(): number } | null;
    /** the current time of this graph's clock, in ms */
    now(): number;
    /** one step on host timing (seconds): elapsed_time = dt, globaltime = time, fixedtime_lapse = fixed_dt, in every inner graph (A1) */
    step(timing?: { dt?: number; time?: number; fixed_dt?: number }): boolean;
    /** the host's context, read through by inner graphs; runtime only, never saved (A3) */
    host: unknown;
    /** the root config.on_error policy (A4) */
    getErrorPolicy(): ErrorPolicy;
    /** what this document's nodes do with data they cannot use: config.on_invalid_data within what the host allows (see InvalidData) */
    getInvalidDataPolicy(): Exclude<InvalidDataPolicy, 'keep'>;
    /** the nodes of this document that have invalid data now */
    getInvalidDataNodes(): LGraphNode[];
    /** behaviour changes these saved nodes could take (a class's static upgrades); changes nothing */
    getNodeUpgrades(options?: NodeUpgradeOptions): { node: LGraphNode; path: string; type: string; id: string; description: string }[];
    /** applies them, one undo step per graph; a second call finds nothing to do */
    upgradeNodes(options?: NodeUpgradeOptions): { path: string; type: string; id: string }[];
    /** nodes faulted under the isolate policy in this document */
    getFaultedNodes(): LGraphNode[];
    /** clears every fault in this document; returns how many */
    clearFaults(): number;
    /** the document's diagnostics store (C4): one per root graph, created on first read; inner graphs return their root's */
    readonly diagnostics: GraphDiagnostics;
    /** visits nodes (A6); fn returns false to skip a node's inner graph, LGraph.VISIT_STOP to end; returns false when ended */
    visitNodes(fn: (node: LGraphNode, graph: LGraph, depth: number) => unknown, options?: { descend?: 'none' | 'instances' | 'all'; skip_modes?: number[] }): boolean;
    /** runs a registered phase on the nodes that declare it (A2); returns how many ran it */
    runPhase(name: string, timing?: { dt?: number; time?: number }): number;
    /** one info issue per runtime capability the document's nodes need and the runtime lacks (B2) */
    checkCapabilities(options?: { runtime?: Set<string> }): CapabilityIssue[];
    /** the references their registered kinds find fault with, inner graphs included (C1) */
    checkReferences(): ReferenceIssue[];
    /** renames references in place, inner graphs included, as one undo step; returns the properties changed (C1) */
    remapReferences(kind: string, map: ReferenceMap): number;
    /** the execution model this graph runs under, resolved from the root's config.execution; assigning it is `setExecutionModel(name)` (one undo step; an unknown name throws) */
    executionModel: string;
    /** Returns the reason execution is paused, or null when the requested model is available. */
    getExecutionBlockReason(): string | null;
    getExecutionRules(): ExecutionModel;
    /** sets the root's config.execution in one undo step; throws for an unknown model */
    setExecutionModel(name: string): boolean;
    /** sets the root's config.always_values in one undo step: when ALWAYS nodes show a value that changes within a step ("at-once" in new graphs); the setting LiteGraph.Execution.AlwaysValues can overrule it */
    setAlwaysValues(choice: 'at-once' | 'next-step'): boolean;
    /** Await asynchronous cleanup returned by stop/removal callbacks. */
    whenIdle(): Promise<this>;
    stopAsync(options?: { dropQueued?: boolean }): Promise<this>;
    clearAsync(): Promise<this>;
    removeAsync(node: LGraphNode): Promise<this>;
    cleanup_error?: Error | null;
    /**
     * Run N steps (cycles) of the graph
     * @param num number of steps to run, default is 1
     */
    runStep(num?: number, do_not_catch_errors?: boolean, limit?: number): void;
    /**
     * Updates the graph execution order according to relevance of the nodes (nodes with only outputs have more relevance than
     * nodes with only inputs.
     */
    updateExecutionOrder(): void;
    /** This is more internal, it computes the executable nodes in order and returns it */
    computeExecutionOrder<T = any>(only_onExecute: boolean, set_level: any): T;
    /**
     * Returns all the nodes that could affect this one (ancestors) by crawling all the inputs recursively.
     * It doesn't include the node itself
     * @return an array with all the LGraphNodes that affect this node, in order of execution
     */
    getAncestors(node: LGraphNode): LGraphNode[];
    /**
     * Positions every node in a more readable manner
     */
    arrange(margin?: number,layout?: string): void;
    /**
     * Returns the amount of time the graph has been running in milliseconds
     * @return number of milliseconds the graph has been running
     */
    getTime(): number;

    /**
     * Returns the amount of time accumulated using the fixedtime_lapse var. This is used in context where the time increments should be constant
     * @return number of milliseconds the graph has been running
     */
    getFixedTime(): number;

    /**
     * Returns the amount of time it took to compute the latest iteration. Take into account that this number could be not correct
     * if the nodes are using graphical actions
     * @return number of milliseconds it took the last cycle
     */
    getElapsedTime(): number;
    /**
     * Sends an event to all the nodes, useful to trigger stuff
     * @param eventName the name of the event (function to be called)
     * @param params parameters in array format
     */
    sendEventToAllNodes(eventName: string, params?: any, mode?: number | null): void;

    sendActionToCanvas(action: any, params: any[]): void;
    /**
     * Adds a new node instance to this graph
     * @param node the instance of the node
     */
    add<T extends LGraphNode>(node: T, skipComputeOrder?: boolean, options?: { doProcessChange?: boolean; doCalcSize?: boolean }): T | undefined;
    add(group: LGraphGroup, skipComputeOrder?: boolean, options?: object): void;
    /**
     * Called when a new node is added
     * @param node the instance of the node
     */
    onNodeAdded(node: LGraphNode): void;
    /** Removes a node from the graph */
    remove(node: LGraphNode): void;
    /** Returns a node by its id. */
    getNodeById(id: GraphId): LGraphNode | undefined;
    /**
     * Returns a list of nodes that matches a class
     * @param classObject the class itself (not an string)
     * @return a list with all the nodes of this type
     */
    findNodesByClass<T extends LGraphNode>(
        classObject: LGraphNodeConstructor<T>
    ): T[];
    /**
     * Returns a list of nodes that matches a type
     * @param type the name of the node type
     * @return a list with all the nodes of this type
     */
    findNodesByType<T extends LGraphNode = LGraphNode>(type: string): T[];
    /**
     * Returns the first node that matches a name in its title
     * @param title the name of the node to search
     * @return the node or null
     */
    findNodeByTitle<T extends LGraphNode = LGraphNode>(title: string): T | null;
    /**
     * Returns a list of nodes that matches a name
     * @param title the name of the node to search
     * @return a list with all the nodes with this name
     */
    findNodesByTitle<T extends LGraphNode = LGraphNode>(title: string): T[];
    /**
     * Returns the top-most node in this position of the canvas
     * @param x the x coordinate in canvas space
     * @param y the y coordinate in canvas space
     * @param nodes_list a list with all the nodes to search from, by default is all the nodes in the graph
     * @return the node at this position or null
     */
    getNodeOnPos<T extends LGraphNode = LGraphNode>(
        x: number,
        y: number,
        node_list?: LGraphNode[],
        margin?: number
    ): T | null;
    /**
     * Returns the top-most group in that position
     * @param x the x coordinate in canvas space
     * @param y the y coordinate in canvas space
     * @return the group or null
     */
    getGroupOnPos(x: number, y: number): LGraphGroup | null;

    onAction(action: any, param: any, options?: object): void;
    trigger(action: any, param: any, options?: object): void;
    /** Tell this graph it has a global graph input of this type */
    addInput(name: string, type: string, value?: any): void;
    /** Assign a data to the global graph input */
    setInputData(name: string, data: any): void;
    /** Returns the current value of a global graph input */
    getInputData<T = any>(name: string): T;
    /** Changes the name of a global graph input */
    renameInput(old_name: string, name: string): false | undefined;
    /** Changes the type of a global graph input */
    changeInputType(name: string, type: string): false | undefined;
    /** Removes a global graph input */
    removeInput(name: string): boolean;
    /** Creates a global graph output */
    addOutput(name: string, type: string, value: any): void;
    /** Assign a data to the global output */
    setOutputData(name: string, value: string): void;
    /** Returns the current value of a global graph output */
    getOutputData<T = any>(name: string): T;

    /** Renames a global graph output */
    renameOutput(old_name: string, name: string): false | undefined;
    /** Changes the type of a global graph output */
    changeOutputType(name: string, type: string): false | undefined;
    /** Removes a global graph output */
    removeOutput(name: string): boolean;
    triggerInput(name: string, value: any): void;
    setCallback(name: string, func: (...args: any[]) => any): void;
    beforeChange(info?: LGraphNode): void;
    afterChange(info?: LGraphNode): void;                       
    connectionChange(node: LGraphNode): void;
    /** returns if the graph is in live mode */
    isLive(): boolean;
    /** clears the triggered slot animation in all links (stop visual animation) */
    clearTriggeredSlots(): void;
    /* Called when something visually changed (not the graph!) */
    change(): void;
    setDirtyCanvas(fg: boolean, bg: boolean): void;
    /** Destroys a link */
    removeLink(link_id: GraphId): void;
    /** turns nodes into a subgraph node (one undo step; rolled back on failure) */
    convertToSubgraph(nodes: LGraphNode[]): Subgraph | null;
    /** replaces a subgraph node by its contents (one undo step) */
    unpackSubgraph(node: Subgraph): LGraphNode[];
    validateLinks(options?: { repair?: boolean }): {
        ok: boolean;
        repaired: boolean;
        issues: Array<{ kind: string; link_id?: GraphId; node_id?: GraphId; slot?: number }>;
    };
    /** Creates a Object containing all the info about this graph, it can be serialized */
    serialize<T extends serializedLGraph>(options?: { format?: "inline" | "definitions" }): T;
    /** subgraph definitions by id (on the root graph) */
    subgraphs: Map<string, SubgraphDefinition>;
    /** the outermost graph */
    readonly rootGraph: LGraph;
    /** set by a host that runs a copy of this document: says whether another root graph is such a copy. Execution traces then record it too. */
    isRunningCopy?: (other: LGraph) => boolean;
    /** set by a host whose step is more than `runStep`: ExecutionDebugger.step() calls it instead, with the graph not paused */
    debugStep?: () => void;
    /** adds the definitions of instances the root registry does not know yet; sync: also take instances edited since their last sync */
    registerSubgraphDefinitions(options?: { sync?: boolean }): void;
    /** inserts a subgraph node for a definition (or a registry id): a copy with a new id, or linked; one undo step */
    insertDefinition(definition: SubgraphDefinition | string, options?: { pos?: ArrayLike<number>; linked?: boolean; definitions?: SubgraphDefinition[]; /** renames references inside; a linked definition is then copied (C1) */ references?: ReferenceMaps }): Subgraph;
    /** inserts a blueprint (a definition, or a document with definitions.subgraphs) as a copy */
    insertBlueprint(json: object, options?: { pos?: ArrayLike<number> }): Subgraph;
    /** the node at a path from the root graph ("3:7:2"), or null */
    resolvePath(path: string): LGraphNode | null;
    /** changed since loaded or marked saved */
    readonly isModified: boolean;
    markSaved(): void;
    markModified(): void;
    /** sets a node's execution state and emits execution-state on the root graph when someone listens */
    reportExecutionState(node: LGraphNode | null, kind: ExecutionStateKind, fields?: { status?: ExecutionStatus; value?: number; max?: number; message?: string }): ExecutionStateMessage;
    /** applies a received execution-state message (e.g. from the runner) */
    applyExecutionState(message: ExecutionStateMessage): LGraphNode | LGraph | null;
    /** arranges nodes with a layout engine, one undo step; nodes: only these (a selection) */
    autoLayout(options?: { engine?: string; nodes?: LGraphNode[]; direction?: 'LR' | 'RL' | 'TB' | 'BT'; spacing?: { node?: number; rank?: number } }): Promise<{ engine: string; moved: number }>;
    /** missing node types, one entry per type (deep: include subgraphs, default true) */
    getMissingNodes(options?: { deep?: boolean }): MissingNodeReport[];
    /** diagnostics against the execution model and the node declarations (see LiteGraph.Node.ExecutionBadge) */
    checkExecution(): ExecutionReport;
    /** sets the declared default modes of the current model on every node (one undo step); returns how many changed */
    applyExecutionModelModes(): number;
    /** replaces a node (one undo step); mapping: a mapping, a type name, or the registered mapping */
    replaceNode(node: LGraphNode, mapping?: NodeReplacementMapping | string): { node: LGraphNode; dropped: DroppedLink[] };
    /** replaces every matching node with a usable replacement (default: missing-type placeholders), one undo step per graph */
    replaceNodes(options?: { filter?: (node: LGraphNode) => boolean; deep?: boolean }): {
        replaced: { id: GraphId; path: string; from: string; to: string; dropped: DroppedLink[] }[];
        skipped: { id: GraphId; path: string; type: string; reason: string }[];
    };
    /** subgraph and function nodes, at any depth, that use a definition */
    findSubgraphInstances(id: string): Subgraph[];
    /** true while this graph or a graph containing it is being configured */
    readonly isConfiguring: boolean;
    /**
     * Configure a graph from a JSON string
     * @param data configure a graph from a JSON string
     * @returns if there was any error parsing
     */
    /** returns null when a configuring listener cancelled loading */
    /** keep_old retains graph-level state while replacing/retiring contents; await whenIdle for cleanup. It does not append or replay Stop/Start. */
    configure(data: object, keep_old?: boolean, options?: CompatibilityImportOptions): boolean | null | undefined;
    /**
     * Configures from untrusted data: validates it (LiteGraph.validateGraphData, repair mode by
     * default) and loads the cleaned copy; a refused document leaves the graph unchanged. A report
     * with issues is emitted as `load-report`.
     */
    /** inserts a fragment (LGraphCanvas.serializeSelection) with fresh ids, one undo step; without `pos` it keeps its places */
    insertFragment(fragment: { nodes: object[]; links?: any[]; groups?: object[] }, pos?: ArrayLike<number> | null, options?: { connectUnselected?: boolean; canvas?: LGraphCanvas | null; /** renames references in what is inserted (C1) */ references?: ReferenceMaps }): { nodes: LGraphNode[]; groups: LGraphGroup[]; skipped: string[] };
    configureValidated(data: unknown, options?: GraphValidationOptions & CompatibilityImportOptions & { source?: string; keep_old?: boolean }): ConfigureValidatedResult;
    /** loads a file or URL, validated as the setting `LiteGraph.Loader.OnOpen` says */
    load(url: string | Blob, callback?: (result: ConfigureValidatedResult | { ok: true; error: boolean; report: null }) => void): void;
}

export interface ConfigureValidatedResult {
    ok: boolean;
    /** configure() reported missing or broken nodes (always true when refused) */
    error: boolean;
    report: GraphValidationReport;
}

export type SerializedLLink = [GraphId, GraphId, number, GraphId, number, SlotType];
export declare class LLink {
    label?: string;
    hidden?: boolean;
    static presentation(link: unknown): { label?: string; hidden?: boolean } | undefined;
    id: GraphId;
    type: SlotType;
    origin_id: GraphId;
    origin_slot: number;
    target_id: GraphId;
    target_slot: number;
    /** reroute nearest the target, when the link is rerouted */
    parentId?: number;
    constructor(
        id: GraphId,
        type: SlotType,
        origin_id: GraphId,
        origin_slot: number,
        target_id: GraphId,
        target_slot: number
    );
    configure(o: LLink | SerializedLLink): void;
    serialize(): SerializedLLink;
    /** when an event last passed through the link (LiteGraph.getTime() ms; 0: never or cleared) */
    readonly last_time: number;
}

export type SerializedLGraphNode<T extends LGraphNode = LGraphNode> = {
    id: T["id"];
    type: T["type"];
    pos: T["pos"];
    size: T["size"];
    flags: T["flags"];
    mode: T["mode"];
    inputs: T["inputs"];
    outputs: T["outputs"];
    title: T["title"];
    properties: T["properties"];
    widgets_values?: IWidget["value"][];
    litegraph_compatibility?: CompatibilityMarker;
};

/** https://github.com/jagenjo/litegraph.js/blob/master/guides/README.md#lgraphnode */
export declare class LGraphNode {
    litegraph_compatibility?: CompatibilityMarker;
    getCompatibilityProfile(): CompatibilityProfile;
    /** Allow users to create arbitrary named input slots in the editor. Defaults to false. */
    static allowCustomInputs?: boolean;
    /** Offer Create output and output widgets on this type; `false` refuses them whatever `LiteGraph.Node.CustomOutputs` says. */
    static allowCustomOutputs?: boolean;
    refreshAutoInputWidgets(): void;
    getAutoInputWidgetsVisible(): boolean;
    getAutoInputWidget(slot: INodeInputSlot): IWidget | null;
    static inputProperties?: Record<string, string>;
    /** Properties an output gives out unchanged, as `{ property: "output name" }`: shown before the first run, and set when the node is added for an input that has a value. */
    static outputProperties?: Record<string, string>;
    /** the value an input has without its link: its control's or bound property's */
    getInputLocalValue(slot: number | INodeInputSlot): unknown;
    /** the property an output gives out unchanged (outputProperties, or bound to the output), or null */
    getOutputProperty(index: number): string | null;
    /** what a connected input shows in the editor; execution reads getInputData */
    getConnectedValue(index: number): unknown;
    /** whether addWidgetInput would give the widget an input that takes a link of this type */
    canAddWidgetInput(widget: IWidget, type: SlotType): boolean;
    /** Resolves when initialization and declared library loading complete. */
    ready: Promise<this>;
    initialization_state: "loading" | "ready" | "error";
    initialization_error?: Error;
    wrong_environment?: boolean;
    loading_lib?: boolean;
    executionEnvironment: string;
    runtime?: string;
    libraries: string[];
    requiredLibraries: string[];
    post_constructor(): Promise<this>;

    static title_color: string;
    static title: string;
    static type: null | string;
    static widgets_up: boolean;
    /** Whether a declared runtime matches the current one; "node" also matches Bun. */
    static runtimeMatches(declared: string | undefined, runtime?: string): boolean;
    constructor(title?: string);

    title: string;
    type: null | string;
    size: Vector2;
    graph: null | LGraph;
    graph_version: number;
    pos: Vector2;
    is_selected: boolean;
    mouseOver: boolean;

    id: GraphId;

    //inputs available: array of inputs
    inputs: INodeInputSlot[];
    outputs: INodeOutputSlot[];
    connections: any[];

    //local data
    properties: Record<string, any>;
    properties_info: any[];

    flags: Partial<{
        pinned: boolean;
        locked: boolean;
        autoInputWidgets: boolean;
        collapsed: boolean
    }>;

    color: string;
    bgcolor: string;
    boxcolor: string;
    shape:
        | typeof LiteGraph.BOX_SHAPE
        | typeof LiteGraph.ROUND_SHAPE
        | typeof LiteGraph.CIRCLE_SHAPE
        | typeof LiteGraph.CARD_SHAPE
        | typeof LiteGraph.ARROW_SHAPE;

    serialize_widgets: boolean;
    skip_list: boolean;

    /** Used in `LGraphCanvas.onMenuNodeMode` */
    mode?:
        | typeof LiteGraph.ON_EVENT
        | typeof LiteGraph.ON_TRIGGER
        | typeof LiteGraph.NEVER
        | typeof LiteGraph.ALWAYS
        | typeof LiteGraph.BYPASS
        | typeof LiteGraph.ON_REQUEST;

    /** If set to true widgets do not start after the slots */
    widgets_up: boolean;
    /** widgets start at y distance from the top of the node */
    widgets_start_y: number;
    /** if you render outside the node, it will be clipped */
    clip_area: boolean;
    /** Keep drawing the expanded node background at overview zoom. */
    draw_background_in_overview?: boolean;
    /** if set to false it wont be resizable with the mouse */
    resizable: boolean;
    /** slots are distributed horizontally */
    horizontal: boolean;
    /** if true, the node will show the bgcolor as 'red'  */
    has_errors?: boolean;

    /** configure a node from an object containing the serialized info */
    configure(info: SerializedLGraphNode): void;
    /** serialize the content */
    serialize(): SerializedLGraphNode;
    /** Creates a clone of this node  */
    clone(): this;
    /** serialize and stringify */
    toString(): string;
    /** get the title string */
    /** node ids from the root graph joined by ":" (e.g. "3:7:2" inside subgraphs) */
    getPath(): string;
    /** runtime execution state (not saved), set by runStep, reportProgress, setExecutionStatus or applyExecutionState */
    execution_state?: NodeExecutionState;
    /** LiteGraph.getTime() when the node last executed or ran an action (the pin's recent-run state) */
    last_run_time?: number;
    /** why the last changeMode was refused (it names LiteGraph.Execution.AllowAnyMode), or null */
    mode_refusal?: string | null;
    /** a short glyph or a loaded image drawn before the title (else the definition's icon) */
    icon?: string | CanvasImageSource | null;
    /** reports progress (value of max) through the execution-state protocol */
    reportProgress(value: number, max?: number, message?: string): ExecutionStateMessage | null;
    /** sets the execution status; null clears it */
    setExecutionStatus(status: ExecutionStatus | null, message?: string): ExecutionStateMessage | null;
    getTitle(): string;
    /** the title a rename starts from: the title, or the property a type names in `static titleProperty` */
    getEditableTitle(): string;
    /** renames the node: its title, or the property its type shows as the title */
    setEditableTitle(title: string): void;
    /** Optional custom summary in place of a collapsed control. */
    getCollapsedText?(): string;
    /** sets the value of a property */
    setProperty(name: string, value: any): void;
    /** sets the output data */
    setOutputData(slot: number | string, data: any): void;
    /** sets the output data */
    setOutputDataType(slot: number, type: string): void;
    /**
     * Retrieves the input data (data traveling through the connection) from one slot
     * @param slot
     * @param force_update if set to true it will force the connected node of this slot to output data into this link
     * @return data or if it is not connected returns undefined
     */
    getInputData<T = any>(slot: number | string, force_update?: boolean): T;
    /**
     * Retrieves the input data type (in case this supports multiple input types)
     * @param slot
     * @return datatype in string format
     */
    getInputDataType(slot: number | string): string | number | null;
    /**
     * Retrieves the input data from one slot using its name instead of slot number
     * @param slot_name
     * @param force_update if set to true it will force the connected node of this slot to output data into this link
     * @return data or if it is not connected returns null
     */
    getInputDataByName<T = any>(slot_name: string, force_update?: boolean): T;
    /** tells you if there is a connection in one input slot */
    isInputConnected(slot: number): boolean;
    /** tells you info about an input connection (which node, type, etc) */
    getInputInfo(
        slot: number
    ): { link: GraphId | null; name: string; type: SlotType } | null;
    /** Returns the link info in the connection of an input slot */
    getInputLink(slot: number): LLink | null;
    /** returns the node connected in the input slot */
    getInputNode(slot: number): LGraphNode | null;
    /** returns the value of an input with this name, otherwise checks if there is a property with that name */
    getInputOrProperty<T = any>(name: string, property?: string): T;
    /** tells you the last output data that went in that slot */
    getOutputData<T = any>(slot: number): T | null;
    /** the value an output holds now, by index or name; undefined for an unknown slot (A6) */
    getOutputValue<T = any>(slot: number | string): T | undefined;
    /** the host context of the root graph (graph.host), or null (A3) */
    getHost<T = unknown>(): T | null;
    /** what a property points at: its value resolved by the reference kind it declares, else the value (C1) */
    getReference<T = any>(name: string): T;
    /** the fault the isolate error policy set, or null (A4) */
    readonly fault: Readonly<{ error: unknown; phase: string | null; time: number }> | null;
    /** the value an input falls back to when its wire goes: the saved property, also while the wire drives it */
    getLocalInputValue<T = any>(name: string, property?: string): T | undefined;
    /** the value of an input or its saved property; undefined when it is missing, or not usable under the invalid-data policy */
    getValidInput<T = any>(name: string, options: ValidInputOptions<T>): T | undefined;
    /** reports data this node cannot use and applies the policy; returns the replacement to go on with, or undefined */
    reportInvalidData<T = any>(issue: { slot?: string; expected?: string; reason?: string; fallback?: T }): T | undefined;
    /** the data is valid again, for one slot or for all */
    clearInvalidData(slot?: string): void;
    /** what this node reported and has not cleared */
    getInvalidData(): InvalidDataIssue[];
    getInvalidDataPolicy(): InvalidDataPolicy;
    /** clears an isolate fault: the node runs again; true when it was faulted */
    clearFault(): boolean;
    /** selects the properties serialize saves (a documented hook): return a new object without transient keys (B1) */
    _propertiesForSerialization(): Record<string, unknown>;
    /** runs a registered host phase the type declares in def.execution.phases (A2) */
    onPhase?(name: string, context: { phase: string; dt: number; time: number; graph: LGraph }): void;
    /** tells you info about an output connection (which node, type, etc) */
    getOutputInfo(
        slot: number
    ): { name: string; type: SlotType; links: GraphId[] | null } | null;
    /** tells you if there is a connection in one output slot */
    isOutputConnected(slot: number): boolean;
    /** tells you if there is any connection in the output slots */
    isAnyOutputConnected(): boolean;
    /** retrieves all the nodes connected to this output slot */
    getOutputNodes(slot: number): LGraphNode[];
    /**  Triggers an event in this node, this will trigger any output with the same name */
    trigger(action: string, param?: any, options?: ExecutionOptions): void;
    /**
     * Triggers an slot event in this node
     * @param slot the index of the output slot
     * @param param
     * @param link_id in case you want to trigger and specific output link in a slot
     */
    triggerSlot(slot: number | string, param?: any, link_id?: GraphId | null, options?: ExecutionOptions): void;
    /**
     * clears the trigger slot animation
     * @param slot the index of the output slot
     * @param link_id in case you want to trigger and specific output link in a slot
     */
    clearTriggeredSlot(slot: number, link_id?: GraphId | null): void;
    /** changes node size and triggers callback */
    setSize(size: Vector2): void;
    /**
     * add a new property to this node
     * @param name
     * @param default_value
     * @param type string defining the output type ("vec3","number",...)
     * @param extra_info this can be used to have special properties of the property (like values, etc)
     */
    addProperty<T = any>(
        name: string,
        default_value: any,
        type?: string,
        extra_info?: object
    ): T;
    /**
     * add a new output slot to use in this node
     * @param name
     * @param type string defining the output type ("vec3","number",...)
     * @param extra_info this can be used to have special properties of an output (label, special color, position, etc)
     */
    addOutput(
        name: string,
        type: SlotType,
        extra_info?: Partial<INodeOutputSlot>
    ): INodeOutputSlot;
    /**
     * add a new output slot to use in this node
     * @param array of triplets like [[name,type,extra_info],[...]]
     */
    addOutputs(
        array: [string, SlotType, Partial<INodeOutputSlot> | undefined][]
    ): void;
    /** remove an existing output slot */
    removeOutput(slot: number): void;
    /** badges drawn in the title bar: entries or functions of the node (not serialized) */
    badges?: Array<NodeBadge | ((node: LGraphNode) => NodeBadge | NodeBadge[] | null)>;
    /** buttons drawn in the title bar (not serialized) */
    title_buttons?: NodeTitleButton[];
    addTitleButton(button: NodeTitleButton): NodeTitleButton;
    removeTitleButton(name: string): boolean;
    onTitleButtonClick?(button: NodeTitleButton, canvas: LGraphCanvas, e: any): void;

    /**
     * add a new input slot to use in this node
     * @param name
     * @param type string defining the input type ("vec3","number",...), it its a generic one use 0
     * @param extra_info this can be used to have special properties of an input (label, color, position, etc)
     */
    addInput(
        name: string,
        type: SlotType,
        extra_info?: Partial<INodeInputSlot>
    ): INodeInputSlot;
    /**
     * add several new input slots in this node
     * @param array of triplets like [[name,type,extra_info],[...]]
     */
    addInputs(
        array: [string, SlotType, Partial<INodeInputSlot> | undefined][]
    ): void;
    /** remove an existing input slot */
    removeInput(slot: number): void;
    /**
     * add an special connection to this node (used for special kinds of graphs)
     * @param name
     * @param type string defining the input type ("vec3","number",...)
     * @param pos position of the connection inside the node
     * @param direction if is input or output
     */
    addConnection(
        name: string,
        type: string,
        pos: Vector2,
        direction: string
    ): {
        name: string;
        type: string;
        pos: Vector2;
        direction: string;
        links: null;
    };
    /** computes the minimum size of a node according to its inputs and output slots */
    computeSize(minHeight?: Vector2): Vector2;
    /** returns all the info available about a property of this node */
    getPropertyInfo(property: string): object;
    /**
     * https://github.com/jagenjo/litegraph.js/blob/master/guides/README.md#node-widgets
     * @return created widget
     */
    addWidget<T extends IWidget>(
        type: T["type"],
        name: string,
        value: T["value"],
        callback?: WidgetCallback<T> | string,
        options?: T["options"]
    ): T;

    addCustomWidget<T extends IWidget>(customWidget: T): T;
    /** true for an input attached to a widget (`input.widget = {name}`) */
    static isWidgetInputSlot(slot: unknown): boolean;
    /** "trigger" (onTrigger) or "executed" (onExecuted) for a built-in exec slot, else null */
    static isExecSlot(slot: unknown): 'trigger' | 'executed' | null;
    /** this node's exec-slot layout name or spec; overrides LiteGraph.exec_slot_layout and the setting */
    exec_slot_layout?: string | ExecSlotLayout;
    tooltip?: string;
    getExecSlotLayout(): ExecSlotLayout | null;
    getExecSlotPlacement(is_input: boolean, slot: INodeSlot | undefined): ExecSlotPlacement | null;
    /** an exec slot's position relative to the node, or null when it sits in the slot rows */
    getExecSlotPos(is_input: boolean, slot_number: number, out?: number[]): number[] | null;
    /** the side links attach to a slot (an exec placement's dir, the slot's dir, or the default) */
    getSlotDir(is_input: boolean, slot_number: number): number;
    getWidgetFromSlot(slot: INodeInputSlot | INodeOutputSlot): IWidget | null;
    getSlotFromWidget(widget: IWidget): INodeInputSlot | null;
    isWidgetLinked(widget: IWidget): boolean;
    getOutputFromWidget(widget: IWidget): INodeOutputSlot | undefined;
    /** Whether the editor offers custom outputs and output widgets: `static allowCustomOutputs`, else the setting `LiteGraph.Node.CustomOutputs` (off). */
    canCreateCustomOutputs(): boolean;
    /** An output the user made (Create output, `custom: true`) or a property exposed as an output. */
    isCustomOutput(slot: INodeOutputSlot | null | undefined): boolean;
    /** A widget on a computed (non-custom) output, drawn read-only with the output value. */
    isOutputWidgetReadOnly(widget: IWidget): boolean;
    getSlotWidgetValue(widget: IWidget, mapLocal?: (value: any) => unknown): unknown;
    isSlotWidgetVisible(widget: IWidget): boolean;
    attachSlotWidget(input: boolean, index: number, options?: { widget?: IWidget; type?: string; value?: unknown }): IWidget | null;
    exposeSlotValue(input: boolean, name: string, widget?: IWidget, slotType?: string): INodeInputSlot | INodeOutputSlot | null;
    bindPropertyWidget(property: string, widget?: IWidget): IWidget | null;
    /** the slot a property or widget is exposed through, or null */
    getExposedSlot(input: boolean, name: string, widget?: IWidget): INodeInputSlot | INodeOutputSlot | null;
    /** removes the slot exposeSlotValue added, with its links; false for a slot of the node type */
    unexposeSlotValue(input: boolean, name: string, widget?: IWidget): boolean;
    /** true when a property's widget was added in the editor */
    isPropertyWidgetRemovable(property: string): boolean;
    /** removes the widget bindPropertyWidget added; the property keeps its value */
    removePropertyWidget(property: string): boolean;
    /** how far the node can be shrunk by hand: `flags.resize_limit`, else the setting `LiteGraph.Node.ResizeLimit` */
    getResizeLimit(): "free" | "slots" | "content";
    /** the smallest size a resize by hand may give, or null for no limit */
    getMinResize(limit?: "free" | "slots" | "content"): number[] | null;
    /** adds an input on the widget's row; while linked the widget is disabled and the link drives it */
    addWidgetInput(widgetOrName: IWidget | string, type?: string): INodeInputSlot | null;
    /** the linked input's data when connected, else the widget value */
    getWidgetValue(name: string, mapLocal?: (value: any) => unknown): any;

    /**
     * returns the bounding of the object, used for rendering purposes
     * @method getBounding
     * @param out [optional] a place to store the output, to free garbage
     * @param compute_outer [optional] set to true to include the shadow and connection points in the bounding calculation
     * @return the bounding box in format of [topleft_cornerx, topleft_cornery, width, height]
     */
    getBounding(out?: Vector4, compute_outer?: boolean): Vector4;
    /** checks if a point is inside the shape of a node */
    isPointInside(
        x: number,
        y: number,
        margin?: number,
        skipTitle?: boolean
    ): boolean;
    /** how far around its drawing a slot is hit, in graph units (setting `LiteGraph.Canvas.SlotHitMargin`) */
    static slotHitMargin(): number;
    /** the box a slot is drawn in, relative to its connection point: [left, top, right, bottom] */
    getSlotDrawBounds(isInput: boolean, slot: INodeSlot, out?: number[]): number[];
    /** the nearest slot whose drawing, grown by `margin` graph units (default: the setting `LiteGraph.Canvas.SlotHitMargin`), holds the point */
    getSlotInPosition(
        x: number,
        y: number,
        margin?: number
    ): {
        input?: INodeInputSlot;
        output?: INodeOutputSlot;
        slot: number;
        link_pos: Vector2;
    };
    /**
     * returns the input slot with a given name (used for dynamic slots), -1 if not found
     * @param name the name of the slot
     * @return the slot (-1 if not found)
     */
    findInputSlot(name: string): number;
    /**
     * returns the output slot with a given name (used for dynamic slots), -1 if not found
     * @param name the name of the slot
     * @return  the slot (-1 if not found)
     */
    findOutputSlot(name: string): number;
    /**
     * connect this node output to the input of another node
     * @param slot (could be the number of the slot or the string with the name of the slot)
     * @param  targetNode the target node
     * @param  targetSlot the input slot of the target node (could be the number of the slot or the string with the name of the slot, or -1 to connect a trigger)
     * @return {Object} the link_info is created, otherwise null
     */
    connect<T = any>(
        slot: number | string,
        targetNode: LGraphNode,
        targetSlot: number | string,
        options?: { keepEventLinks?: boolean; fixedInput?: boolean }
    ): T | null;
    /**
     * disconnect one output to an specific node
     * @param slot (could be the number of the slot or the string with the name of the slot)
     * @param target_node the target node to which this slot is connected [Optional, if not target_node is specified all nodes will be disconnected]
     * @return if it was disconnected successfully
     */
    disconnectOutput(slot: number | string, targetNode?: LGraphNode | GraphId | false | null, options?: { doProcessChange?: boolean }): boolean;
    /**
     * disconnect one input
     * @param slot (could be the number of the slot or the string with the name of the slot)
     * @return if it was disconnected successfully
     */
    disconnectInput(slot: number | string, options?: { doProcessChange?: boolean }): boolean;
    /**
     * returns the center of a connection point in canvas coords
     * @param is_input true if if a input slot, false if it is an output
     * @param slot (could be the number of the slot or the string with the name of the slot)
     * @param out a place to store the output, to free garbage
     * @return the position
     **/
    getConnectionPos(
        is_input: boolean,
        slot: number | string,
        out?: Vector2
    ): Vector2;
    /** Force align to grid */
    alignToGrid(): void;
    /** Console output */
    trace(msg: string): void;
    /** Forces to redraw or the main canvas (LGraphNode) or the bg canvas (links) */
    setDirtyCanvas(fg: boolean, bg: boolean): void;
    loadImage(url: string): void;
    /** Allows to get onMouseMove and onMouseUp events even if the mouse is out of focus */
    captureInput(v: any): void;
    /** Collapse the node to make it smaller on the canvas */
    collapse(force: boolean): void;
    /** Forces the node to do not move or realign on Z */
    pin(v?: boolean): void;
    localToScreen(x: number, y: number, graphCanvas: LGraphCanvas): Vector2;

    // https://github.com/jagenjo/litegraph.js/blob/master/guides/README.md#custom-node-appearance
    onDrawBackground?(
        ctx: CanvasRenderingContext2D,
        canvas: HTMLCanvasElement
    ): void;
    onDrawForeground?(
        ctx: CanvasRenderingContext2D,
        canvas: HTMLCanvasElement
    ): void;

    // https://github.com/jagenjo/litegraph.js/blob/master/guides/README.md#custom-node-behaviour
    onMouseDown?(
        event: MouseEvent,
        pos: Vector2,
        graphCanvas: LGraphCanvas
    ): void;
    onMouseMove?(
        event: MouseEvent,
        pos: Vector2,
        graphCanvas: LGraphCanvas
    ): void;
    onMouseUp?(
        event: MouseEvent,
        pos: Vector2,
        graphCanvas: LGraphCanvas
    ): void;
    onMouseEnter?(
        event: MouseEvent,
        pos: Vector2,
        graphCanvas: LGraphCanvas
    ): void;
    onMouseLeave?(
        event: MouseEvent,
        pos: Vector2,
        graphCanvas: LGraphCanvas
    ): void;
    onKey?(event: KeyboardEvent, pos: Vector2, graphCanvas: LGraphCanvas): void;

    /** Called by `LGraphCanvas.selectNodes` */
    onSelected?(): void;
    /** Called by `LGraphCanvas.deselectNode` */
    onDeselected?(): void;
    /** Called by `LGraph.runStep` `LGraphNode.getInputData` */
    onExecute?(param?: any, options?: ExecutionOptions): void;
    onAction?(action: string, param?: any, options?: ExecutionOptions, slot?: number): void;
    /** Called by `LGraph.serialize` */
    onSerialize?(o: SerializedLGraphNode): void;
    /** Called by `LGraph.configure` */
    onConfigure?(o: SerializedLGraphNode): void;
    /**
     * when added to graph (warning: this is called BEFORE the node is configured when loading)
     * Called by `LGraph.add`
     */
    onAdded?(graph: LGraph): void;
    /**
     * when removed from graph
     * Called by `LGraph.remove` `LGraph.clear`
     */
    onRemoved?(graph: LGraph): void | Promise<void>;
    onStop?(): void | Promise<void>;
    /** the graph stops, and no node has let go of anything yet */
    onBeforeStop?(reason: string): void;
    /** graph.pause() and graph.resume() */
    onPause?(): void;
    onUnpause?(): void;
    onStart?(): void;
    onPostConstruct?(): void;
    /**
     * if returns false the incoming connection will be canceled
     * Called by `LGraph.connect`
     * @param inputIndex target input slot number
     * @param outputType type of output slot
     * @param outputSlot output slot object
     * @param outputNode node containing the output
     * @param outputIndex index of output slot
     */
    onConnectInput?(
        inputIndex: number,
        outputType: INodeOutputSlot["type"],
        outputSlot: INodeOutputSlot,
        outputNode: LGraphNode,
        outputIndex: number
    ): boolean;
    /**
     * if returns false the incoming connection will be canceled
     * Called by `LGraph.connect`
     * @param outputIndex target output slot number
     * @param inputType type of input slot
     * @param inputSlot input slot object
     * @param inputNode node containing the input
     * @param inputIndex index of input slot
     */
    onConnectOutput?(
        outputIndex: number,
        inputType: INodeInputSlot["type"],
        inputSlot: INodeInputSlot,
        inputNode: LGraphNode,
        inputIndex: number
    ): boolean;

    /**
     * Called just before connection (or disconnect - if input is linked).
     * A convenient place to switch to another input, or create new one.
     * This allow for ability to automatically add slots if needed
     * @param inputIndex
     * @return selected input slot index, can differ from parameter value
     */
    onBeforeConnectInput?(
        inputIndex: number
    ): number;
    
    /** a connection changed (new one or removed) (LiteGraph.INPUT or LiteGraph.OUTPUT, slot, true if connected, link_info, input_info or output_info ) */
    onConnectionsChange(
        type: number,
        slotIndex: number,
        isConnected: boolean,
        link: LLink,
        ioSlot: (INodeOutputSlot | INodeInputSlot)
    ): void;                           

    /**
     * if returns false, will abort the `LGraphNode.setProperty`
     * Called when a property is changed
     * @param property
     * @param value
     * @param prevValue
     */
    onPropertyChanged?(property: string, value: any, prevValue: any): void | boolean;

    /** Called by `LGraphCanvas.processContextMenu` */
    getMenuOptions?(graphCanvas: LGraphCanvas): ContextMenuItem[];
    getSlotMenuOptions?(slot: INodeSlot): ContextMenuItem[];
}

export type LGraphNodeConstructor<T extends LGraphNode = LGraphNode> = {
    /** Suppresses automatic per-turn status. Instances report the full operation with setExecutionStatus. */
    reportsExecutionStatus?: boolean;
    new (): T;
};

export type SerializedLGraphGroup = {
    id?: number;
    litegraphMembers?: { nodes: Array<string | number>; groups: number[]; reroutes: number[] };
    locked?: boolean;
    title: LGraphGroup["title"];
    bounding: LGraphGroup["_bounding"];
    color: LGraphGroup["color"];
    font: LGraphGroup["font"];
    /** only when the group has properties */
    properties?: Record<string, unknown>;
};
export declare class LGraphGroup {
    /** numeric id assigned by the graph */
    id?: number;
    title: string;
    private _bounding: Vector4;
    color: string;
    font: string;

    readonly membership: "spatial" | "persistent";
    getMembers(direct?: boolean): Array<LGraphNode | LGraphGroup | Reroute>;
    setMembership(mode: "spatial" | "persistent", items?: Iterable<LGraphNode | LGraphGroup | Reroute>): boolean;
    configure(o: SerializedLGraphGroup): void;
    serialize(): SerializedLGraphGroup;
    move(deltaX: number, deltaY: number, ignoreNodes?: boolean): void;
    recomputeInsideNodes(): void;
    isPointInside: LGraphNode["isPointInside"];
    setDirtyCanvas: LGraphNode["setDirtyCanvas"];
    /** encloses items (nodes, groups, reroutes) with padding and room for the title */
    resizeTo(items: Array<LGraphNode | LGraphGroup | Reroute>, padding?: number): boolean;
    fitToContents(padding?: number): boolean;
    /** sets the execution mode of every node inside; returns the nodes changed */
    /** nodes whose type refuses the mode keep theirs and are listed in the result's (non-enumerable) skipped */
    setNodesMode(mode: number): LGraphNode[] & { readonly skipped: LGraphNode[] };
    /** free key/value data; serialized only when it has entries */
    properties: Record<string, unknown>;
    /** `onPropertyChanged(name, value, previous)` may return false to refuse; true when the value changed */
    setProperty(name: string, value: unknown): boolean;
    removeProperty(name: string): boolean;
    onPropertyChanged?(name: string, value: unknown, previous: unknown): boolean | void;
}

/** An event delivered by LGraphEventTarget. */
export declare class LGraphEvent<TDetail = unknown, TTarget = unknown> {
    constructor(type: string, detail: TDetail, target: TTarget, cancelable?: boolean);
    readonly type: string;
    readonly detail: TDetail;
    readonly target: TTarget;
    readonly cancelable: boolean;
    defaultPrevented: boolean;
    preventDefault(): void;
}

export interface ListenerOptions { once?: boolean; signal?: AbortSignal; /** higher runs first (default 0) */ priority?: number }

/** Typed event hub; listener errors are reported, never thrown to the dispatcher. "*" receives every event. */
export declare class LGraphEventTarget<TMap = Record<string, unknown>, TOwner = unknown> {
    constructor(owner?: TOwner, onError?: (error: unknown, event: LGraphEvent) => void);
    on<K extends keyof TMap & string>(type: K, listener: (this: TOwner, event: LGraphEvent<TMap[K], TOwner>) => void, options?: ListenerOptions): () => void;
    on(type: "*", listener: (this: TOwner, event: LGraphEvent<TMap[keyof TMap], TOwner>) => void, options?: ListenerOptions): () => void;
    once<K extends keyof TMap & string>(type: K, listener: (this: TOwner, event: LGraphEvent<TMap[K], TOwner>) => void, options?: Omit<ListenerOptions, "once">): () => void;
    once(type: "*", listener: (this: TOwner, event: LGraphEvent<TMap[keyof TMap], TOwner>) => void, options?: Omit<ListenerOptions, "once">): () => void;
    off<K extends keyof TMap & string>(type: K | "*", listener: (event: LGraphEvent<TMap[K], TOwner>) => void): void;
    has(type: (keyof TMap & string) | "*"): boolean;
    dispatch<K extends keyof TMap & string>(type: K, detail: TMap[K], options?: { cancelable?: boolean }): LGraphEvent<TMap[K], TOwner>;
}

export interface LGraphEventMap {
    /** before a document loads; mutate detail.data to migrate it, preventDefault() to cancel */
    configuring: { data: Record<string, unknown>; keep_old: boolean };
    /** replaced: nodes changed by automatic replacement mappings while loading */
    configured: { data: Record<string, unknown>; error: boolean; replaced: { id: GraphId; from: string; to: string; dropped: DroppedLink[] }[] };
    /** a document with missing node types loaded (root graph; only when someone listens) */
    /** reason: "load", or "history" / "rollback" when undo, redo or a failed transaction reloads the graph, "profile" when a node profile change does */
    "missing-nodes": { report: MissingNodeReport[]; reason: 'load' | 'history' | 'rollback' | 'profile' };
    /** a node profile or the host policy refused an action (root graph); reason is a sentence for the user */
    "action-denied": { action: NodeProfileAction; type: string | null; code: string; reason: string };
    /** a validated load (configureValidated, load, the Editor's drop) refused the data or changed it */
    "load-report": { report: GraphValidationReport; ok: boolean; source: string };
    "node-replaced": { node: LGraphNode; from: string; to: string; dropped: DroppedLink[] };
    /** before a fragment is inserted (paste, clone, import; root graph): a copy to change, references to rename; cancelable (C1) */
    "fragment-inserting": { graph: LGraph; fragment: { nodes: object[]; links?: any[]; groups?: object[] }; references: Record<string, ReferenceMap> };
    /** after it, also when every node was left out (root graph) */
    "fragment-inserted": { graph: LGraph; nodes: LGraphNode[]; groups: LGraphGroup[]; skipped: string[] };
    /** one per recorded change (per transaction); from a subgraph also on the root graph with kind "subgraph"; kind "configure" after a load */
    "graph-changed": { kind: GraphChangeKind; kinds: GraphChangeKind[]; action: string; revision: number; graph: LGraph; reason?: 'load' | 'history' | 'rollback' | 'profile' };
    /** isModified changed */
    "modified-changed": { modified: boolean };
    /** a node's execution state changed (root graph); remote: applied from a received message */
    "execution-state": { message: ExecutionStateMessage; node: LGraphNode | null; remote?: boolean };
    "node-added": { node: LGraphNode };
    "node-removed": { node: LGraphNode };
    /** a saved change (one per transaction) */
    changed: { action: string; revision: number };
    "reroute-added": { reroute: Reroute; link: LLink | null };
    "reroute-removed": { reroute: Reroute };
    "link-connected": { link: LLink; origin: LGraphNode; originSlot: number; target: LGraphNode; targetSlot: number };
    "link-removed": { link: LLink; origin: LGraphNode | null; target: LGraphNode | null };
    "node-property-changed": { node: LGraphNode; name: string; value: unknown; previous: unknown };
    "widget-changed": { node: LGraphNode; widget: IWidget; value: unknown; previous: unknown };
    /** after each runStep iteration (only dispatched when someone listens) */
    "execution-step": { iteration: number };
    /** execution stopped on an error */
    /** node: the innermost failing node (also inside subgraphs); path: its LGraphNode.getPath() */
    /** policy: the error policy that handled it (A4); phase: "step", "execute", "action" or a phase name */
    "node-error": { error: unknown; node: LGraphNode | null; path: string | null; policy: ErrorPolicy; phase: string | null };
    /** a node got data it cannot use (root graph); a repeat of the same problem emits nothing */
    "invalid-data": { node: LGraphNode; path: string | null } & InvalidDataIssue;
    /** the node got a usable value for that slot again (root graph) */
    "invalid-data-cleared": { node: LGraphNode; path: string | null; slot: string };
    /** once per stop, whatever stopped the graph: the single cleanup point for hosts (A4) */
    "graph-stopped": { reason: 'stop' | 'error' | string; error?: unknown; node: LGraphNode | null };
    /** pause() holds the steps and the clock (root graph) */
    "graph-paused": Record<string, never>;
    /** resume() goes on where the clock stood (root graph) */
    "graph-resumed": Record<string, never>;
    /** an event or execution was refused (root graph; only when someone listens); setting names what lifts a limit */
    "event-dropped": { node: LGraphNode | null; path: string | null; reason: EventDropReason; setting?: string; message: string };
    /** the diagnostics store's entries changed (root graph, once per microtask; a repeat report only counts) */
    "diagnostics-changed": { sources: string[]; counts: DiagnosticCounts; size: number };
    /** setExecutionModel changed the document's model (root graph) */
    "execution-model-changed": { model: string };
    /** execution diagnostics after the root graph loads (only when someone listens) */
    "execution-check": { report: ExecutionReport; reason: 'load' | 'history' | 'rollback' | 'profile' };
    /** a subgraph definition changed by a commit; linked instances were refreshed (root graph) */
    "subgraph-definition-changed": { id: string; node: LGraphNode; revision: number };
    /** an instance got its own definition: inserted content differed under the same id, or make unique (root graph) */
    "subgraph-forked": { node: LGraphNode; from: string; to: string; reason: string };
    "group-added": { group: LGraphGroup };
    "group-removed": { group: LGraphGroup };
}

/** Events of LiteGraph.events (the library). */
export interface LiteGraphEventMap {
    "node-type-registered": { type: string; ctor: Function; previous: Function | null };
    "node-type-replaced": { type: string; ctor: Function; previous: Function };
    "node-type-unregistered": { type: string; ctor: Function };
    "graph-created": { graph: LGraph };
    "canvas-created": { canvas: LGraphCanvas };
}

export interface LGraphCanvasEventMap {
    /** a dragged link was released on empty canvas; preventDefault() skips the default menu */
    "link-dropped-on-empty": {
        node: LGraphNode; slot: number; output: INodeOutputSlot | null; input: INodeInputSlot | null;
        type: string | number | undefined; canvasX: number; canvasY: number; event: PointerEvent;
    };
    "subgraph-opened": { graph: LGraph; parent: LGraph | null };
    "subgraph-closed": { graph: LGraph; subgraph: LGraph; node: LGraphNode | null };
    /** the viewport attached to, switched to, or detached from a graph */
    "canvas-graph-changed": { graph: LGraph | null; previous: LGraph | null };
    /** the flow debugger shows a stop on this canvas: a host may bring it to the front */
    "debug-paused": { moment: DebugMoment };
    "selection-changed": { nodes: LGraphNode[]; items: Array<LGraphNode | LGraphGroup | Reroute | LLink>; reason: SelectionChangeReason };
    /** the selection was copied to LiteGraph's clipboard (serializeSelection) */
    "selection-copied": { fragment: object };
    /** a dropped .json or .txt file was read, before it is opened; preventDefault() skips opening it */
    "graph-text-dropped": { text: string; name: string; pos: [number, number] };
    disposed: { canvas: LGraphCanvas };
    /** a registered command ran on this canvas; source identifies the keyboard, menu, panel or API */
    "command-executed": { canvas: LGraphCanvas; commandId: string; source: string };
    /** the view moved or zoomed (checked once per drawn frame) */
    "viewport-changed": { offset: [number, number]; scale: number; visible_area: number[] };
    /** a dropped blueprint file could not be inserted */
    "blueprint-error": { error: unknown; file: unknown };
    /** re-emitted from the canvas LinkConnector */
    "link-drag-start": LinkDragDetail & { canvas: LGraphCanvas };
    "link-drag-end": LinkDragDetail & { canvas: LGraphCanvas };
}

/** A point links are routed through; chains via parentId towards the origin. */
/** true for a legacy Reroute node (node.type === "Reroute") */
export declare function isRerouteNode(node: unknown): boolean;
/** The legacy pass-through `Reroute` node type (ComfyUI documents), registered as "Reroute" in the core pack. */
export declare class RerouteNode {
    static title: string;
    static skip_list: boolean;
    static title_mode: number;
    /** the type a Reroute node passes: its source's, else its first target's, else "*" */
    static resolveType(node: LGraphNode, seen?: Set<number>): string;
    properties: { showOutputText: boolean; horizontal: boolean };
    onExecute(): void;
    updateRerouteType(seen?: Set<number>): string;
}
export declare class Reroute {
    readonly graph?: LGraph;
    static radius: number;
    constructor(id: number, pos?: ArrayLike<number>, parentId?: number);
    id: number;
    pos: [number, number];
    parentId?: number;
    isPointInside(x: number, y: number, radius?: number): boolean;
    move(dx: number, dy: number): void;
    serialize(linkIds?: GraphId[]): { id: number; pos: [number, number]; linkIds: GraphId[]; parentId?: number };
}

/** State machine for dragging links; moves are one transaction and cancel restores detached links. */
export declare class LinkConnector {
    node: LGraphNode | null;
    slot: number;
    output: INodeOutputSlot | null;
    input: INodeInputSlot | null;
    pos: Vector2 | Float32Array | null;
    movingInputs: Array<{ node: LGraphNode; slot: number }> | null;
    detached: Array<{ origin_id: GraphId; origin_slot: number; target_id: GraphId; target_slot: number; parentId?: number }> | null;
    /** reroute the drag started from; a new link is routed through it */
    reroute: Reroute | null;
    /** receives "link-drag-start" and "link-drag-end" (set by the canvas, which re-emits them) */
    onEvent: ((type: "link-drag-start" | "link-drag-end", detail: LinkDragDetail) => void) | null;
    readonly isConnecting: boolean;
    readonly isMoving: boolean;
    readonly type: string | number | undefined;
    reset(): void;
    startFromOutput(node: LGraphNode, slot: number): this;
    startFromInput(node: LGraphNode, slot: number): this;
    moveInputLink(node: LGraphNode, slot: number, defer?: boolean): boolean;
    moveOutputLinks(node: LGraphNode, slot: number, defer?: boolean): boolean;
    activateMove(): boolean;
    /** starts a new link from a reroute (the output feeding it, or the input a floating chain is attached to), routed through it; false when nothing uses it */
    /** `wholeChain`: a floating chain is used whole, from its free end */
    startFromReroute(reroute: Reroute, graph: LGraph, options?: { wholeChain?: boolean }): boolean;
    /** where a link started from the reroute is anchored, and the route it takes; null when nothing uses the reroute */
    static rerouteEnd(reroute: Reroute, graph: LGraph, options?: { wholeChain?: boolean }): { node: LGraphNode; slot: number; isOutput: boolean; parentId: number; floating?: LLink } | null;
    /** the slot a drop on the node body would connect to (a free compatible slot first), or -1 */
    findTargetSlot(target: LGraphNode): number;
    /** `widget`: give this widget an input and connect to it */
    dropOnNode(target: LGraphNode, targetSlot?: number, options?: { keepOriginal?: boolean; widget?: IWidget | null }): unknown;
    /** waypoint reroutes placed during this drag, in the order placed */
    waypoints: Reroute[];
    /** the fixed end's position before the first waypoint */
    anchor: Vector2 | null;
    /** the route the fixed end already has (start reroute, waypoints, or a moved link's reroutes) */
    fixedRoute(): number | undefined;
    /** why a waypoint can't be placed now, or null */
    waypointRefusal(graph?: LGraph): string | null;
    /** drops a waypoint reroute at pos and drags on from it; the connection is routed through the waypoints, one undo step */
    addWaypoint(pos: ArrayLike<number>, graph?: LGraph): Reroute | null;
    /** takes back the last waypoint */
    removeLastWaypoint(graph?: LGraph): boolean;
    /** "Add reroute here" for a link dropped on empty space: a reroute at the end of its route, kept as a floating chain */
    static addRerouteToDropped(graph: LGraph, dropped: LinkDroppedOnEmpty, pos: ArrayLike<number>): Reroute | null;
    /** What dropping the dragged link on a reroute would do: tap its source (from an input) or rewire the links through it (from an output). */
    planRerouteDrop(reroute: Reroute, graph: LGraph): { ok: boolean; reason: string; count: number; apply?: () => unknown };
    /** Drops the dragged link on a reroute as one transaction; refused drops cancel and set lastRefusal. */
    dropOnReroute(reroute: Reroute, graph?: LGraph): LLink | null | false | undefined;
    /** Why the last dropOnReroute was refused, or null. */
    lastRefusal: string | null;
    /** `hold`: a moved link (or one with waypoints) keeps its transaction open; the result's `held.settle(restore, links)` ends it */
    dropOnEmpty(options?: { hold?: boolean }): LinkDroppedOnEmpty | null;
    cancel(): null;
}

/** What LinkConnector.dropOnEmpty returns: the dragged end, its route, and the waypoints left as a floating chain. */
export interface LinkDroppedOnEmpty {
    node: LGraphNode;
    slot: number;
    output: INodeOutputSlot | null;
    input: INodeInputSlot | null;
    type: string | number | undefined;
    /** reroute nearest the open end of the fixed end's route */
    route?: number;
    waypoints?: Reroute[];
    floating?: FloatingLink | null;
    /** set by "Add reroute here": the chain stays when the menu is dismissed */
    keep?: boolean;
    held?: { graph: LGraph; detached: object[]; settled: boolean; settle(restore: boolean, links?: LLink[]): void };
}

/** A reroute chain attached to one end: target_id/target_slot are -1 when attached to an output, origin_* when attached to an input. */
export interface FloatingLink {
    id: number;
    origin_id: GraphId;
    origin_slot: number;
    target_id: GraphId;
    target_slot: number;
    type: string | number | undefined;
    parentId: number;
}

/** Detail of the link-drag-start / link-drag-end events (link-drag-end adds outcome, link and target). */
export interface LinkDragDetail {
    node: LGraphNode;
    slot: number;
    output: INodeOutputSlot | null;
    input: INodeInputSlot | null;
    type: string | number | undefined;
    moving: boolean;
    reroute: Reroute | null;
    outcome?: "connected" | "rejected" | "dropped" | "cancelled";
    link?: unknown;
    target?: LGraphNode;
    canvas?: LGraphCanvas;
}

/** Tracks one pointer gesture: click vs drag tolerance and double-click detection. */
export declare class CanvasPointer {
    static double_click_time: number;
    static double_click_distance: number;
    static click_drift: number;
    static click_time: number;
    isDown: boolean;
    dragged: boolean;
    maxDrift: number;
    downEvent: { x: number; y: number; time: number; button: number; pointerId?: number; isDoubleClick: boolean } | null;
    lastClick: { x: number; y: number; time: number; button: number } | null;
    reset(): void;
    down(e: { clientX: number; clientY: number; button?: number; pointerId?: number }, now?: number): { isDoubleClick: boolean };
    move(e: { clientX: number; clientY: number }): boolean;
    up(e?: { clientX: number; clientY: number }, now?: number): { isClick: boolean; dragged: boolean; duration: number; handled: boolean };
    cancel(): void;
    static HANDLERS: string[];
    /** true when the current gesture has handlers: the pointer owns it */
    readonly hasHandlers: boolean;
    clearHandlers(): void;
    /** per-gesture handlers, assigned after down() and cleared when the gesture ends */
    onClick: ((e: any, pointer: CanvasPointer) => void) | null;
    onDoubleClick: ((e: any, pointer: CanvasPointer) => void) | null;
    onDragStart: ((e: any, pointer: CanvasPointer) => void) | null;
    onDrag: ((e: any, pointer: CanvasPointer) => void) | null;
    onDragEnd: ((e: any, pointer: CanvasPointer) => void) | null;
    /** runs at the end of every gesture, including cancel (e is null then) */
    finally: ((e: any, pointer: CanvasPointer) => void) | null;
}

export declare class DragAndScale {
    constructor(element?: HTMLElement, skipEvents?: boolean);
    offset: [number, number];
    scale: number;
    max_scale: number;
    min_scale: number;
    /** backing-store pixels per CSS pixel of the element */
    pixel_ratio?: number;
    onredraw: Function | null;
    enabled: boolean;
    last_mouse: Vector2;
    element: HTMLElement | null;
    visible_area: Vector4;
    bindEvents(element: HTMLElement): void;
    /** removes the listeners bindEvents added (LGraphCanvas never binds them) */
    unbindEvents(): void;
    computeVisibleArea(): void;
    onMouse(e: MouseEvent): void;
    toCanvasContext(ctx: CanvasRenderingContext2D): void;
    convertOffsetToCanvas(pos: Vector2): Vector2;
    convertCanvasToOffset(pos: Vector2): Vector2;
    mouseDrag(x: number, y: number): void;
    changeScale(value: number, zooming_center?: Vector2): void;
    changeDeltaScale(value: number, zooming_center?: Vector2): void;
    reset(): void;
}

/**
 * This class is in charge of rendering one graph inside a canvas. And provides all the interaction required.
 * Valid callbacks are: onNodeSelected, onNodeDeselected, onShowNodePanel, onNodeDblClicked
 *
 * @param canvas the canvas where you want to render (it accepts a selector in string format or the canvas element itself)
 * @param graph
 * @param options { skip_rendering, autoresize }
 */
export declare class LGraphCanvas {
    slot_label_mode: "text" | "icon+text" | "icon";
    /** a short notice over the canvas (execution refusals); logs without a DOM */
    showExecutionNotice(message: string, ms?: number): HTMLElement | null;
    /** writes a widget value as a canvas edit does (value type coercion, onWidgetChanged, bound property, history, widget-changed, callback); true when it changed */
    applyWidgetValue(node: LGraphNode, widget: IWidget, value: any, context?: { old_value?: any; pos?: Vector2; event?: Event }): boolean;
    /** loose equality; arrays and objects compare by content */
    static sameValue(a: any, b: any): boolean;
    /** label, tooltip, category, type and default of each canvas option (options panel, Canvas tab) */
    static optionInfo: Record<string, CanvasOptionInfo>;
    /** opens the node panel as a double click does (the onShowNodePanel callback may handle it); true when the built-in panel opened */
    openNodePanel(node: LGraphNode): boolean;
    /** creates a side panel (see PanelBuilder) */
    createPanel(title: string, options?: PanelOptions): PanelElement;
    /** the open node panel, if any */
    node_panel: PanelElement | null;
    /** the open options panel, if any */
    options_panel: PanelElement | null;
    static node_colors: Record<
        string,
        {
            color: string;
            bgcolor: string;
            groupcolor: string;
        }
    >;
    static link_type_colors: Record<string, string>;
    /** a darker shade of a hex colour, as unconnected slots use it */
    static dimColor(color: string): string;
    /** whether slots are coloured by type (setting LiteGraph.Canvas.SlotTypeColors) */
    slotTypeColors(): boolean;
    /** the fill colour of a slot: its own colours, the palettes by type, then its declared or resolved type's colour */
    slotFillColor(node: LGraphNode, slot: INodeSlot, isInput: boolean, typeColors?: boolean): string;
    /** the link colour of a slot's declared or resolved type, or null */
    slotTypeColor(node: LGraphNode, slot: INodeSlot, isInput: boolean): string | null;
    static gradients: object;
    /** -1 (default): the setting LiteGraph.Search.Limit decides */
    static search_limit: number;
    /** the class showSearchBox opens; null: NodeSearchBox */
    static SearchBox: typeof NodeSearchBox | null;
    /** resolve a shape constant or shape name to a shape constant */
    static resolveShape(shape: number | string | undefined, fallback: number): number;
    /** the unit vector an arrow slot points along (into the node for inputs) */
    static slotFlow(is_input: boolean, dir?: number): [number, number];
    static pathSlotArrow(ctx: CanvasRenderingContext2D, pos: ArrayLike<number>, flow: [number, number]): void;
    /** clamp a number to a widget's optional min/max */
    static clampWidgetNumber(value: number, options?: { min?: number; max?: number }): number;
    /** backing-store pixels per CSS pixel */
    pixel_ratio: number;
    /** typed canvas events */
    readonly events: LGraphEventTarget<LGraphCanvasEventMap, LGraphCanvas>;
    /** reroute being dragged */
    dragging_reroute: Reroute | null;
    /** draw a link through intermediate points (reroutes) */
    renderLinkPath(ctx: CanvasRenderingContext2D, points: ArrayLike<number>[], link: LLink | null, skip_border?: boolean, flow?: number, color?: string | null, start_dir?: number, end_dir?: number): void;
    /** Adds a reroute to a link at pos, in a segment of its path (0 = from the origin), as one undo step, and selects it. */
    insertRerouteOnWire(link: LLink, segment: number, pos: ArrayLike<number>): Reroute | null;
    /** while a link is dragged: a waypoint reroute at pos (the pointer by default); the reroute extension calls it for its key and click */
    addLinkWaypoint(pos?: ArrayLike<number>): Reroute | null;
    /**
     * Canvas interaction hooks (experimental): extensions take part in presses, link drags, drops and
     * menus. Each returns a disposer; handlers run by `order` (default 0), then registration; a
     * throwing handler is logged and skipped.
     */
    /** a press on what hitTest found, before the basic gesture; return true after setting `pointer` handlers to claim it */
    revealHiddenLinks?: boolean;
    addBoxSelectionHandler(handler: (rect: Float32Array, event: PointerEvent) => boolean, options?: { order?: number }): () => void;
    linksInRectangle(rect: readonly number[] | Float32Array): LLink[];
    addLinkStyle(handler: LinkStyleResolver, options?: { order?: number; active?: (ctx: LinkStyleContext) => boolean }): () => void;
    addPressHandler(kind: "overlay", handler: (hit: { kind: "overlay"; pos: [number, number] }, e: PointerEvent, info: { isDoubleClick: boolean; canvas: LGraphCanvas }) => boolean, options?: { order?: number }): () => void;
    addPressHandler(kind: "canvas", handler: (hit: { kind: "canvas"; pos: [number, number]; group: LGraphGroup | null }, e: PointerEvent, info: { isDoubleClick: boolean; canvas: LGraphCanvas }) => boolean, options?: { order?: number }): () => void;
    addPressHandler(kind: "reroute" | "wire" | "marker", handler: (hit: CanvasHit, e: PointerEvent, info: { isDoubleClick: boolean; canvas: LGraphCanvas }) => boolean, options?: { order?: number }): () => void;
    /** a key while a link is dragged (keybindings are paused then); return true to consume it */
    addLinkDragKeyHandler(handler: (e: KeyboardEvent, connector: LinkConnector) => boolean, options?: { order?: number }): () => void;
    /** the Paste command run by a key, before LiteGraph's clipboard is pasted; return true to take over and get the browser's `paste` event */
    addPasteKeyHandler(handler: (e: KeyboardEvent, canvas: LGraphCanvas) => boolean, options?: { order?: number }): () => void;
    /** a click (or double click) while click-to-connect holds a wire; return true to claim it */
    addClickConnectHandler(handler: (e: PointerEvent, hit: CanvasHit, connector: LinkConnector, info: { isDoubleClick: boolean; canvas: LGraphCanvas }) => boolean, options?: { order?: number }): () => void;
    /** something other than a node that a dragged link can be dropped on */
    addLinkDropTarget(target: { hover(hit: CanvasHit, connector: LinkConnector, canvas: LGraphCanvas): object | null; drop(hit: CanvasHit, connector: LinkConnector, e: PointerEvent, canvas: LGraphCanvas): boolean; draw?(ctx: CanvasRenderingContext2D, state: object, canvas: LGraphCanvas): void }, options?: { order?: number }): () => void;
    /** a right click outside nodes, before the canvas menu; return true when it opened its own menu */
    addContextMenuHandler(handler: (hit: CanvasHit, event: MouseEvent) => boolean, options?: { order?: number }): () => void;
    /** draws over the links and reroutes, in graph space */
    addOverlay(draw: (ctx: CanvasRenderingContext2D, canvas: LGraphCanvas) => void, options?: { order?: number }): () => void;
    /** the directions each segment of a path through reroutes leaves and enters with; null for the classic ones */
    addLinkPathDirections(handler: (points: number[][], info: { link: LLink | null; start_dir: LinkDirection; end_dir: LinkDirection; router: LinkRouter | null; canvas: LGraphCanvas }) => { start: LinkDirection; end: LinkDirection }[] | null, options?: { order?: number }): () => void;
    /** draws reroutes another way; return true when drawn, else the core's dot is drawn */
    addRerouteRenderer(draw: (ctx: CanvasRenderingContext2D, reroute: Reroute, info: { color: string; alpha: number; active: boolean; floating: boolean; hovered: boolean; canvas: LGraphCanvas }) => boolean, options?: { order?: number }): () => void;
    /** one {start, end} per segment of a path through reroutes (hooks first, else classic) */
    getLinkPathDirections(points: number[][], info?: { link?: LLink | null; start_dir?: LinkDirection; end_dir?: LinkDirection }): { start: LinkDirection; end: LinkDirection }[];
    /** unit tangents at a path's inner points, from the point before to the point after */
    static pathTangents(points: number[][]): number[][];
    /** the points before and after a reroute on its first link (or floating chain) and the flow direction */
    getRerouteFlow(reroute: Reroute): { prev: number[] | null; next: number[] | null; dir: number[]; floating: boolean } | null;
    /** the reroute under the pointer (not while a link is dragged) */
    over_reroute: Reroute | null;
    /** graph units a reroute renderer draws out to; the reroute hit radius is at least this */
    reroute_draw_radius: number;
    /** when the menus of a link released on empty space close: return the added links to route through `dropped.route` */
    addReleaseSettler(handler: (dropped: LinkDroppedOnEmpty, addedLinks: LLink[]) => LLink[] | void, options?: { order?: number }): () => void;
    /** at the end of a node drag, inside its undo step; return true to stop later handlers */
    addNodeDragEndHandler(handler: (node: LGraphNode, e: PointerEvent) => boolean | void, options?: { order?: number }): () => void;
    /** The wire nearest a graph-space point within the grab distance, whatever is drawn over it. */
    wireAt(x: number, y: number): { kind: "wire"; link: LLink; segment: number; pos: [number, number]; t: number; distance: number } | null;
    /** Selects every reroute on the links that pass through a reroute; returns them, origin side first. */
    selectRerouteChain(reroute: Reroute, additive?: boolean): Reroute[];
    /** What is at a graph-space point: slot, node, reroute, wire marker, wire body, group or empty canvas (in that order). */
    hitTest(x: number, y: number):
        | { kind: "slot"; node: LGraphNode; slot: number; isInput: boolean }
        | { kind: "node"; node: LGraphNode }
        | { kind: "reroute"; reroute: Reroute }
        | { kind: "marker"; link: LLink }
        | { kind: "wire"; link: LLink; segment: number; pos: [number, number]; t: number; distance: number }
        | { kind: "group"; group: LGraphGroup }
        | { kind: "canvas" };
    /** draw the reroutes links pass through */
    drawReroutes(ctx: CanvasRenderingContext2D): void;
    /** link-drag state; connecting_* fields are accessors over it */
    linkConnector: LinkConnector;
    /** primary pointer gesture state */
    pointer: CanvasPointer;
    /** canvas width in CSS pixels */
    readonly cssWidth: number;
    /** canvas height in CSS pixels */
    readonly cssHeight: number;

    static getFileExtension(url: string): string;
    static decodeHTML(str: string): string;

    static onMenuCollapseAll(): void;
    static onMenuNodeEdit(): void;
    static onShowNodeInfoEditor(
        item: any,
        options: any,
        e: any,
        menu: any,
        node: any
    ): void;
    /** Create menu for `Add Group` */
    static onGroupAdd: ContextMenuEventListener;
    /** Create menu for `Add Node` */
    static onMenuAdd: ContextMenuEventListener;
    static showMenuNodeOptionalInputs: ContextMenuEventListener;
    static showMenuNodeOptionalOutputs: ContextMenuEventListener;
    static onShowMenuNodeProperties: ContextMenuEventListener;
    static onResizeNode: ContextMenuEventListener;
    static onMenuNodeCollapse: ContextMenuEventListener;
    static onMenuNodePin: ContextMenuEventListener;
    static onMenuNodeMode: ContextMenuEventListener;
    static onMenuNodeColors: ContextMenuEventListener;
    static onMenuNodeShapes: ContextMenuEventListener;
    static onMenuNodeRemove: ContextMenuEventListener;
    static onMenuNodeClone: ContextMenuEventListener;

    constructor(
        canvas: HTMLCanvasElement | string,
        graph?: LGraph,
        options?: {
            skip_render?: boolean;
            autoresize?: boolean;
            free_resize?: boolean;
            node_min_size?: Vector2;
        }
    );

    static active_canvas: HTMLCanvasElement;
                           
    allow_dragcanvas: boolean;
    allow_dragnodes: boolean;
    /** allow to control widgets, buttons, collapse, etc */
    allow_interaction: boolean;
    /** allows to change a connection with having to redo it again */
    allow_reconnect_links: boolean;
    /** allow selecting multi nodes without pressing extra keys */
    multi_select: boolean;
    /** No effect */
    allow_searchbox: boolean;
    always_render_background: boolean;
    autoresize?: boolean;
    background_image: string;
    bgcanvas: HTMLCanvasElement;
    bgctx: CanvasRenderingContext2D;
    canvas: HTMLCanvasElement;
    canvas_mouse: Vector2;
    clear_background: boolean;
    connecting_node: LGraphNode | null;
    connections_width: number;
    ctx: CanvasRenderingContext2D;
    current_node: LGraphNode | null;
    default_connection_color: {
        input_off: string;
        input_on: string;
        output_off: string;
        output_on: string;
    };
    default_link_color: string;
    dirty_area: Vector4 | null;
    dirty_bgcanvas?: boolean;
    dirty_canvas?: boolean;
    drag_mode: boolean;
    dragging_canvas: boolean;
    dragging_rectangle: Vector4 | null;
    ds: DragAndScale;
    /** used for transition */
    editor_alpha: number;
    filter: any;
    fps: number;
    frame: number;
    graph: LGraph;
    highlighted_links: Record<GraphId, boolean>;
    highquality_render: boolean;
    inner_text_font: string;
    is_rendering: boolean;
    last_draw_time: number;
    last_mouse: Vector2;
    /**
     * Possible duplicated with `last_mouse`
     * https://github.com/jagenjo/litegraph.js/issues/70
     */
    last_mouse_position: Vector2;
    /** Timestamp of last mouse click, defaults to 0 */
    last_mouseclick: number;
    links_render_mode:
        | typeof LiteGraph.STRAIGHT_LINK
        | typeof LiteGraph.LINEAR_LINK
        | typeof LiteGraph.SPLINE_LINK;
    live_mode: boolean;
    node_capturing_input: LGraphNode | null;
    node_dragged: LGraphNode | null;
    node_in_panel: LGraphNode | null;
    node_over: LGraphNode | null;
    node_title_color: string;
    node_widget: [LGraphNode, IWidget] | null;
    /** Called by `LGraphCanvas.drawBackCanvas` */
    onDrawBackground:
        | ((ctx: CanvasRenderingContext2D, visibleArea: Vector4) => void)
        | null;
    /** Called by `LGraphCanvas.drawFrontCanvas` */
    onDrawForeground:
        | ((ctx: CanvasRenderingContext2D, visibleArea: Vector4) => void)
        | null;
    onDrawOverlay: ((ctx: CanvasRenderingContext2D) => void) | null;
    /** Called by `LGraphCanvas.processMouseDown` */
    onMouse: ((event: MouseEvent) => boolean) | null;
    /** Called by `LGraphCanvas.drawFrontCanvas` and `LGraphCanvas.drawLinkTooltip` */
    onDrawLinkTooltip: ((ctx: CanvasRenderingContext2D, link: LLink, _this: this) => void) | null;
    /** Called by `LGraphCanvas.selectNodes` */
    onNodeMoved: ((node: LGraphNode) => void) | null;
    /** Called by `LGraphCanvas.processNodeSelected` */
    onNodeSelected: ((node: LGraphNode) => void) | null;
    /** Called by `LGraphCanvas.deselectNode` */
    onNodeDeselected: ((node: LGraphNode) => void) | null;
    /** Called by `LGraphCanvas.processNodeDblClicked` */
    onShowNodePanel: ((node: LGraphNode) => void) | null;
    /** Called by `LGraphCanvas.openGroupPanel` ("Edit group…"); a handled result skips the built-in panel */
    onShowGroupPanel?: ((group: LGraphGroup) => unknown) | null;
    /** Called by `LGraphCanvas.processNodeDblClicked` */
    onNodeDblClicked: ((node: LGraphNode) => void) | null;
    /** Called by `LGraphCanvas.selectNodes` */
    /** Called when the selection changes; `info.reason` says what changed it. */
    onSelectionChange: ((nodes: Record<GraphId, LGraphNode>, info: { reason: SelectionChangeReason }) => void) | null;
    /** Runs fn with selection changes labelled by reason (selection-changed `reason`); nested calls use the innermost. */
    withSelectionReason<T>(reason: SelectionChangeReason, fn: () => T): T;
    /** Highlights nodes without selecting them; one highlight per owner, replaced when set again, not saved. Returns a function that clears it. */
    setHighlight(owner: unknown, nodes: Array<LGraphNode | GraphId>, style?: { color?: string }): () => void;
    /** Removes an owner's highlight; other owners keep theirs. */
    clearHighlight(owner: unknown): void;
    /** The highlight colours of a node, one per owner that highlights it. */
    getNodeHighlights(node: LGraphNode): string[];
    /** Frames the given nodes that are in the graph shown now; false when none is. */
    revealNodes(nodes: Array<LGraphNode | GraphId>, options?: { area?: [x: number, y: number, width: number, height: number] | null }): boolean;
    /** Called by `LGraphCanvas.showSearchBox` */
    onSearchBox:
        | ((
              helper: Element,
              value: string,
              graphCanvas: LGraphCanvas
          ) => string[])
        | null;
    onSearchBoxSelection:
        | ((name: string, event: MouseEvent, graphCanvas: LGraphCanvas) => void)
        | null;
    pause_rendering: boolean;
    render_canvas_border: boolean;
    render_collapsed_slots: boolean;
    render_connection_arrows: boolean;
    render_connections_border: boolean;
    render_connections_shadows: boolean;
    render_curved_connections: boolean;
    render_execution_order: boolean;
    render_only_selected: boolean;
    render_shadows: boolean;
    render_title_colored: boolean;
    round_radius: number;
    selected_group: null | LGraphGroup;
    selected_group_resizing: boolean;
    selected_nodes: Record<GraphId, LGraphNode>;
    show_info: boolean;
    node_min_size: Vector2;
    node_title_overflow: "never" | "selected" | "hover" | "both" | "always";
    node_label_visibility: "zoom" | "hover";
    node_label_visibility_near: "inherit" | "show" | "hover" | "hide";
    node_label_visibility_mid: "inherit" | "show" | "hover" | "hide";
    node_label_visibility_overview: "inherit" | "show" | "hover" | "hide";
    node_content_min_width: number;
    node_content_reveal: "never" | "selected" | "hover" | "both";
    node_bound_widgets: boolean;
    node_widget_min_width: number;
    nodeDetailRevealed(node: LGraphNode, mode: string): boolean;
    nodeContentVisible(node: LGraphNode): boolean;
    nodeWidgetFits(node: LGraphNode, width: number, y: number, height: number): boolean;
    title_text_font: string;
    /** set to true to render title bar with gradients */
    use_gradients: boolean;
    visible_area: DragAndScale["visible_area"];
    visible_links: LLink[];
    visible_nodes: LGraphNode[];
    zoom_modify_alpha: boolean;

    /** clears all the data inside */
    clear(): void;
    /** assigns a graph, you can reassign graphs to the same canvas */
    setGraph(graph: LGraph, skipClear?: boolean): void;
    /** opens a graph contained inside a node in the current graph */
    openSubgraph(graph: LGraph): void;
    /** closes a subgraph contained inside a node */
    closeSubgraph(): void;
    /** inserts a blueprint file (a definition or a document) as a copy; opens a file input unless a File is given */
    pickBlueprintFile(pos?: ArrayLike<number>, file?: Blob | { text(): Promise<string> } | null): Promise<LGraphNode | null>;
    /** leaves open subgraphs until `level` is shown (0: the root graph); each one left commits its edits */
    closeSubgraphTo(level: number): void;
    /** the path of open subgraphs, root first */
    getBreadcrumb(): Array<{ level: number; title: string }>;
    drawBreadcrumb(ctx: CanvasRenderingContext2D, color?: string): void;
    /** the breadcrumb level at a canvas-relative CSS position, or null */
    getBreadcrumbAt(x: number, y: number): number | null;
    /** assigns a canvas */
    setCanvas(canvas: HTMLCanvasElement, skipEvents?: boolean): void;
    /** binds mouse, keyboard, touch and drag events to the canvas */
    bindEvents(): void;
    /** unbinds mouse events from the canvas */
    unbindEvents(): void;

    /**
     * this function allows to render the canvas using WebGL instead of Canvas2D
     * this is useful if you plant to render 3D objects inside your nodes, it uses litegl.js for webgl and canvas2DtoWebGL to emulate the Canvas2D calls in webGL
     **/
    enableWebGL(): void;

    /**
     * marks as dirty the canvas, this way it will be rendered again
     * @param fg if the foreground canvas is dirty (the one containing the nodes)
     * @param bg if the background canvas is dirty (the one containing the wires)
     */
    setDirty(fg: boolean, bg: boolean): void;

    /**
     * Used to attach the canvas in a popup
     * @return the window where the canvas is attached (the DOM root node)
     */
    getCanvasWindow(): Window;
    /** starts rendering the content of the canvas when needed */
    startRendering(): void;
    /** stops rendering the content of the canvas (to save resources) */
    stopRendering(): void;
    /** Stops rendering, detaches the graph and unbinds listeners; the canvas is unusable afterwards. */
    dispose(): void;

    processMouseDown(e: MouseEvent): boolean | undefined;
    processMouseMove(e: MouseEvent): boolean | undefined;
    processMouseUp(e: MouseEvent): boolean | undefined;
    processMouseWheel(e: MouseEvent): boolean | undefined;

    /** returns true if a position (in graph space) is on top of a node little corner box */
    isOverNodeBox(node: LGraphNode, canvasX: number, canvasY: number): boolean;
    /** true on a node's pin (the title box; a click there collapses the node) */
    isOverNodePin(node: LGraphNode, canvasX: number, canvasY: number): boolean;
    /** today's pin look: the execution status, boxcolor or mode colour, a circle or square */
    classicNodePinStyle(node: LGraphNode, shape?: number | string): NodePinSpec;
    /** the pin look from the style named by LiteGraph.Node.PinStyle, or classic */
    resolveNodePinStyle(node: LGraphNode, shape?: number | string): NodePinSpec;
    drawNodePin(ctx: CanvasRenderingContext2D, node: LGraphNode, title_height: number, shape?: number | string, low_quality?: boolean): void;
    /** the "node-pin" menu items, then "More…" (the full node menu) */
    getNodePinMenuOptions(node: LGraphNode): MenuItem[];
    /** true when a right-click opens the pin quick menu (the pin, or the title with LiteGraph.Node.TitleQuickMenu) */
    isNodePinMenuEvent(node: LGraphNode | null, event: { canvasX: number; canvasY: number }): boolean;
    /** returns true if a position (in graph space) is on top of a node input slot */
    isOverNodeInput(
        node: LGraphNode,
        canvasX: number,
        canvasY: number,
        slotPos: Vector2
    ): boolean;

    /** process a key event */
    processKey(e: KeyboardEvent): boolean | undefined;

    copyToClipboard(): void;
    pasteFromClipboard(connectUnselected?: boolean): { nodes: LGraphNode[]; groups: LGraphGroup[] } | undefined;
    processDrop(e: DragEvent): void;
    checkDropItem(e: DragEvent): void;
    /** reads a dropped file for `graph-text-dropped` listeners; `otherwise` gets the text when none takes it */
    offerDroppedGraph(file: File, pos: [number, number], otherwise?: ((text: string) => void) | null): void;
    processNodeDblClicked(n: LGraphNode): void;
    processNodeSelected(n: LGraphNode, e: MouseEvent): void;
    processNodeDeselected(node: LGraphNode): void;

    /** selects a given node (or adds it to the current selection) */
    selectNode(node: LGraphNode, add?: boolean): void;
    /** selects several nodes (or adds them to the current selection) */
    selectNodes(nodes?: LGraphNode[], add?: boolean): void;
    /** selects a node the user added by hand (setting LiteGraph.Canvas.SelectAddedNode) */
    selectAddedNode(node: LGraphNode, keep?: boolean): void;
    /** gives a node just connected to an input the value that input had (setting LiteGraph.Canvas.NewNodeTakesValue) */
    passInputValue(node: LGraphNode, target: LGraphNode, index: number, preset?: Record<string, unknown>): boolean;
    /** removes a node from the current selection */
    deselectNode(node: LGraphNode): void;
    /** removes all nodes from the current selection */
    deselectAllNodes(): void;
    /** deletes all nodes in the current selection from the graph */
    deleteSelectedNodes(): void;
    /** everything selected: nodes, groups, reroutes and links */
    readonly selectedItems: Array<LGraphNode | LGraphGroup | Reroute | LLink>;
    isItemSelected(item: LGraphNode | LGraphGroup | Reroute | LLink): boolean;
    selectItem(item: LGraphNode | LGraphGroup | Reroute | LLink, add?: boolean): void;
    deselectItem(item: LGraphNode | LGraphGroup | Reroute | LLink): void;
    /** moves the selection (group children are carried once), one undo step */
    moveSelected(dx: number, dy: number): void;
    /** deletes selected nodes, groups, reroutes and links, one undo step */
    /** Deletes the selected nodes, groups and reroutes (one undo step); withLinks also removes the links through selected reroutes. */
    deleteSelected(options?: { withLinks?: boolean }): void;
    /** the selection as a portable fragment (nodes, links incl. incoming ones, reroute chains, groups) */
    serializeSelection(): { litegraph_fragment: number; nodeIds?: Array<string | number>; nodes: object[]; links: any[]; groups: object[] };
    /** inserts a fragment with fresh ids at pos (graph coordinates), one undo step */
    insertFragment(fragment: { nodes: object[]; links?: any[]; groups?: object[] }, pos?: ArrayLike<number>, options?: { select?: boolean; connectUnselected?: boolean; references?: ReferenceMaps }): { nodes: LGraphNode[]; groups: LGraphGroup[]; skipped: string[] };
    /** wraps the selection in a new group, one undo step */
    groupSelected(title?: string): LGraphGroup | null;
    getGroupMenuOptions(group?: LGraphGroup): any[];
    /** true for a graph node (registered classes need not extend LGraphNode) */
    static isNodeItem(item: unknown): boolean;
    static alignNodes(nodes: LGraphNode[] | Record<string, LGraphNode>, direction: "left" | "right" | "top" | "bottom" | "centerX" | "centerY" | "gapX" | "gapY", anchor?: LGraphNode | null): void;

    /** centers the camera on a given node */
    centerOnNode(node: LGraphNode): void;
    frameItems(items: (LGraphNode | LGraphGroup)[]): void;
    showJumpMenu(anchor?: HTMLElement): void;
    /** changes the zoom level of the graph (default is 1), you can pass also a place used to pivot the zoom */
    setZoom(value: number, center: Vector2): void;
    /** brings a node to front (above all other nodes) */
    bringToFront(node: LGraphNode): void;
    /** sends a node to the back (below all other nodes) */
    sendToBack(node: LGraphNode): void;
    /** checks which nodes are visible (inside the camera area) */
    computeVisibleNodes(nodes: LGraphNode[]): LGraphNode[];
    /** renders the whole canvas content, by rendering in two separated canvas, one containing the background grid and the connections, and one containing the nodes) */
    draw(forceFG?: boolean, forceBG?: boolean): void;
    /** draws the front canvas (the one containing all the nodes) */
    drawFrontCanvas(): void;
    /** draws some useful stats in the corner of the canvas */
    renderInfo(ctx: CanvasRenderingContext2D, x: number, y: number): void;
    /** draws the back canvas (the one containing the background and the connections) */
    drawBackCanvas(): void;
    /** draws the given node inside the canvas */
    drawNode(node: LGraphNode, ctx: CanvasRenderingContext2D): void;
    /** draws graphic for node's slot */
    drawSlotGraphic(ctx: CanvasRenderingContext2D, pos: number[], shape: SlotShape, horizontal: boolean): void;
    /** draws the shape of the given node in the canvas */
    drawNodeShape(
        node: LGraphNode,
        ctx: CanvasRenderingContext2D,
        size: [number, number],
        fgColor: string,
        bgColor: string,
        selected: boolean,
        mouseOver: boolean
    ): void;
    /** draws every connection visible in the canvas */
    drawConnections(ctx: CanvasRenderingContext2D): void;
    /**
     * draws a link between two points
     * @param a start pos
     * @param b end pos
     * @param link the link object with all the link info
     * @param skipBorder ignore the shadow of the link
     * @param flow show flow animation (for events)
     * @param color the color for the link
     * @param startDir the direction enum
     * @param endDir the direction enum
     * @param numSublines number of sublines (useful to represent vec3 or rgb)
     **/
    renderLink(
        ctx: CanvasRenderingContext2D,
        a: Vector2,
        b: Vector2,
        link: LLink | null,
        skipBorder?: boolean,
        flow?: boolean | number,
        color?: string | null,
        startDir?: number,
        endDir?: number,
        numSublines?: number,
        options?: { style?: LinkStyle | null; source?: LLink | null }
    ): void;

    computeConnectionPoint(
        a: Vector2,
        b: Vector2,
        t: number,
        startDir?: number,
        endDir?: number
    ): [number, number];
    /** link router name (LiteGraph.linkRouters); null: from links_render_mode */
    link_router: string | null;
    /** active link style names; null: the setting LiteGraph.Canvas.LinkStyles */
    link_styles: string[] | null;
    /** a slot type whose links stay bright with the "dim-by-type" style */
    link_type_focus: string | number | null;
    getLinkRouter(): LinkRouter | null;
    getActiveLinkStyles(): string[];
    resolveLinkStyle(renderLink: RenderLink): LinkStyle | null;
    /** the value the "activity" link style compares between redraws (default link.data); override to return a comparable key */
    getLinkActivityValue(link: LLink): unknown;
    minimap?: MiniMap | null;
    showMinimap(options?: MiniMapOptions): MiniMap | null;
    hideMinimap(): void;
    toggleMinimap(options?: MiniMapOptions): boolean;

    drawExecutionOrder(ctx: CanvasRenderingContext2D): void;
    /** draws the widgets stored inside a node */
    drawNodeWidgets(
        node: LGraphNode,
        posY: number,
        ctx: CanvasRenderingContext2D,
        activeWidget: object
    ): void;
    /** Hit-test a widget or deliver a pointer event. Hover inspection includes wired widgets. */
    processNodeWidgets(
        node: LGraphNode,
        pos: Vector2,
        event?: Event | null,
        activeWidget?: IWidget | null,
        hoverOnly?: boolean
    ): IWidget | null;
    /** draws every group area in the background */
    drawGroups(canvas: any, ctx: CanvasRenderingContext2D): void;
    adjustNodesSize(): void;
    /** resizes the canvas to a given size, if no size is passed, then it tries to fill the parentNode */
    resize(width?: number, height?: number): void;
    /**
     * switches to live mode (node shapes are not rendered, only the content)
     * this feature was designed when graphs where meant to create user interfaces
     **/
    switchLiveMode(transition?: boolean): void;
    onNodeSelectionChange(): void;
    touchHandler(event: TouchEvent): void;

    /** The visible link whose centre marker is within `radius` of a canvas position. */
    getLinkCenterOnPos(x: number, y: number, radius?: number): LLink | null;
    /** Entries of the link menu: insert a node, reroutes, go to either end, delete. */
    /** `at` (a wire hit) adds "Add reroute here". */
    getLinkMenuOptions(link: LLink, at?: { segment: number; pos: ArrayLike<number> } | null): (IContextMenuItem | null)[];
    showLinkMenu(link: LLink, e: any, at?: { segment?: number; pos: ArrayLike<number>; reroute?: Reroute } | null): false;
    /** the link menu of the link through a reroute (a submenu per link when shared), then Select chain and Remove reroute */
    getRerouteMenuOptions(reroute: Reroute): any[];
    /** opens it (setting LiteGraph.Canvas.Reroute.Menu routes a right click on a reroute here) */
    showRerouteMenu(reroute: Reroute, e: any): false;
    /** the reroute whose link card shows on hover (LiteGraph.Canvas.Reroute.HoverCard), with over_link_center */
    over_link_reroute: Reroute | null;
    /** what a link released on empty space offers; true when something was shown */
    /** badge and title-button rectangles in node space (right-aligned, buttons outermost) */
    getNodeTitleDecorations(node: LGraphNode, ctx?: CanvasRenderingContext2D | null): { buttons: Array<{ button: NodeTitleButton; rect: number[] }>; badges: Array<{ badge: NodeBadge; rect: number[] }>; font: string };
    drawNodeTitleDecorations(node: LGraphNode, ctx: CanvasRenderingContext2D, title_height: number): void;
    static EXECUTION_STATUS_COLORS: Record<ExecutionStatus, string>;
    /** default colour of setHighlight outlines */
    static HIGHLIGHT_COLOR: string;
    /** drag data type for a node type dropped on the canvas (inserted through LiteGraph.palette) */
    static NODE_DRAG_MIME: string;
    /** The notice shown while custom outputs are off. */
    static CUSTOM_OUTPUTS_OFF: string;
    executionOverlaysEnabled(): boolean;
    getNodeIcon(node: LGraphNode): string | CanvasImageSource | null;
    drawNodeTitleText(node: LGraphNode, ctx: CanvasRenderingContext2D, title_height: number, selected: boolean): void;
    drawNodeExecutionOverlay(node: LGraphNode, ctx: CanvasRenderingContext2D, size: ArrayLike<number>, title_height: number, shape: number, low_quality: boolean): void;
    getNodeTitleButtonAt(node: LGraphNode, x: number, y: number): NodeTitleButton | null;
    clickNodeTitleButton(node: LGraphNode, button: NodeTitleButton, e: any): void;
    /** the group's header toggle rectangle [x, y, w, h] (setting LiteGraph.Group.HeaderToggle), or null */
    getGroupToggleRect(group: LGraphGroup): number[] | null;
    /** the group a left press moves when zoomed out (big overlaid title, or the body with LiteGraph.Group.FarBodyDrag), else null */
    getGroupFarDragTarget(x: number, y: number, node?: LGraphNode | null): LGraphGroup | null;
    /** LiteGraph.Group.TitleMaxLines; 0 means no limit */
    getGroupTitleMaxLines(): number;
    /** whether this node's or group's title is edited on several lines (LiteGraph.Node/Group.MultilineTitle) */
    isMultilineTitle(item: LGraphNode | LGraphGroup): boolean;
    /** opens the group panel unless onShowGroupPanel handles it */
    openGroupPanel(group: LGraphGroup): HTMLElement | null;
    isGroupMuted(group: LGraphGroup): boolean;
    /** mute or restore recorded node modes in one undo step, returning the first member mode */
    toggleGroupMuted(group: LGraphGroup): number;
    drawGroupToggle(group: LGraphGroup, ctx: CanvasRenderingContext2D): void;
    /** draws floating links, dashed and dimmed */
    drawFloatingLinks(ctx: CanvasRenderingContext2D): void;
    showLinkReleaseAction(action: "context-menu" | "search-box" | "none", dropped: { node: LGraphNode; output?: INodeOutputSlot | null; input?: INodeInputSlot | null }, e: any): boolean;
    tryLinkReleaseAction(event: LGraphEvent<LGraphCanvasEventMap["link-dropped-on-empty"], LGraphCanvas>, action: "context-menu" | "search-box" | "none"): boolean;
    renameNodes(nodes: LGraphNode[], event?: MouseEvent): boolean;
    getNodeTooltipText(node: LGraphNode): string;
    setSelectedInputWidgetVisibility(node: LGraphNode, visible?: boolean): void;
    editNodeTooltip(node: LGraphNode, event?: MouseEvent): void;
    prompt(
        title: string,
        value: any,
        callback: Function,
        event?: any,
        options?: boolean | {
            type?: "number" | "int" | "string" | "text";
            multiline?: boolean;
            singleWord?: boolean;
            maxLength?: number;
            placeholder?: string;
            min?: number;
            max?: number;
            step?: number;
            unit?: string;
        }
    ): HTMLDivElement;
    /** opens the node search box (NodeSearchBox) and returns its dialog element (also `search_box`) */
    showSearchBox(event?: MouseEvent | null, options?: NodeSearchBoxOptions): (HTMLElement & { close(restoreFocus?: boolean): void; searchBox: NodeSearchBox }) | null;
    showKeyboardShortcuts(): HTMLElement;
    openContextMenuAtPointer(): void;
    nodeAtKeyboardPointer(): LGraphNode | null;
    fitGraph(): void;
    panViewport(dx: number, dy: number): void;
    zoomBy(factor: number): void;
    cancelClickConnection(): void;
    showEditPropertyValue(node: LGraphNode, property: any, options: any): void;
    createDialog(
        html: string,
        options?: { position?: Vector2; event?: MouseEvent }
    ): void;

    convertOffsetToCanvas: DragAndScale["convertOffsetToCanvas"];
    convertCanvasToOffset: DragAndScale["convertCanvasToOffset"];
    /** converts event coordinates from canvas2D to graph coordinates */
    convertEventToCanvasOffset(e: MouseEvent): Vector2;
    /** adds some useful properties to a mouse event, like the position in graph coordinates */
    adjustMouseEvent(e: MouseEvent): void;

    getCanvasMenuOptions(): ContextMenuItem[];
    open_node_details_on_double_click?: boolean;
    getNodeMenuOptions(node: LGraphNode): ContextMenuItem[];
    getGroupMenuOptions(): ContextMenuItem[];
    /** Called by `getCanvasMenuOptions`, replace default options */
    getMenuOptions?(): ContextMenuItem[];
    /** Called by `getCanvasMenuOptions`, append to default options */
    getExtraMenuOptions?(): ContextMenuItem[];
    /** Called when mouse right click */
    /** `full`: the node menu even on the pin */
    processContextMenu(node: LGraphNode, event: Event, options?: { full?: boolean }): void;
}

export declare class ContextMenu {
    static trigger(
        element: HTMLElement,
        event_name: string,
        params: any,
        origin: any
    ): void;
    static isCursorOverElement(event: MouseEvent, element: { left: number; top: number; width: number; height: number }): boolean;
    static closeAll(window?: Window): void;
    constructor(values: ContextMenuItem[], options?: IContextMenuOptions, window?: Window);
    options: IContextMenuOptions;
    parentMenu?: ContextMenu;
    lock: boolean;
    current_submenu?: ContextMenu;
    addItem(
        name: string,
        value: ContextMenuItem,
        options?: IContextMenuOptions
    ): void;
    close(e?: MouseEvent, ignore_parent_menu?: boolean): void;
    getTopMenu(): void;
    getFirstEvent(): void;
}




export interface ExecutionOptions { action_call?: string; [key: string]: unknown; }
export interface CallbackInfo {
    name: string;
    id: number;
    current_return_value: any;
    data: CallbackOptions;
    results_chain: any[];
}
export interface CallbackOptions {
    /** higher runs first; the default (legacy onX) callback runs between >= 0 and < 0 */
    priority?: number;
    /** skipped when another handler prevents the default */
    is_default?: boolean;
    /** unregister after the first call (alias: once) */
    call_once?: boolean;
    once?: boolean;
    /** unregister on abort */
    signal?: AbortSignal;
}
/** A handler result: a plain value, or this object. */
export interface CallbackResult { return_value?: any; result_priority?: number; prevent_default?: boolean; stop_replication?: boolean }
/**
 * Hook names and the arguments their handlers receive after `info`, per host (the legacy `onX`
 * receives the same arguments without `info`). Generated from the dispatch sites and kept in sync
 * by `tools/check-types.mjs`: every name dispatched in src/ must be declared in one of these maps.
 * Names not listed still compile through the `string` overloads.
 */
export interface LiteGraphHooks {
    onNodeTypeRegistered: [type: string, ctor: Function];
    onNodeTypeReplaced: [type: string, ctor: Function, previous: Function];
    on_lgraph_construct: [graph: LGraph];
    on_lgraphnode_construct: [node: LGraphNode];
    on_lgraphcanvas_construct: [canvas: LGraphCanvas];
}
export interface LGraphHooks {
    // lifecycle and history
    onConfigure: [data: serializedLGraph];
    onSerialize: [data: serializedLGraph];
    on_change: [graph: LGraph];
    onBeforeChange: [graph: LGraph, info?: any];
    onAfterChange: [graph: LGraph, info?: any];
    // execution
    onPlayEvent: [];
    onStopEvent: [];
    onBeforeStep: [];
    onExecuteStep: [];
    onAfterStep: [];
    onAfterExecute: [];
    onTrigger: [action: string, param: any, options?: ExecutionOptions];
    onNodeTrace: [node: LGraphNode, message: any];
    // nodes and links
    onNodeAdded: [node: LGraphNode];
    onNodeRemoved: [node: LGraphNode];
    onConnectionChange: [node: LGraphNode];
    onNodeConnectionChange: [type: number, node: LGraphNode, slot: number, other: LGraphNode | null, otherSlot: number | null];
    // graph inputs and outputs
    onInputAdded: [name: string, type: string];
    onInputRemoved: [name: string];
    onInputRenamed: [oldName: string, name: string];
    onInputTypeChanged: [name: string, type: string];
    onOutputAdded: [name: string, type: string];
    onOutputRemoved: [name: string];
    onOutputRenamed: [oldName: string, name: string];
    onOutputTypeChanged: [name: string, type: string];
    onInputsOutputsChange: [];
    // menus
    onGetNodeMenuOptions: [options: ContextMenuItem[], node: LGraphNode];
}
export interface LGraphNodeHooks {
    // lifecycle
    onNodeCreated: [];
    onPostConstruct: [];
    onAdded: [graph: LGraph];
    onRemoved: [graph?: LGraph];
    onConfigure: [data: SerializedLGraphNode];
    onSerialize: [data: SerializedLGraphNode];
    onResize: [size: Vector2];
    onBounding: [area: Float32Array | Vector4];
    onPropertyChanged: [name: string, value: any, previous?: any];
    onGetPropertyInfo: [name: string];
    // execution (graph.sendEventToAllNodes dispatches onStart, onStop and other names to every node)
    onStart: [];
    onStop: [];
    onBeforeStop: [reason: string];
    onPause: [];
    onUnpause: [];
    onExecute: [param?: any, options?: ExecutionOptions];
    onAction: [action: string, param: any, options?: ExecutionOptions, slot?: number];
    onAfterExecuteNode: [param?: any, options?: ExecutionOptions];
    onAfterActionedNode: [param?: any, options?: ExecutionOptions];
    // slots and links
    onInputAdded: [input: INodeInputSlot];
    onInputRemoved: [slot: number, input?: INodeInputSlot];
    onOutputAdded: [output: INodeOutputSlot];
    onOutputRemoved: [slot: number];
    onBeforeConnectInput: [slot: number];
    onConnectInput: [slot: number, type: string | number, output: INodeOutputSlot, origin: LGraphNode, originSlot: number];
    onConnectOutput: [slot: number, type: string | number, input: INodeInputSlot, target: LGraphNode, targetSlot: number];
    onConnectionsChange: [type: number, slot: number, connected: boolean, link: LLink | null, slotInfo: INodeInputSlot | INodeOutputSlot];
    onGetInputs: [];
    onGetOutputs: [];
    onNodeInputAdd: [value: any];
    onNodeOutputAdd: [value: any];
    // pointer, keys and drop
    onMouseDown: [event: MouseEvent, pos: Vector2, canvas: LGraphCanvas];
    onMouseUp: [event: MouseEvent, pos: Vector2, canvas?: LGraphCanvas];
    onMouseMove: [event: MouseEvent, pos: Vector2, canvas: LGraphCanvas];
    onMouseEnter: [event: MouseEvent];
    onMouseLeave: [event: MouseEvent];
    onDblClick: [event: MouseEvent, pos: Vector2, canvas: LGraphCanvas];
    onDrag: [offset: Vector2];
    onMoved: [node?: LGraphNode, selected?: Record<string, LGraphNode>];
    onSelected: [];
    onDeselected: [];
    onInputClick: [slot: number, event: MouseEvent];
    onInputDblClick: [slot: number, event: MouseEvent];
    onOutputClick: [slot: number, event: MouseEvent];
    onOutputDblClick: [slot: number, event: MouseEvent];
    onKeyDown: [event: KeyboardEvent];
    onKeyUp: [event: KeyboardEvent];
    onDropItem: [event: DragEvent];
    onDropFile: [file: File];
    onDropData: [data: string | ArrayBuffer | null, filename: string, file: File];
    onWidgetChanged: [name: string, value: any, previous: any, widget: IWidget];
    onTitleButtonClick: [button: any, canvas: LGraphCanvas, event: MouseEvent];
    // node panel
    onAddPropertyToPanel: [name: string, panel: any, value: any, info: any, update: (name: string, value: any) => void];
    onShowCustomPanelInfo: [panel: any];
    // drawing
    onDrawBackground: [ctx: CanvasRenderingContext2D, canvas: LGraphCanvas, element: HTMLCanvasElement, mouse: Vector2];
    onDrawForeground: [ctx: CanvasRenderingContext2D, canvas: LGraphCanvas, element: HTMLCanvasElement];
    onDrawCollapsed: [ctx: CanvasRenderingContext2D, canvas: LGraphCanvas];
    onDrawTitle: [ctx: CanvasRenderingContext2D];
    onDrawTitleBar: [ctx: CanvasRenderingContext2D, titleHeight: number, size: Vector2, scale: number, color: string];
    onDrawTitleBox: [ctx: CanvasRenderingContext2D, titleHeight: number, size: Vector2, scale: number];
    onDrawTitleText: [ctx: CanvasRenderingContext2D, titleHeight: number, size: Vector2, scale: number, font: string, selected: boolean];
    // menus
    getMenuOptions: [canvas: LGraphCanvas];
    getExtraMenuOptions: [canvas: LGraphCanvas, options: ContextMenuItem[]];
    getSlotMenuOptions: [slot: { input?: INodeInputSlot; output?: INodeOutputSlot; slot: number }];
    onMenuNodeInputs: [entries: ContextMenuItem[]];
    onMenuNodeOutputs: [entries: ContextMenuItem[]];
}
export interface LGraphCanvasHooks {
    // lifecycle
    onClear: [];
    onOpenSubgraph: [graph: LGraph, previous: LGraph];
    onCloseSubgraph: [graph: LGraph, previous: LGraph, node: LGraphNode | undefined];
    onShowNodePanel: [node: LGraphNode];
    onShowGroupPanel: [group: LGraphGroup];
    onSearchBoxSelection: [type: string, event: Event, canvas: LGraphCanvas];
    // drawing
    onRender: [element: HTMLCanvasElement, ctx: CanvasRenderingContext2D];
    onRenderBackground: [element: HTMLCanvasElement, ctx: CanvasRenderingContext2D];
    onDrawBackground: [ctx: CanvasRenderingContext2D, visibleArea: Float32Array];
    onDrawForeground: [ctx: CanvasRenderingContext2D, visibleRect: Float32Array | Vector4];
    onDrawOverlay: [ctx: CanvasRenderingContext2D];
    onDrawLinkTooltip: [ctx: CanvasRenderingContext2D, link: LLink | null, canvas?: LGraphCanvas];
    // input
    onMouse: [event: MouseEvent];
    onMouseDown: [event: MouseEvent];
    onKeyDown: [event: KeyboardEvent];
    onDropItem: [event: DragEvent];
    // selection and moves
    onNodeSelected: [node: LGraphNode];
    onNodeDeselected: [node: LGraphNode];
    onSelectionChange: [selected: Record<string, LGraphNode>, info: { reason: SelectionChangeReason }];
    onNodeMoved: [node: LGraphNode, selected: Record<string, LGraphNode>];
    onNodeDblClicked: [node: LGraphNode];
    onGroupMoving: [group: LGraphGroup, dx: number, dy: number];
    onGroupMoved: [group: LGraphGroup];
    onGroupResized: [group: LGraphGroup];
    // menus
    getMenuOptions: [];
    getExtraMenuOptions: [canvas: LGraphCanvas, options: ContextMenuItem[]];
}
export interface LGraphGroupHooks {
    onMoved: [];
}
/** the handler arguments of hook K in map H (after info) */
export type HookArgs<H, K extends keyof H> = H[K] extends any[] ? H[K] : any[];
/** The hook API of a host; H maps its hook names to their arguments (unknown names use the string overloads). */
export interface CallbackHost<H = {}> {
    registerCallbackHandler<K extends keyof H & string>(name: K, callback: (info: CallbackInfo, ...args: HookArgs<H, K>) => any, options?: CallbackOptions): number | false;
    registerCallbackHandler(name: string, callback: (info: CallbackInfo, ...args: any[]) => any, options?: CallbackOptions): number | false;
    unregisterCallbackHandler(name: string, id: number): boolean;
    /** runs the handlers and the default callback (def_cb, the legacy onX); synchronous; rethrows the first handler error after the chain */
    processCallbackHandlers(name: string, options?: { def_cb?: Function | false; on_result?: (result: any) => void }, ...args: any[]): any;
    hasCallbackHandlers(name: string): boolean;
    /**
     * the handler registry, created on first read
     * @deprecated logged once; register on the host (registerCallbackHandler, onHook) and trace with LiteGraph.setDispatchTap. No removal date.
     */
    cb_handler: CallbackHandler;
    /**
     * returns the handler registry, creating it
     * @deprecated logged once; not needed, the registry is created when a handler is first registered. No removal date.
     */
    callbackhandler_setup(): CallbackHandler;
    /** registers a handler and returns its disposer */
    onHook<K extends keyof H & string>(name: K, callback: (info: CallbackInfo, ...args: HookArgs<H, K>) => any, options?: CallbackOptions): () => boolean;
    onHook(name: string, callback: (info: CallbackInfo, ...args: any[]) => any, options?: CallbackOptions): () => boolean;
}
export declare class CallbackHandler {
    constructor(owner: object);
    debug: boolean;
    ob_ref: object;
    /** the value a hook settled on: return_value of an object result, otherwise the result itself */
    static valueOf(result: any): any;
    /** true for value, plain or as {return_value: value} */
    static is(result: any, value: any): boolean;
    /** true for true, or an object result with a truthy return_value */
    static handled(result: any): boolean;
    /** the id of the setting that makes every "handled" site strict: "LiteGraph.Hooks.StrictHandled" */
    static readonly STRICT_HANDLED: "LiteGraph.Hooks.StrictHandled";
    /**
     * "handled" at a site whose own rule (legacy, default handled) also accepts other truthy results:
     * true or {return_value: true} always; with LiteGraph.Hooks.StrictHandled on, nothing else; off,
     * legacy decides and a result it accepts logs a warning once per hook name
     */
    static handledAt(name: string, result: any, legacy?: (result: any) => any): boolean;
    /** true when the setting LiteGraph.Hooks.StrictHandled is on */
    static strictHandled(): boolean;
    /** menu and slot-list hooks: return_value when it is an object (null included), with arrays also an array result; otherwise fallback */
    static objectOf<T = any>(result: any, fallback?: T, arrays?: boolean): any;
    /**
     * Fires a point that has both faces: the hook chain (the legacy owner[name] as default), then the
     * typed event on emitter. With veto, a hook result equal to it skips the event. A detail function
     * is called after the hook; null skips the event. Returns the hook result.
     */
    static fireHookThenEvent(owner: CallbackHost<any>, name: string, args: any[], emitter: { _emit?(type: string, detail: any, options?: any): any } | null | undefined,
        type: string, detail: object | (() => object | null), options?: { veto?: any; emit?: { recorded?: boolean; cancelable?: boolean } }): any;
}
export interface CallbackHandler extends Omit<CallbackHost, "cb_handler" | "callbackhandler_setup"> {
    /**
     * per hook name (the live record)
     * @deprecated logged once; use registerCallbackHandler, onHook, unregisterCallbackHandler and hasCallbackHandlers on the host. No removal date.
     */
    callbacks_handlers: Record<string, ListenerList>;
}
/** One dispatch, as the dispatch tap sees it. */
export interface DispatchRecord {
    /** the hook host, or the event target's owner (LiteGraph, a graph, a canvas) */
    owner: object;
    /** the hook name or the event type */
    name: string;
    phase: "hook" | "event";
    /** duration of the whole dispatch, handlers and legacy onX included */
    ms: number;
    /** hooks: what the chain threw; events: the first listener error; otherwise null */
    error: unknown;
}
export type DispatchTap = (record: DispatchRecord) => void;
/** The listener core shared by hooks and typed events: ordered by priority, copy-on-write. */
export declare class ListenerList {
    /** the process-wide dispatch tap; set it with LiteGraph.setDispatchTap */
    static tap: DispatchTap | null;
    /** never mutated; replaced on every change */
    readonly handlers: ReadonlyArray<{ id: number; priority: number; callback: Function; data: Record<string, any> }>;
    last_id: number;
    readonly size: number;
    add(callback: Function, data?: { priority?: number; signal?: AbortSignal; [key: string]: any }): number;
    remove(id: number): boolean;
    find(callback: Function): { id: number; priority: number; callback: Function; data: Record<string, any> } | undefined;
}
/** Gives a class the hook API (registerCallbackHandler, unregisterCallbackHandler, processCallbackHandlers, hasCallbackHandlers, onHook). */
export declare function installHooks<T extends Function>(Class: T): T;
export interface LGraph extends CallbackHost<LGraphHooks> {}
export interface LGraphNode extends CallbackHost<LGraphNodeHooks> {
    doExecute(param?: any, options?: ExecutionOptions): void;
    execute(param?: any, options?: ExecutionOptions): void;
    actionDo(action: string, param?: any, options?: ExecutionOptions, action_slot?: number): void;
    executePendingActions(): void;
    refreshAncestors(options?: { action?: string; param?: any; options?: ExecutionOptions; passParam?: boolean }): boolean | undefined;
    loadLibraries(keys?: string[]): Promise<void>;
    loadRequiredLibraries(): Promise<void>;
}
export interface LGraphCanvas extends CallbackHost<LGraphCanvasHooks> {}
export interface LGraphGroup extends CallbackHost<LGraphGroupHooks> {}

export interface LibraryRegistration {
    key: string;
    version?: string;
    globalObject?: string;
    defaultExport?: boolean | string;
    browser?: { local?: string | string[]; remote?: string | string[]; target?: string };
    server?: { npm?: string | string[]; remote?: string | string[]; target?: string };
    description?: string;
    /** false when nodes cannot work at all without it (default true) */
    optional?: boolean;
}
export interface LibraryManifestEntry {
    key: string;
    version: string;
    globalObject: string;
    description: string;
    optional: boolean;
    browser: { local: string[]; remote: string[] };
    server: { npm: string[]; remote: string[] };
    state: LibraryState;
}
export type LibraryState = 'not_loaded' | 'loading' | 'loaded' | 'error';
export declare class LibraryManager {
    constructor();
    ready: Promise<void>;
    registerLibrary(registration: LibraryRegistration): void;
    registerLibrary(key: string, version?: string, globalObject?: string, localPaths?: string | string[], remoteUrls?: string | string[], npmPackages?: string | string[], serverRemoteUrls?: string | string[], defaultExport?: boolean | string): void;
    loadLibrary(key: string, callback?: (modules: any[]) => void): Promise<any[]>;
    getLib<T = any>(key: string): T | null;
    isLibraryLoaded(key: string): boolean;
    waitForLib<T = any>(key: string, timeout?: number): Promise<T>;
    getLibraryState(key: string): LibraryState | false;
    areAllLibrariesLoaded(): boolean;
    waitAllLibrariesLoaded(options?: { timeout?: number }): Promise<void>;
    /** Allow `server.remote` scripts to be evaluated in Node.js (vm is not a sandbox). Default false. */
    allowServerRemoteCode: boolean;
    static isSafePackageSpec(spec: string): boolean;
    loadAllLibraries(): Promise<void>;
    unloadLibrary(key: string): void;
    unloadAllLibraries(): void;
    getRegisteredLibraries(): string[];
    describeLibraries(): LibraryManifestEntry[];
    probeLibraries(keys?: string[]): Promise<Array<{ key: string; available: boolean | null; missing: string[]; error?: string }>>;
    loadScript(url: string, globalObject?: string, defaultExport?: boolean | string): Promise<any>;
    loadCSS(url: string): Promise<Event>;
    npmInstall(key: string, command?: string | string[]): Promise<string>;
}
export declare class Subgraph extends LGraphNode {
    subgraph: LGraph;
    enabled: boolean;
    /** fills this (added, empty) node from nodes of its graph; see LGraph.convertToSubgraph */
    buildFromNodes(nodes: LGraphNode[]): this;
    /** moves the contents back into the parent graph and removes this node; see LGraph.unpackSubgraph */
    unpack(): LGraphNode[];
    /** the definition this node uses (root registry), or null */
    getDefinition(): SubgraphDefinition | null;
    /** makes the current inner graph the definition and refreshes the linked instances (one undo step) */
    commitDefinition(): boolean;
    /** rebuilds the inner graph from the definition; outer slots follow it by slot id */
    refreshFromDefinition(options?: { matchNames?: boolean }): boolean;
    /** gives this node its own copy of the definition; returns the new id */
    makeUnique(): string | null;
    /** makes an inner slot part of the interface (adds and links a graph/input or graph/output); returns it */
    exposeSlot(innerNode: LGraphNode, slotIndex: number, isOutput: boolean, pos?: ArrayLike<number>): LGraphNode | null;
    /** moves an interface slot up (-1) or down (+1); outer links follow */
    moveInterfaceSlot(isInput: boolean, name: string, delta: number): boolean;
    /** a component instance takes its registered component's newer revision (all linked instances; one undo step) */
    updateFromSource(): boolean;
    /** true when the registered component is newer than this instance's */
    hasSourceUpdate(): boolean;
    /** the node class of a registered component */
    static componentClass(entry: SubgraphComponentEntry, meta?: object): typeof Subgraph;
    /** promotes an inner widget: a new interface input feeds it, this node shows it */
    promoteWidget(innerNode: LGraphNode, widgetName: string): boolean;
    unpromoteWidget(innerNode: LGraphNode, widgetName: string): boolean;
    isWidgetPromoted(innerNode: LGraphNode, widgetName: string): boolean;
    /** stored instance fields this runtime does not model (written back) */
    kept_fields: Record<string, unknown>;
}
export declare class GraphInput extends LGraphNode {
    /** replaces the value widget by the widget of a value type, keeping the value when it converts */
    setValueWidgetType(type: string): IWidget;
}
export declare class GraphOutput extends LGraphNode {}
/** calls a subgraph definition: call -> inputs in, one run, outputs out -> done */
export declare class NodeFunction extends Subgraph {
    /** uses a definition of the root registry; false when unknown or recursive */
    setDefinition(id: string): boolean;
    setDefinitionByLabel(label: string): boolean;
    definitionLabels(): string[];
    /** true when `id` is a definition this node is inside of */
    wouldRecurse(id: string): boolean;
    /** runs the definition once with the current inputs, then fires done */
    call(param?: unknown, options?: object): boolean;
}
export declare class CurveEditor {
    constructor(points: Vector2[]);
    points: Vector2[];
    static sampleCurve(value: number, points?: Vector2[]): number | undefined;
    draw(ctx: CanvasRenderingContext2D, size: Vector2, canvas: LGraphCanvas, backgroundColor?: string, lineColor?: string, inactive?: boolean): void;
    onMouseDown(position: Vector2, canvas: LGraphCanvas): boolean | undefined;
    onMouseMove(position: Vector2, canvas: LGraphCanvas): boolean | undefined;
    onMouseUp(): false;
    getCloserPoint(position: Vector2, maxDistance: number): number;
}
export declare function getGlobalObject(): typeof globalThis;
export declare function getGlobalVariable<T = any>(key: string): T;
export declare function setGlobalVariable(key: string, value: any): void;
export declare function isBrowser(): boolean;
export declare function isNode(): string | false | undefined;
export declare function isBun(): boolean;
export declare function getRuntime(): 'browser' | 'node' | 'bun' | 'unknown';

export interface CommandContext {
    canvas?: LGraphCanvas | null;
    graph?: LGraph | null;
    selectedNodes?: LGraphNode[];
    selectedItems?: Array<LGraphNode | LGraphGroup | Reroute | LLink>;
    event?: Event;
    source?: string;
    [key: string]: any;
}
export interface CommandDefinition {
    id: string;
    run(ctx: CommandContext): any;
    label?: string | ((ctx: CommandContext) => string);
    category?: string;
    /** whether the command applies to the context; a disabled command does not run */
    when?(ctx: CommandContext): boolean;
    /** run inside graph.transact(): one undo entry */
    mutatesGraph?: boolean;
    [key: string]: any;
}
export declare class CommandRegistry {
    constructor();
    register(command: CommandDefinition): () => void;
    get(id: string): Readonly<CommandDefinition> | null;
    has(id: string): boolean;
    list(filter?: { category?: string }): Readonly<CommandDefinition>[];
    contextFor(canvas: LGraphCanvas | null | undefined, extra?: object): CommandContext;
    isEnabled(id: string, ctx?: CommandContext): boolean;
    execute(id: string, ctx?: CommandContext): { executed: boolean; result?: any };
}
export interface KeybindingDefinition {
    /** e.g. "ctrl+shift+k", "f2", "arrowright"; "mod" is ctrl (meta on macOS) */
    combo: string;
    commandId: string;
    allowRepeat?: boolean;
}
/** a pointer or hold gesture; the guide's gesture tables are generated from the same rows */
export interface GestureDefinition {
    id: string;
    group: 'canvas' | 'link' | 'reroute' | string;
    where: string;
    gesture: string;
    does: string;
    settings?: string[];
    from?: string;
    /** the extension that provides the whole gesture; the panel marks it off when that extension is */
    ext?: string;
}
/** the pointer and hold gestures every editor has (core and bundled extensions) */
export declare const DEFAULT_GESTURES: readonly GestureDefinition[];
/** gesture group ids and their titles, in display order */
export declare const GESTURE_GROUPS: Readonly<Record<string, string>>;
/** the guide's gesture table for some groups, as Markdown (used by tools/gesture-reference.mjs) */
export declare function renderGestureTable(groups: string[], rows?: readonly GestureDefinition[]): string;
export declare class GestureTable {
    list(group?: string): GestureDefinition[];
    /** adds rows (id, group, where, gesture and does are required); returns a function that removes them */
    add(rows: GestureDefinition | GestureDefinition[]): () => void;
}
export declare class KeybindingRegistry {
    static MODIFIERS: string[];
    static normalize(combo: string): string;
    static fromEvent(event: KeyboardEvent): string | null;
    static isTextEntry(event: Event): boolean;
    constructor(commands: CommandRegistry);
    commands: CommandRegistry;
    /** the pointer and hold gestures the Keyboard Shortcuts panel lists beside the bindings */
    gestures: GestureTable;
    add(binding: KeybindingDefinition): () => void;
    setUserBinding(combo: string, commandId: string | null): void;
    clearUserBinding(combo: string): void;
    unsetDefault(combo: string, commandId: string): void;
    unbind(combo: string, commandId: string): void;
    resetUserLayer(): void;
    exportUserLayer(): { bindings: Record<string, string | null>; unset: string[] };
    importUserLayer(data: { bindings?: Record<string, string | null>; unset?: string[] }): void;
    resolve(combo: string): Array<{ combo: string; commandId: string; allowRepeat: boolean }>;
    combosFor(commandId: string): string[];
    /** called after the user layer changes, with exportUserLayer() */
    onUserLayerChange: ((layer: { bindings: Record<string, string | null>; unset: string[] }) => void) | null;
    /** a saved assignment to an inactive extension may use contextual defaults */
    isCommandInactive?: (id: string) => boolean;
    handleKeyDown(event: KeyboardEvent, ctx?: CommandContext): boolean;
}
export interface SettingsStorage {
    load(): Record<string, any> | null | undefined;
    save(values: Record<string, any>): void;
}
export interface SettingDefinition<T = any> {
    id: string;
    default?: T | (() => T);
    type?: 'boolean' | 'number' | 'text' | 'combo' | 'color' | string;
    name?: string;
    tooltip?: string;
    category?: string[];
    options?: Array<T | { value: T; text?: string }>;
    migrate?(stored: any): T;
    onChange?(value: T, previous: T | undefined): void;
    /** mirror the value onto an existing property, e.g. a LiteGraph flag */
    bind?: { target: object; key: string };
    /** stored state, not shown in the Settings tab nor exported unless asked */
    hidden?: boolean;
    /** false: a settings file can never set it */
    fromFile?: boolean;
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
    description?: string;
    examples?: string[];
    /** how Options → Settings edits a `json` setting: `map` (an object of text values as key and value rows) or `list` (an array of text items, in order); "Edit as JSON" stays as the fallback and the stored JSON is the same */
    editor?: 'map' | 'list' | string;
    /** table editor options: labels, `choices` (`nodeTypes`, `linkStyles`, `slotTypes`, a list or a function), `warnUnknown`, `keyCase: 'lower'`, `validateKey(key)`, `validateValue(text)` (each returns a reason or null) */
    editorOptions?: Record<string, any>;
    [key: string]: any;
}
export declare class SettingsRegistry {
    static localStorageAdapter(key?: string): SettingsStorage;
    constructor(storage?: SettingsStorage | null);
    setStorage(storage: SettingsStorage | null): void;
    define<T = any>(def: SettingDefinition<T>): () => void;
    has(id: string): boolean;
    getDefinition(id: string): SettingDefinition | null;
    list(prefix?: string): SettingDefinition[];
    get<T = any>(id: string): T | undefined;
    set<T = any>(id: string, value: T): boolean;
    reset(id: string): boolean;
    /** every stored value under a prefix back to its default; returns the reset ids */
    resetAll(prefix?: string): string[];
    /** why a value is not valid for a setting (naming what is allowed), or null */
    check(id: string, value: unknown): string | null;
    /** the values as a settings file; `changed` (default true) leaves out defaults, hidden state only with `includeHidden` */
    toJSON(options?: { prefix?: string; changed?: boolean; includeHidden?: boolean; about?: string }): SettingsFile;
    /** applies a settings file, checking each value; `asDefaults` makes them defaults (a host's startup file) */
    load(file: SettingsFile | string, options?: { strict?: boolean; prefix?: string; pending?: boolean; asDefaults?: boolean }): SettingsLoadResult;
}
/** a settings file (.lgsettings.json): data only, never code */
export interface SettingsFile { litegraph_settings: 1; about?: string; values: Record<string, unknown> }
export interface SettingsLoadResult {
    applied: string[];
    unchanged: string[];
    /** values for settings not defined yet, applied when an extension defines them */
    pending: string[];
    refused: { id: string; value: unknown; reason: string }[];
}
export interface ExtensionTargetContext<Target, Events> {
    on(name: string, callback: (info: CallbackInfo, ...args: any[]) => any, options?: CallbackOptions): () => void;
    onEvent<K extends keyof Events & string>(type: K, callback: (event: LGraphEvent<Events[K], Target>) => void, options?: ListenerOptions): () => void;
    onEvent(type: "*", callback: (event: LGraphEvent<Events[keyof Events], Target>) => void, options?: ListenerOptions): () => void;
    addDisposer(dispose: () => void): () => void;
}
export interface ExtensionCanvasContext extends ExtensionTargetContext<LGraphCanvas, LGraphCanvasEventMap> {}
export interface ExtensionContext {
    name: string;
    host: object;
    commands: { register(command: CommandDefinition): () => void };
    keybindings: { add(binding: KeybindingDefinition): () => void };
    settings: { define(def: SettingDefinition): () => void; get(id: string): any; set(id: string, value: any): boolean };
    on(name: string, callback: (info: CallbackInfo, ...args: any[]) => any, options?: CallbackOptions): () => void;
    onTarget(target: CallbackHost<any>, name: string, callback: (info: CallbackInfo, ...args: any[]) => any, options?: CallbackOptions): () => void;
    onCanvas(fn: (canvas: LGraphCanvas, ctx: ExtensionCanvasContext) => void | (() => void)): void;
    onGraph(fn: (graph: LGraph, ctx: ExtensionTargetContext<LGraph, LGraphEventMap>) => void | (() => void)): void;
    menus: { register(location: MenuLocation, provider: MenuProvider): () => void };
    /** side panel sections and editors, removed on dispose */
    panels: { registerSection(section: PanelSectionDefinition): () => void; registerEditor(name: string, editor: PanelEditor): () => void };
    /** value types, removed on dispose */
    valueTypes: { register(name: string, def: ValueTypeDefinition, options?: { replace?: boolean }): () => void };
    onEvent(target: { events: LGraphEventTarget<any, any> }, type: string, listener: (event: LGraphEvent<any, any>) => void, options?: ListenerOptions): () => void;
    /** hook names (onX, on_x, getXMenuOptions) register a hook handler; other names a typed listener */
    listen(target: CallbackHost<any> | { events: LGraphEventTarget<any, any> }, name: string, listener: (...args: any[]) => any, options?: CallbackOptions & ListenerOptions): () => void;
    addDisposer(dispose: () => void): () => void;
}
/** What changed a canvas selection: a pointer gesture, a key or command, a node selected to open its menu, or code. */
export type SelectionChangeReason = "pointer" | "keyboard" | "context-menu" | "api";

export interface ExtensionDefinition {
    name: string;
    label?: string;
    /** expose an editor-wide live switch in Settings */
    toggleable?: boolean;
    version?: string;
    requires?: string[];
    commands?: CommandDefinition[];
    keybindings?: KeybindingDefinition[];
    settings?: SettingDefinition[];
    menus?: Partial<Record<MenuLocation, MenuProvider>>;
    setup?(ctx: ExtensionContext): void | (() => void);
    [key: string]: any;
}
export declare class ExtensionRegistry {
    constructor(host: object);
    host: object;
    disabled: Set<string>;
    readonly canvases: LGraphCanvas[];
    attachCanvas(canvas: LGraphCanvas): void;
    retainGraph(graph: LGraph): () => void;
    has(name: string): boolean;
    list(): string[];
    get(name: string): ExtensionDefinition | null;
    isEnabled(name: string): boolean;
    setEnabled(name: string, enabled: boolean): boolean;
    inactiveCommands(): Readonly<CommandDefinition>[];
    isCommandInactive(id: string): boolean;
    onChange(listener: (name: string) => void): () => void;
    register(def: ExtensionDefinition): () => void;
    unregister(name: string): boolean;
}

export interface NodeSlotDefinition {
    name: string;
    type?: string | number;
    tooltip?: string;
    /** offered in the slot menus instead of being built */
    optional?: boolean;
    /** inputs: the property this input edits while no wire is connected */
    property?: string;
    /** inputs with a property: the control type, or false for none; default from the property or slot type */
    widget?: string | false;
    [key: string]: any;
}
export interface NodePropertyDefinition {
    default: any;
    type?: string;
    description?: string;
    /** the kind of thing outside the graph the value points at (LiteGraph.registerReferenceKind) */
    reference?: string;
    [option: string]: any;
}
/** How a slot list grows: `pattern` names the added slots, `#` being their number. */
export interface NodeDynamicSlots { type?: string | number; pattern?: string; min?: number; max?: number; description?: string; [key: string]: any }
/** What a class publishes as `static def`, and the input of LiteGraph.defineNodeType. */
export interface NodeTypeDefinition {
    display_name: string;
    description?: string;
    usage?: string;
    category?: string;
    search_aliases?: string[];
    tags?: string[];
    keywords?: string[];
    /** how basic the node is for search: 1 (or true) a primitive, 0.25 an everyday node, 0 (default) the rest */
    common?: number | boolean;
    capabilities?: string[];
    deprecated?: boolean;
    experimental?: boolean;
    hidden?: boolean;
    icon?: string | CanvasImageSource;
    inputs?: NodeSlotDefinition[];
    outputs?: NodeSlotDefinition[];
    /** by name: a default value, or {default, type, description, ...editor options} */
    properties?: Record<string, any>;
    family?: string;
    examples?: any[];
    dynamic?: { inputs?: NodeDynamicSlots; outputs?: NodeDynamicSlots };
    execution?: NodeExecutionDeclaration;
    meta?: Record<string, unknown>;
    [key: string]: any;
}
export type NodeTypeMethods = { setup?(title?: string): void; [name: string]: any } & ThisType<LGraphNode & Record<string, any>>;
/** Metadata of a registered node type (see LiteGraph.getNodeDefinition); a class may provide it as `static def`. */
export interface NodeDefinition {
    type: string;
    title: string;
    description: string;
    /** how to use the node (def.usage or a static usage); "" when not given */
    usage: string;
    category: string;
    search_aliases: readonly string[];
    /** lower-case search labels: the type's own (`tags`), its pack's, and derived ones (see LiteGraph.deriveNodeTags) */
    tags: readonly string[];
    /** lower-case searchable synonyms, not shown */
    keywords: readonly string[];
    /** how basic the node is for search, 0 to 1 (1: a primitive, 0.25: an everyday node) */
    common: number;
    /** what the type needs from its runtime: "browser", "node", "webgl", "audio", "midi", "dom", "network", "sys", or custom */
    capabilities: readonly string[];
    deprecated: boolean;
    experimental: boolean;
    hidden: boolean;
    source: string | null;
    /** a short glyph or an image drawn before the title */
    icon: string | CanvasImageSource | null;
    /** the installed pack that owns the type (see LiteGraph.packs) */
    pack: Readonly<{ id: string; version: string; builtin: boolean }> | null;
    inputs: readonly Readonly<NodeSlotDefinition>[] | null;
    outputs: readonly Readonly<NodeSlotDefinition>[] | null;
    /** declared properties by name; null when the type does not declare them */
    properties: Readonly<Record<string, Readonly<NodePropertyDefinition>>> | null;
    /** the configurable type this one is a fixed variant of */
    family: string | null;
    examples: readonly any[];
    dynamic: Readonly<{ inputs?: Readonly<NodeDynamicSlots>; outputs?: Readonly<NodeDynamicSlots> }> | null;
    /** execution needs from static def.execution (or LiteGraph.declareNodeExecution); null when undeclared */
    execution: Readonly<NodeExecutionDeclaration> | null;
    /** open host metadata by namespace (def.meta, static meta or LiteGraph.declareNodeMeta), frozen plain JSON (B1) */
    meta: Readonly<Record<string, unknown>>;
}
/** A runtime capability (B2, LiteGraph.registerCapability). */
export interface CapabilityEntry { name: string; probe: () => boolean; description: string; builtin: boolean }
/** A host phase (A2, LiteGraph.registerPhase). */
export interface PhaseEntry { name: string; order: number; fixed: boolean; description: string }
/** Old value to new value, for the references of one kind. */
export type ReferenceMap = Map<any, any> | Record<string, unknown>;
/** `{kind: map}`; every kind must be registered. */
export type ReferenceMaps = Record<string, ReferenceMap>;
export interface ReferenceAbout { node: LGraphNode; /** the property */ name: string }
export type ReferenceVerdict = void | null | boolean | string | { message: string; severity?: DiagnosticSeverity; fix?: DiagnosticFix };
/** How values of a kind are renamed, checked, looked up and named (C1, LiteGraph.registerReferenceKind). */
export interface ReferenceKindSpec<V = any, H = any> {
    description?: string;
    /** default: map.get(value), also for each entry of a list; what the map does not know stays */
    remap?: (value: V, map: Map<any, any>, about: ReferenceAbout) => V;
    /** nothing or true when it is fine; false or a sentence otherwise. Empty values are not asked about */
    validate?: (value: V, host: H | null, about: ReferenceAbout) => ReferenceVerdict;
    resolve?: (value: V, host: H | null, about: ReferenceAbout) => unknown;
    describe?: (value: V, host: H | null, about: ReferenceAbout) => string | null | undefined;
    /** lets the user choose one, in the panel editor of `resource` properties */
    pick?: (ctx: PanelEditorContext) => unknown;
}
export interface ReferenceKind {
    name: string; description: string;
    remap: NonNullable<ReferenceKindSpec["remap"]>;
    validate: ReferenceKindSpec["validate"] | null; resolve: ReferenceKindSpec["resolve"] | null;
    describe: ReferenceKindSpec["describe"] | null; pick: ReferenceKindSpec["pick"] | null;
}
export interface ReferenceIssue {
    code: "invalid-reference"; severity: DiagnosticSeverity;
    kind: string; property: string; value: unknown;
    node: LGraphNode; path: string; message: string; fix?: DiagnosticFix;
}
/** The registered reference kinds, `LiteGraph.referenceKinds` (C1). */
export declare class ReferenceKinds {
    register(name: string, spec?: ReferenceKindSpec): () => void;
    get(name: string): Readonly<ReferenceKind> | null;
    list(): Readonly<ReferenceKind>[];
    /** the properties of a node that declare a registered kind */
    of(node: LGraphNode): { name: string; value: unknown; kind: Readonly<ReferenceKind> }[];
    /** see LGraph.checkReferences */
    check(graph: LGraph): ReferenceIssue[];
    /** see LGraphNode.getReference */
    resolve(node: LGraphNode, name: string): any;
    /** a reference as text for people */
    describe(node: LGraphNode, name: string): string;
}
/** What a node error does (A4, root config.on_error). */
export type ErrorPolicy = 'stop' | 'isolate' | 'continue';
/** What a node does with data it cannot use; `keep` is for old documents of a type that kept its last result. */
export type InvalidDataPolicy = 'recover' | 'fallback' | 'stop' | 'keep';
export interface InvalidDataIssue {
    readonly slot: string; readonly expected: string;
    /** a sentence part for the user; it never quotes the value */
    readonly reason: string;
    readonly policy: InvalidDataPolicy;
    /** the fallback was used */
    readonly substituted: boolean;
}
export interface ValidInputOptions<T = any> {
    /** number, string, boolean, array or object; other words need `accept` */
    expected: string;
    /** the saved property (default: the input's name) */
    property?: string;
    accept?: (value: any) => boolean;
    /** the replacement under the fallback policy (default: the saved property) */
    fallback?: T;
    reason?: string;
}
/** A behaviour change a saved node can take (`static upgrades` of its class). */
export interface NodeUpgrade {
    id: string;
    /** the menu entry, after "Upgrade: " */
    title: string;
    description: string;
    applies(node: LGraphNode): boolean;
    apply(node: LGraphNode): void;
}
export interface NodeUpgradeOptions { filter?: (node: LGraphNode, upgrade: NodeUpgrade) => boolean; deep?: boolean }
/** The invalid-data policy: what nodes do with data they cannot use (see LGraphNode.getValidInput and reportInvalidData). */
export declare class InvalidData {
    static readonly POLICIES: readonly InvalidDataPolicy[];
    /** labels and values of an `on_invalid` property */
    static readonly CHOICES: Readonly<Record<string, string>>;
    /** the `on_invalid` property, for a definition's `properties` */
    static readonly PROPERTY: Readonly<Record<string, unknown>>;
    static policyOf(target: LGraph | LGraphNode): InvalidDataPolicy;
    static read(node: LGraphNode, name: string, options: ValidInputOptions): any;
    static report(node: LGraphNode, issue: { slot?: string; expected?: string; reason?: string; fallback?: unknown }): any;
    static clear(node: LGraphNode, slot?: string): void;
    static listOf(node: LGraphNode): InvalidDataIssue[];
    static nodesOf(graph: LGraph): LGraphNode[];
    static describe(node: LGraphNode, issue: InvalidDataIssue): string;
}
/** Raised under the `stop` policy; it stops the graph under every `config.on_error`. */
export declare class InvalidDataError extends Error {
    constructor(node: LGraphNode, issue: InvalidDataIssue);
    node: LGraphNode;
    issue: InvalidDataIssue;
    readonly stops_graph: true;
}
/** One missing runtime capability in a document (B2, graph.checkCapabilities). */
export interface CapabilityIssue { code: 'missing-capability'; severity: 'info'; capability: string; description: string; node: LGraphNode; nodes: LGraphNode[]; paths: string[]; message: string }
/** A fixed-step accumulator (A2): advance(dt, fn) calls fn once per whole step, at most max_steps per frame. */
export declare class FixedStepper {
    constructor(options?: { rate?: number; max_steps?: number });
    rate: number;
    step_dt: number;
    max_steps: number;
    accumulator: number;
    /** the fixed time, in seconds */
    time: number;
    /** seconds dropped by the last advance (beyond max_steps) */
    dropped: number;
    advance(dt: number, fn?: (step_dt: number, time: number) => void): number;
    /** 0..1 into the next step */
    readonly alpha: number;
    reset(): void;
}
/** steps per second, "max" (as often as timers fire) or "auto" (what the graph's nodes need) */
export type StepRate = number | 'max' | 'auto';
export interface GraphStartOptions {
    /** the host drives the steps (runStep, step) */
    manual?: boolean;
    /** steps per second; takes the place of `interval` */
    rate?: StepRate;
}
/** Calls a function at a steady rate, without drift; late steps are dropped, not made up for. */
export declare class StepPacer {
    constructor(onStep: () => void, rate?: number | 'max');
    /** the presets: 240, 180, 120, 90, 72, 60, 30 */
    static readonly RATES: readonly number[];
    /** the rate a setting means (strings too); throws a TypeError for anything else */
    static normalize(value: unknown): StepRate;
    /** what "auto" gives: the lowest preset at which no node loses work, or "max" */
    static rateFor(graph: LGraph): number | 'max';
    /** the steps per second the graph's nodes need; Infinity when one cannot tell */
    static needOf(graph: LGraph): number;
    onStep: () => void;
    readonly running: boolean;
    /** can be set while running */
    rate: number | 'max';
    start(): void;
    stop(): void;
}
/** What a node type needs from the execution model (Wave 6). Undeclared types are valid everywhere and start ALWAYS. */
export interface NodeExecutionDeclaration {
    /** per model: false = not valid there; or its default mode and valid modes */
    models?: Record<string, false | { default_mode?: number; modes?: readonly number[] }>;
    /** modes that are valid in every model (NEVER is always allowed) */
    modes?: readonly number[];
    /** the mode new nodes get outside legacy */
    default_mode?: number;
    /** "immediate": its events are delivered now, with a refresh, in every model but legacy (loops, Sequence) */
    emit?: 'immediate';
    /** needs the step loop (Timer, Delay): never re-run by a pull */
    ticks?: boolean;
    /** steps per second it needs, or a function of the node: an "auto" step rate is at least this (default 60) */
    rate?: number | ((node: any) => number);
    /** safe to re-run: ON_REQUEST by default under "ancestors". `true`: deterministic, run again only when its
     * inputs, properties or graph changed; `"volatile"`: reads time, randomness or outside state, run once per call scope */
    pure?: boolean | 'volatile';
    /** set by `pure: "volatile"` (normalized declarations): memoized per call scope */
    volatile?: boolean;
    /** each event output opens a child call scope (Sequence) */
    branches?: boolean;
    /** a loop: checkExecution reports it without a body */
    loop?: boolean;
    /** its actions (all, or those of the named inputs) change a value it holds. Give the node a `publishHeld()`
     * that sets its outputs, and they follow at once; without it they follow when the node runs next, and
     * checkExecution reports it when a loop changes and reads it. A data cycle through such a node is a
     * running value, not an error */
    holds?: boolean | readonly string[];
    /** action inputs delivered immediately even under deferred models ("break") */
    immediate_inputs?: readonly string[];
    /** the host phases the node runs in (LiteGraph.registerPhase): it implements onPhase(name, context) (A2) */
    phases?: readonly string[];
}
export interface ExecutionIssue { node: LGraphNode; path: string | null; code: 'invalid-model' | 'invalid-mode' | 'ticks-not-stepped' | 'on-request-emitter' | 'loop-without-body' | 'pure-always' | 'volatile-loop-input' | 'stale-in-loop' | 'unknown-phase'; message: string; fix?: DiagnosticFix }
export interface ExecutionReport { model: string; issues: ExecutionIssue[] }

/** A pack manifest: plain data, never code (see LiteGraph.packs). */
export interface PackManifest {
    id: string;
    version: string;
    /** Hide this pack's nodes from discovery while keeping them registered for saved graphs. */
    hidden?: boolean;
    title?: string;
    description?: string;
    /** search tags inherited by the pack's node types */
    tags?: string[];
    /** true for the node families shipped with litegraph (never stamped, always compatible) */
    builtin?: boolean;
    /** e.g. { litegraph: ">=0.10.0" } */
    requires?: { litegraph?: string; packs?: string[] | Record<string, string>; [name: string]: string | string[] | Record<string, string> | undefined };
    /** how specialised the pack is: essential, extended, specialist or development (node profiles select by it) */
    tier?: string | null;
    nodes?: string[];
    extensions?: string[];
    libraries?: string[];
    templates?: unknown[];
    locales?: unknown[];
    docs?: string;
    repository?: string;
    license?: string;
    [key: string]: unknown;
}
export type PackState = 'active' | 'disabled' | 'incompatible' | 'indexed';
/** A pack template, in the shape of the editor's examples manifest (apps/editor/examples/index.json). */
export interface PackTemplate {
    pack: string;
    id: string;
    title: string;
    description: string;
    /** e.g. "flows/dataflow", "subgraphs", "ui"; "packs" when not given */
    category: string;
    profile: string | null;
    flow: string | null;
    tags: readonly string[];
    packs: readonly string[];
    level: string | null;
    /** relative, http or https */
    url: string | null;
    /** an inline graph */
    data: object | null;
}
export interface NodeReplacementMapping {
    old_type: string;
    new_type: string;
    /** old slot (name or index) → new slot (name or index), or null to drop; unlisted slots keep their name */
    inputs?: Record<string, string | number | null>;
    outputs?: Record<string, string | number | null>;
    /** old property → new property, or null to drop */
    properties?: Record<string, string | null>;
    /** old widget index → new widget index, or null to drop; unlisted values keep their position */
    widgets?: Record<string, number | null>;
    /** fixed values written on the new node */
    set?: { properties?: Record<string, unknown> };
    /** replace while loading, without asking (setting LiteGraph.Packs.AutoReplace) */
    auto?: boolean;
    reason?: string;
}
export interface DroppedLink { kind: 'input' | 'output'; slot: number; name: string; link: GraphId }
export interface MissingNodeReport {
    type: string;
    count: number;
    /** the type is registered now (the node can be rebuilt) */
    available: boolean;
    /** the type is registered, and off under the graph's node profile or the host policy */
    blocked?: { code: string; message: string };
    nodes: { id: GraphId; path: string }[];
    pack: { id: string; version: string | null; source: 'stamp' | 'index' | 'comfy'; installed?: boolean } | null;
    replacement: { type: string; auto: boolean; available: boolean; reason?: string } | null;
}
export interface PackFlavor {
    id: string;
    title?: string;
    description?: string;
    /** pack ids, prefixes ending in "/", or "*" for every pack */
    packs: string[];
}

export interface PackOffer {
    id: string;
    title: string;
    description: string;
    builtin: boolean;
    /** how many node types the pack registers */
    types: number;
    inFlavor: boolean;
    /** the user's choice over the flavour, or null */
    tuned: boolean | null;
    offered: boolean;
}

/**
 * What a pack's `setup` gets (B3). Everything registered through it, now or later, goes when the pack is
 * unregistered or registered again; after that its functions do nothing.
 */
export interface PackSetupContext extends Readonly<Pick<LiteGraphClass, "registerNodeType" | "registerCapability" | "registerPhase" | "registerReferenceKind"
    | "registerValueType" | "registerNodeReplacement" | "registerExtension" | "registerPanelEditor" | "registerPanelSection">> {
    readonly manifest: Readonly<PackManifest>;
    readonly host: LiteGraphClass;
    /** adds a cleanup of your own; the returned function runs it early */
    readonly track: (dispose: () => void) => () => void;
    /** undefined once the pack is gone */
    readonly defineNodeType: (...args: Parameters<LiteGraphClass["defineNodeType"]>) => ReturnType<LiteGraphClass["defineNodeType"]> | undefined;
    readonly registerSearchProvider: (provider: NodeSearchProvider) => () => void;
    readonly registerLinkStyle: (name: string, resolver: LinkStyleResolver) => () => void;
    readonly registerLinkRouter: (name: string, router: LinkRouter) => () => void;
    readonly registerLayout: (name: string, engine: LayoutEngine) => () => void;
    readonly registerFlavor: (flavor: PackFlavor) => () => void;
}
export declare class PackRegistry {
    constructor(host: object);
    static compareVersions(a: string, b: string): number;
    static satisfiesVersion(version: string, range: string): boolean;
    static normalizeManifest(manifest: PackManifest): Readonly<PackManifest>;
    static isMissingNodePlaceholder(node: LGraphNode): boolean;
    static storedNodeType(node: LGraphNode): string;
    static replaceNodeInGraph(graph: LGraph, node: LGraphNode, mapping: NodeReplacementMapping): { node: LGraphNode; dropped: DroppedLink[] };
    /** registers a pack; what setup registers through ctx belongs to it; refused when incompatible unless LiteGraph.Packs.AllowIncompatible */
    register(manifest: PackManifest, setup?: (ctx: PackSetupContext) => unknown): () => void;
    /** attributes registrations to a pack until close (built-in node files) */
    open(manifest: PackManifest | string): Readonly<PackManifest>;
    close(id?: string): void;
    unregister(id: string): boolean;
    /** known packs that are not installed (metadata only) */
    index(manifests: PackManifest | PackManifest[]): () => void;
    get(id: string): Readonly<PackManifest> | null;
    list(): Readonly<PackManifest>[];
    packOf(type: string): { id: string; version: string; builtin: boolean } | null;
    typesOf(id: string): string[];
    findPackForType(type: string): { id: string; version: string; installed: boolean; state?: PackState } | null;
    describe(): (PackManifest & { state: PackState; types: string[]; error?: string })[];
    /** the templates (example graphs) of the active packs, from their manifests' templates[] */
    listTemplates(): readonly Readonly<PackTemplate>[];
    stampFor(type: string): { pack: string; pack_ver: string } | null;
    registerReplacement(mapping: NodeReplacementMapping): () => void;
    getReplacement(type: string): Readonly<NodeReplacementMapping> | null;
    listReplacements(): Readonly<NodeReplacementMapping>[];
    /** Registers a flavour: the packs the palette, the search box and the Add Node menu offer. Built in: all, scripting, media, web. */
    registerFlavor(flavor: PackFlavor): () => void;
    getFlavor(id: string): Readonly<Required<PackFlavor>> | null;
    listFlavors(): Readonly<Required<PackFlavor>>[];
    /** The flavour used while the setting LiteGraph.Packs.Flavor is unset; returns the previous default. */
    setDefaultFlavor(id: string | null): string;
    activeFlavor(): Readonly<Required<PackFlavor>> | null;
    flavorIncludes(flavor: string | PackFlavor, packId: string): boolean;
    /** The user's tuning (LiteGraph.Packs.Tunings) first, then the active flavour. */
    isOffered(packId: string): boolean;
    /** A type is offered when its pack is, or when it belongs to no pack. */
    offersType(type: string): boolean;
    /** true/false turns a pack on or off over the flavour; null goes back to the flavour. */
    setOffered(packId: string, offered: boolean | null): void;
    describeOffers(): PackOffer[];
    subscribeOffers(listener: () => void): () => void;
}

export type GraphChangeKind = 'node-added' | 'node-removed' | 'link' | 'property' | 'widget' | 'layout' | 'group' | 'reroute' | 'subgraph' | 'node-replaced' | 'configure' | 'other';
export type ExecutionStateKind = 'status' | 'progress' | 'error' | 'reset';
export type ExecutionStatus = 'queued' | 'running' | 'done' | 'error' | 'skipped';
/** One execution-state message (protocol v1), shared by the in-page loop and the runner. */
export interface ExecutionStateMessage {
    v: 1;
    kind: ExecutionStateKind;
    /** the node's path ("3:7" inside a subgraph); null with "reset" means every node */
    path: string | null;
    status?: ExecutionStatus;
    value?: number;
    max?: number;
    message?: string;
    time: number;
}
export interface NodeExecutionState { status: ExecutionStatus; time: number; value?: number; max?: number; message?: string }
export declare class ExecutionState {
    static VERSION: 1;
    static KINDS: readonly ExecutionStateKind[];
    static STATUSES: readonly ExecutionStatus[];
    static create(kind: ExecutionStateKind, path: string | null, fields?: { status?: ExecutionStatus; value?: number; max?: number; message?: string; time?: number }): ExecutionStateMessage;
    static isMessage(message: unknown): message is ExecutionStateMessage;
    static apply(graph: LGraph, message: ExecutionStateMessage): LGraphNode | LGraph | null;
    static applyToNode(node: LGraphNode, message: ExecutionStateMessage): LGraphNode;
    static clear(graph: LGraph): void;
}

export type EventDropReason = 'paused' | 'reentry' | 'refreshing' | 'no-handler' | 'mode' | 'stopped-queue' | 'max-passes' | 'max-depth' | 'cycle' | 'once-per-frame' | 'no-event' | 'unbound';
export interface ExecutionModelRules {
    /** "immediate": actions run when sent; "deferred": actions to nodes that execute wait for their turn */
    delivery?: 'deferred' | 'immediate';
    /** "ancestors": pull ON_REQUEST data ancestors before actions, triggers and (frame_pull) ALWAYS nodes */
    refresh?: 'none' | 'ancestors';
    frame_pull?: boolean;
    /** each node executes at most once per frame */
    once_per_frame?: boolean;
    /** the mode new nodes of undeclared types get */
    default_mode?: number;
    /** dropping an event link on a node creates its exec slots (on for "ancestors") */
    exec_slots?: boolean;
    title?: string;
    description?: string;
}
export interface ExecutionModel extends Required<Pick<ExecutionModelRules, 'delivery' | 'refresh' | 'frame_pull' | 'once_per_frame' | 'default_mode'>> {
    name: string;
    legacy: boolean;
    title?: string;
    description?: string;
}
/** A call scope (flows step 4): a new object per opening; `id` is shown and used as the call id. */
export interface CallScope { readonly id: string; readonly parent: CallScope | null }
/** Execution models and the engine (Wave 6); see the guide's Execution section. */
export declare class ExecutionEngine {
    static models: Map<string, ExecutionModel>;
    static LEGACY: { name: 'legacy'; legacy: true; title: string };
    static registerModel(name: string, rules?: ExecutionModelRules): ExecutionModel;
    static getModel(name: string): ExecutionModel | { name: 'legacy'; legacy: true; title: string } | null;
    static listModels(): Array<ExecutionModel | { name: 'legacy'; legacy: true; title: string }>;
    static resolveDefaultModel(): string;
    static modelNameFor(graph: LGraph): string;
    static rulesFor(graph: LGraph): ExecutionModel | { name: 'legacy'; legacy: true; title: string };
    /** pulls a node's ON_REQUEST data ancestors (memo per call scope or, for deterministic pure nodes, per data and property version) */
    static pull(node: LGraphNode): void;
    /** the same for an event that reaches the node: with values at once, its deterministic ALWAYS ancestors are refreshed too */
    static pullForEvent(node: LGraphNode): void;
    /** whether ALWAYS nodes show a value in the step that changes it: the setting LiteGraph.Execution.AlwaysValues, else the document's config.always_values */
    static valuesAtOnce(graph: LGraph): boolean;
    /** true for an ALWAYS node that an event refreshes before it reads it */
    static refreshedByEvents(node: LGraphNode): boolean;
    static ensureFresh(node: LGraphNode): void;
    /** the current call scope id (`call_3/7.s1/5.i2`), or null outside any run; outside legacy it is the `action_call` */
    static readonly scopeId: string | null;
    /** a child call scope `<node id>.<tag>` of the current one, or null under legacy */
    static scopeFor(node: LGraphNode, tag: string): CallScope | null;
    /** runs fn in a call scope (null: in the current one) */
    static inScope<T>(scope: CallScope | null, fn: () => T): T;
    /** runs one loop iteration in its own child call scope (`<node id>.i<k>`); under legacy just runs it */
    static iterate<T>(node: LGraphNode, k: number, fn: () => T): T;
    /** true for a node declared `pure: true` (not volatile) */
    static isDeterministic(node: LGraphNode): boolean;
    /** a property edit: bumps the node's property version (setProperty calls it) */
    static touch(node: LGraphNode): void;
    /** skips On Request nodes that nothing before them changed (setting LiteGraph.Execution.SkipUnchanged, off) */
    static skipUnchanged: boolean;
    /** runs the pure Always nodes of a graph on request while it stays as saved: save it within `asSaved` */
    static runPureOnRequest(graph: LGraph): { readonly nodes: LGraphNode[]; asSaved<T>(fn: () => T): T; restore(): void };
    /** true for an ACTION input marked `refresh: true` */
    static isRefreshInput(input: INodeInputSlot | null | undefined): boolean;
    /** whether the Inputs menu offers a refresh input (an ON_REQUEST node without one, outside legacy) */
    static offersRefresh(node: LGraphNode): boolean;
    /** adds a refresh input (once); returns its slot */
    static addRefreshInput(node: LGraphNode): number;
    /** runs a node again now and restamps its outputs; false for a NEVER node or one without a graph */
    static refresh(node: LGraphNode): boolean;
    /** what a BYPASS node does instead of its code: data outputs take their mapped input; with events, events go on to the event outputs */
    static passThrough(node: LGraphNode, run?: { events?: boolean; param?: unknown; options?: object }): void;
    /** the input a bypassed node passes to a data output (same index first, then the first fitting type), or -1 */
    static bypassSource(node: LGraphNode, outputIndex: number): number;
    /** true for NEVER and BYPASS (the node's own code does not run) */
    static isInactiveMode(mode: number): boolean;
    static isEventType(type: unknown): boolean;
    /** whether dropping an event link creates exec slots: setting LiteGraph.Node.ExecSlots, an assigned do_add_triggers_slots, then the model */
    static execSlotsFor(graph: LGraph | null | undefined): boolean;
    static drop(node: LGraphNode | null, reason: EventDropReason, extra?: { setting?: string; message?: string }): false;
    static readonly maxEventDepth: number;
    static readonly maxEventPasses: number;
}
export declare const EVENT_DROP_REASONS: readonly EventDropReason[];
/** the legacy execution flags with their defaults and replacements (deprecated; removed no earlier than 0.20) */
export declare const LEGACY_EXECUTION_FLAGS: Readonly<Record<'use_deferred_actions' | 'refreshAncestorsOnTriggers' | 'refreshAncestorsOnActions' | 'ensureUniqueExecutionAndActionCall' | 'ensureNodeSingleExecution' | 'ensureNodeSingleAction' | 'preventAncestorRecalculation', { value: boolean; replacement: string }>>;

/** One drawn link segment (see LiteGraph.linkRouters, LiteGraph.linkStyles). */
export declare class RenderLink {
    constructor(options: { a: ArrayLike<number>; b: ArrayLike<number>; startDir?: LinkDirection; endDir?: LinkDirection; link?: LLink | null; color?: string | null; type?: string | number; kind?: 'link' | 'segment' | 'floating' | 'drag' });
    a: ArrayLike<number>;
    b: ArrayLike<number>;
    startDir: LinkDirection;
    endDir: LinkDirection;
    link: LLink | null;
    color: string | null;
    type: string | number | undefined;
    kind: 'link' | 'segment' | 'floating' | 'drag';
    readonly length: number;
}
/** LiteGraph.RIGHT, LEFT, UP, DOWN, CENTER, or a direction vector [x, y] for routers with `vectorDirs` */
export type LinkDirection = number | [number, number];
export interface LinkRouter {
    /** accepts direction vectors as startDir / endDir (the spline router) */
    vectorDirs?: boolean;
    /** adds the segment to the current path (moveTo first) */
    path(ctx: CanvasRenderingContext2D, renderLink: RenderLink, offsety?: number): void;
    /** the point at fraction t of the segment */
    point(renderLink: RenderLink, t: number): [number, number];
    /** corner points, for polyline routers */
    polyline?(renderLink: RenderLink): ArrayLike<number>[];
}
/** Points along a drawn segment: a polyline router's corners, else `samples` + 1 points of `point` (wire hit tests). */
export declare function linkWirePoints(router: LinkRouter, renderLink: RenderLink, samples?: number): [number, number][];
/** [x, y, width, height] around points. */
export declare function linkWireBox(points: ArrayLike<number>[]): [number, number, number, number];
/** Boxes around runs of `size` segments of a polyline, for linkNearestOnPolyline. */
export declare function linkWireChunks(points: ArrayLike<number>[], size?: number): { from: number; to: number; box: [number, number, number, number] }[];
/** The point of a polyline nearest (x, y); with chunks, only runs within `within` are searched. Beyond `within`, t is NaN. */
export declare function linkNearestOnPolyline(points: ArrayLike<number>[], x: number, y: number, options?: { chunks?: { from: number; to: number; box: ArrayLike<number> }[] | null; within?: number }): { distance: number; pos: [number, number]; t: number };
export declare class LinkRouterRegistry {
    static MODE_NAMES: Record<number, string>;
    static nameForMode(mode: number): string | null;
    register(name: string, router: LinkRouter): () => void;
    get(name: string): LinkRouter | null;
    list(): string[];
    polyline(name: string, renderLink: RenderLink): ArrayLike<number>[] | null;
}
export interface LinkStyle { visible?: boolean; alpha?: number; color?: string; width?: number; dash?: number[]; label?: string }
export interface LinkStyleContext { canvas: LGraphCanvas; selectedIds: Set<GraphId>; focusType: string | number | null; hiddenTypes: string[]; /** the "activity" style's per-frame state (internal) */ activity?: unknown }
export type LinkStyleResolver = (renderLink: RenderLink, ctx: LinkStyleContext) => LinkStyle | null | undefined;
export declare class LinkStyleRegistry {
    static compose(style: LinkStyle | null, part: LinkStyle): LinkStyle;
    /** defines the settings of the built-in styles (LiteGraph.Canvas.LinkActivity*) and their quality option; safe to call again */
    static defineSettings(lg: object): void;
    register(name: string, resolver: LinkStyleResolver): () => void;
    get(name: string): LinkStyleResolver | null;
    list(): string[];
    resolve(renderLink: RenderLink, ctx: LinkStyleContext, active: string[]): (LinkStyle & { visible: boolean; alpha: number }) | null;
}
export interface MiniMapOptions { width?: number; height?: number; margin?: number; container?: HTMLElement; layers?: string[] }
export type MiniMapLayer = (ctx: CanvasRenderingContext2D, minimap: MiniMap) => void;
/** A minimap of a canvas's open graph with decoration layers; redraws on events only. */
export declare class MiniMap {
    static DEFAULT_LAYERS: string[];
    static LAYERS: Record<string, MiniMapLayer>;
    constructor(canvas: LGraphCanvas, options?: MiniMapOptions);
    canvas: LGraphCanvas;
    element: HTMLCanvasElement | null;
    width: number;
    height: number;
    redraws: number;
    layers: { name: string; draw: MiniMapLayer }[];
    addLayer(name: string, draw: MiniMapLayer): () => void;
    requestDraw(): void;
    draw(): void;
    computeBounds(): [number, number, number, number];
    toMap(point: ArrayLike<number>): [number, number];
    toGraph(x: number, y: number): [number, number];
    nodeRect(node: LGraphNode): [number, number, number, number];
    centerOnMapPoint(x: number, y: number): void;
    centerOn(x: number, y: number): void;
    dispose(): void;
}

export interface LayoutModel {
    nodes: { id: GraphId; width: number; height: number; x: number; y: number }[];
    edges: { id: GraphId; source: GraphId; target: GraphId; sourceSlot: number; targetSlot: number }[];
}
export interface LayoutOptions { direction: 'LR' | 'RL' | 'TB' | 'BT'; spacing: { node: number; rank: number } }
export interface LayoutEngine {
    /** a LibraryManager key loaded before layout runs; its global is passed as `lib` */
    library?: string;
    /** top-left corners (title included) by node id */
    layout(model: LayoutModel, options: LayoutOptions, lib: any): { positions: Record<string, [number, number]> } | Promise<{ positions: Record<string, [number, number]> }>;
}
/** Builds, validates and compares node definitions (see LiteGraph.defineNodeType and checkNodeDefinition). */
export declare class NodeDefinitions {
    static copyValue<T>(value: T): T;
    static normalizeProperties(properties: Record<string, any> | null | undefined): Record<string, NodePropertyDefinition> | null;
    static validate(LiteGraph: object, type: string, def: object): string[];
    static hasEditor(LiteGraph: object, type: string): boolean;
    static editorOf(LiteGraph: object, slot: NodeSlotDefinition, info?: NodePropertyDefinition): string | null;
    static build(LiteGraph: object, node: LGraphNode, def: NodeTypeDefinition): void;
    /** for onConfigure of a class that gained bound inputs: drops the controls an older saved node has no input for */
    static dropLooseControls(node: LGraphNode): void;
    static optionalSlots(list?: readonly NodeSlotDefinition[]): [string, string | number][] | null;
    static createClass(LiteGraph: object, type: string, def: NodeTypeDefinition, methods?: NodeTypeMethods): new (title?: string) => LGraphNode;
    static freeze<T>(value: T): Readonly<T>;
    static compare(LiteGraph: object, type: string): string[];
}
export type OperatorFunction = (a: any, b: any, ...rest: any[]) => any;
export interface Operator {
    run: OperatorFunction;
    /** a searchable name, e.g. "Greater than" */
    label?: string;
    /** other searchable words */
    aliases?: readonly string[];
    /** write the title as `max(A,B)` instead of `A max B` */
    call?: boolean;
    /** runs in saved graphs, and is not offered */
    hidden?: boolean;
}
/** Events called by name, in the nearest graph that has the name (see LGraph.callEvent). A receiver gets the action `receive`. */
export declare class NamedEvents {
    static add(graph: LGraph, node: LGraphNode): void;
    static remove(graph: LGraph, node: LGraphNode): void;
    static in(graph: LGraph): LGraphNode[];
    static find(graph: LGraph, name: string, accepts?: (node: LGraphNode) => boolean): LGraphNode[];
    static names(graph: LGraph, accepts?: (node: LGraphNode) => boolean): string[];
    static call(graph: LGraph, name: string, values?: Record<string, any>, param?: any): number;
    static deliver(node: LGraphNode, values?: Record<string, any>, param?: any): boolean;
}
/** The operators of a node, by the id a graph saves (see OperatorNode). */
export declare class OperatorFamily {
    constructor(operators: Record<string, OperatorFunction | Operator>, options?: { unknown?: OperatorFunction });
    readonly operators: Record<string, Readonly<Operator>>;
    /** the ids on offer, in order */
    readonly values: string[];
    /** the function of every id, hidden ones too */
    readonly funcs: Record<string, OperatorFunction>;
    readonly unknown: OperatorFunction;
    has(id: string): boolean;
    /** the function of an id, or `unknown` */
    find(id: string): OperatorFunction;
    title(id: string): string;
    /** the definition of the `OP` property; throws when the default is not on offer */
    property(value: string, description?: string): NodePropertyDefinition;
    /** labels and aliases, for the `keywords` of a definition */
    words(): string[];
    /** a new family with these operators added or replaced */
    extend(operators: Record<string, OperatorFunction | Operator>, options?: { unknown?: OperatorFunction }): OperatorFamily;
}
/** Base class of nodes whose `OP` property picks what they do to A and B. Set `static operators` and `static def`. */
export declare class OperatorNode extends LGraphNode {
    static operators: OperatorFamily;
    /** the label of the operator list on the node; null keeps OP in Details only */
    static operatorLabel: string | null;
    static inputProperties: Record<string, string> | undefined;
    static def: NodeTypeDefinition;
    constructor(title?: string);
    /** draws the operator in the middle of the node, for onDrawBackground */
    drawOperator(ctx: CanvasRenderingContext2D, font?: string): void;
}
export type NodeProfileAction = 'setup' | 'profile' | 'create' | 'delete' | 'clone' | 'connect' | 'edit' | 'expose'
    | 'paste' | 'drop' | 'import' | 'export' | 'template' | 'run' | 'trigger';
/** Pack selectors: "*", a pack id, a prefix ("acme/"), "tier:essential", "unpacked"; "!" before one leaves it out. */
export interface NodeProfile {
    id?: string;
    title?: string;
    description?: string;
    /** a registered profile that fills the omitted fields */
    extends?: string;
    /** packs whose types exist here; omitted: inherited, else every pack; [] is none */
    enabled?: readonly string[];
    /** enabled packs the creation menus list; omitted: inherited, else every enabled pack */
    visible?: readonly string[];
}
export interface NodeHostPolicy {
    enabled?: readonly string[];
    visible?: readonly string[];
    /** true: the whole profile; a list: those packs keep the state of the policy's profile */
    locked?: boolean | readonly string[];
    /** false denies an action; `edit: false` makes the graph read-only */
    actions?: Partial<Record<NodeProfileAction, boolean>>;
    /** the profile of the locked packs, and of targets that choose none */
    profile?: string | NodeProfile;
    /** what nodes may do with data they cannot use; one allowed choice is a lock */
    invalidData?: { allow?: readonly InvalidDataPolicy[]; default?: Exclude<InvalidDataPolicy, 'keep'> };
    /** added to every refusal */
    reason?: string;
}
export interface NodeProfilePack {
    id: string; title: string; enabled: boolean; visible: boolean; hostHidden: boolean; locked: boolean;
    manifest: Readonly<PackManifest> | null;
    off: { code: string; message: string } | null;
}
export interface NodeProfileMissing { pack: string; requires: string; range: string; reason: string; forbidden: boolean }
export interface ResolvedNodeProfile {
    profile: NodeProfile;
    enabled: Set<string>; visible: Set<string>; locked: Set<string>;
    reasons: Map<string, { code: string; message: string }>;
    missing: NodeProfileMissing[];
    packs: Map<string, NodeProfilePack>;
}
export interface NodeProfileNode { id: GraphId; path: string; type: string; reason: string }
export interface NodeProfileChange {
    allowed: boolean; reason: string; profile: NodeProfile;
    enable: string[]; disable: string[];
    /** nodes that become placeholders, and nodes that come back */
    deactivate: NodeProfileNode[]; restore: NodeProfileNode[];
    missing: NodeProfileMissing[];
    /** the graph was running */
    running: boolean;
    applied: boolean;
}
export interface NodeProfileDecision { allowed: boolean; code: string | null; reason: string; action?: NodeProfileAction; type?: string }
/** Node profiles and host policy (`LiteGraph.profiles`); nothing is checked until attach or setHostPolicy. */
export declare class NodeProfiles {
    static readonly ACTIONS: readonly NodeProfileAction[];
    static requirementsOf(manifest: object | null): { id: string; range: string }[];
    static isCanvas(target: unknown): boolean;
    constructor(host: object);
    readonly active: boolean;
    readonly hostPolicy: Readonly<NodeHostPolicy> | null;
    /** registers a profile; built in: standard, essential, all, empty */
    define(profile: NodeProfile & { id: string }): () => void;
    get(id: string): Readonly<NodeProfile> | null;
    list(): Readonly<NodeProfile>[];
    resolveProfile(profile?: string | NodeProfile, hostPolicy?: NodeHostPolicy | NodeHostPolicy[]): ResolvedNodeProfile;
    /** the policy of every graph and canvas on the page; final: a second call throws */
    setHostPolicy(policy: NodeHostPolicy): Readonly<NodeHostPolicy>;
    attach(target: LGraph | LGraphCanvas, options?: { profile?: string | NodeProfile; policy?: NodeHostPolicy }): NodeProfileChange;
    /** runs host code (synchronous) without the action locks; types that are off stay off */
    asHost<T>(fn: () => T): T;
    preview(target: LGraph | LGraphCanvas, profile?: string | NodeProfile): NodeProfileChange;
    /** the user's change: refused when locked, or when a requirement is missing unless `partial` */
    change(target: LGraph | LGraphCanvas, profile: string | NodeProfile, options?: { partial?: boolean }): NodeProfileChange;
    /** applies the current profile again, after packs were registered or removed */
    refresh(target: LGraph | LGraphCanvas): NodeProfileChange;
    resolvedFor(target: LGraph | LGraphCanvas | null): ResolvedNodeProfile;
    canPerform(action: NodeProfileAction, context?: { graph?: LGraph | null; canvas?: LGraphCanvas | null; type?: string }): NodeProfileDecision;
    /** whether the creation menus list a type; `all` also lists what the profile hides */
    offers(type: string, context?: { graph?: LGraph | null; canvas?: LGraphCanvas | null; all?: boolean }): boolean;
    describe(target: LGraph | LGraphCanvas): {
        id: string; title: string; description: string; tier: string | null; enabled: boolean; visible: boolean; locked: boolean;
        code: string | null; reason: string; requires: { id: string; range: string }[]; missingCapabilities: string[];
    }[];
    /** the check inside graph and node methods: canPerform for whoever acts now; reports a refusal */
    permits(action: NodeProfileAction, graph: LGraph | null, options?: { type?: string; canvas?: LGraphCanvas | null }): boolean;
}
export declare class LayoutRegistry {
    static dagreEngine: LayoutEngine;
    static layeredEngine: LayoutEngine;
    static buildModel(graph: LGraph, nodes: LGraphNode[]): LayoutModel;
    /** adapts an elkjs instance */
    static elkEngine(elk: { layout(graph: object): Promise<any> }): LayoutEngine;
    register(name: string, engine: LayoutEngine): () => void;
    get(name: string): LayoutEngine | null;
    list(): string[];
}
export interface NodePalettePreview { type: string; title: string; icon: unknown; color: string | null; bgcolor: string | null; inputs: { name: string; type: unknown }[]; outputs: { name: string; type: unknown }[] }
export interface StarterEntry { type: string; title: string; category: string; pack: string; description: string; suggestedDescription: string; usage: string; reason: string }
export declare class NodePalette {
    static RECENT_LIMIT: number;
    static PREVIEW_SKIP_CAPABILITIES: string[];
    constructor(host: object);
    starterPreview(options?: { pack?: string; category?: string }): StarterEntry[];
    insertStarter(canvas: LGraphCanvas, options?: { pack?: string; category?: string }): { nodes: LGraphNode[]; skipped: { type: string; reason: string }[]; entries: StarterEntry[] };
    definitions(options?: { includeDeprecated?: boolean }): Readonly<NodeDefinition>[];
    /** with `graph`, only the types whose `filter` equals the graph's */
    list(options?: { query?: string; pack?: string; category?: string; favoritesOnly?: boolean; sort?: NodeSearchSortMode; graph?: LGraph }): (NodeDefinition & { favorite: boolean })[];
    /** Ranked search sections using the shared sort and grouping by default. */
    searchGroups(options?: { query?: string; pack?: string; category?: string; favoritesOnly?: boolean; sort?: NodeSearchSortMode; groupBy?: NodeSearchGroupMode; graph?: LGraph }): { key: string; label: string; items: (NodeDefinition & { favorite: boolean })[] }[];
    groups(options?: { query?: string; pack?: string; category?: string; favoritesOnly?: boolean; graph?: LGraph }): { pack: { id: string; title: string; builtin: boolean }; categories: { category: string; items: (NodeDefinition & { favorite: boolean })[] }[] }[];
    /** whether a type's `filter` equals the graph's (both absent for ordinary graphs) */
    acceptsInGraph(type: string, graph: LGraph | { filter?: string } | null): boolean;
    /** Whether the active flavour offers a type (LiteGraph.packs.offersType). */
    offers(type: string): boolean;
    favorites(): string[];
    isFavorite(type: string): boolean;
    toggleFavorite(type: string, on?: boolean): boolean;
    recent(): string[];
    recordUse(type: string): void;
    preview(type: string): NodePalettePreview | null;
    /** inserts a node at a graph position, selected, one undo step */
    insert(canvas: LGraphCanvas, type: string, pos: ArrayLike<number>): LGraphNode | null;
}

export type MenuLocation = 'canvas' | 'node' | 'node-pin' | 'group' | 'alignment' | 'link' | 'link-release' | 'reroute' | 'slot';
/** what LGraphCanvas.hitTest returns; press handlers also get `pos`, the graph-space press point */
export type CanvasHit = ReturnType<LGraphCanvas["hitTest"]> & { pos?: [number, number] };
/** A ContextMenu item, `{command: id}` (runs a registered command), or null for a separator. */
export type MenuItem = { command: string; content?: string; [key: string]: any } | { content: string; callback?: (...args: any[]) => any; [key: string]: any } | null;
export type MenuProvider = (ctx: CommandContext & { node?: LGraphNode }) => MenuItem[] | null | undefined;
export declare class MenuRegistry {
    static LOCATIONS: MenuLocation[];
    constructor(commands: CommandRegistry);
    commands: CommandRegistry;
    register(location: MenuLocation, provider: MenuProvider): () => void;
    /** hides canvas and node menu items by id, on one canvas or on every canvas; the disposer shows them again */
    hide(ids: string | string[], options?: { canvas?: LGraphCanvas | null }): () => void;
    isHidden(id: string, canvas?: LGraphCanvas | null): boolean;
    /** removes hidden items in place (also from fixed submenus) and the separators left doubled */
    filterHidden<T extends any[]>(options: T, canvas?: LGraphCanvas | null): T;
    collect(location: MenuLocation, ctx?: object): MenuItem[];
    /** true when a provider is registered for the location */
    has(location: MenuLocation): boolean;
    contribute<T extends any[]>(location: MenuLocation, ctx: object, options: T): T;
}

/** Context passed to BaseWidget.draw. */
export interface WidgetDrawEnv {
    canvas: LGraphCanvas;
    show_text: boolean;
    show_label: boolean;
    active: boolean;
    margin: number;
    colors: { outline: string; background: string; text: string; secondary: string };
}
/** Context passed to BaseWidget.onPointer. */
export interface WidgetPointerEnv {
    canvas: LGraphCanvas;
    node: LGraphNode;
    x: number;
    y: number;
    pos: Vector2;
    widget_width: number;
    old_value: any;
    ref_window: Window;
    /** applies a new value: widget value, onWidgetChanged, history, widget-changed event, property, callback */
    changed(widget: IWidget, value: any, old_value?: any): void;
}
/** Canvas widget base class; one subclass per widget type (see LiteGraph.registerWidgetType). */
export declare class BaseWidget<TValue = any, TOptions = any> {
    type: string;
    name: string | null;
    value: TValue;
    options: TOptions;
    constructor(init?: Partial<IWidget<TValue, TOptions>> & Record<string, any>);
    [key: string]: any;
    draw(ctx: CanvasRenderingContext2D, node: LGraphNode, widget_width: number, y: number, H: number, env: WidgetDrawEnv): void;
    onPointer(event: PointerEvent, env: WidgetPointerEnv): void;
    static drawPill(ctx: CanvasRenderingContext2D, widget_width: number, y: number, H: number, env: WidgetDrawEnv): void;
    static clampToOptions(value: number, options: { min?: number; max?: number }): number;
}
export declare class ButtonWidget extends BaseWidget {}
export declare class ToggleWidget extends BaseWidget<boolean> {
    /** whether booleans are drawn as a switch (setting LiteGraph.Widget.ToggleStyle) */
    static readonly asSwitch: boolean;
    static isToggle(widget: { type?: unknown }): boolean;
    /** draws an on/off switch with its left top corner at x, y; returns its width */
    static drawSwitch(ctx: CanvasRenderingContext2D, x: number, y: number, height: number, on: boolean): number;
}
export declare class SliderWidget extends BaseWidget<number> {}
export declare class NumberWidget extends BaseWidget<number> {
    onWheel(direction: number, commit: (value: number) => void): void;
}
export declare class ComboWidget extends BaseWidget {
    resolveValues(node: LGraphNode): any[] | Record<string, any>;
}
/** A string value; with options.multiline it is edited in a text box and shows options.lines rows (default LiteGraph.Widget.TextLines). */
export declare class TextWidget extends BaseWidget<string, { multiline?: boolean; lines?: number }> {
    getTextRows(): number;
}
/** A colour value: a swatch (click: the browser colour picker, alpha kept) and its text (click the label to type it). */
export declare class ColorWidget extends BaseWidget<string> {
    static lastPicker: HTMLInputElement | null;
}
/** A vector of numbers (options.size, from vec2/vec3/vec4): one draggable field per component. */
export declare class VectorWidget extends BaseWidget<number[], { size?: number; min?: number; max?: number; step?: number; precision?: number; round?: number }> {
    static size(widget: IWidget): number;
    static layout(widget: IWidget, ctx: CanvasRenderingContext2D | null, widget_width: number, env: { margin: number; show_label: boolean }): { size: number; start: number; cell: number };
}

/** Context given to PanelEditor.create. */
export interface PanelEditorContext {
    doc: Document;
    name: string;
    value: any;
    /** the value type's options merged with the property info */
    options: Record<string, any>;
    info: Record<string, any>;
    /** resolved value type name */
    type: string | null;
    valueType: Readonly<ResolvedValueType> | null;
    readonly: boolean;
    row: HTMLElement;
    /** the label element (number editors scrub on it) */
    label: HTMLElement;
    panel: PanelElement;
    target: any;
    /** final value: coerced, validated, applied as one undo step */
    commit(value: any): boolean;
    /** live value while dragging */
    preview(value: any): boolean;
    describe(text: string): void;
}
/** A panel editor (see LiteGraph.registerPanelEditor). */
export interface PanelEditor {
    create(ctx: PanelEditorContext): { element: HTMLElement; set(value: any): void; focus?(): void; destroy?(): void; onRowClick?(): void };
}
/** A section added to a side panel (see LiteGraph.registerPanelSection). */
export interface PanelSectionDefinition {
    id: string;
    /** "selection": the panel for several selected items (extension litegraph.selection_inspector) */
    panel: "node" | "selection" | "options";
    title?: string;
    /** options panel: "graph", "canvas", "settings" (default) or a new tab id */
    tab?: string;
    tabTitle?: string;
    order?: number;
    collapsed?: boolean;
    when?(target: any, ctx: object): boolean;
    render(section: HTMLDetailsElement, ctx: { panel: PanelElement; section: HTMLDetailsElement; node?: LGraphNode; items?: any[]; graph?: LGraph; canvas?: LGraphCanvas; tab?: string }): void;
}
export interface CanvasOptionInfo {
    label?: string;
    tooltip?: string;
    description?: string;
    examples?: string[];
    category?: "Rendering" | "Links" | "Interaction" | "Advanced" | string;
    type?: string;
    default?: any;
    /** shown even when not listed in LiteGraph.availableCanvasOptions */
    always?: boolean;
    /** "index": the canvas stores the index of the chosen value (links_render_mode) */
    store?: "index";
    values?: any[] | Record<string, any> | (() => any[]);
    [key: string]: any;
}
export interface PanelOptions {
    closable?: boolean;
    window?: Window;
    width?: number | string;
    height?: number | string;
    onOpen?(): void;
    onClose?(): void;
    /** remembers collapsed sections under this id */
    id?: string;
}
/** A row spec for PanelElement.addRow. */
export interface PanelRowSpec {
    name: string;
    value: any;
    /** property info: type, widget, editor, label, tooltip, description, examples, min, max, step, precision, unit, values, readonly, placeholder, default_value, ... */
    info?: Record<string, any>;
    label?: string;
    commit?(value: any): void | false;
    preview?(value: any): void;
    defaultValue?: any;
    keywords?: string[];
    target?: any;
    readonly?: boolean;
}
/** The element createPanel returns: the former panel API plus sections, tabs, a toolbar and typed rows. */
export interface PanelElement extends HTMLDivElement {
    header: HTMLElement;
    title_element: HTMLElement;
    actions: HTMLElement;
    toolbar: HTMLElement;
    tabbar: HTMLElement;
    content: HTMLElement;
    alt_content: HTMLElement;
    footer: HTMLElement;
    node?: LGraphNode;
    panel_id: string;
    filter_state: { query: string; modified: boolean; sort: string };
    close(): void;
    clear(): void;
    addDisposer(fn: () => void): void;
    toggleAltContent(force?: boolean): void;
    toggleFooterVisibility(force?: boolean): void;
    addHTML(code: string, classname?: string, on_footer?: boolean): HTMLDivElement;
    addNote(text: string, classname?: string): HTMLDivElement;
    addButton(name: string, callback: (e: Event) => void, options?: any): HTMLButtonElement;
    addSeparator(): HTMLDivElement;
    addWidget(type: string, name: string, value: any, options?: Record<string, any>, callback?: (name: string, value: any, options: Record<string, any>) => void): HTMLElement;
    addRow(spec: PanelRowSpec): HTMLElement & { value: any; setValue(value: any): void };
    addSection(title: string, options?: { id?: string; collapsed?: boolean; description?: string; className?: string }): HTMLDetailsElement & { body: HTMLElement };
    endSection(): void;
    addTabs(tabs: { id: string; title: string }[], active?: string): void;
    showTab(id: string): void;
    useTab(id: string | null): void;
    addToolbar(options?: { placeholder?: string; sorts?: { id: string; label: string }[]; sort?: string; modified?: boolean; onSort?(mode: string): void }): HTMLInputElement;
    setAllSections(open: boolean): void;
    applyFilter(): number;
    applySort(): void;
    refresh?(): void;
    [key: string]: any;
}
/** Builds side panels (see LGraphCanvas.createPanel). */
export declare class PanelBuilder {
    static create(title: string, options?: PanelOptions & { canvas?: LGraphCanvas }): PanelElement;
    static watchDismissal(root: HTMLElement, close: () => void): () => void;
    static highlight(el: HTMLElement | null, query: string): void;
    /** how a panel edits a graph: one undo step per edit or drag; fn returning false changed nothing */
    static editSession(canvas: LGraphCanvas, getGraph: () => LGraph | null, subject?: unknown): {
        edit(label: string, fn: () => unknown): void;
        /** a drag in progress; commit ends it */
        preview(label: string, fn: () => unknown): void;
        commit(label: string, fn: () => unknown): void;
        dispose(): void;
    };
    /** draws the sections registered for a panel (LiteGraph.registerPanelSection) */
    static renderSections(panel: PanelElement, name: "node" | "selection" | "options", context: Record<string, any>): void;
    /** the connected input that drives a property, if any */
    static linkedPropertyInput(node: LGraphNode, name: string): INodeInputSlot | undefined;
    /** a node's outline by name: default, box, round, circle or card */
    static shapeName(node: LGraphNode): string;
    static downloadSettings(file: object, filename: string): void;
    /** builds the graph options panel of a canvas */
    static showGraphOptions(canvas: LGraphCanvas): PanelElement;
    /** downloads the settings as a .lgsettings.json file (changed values only by default) */
    static exportSettings(options?: { changed?: boolean; filename?: string }): SettingsFile;
    /** applies a settings file and shows a summary notice on the canvas; null when the file is not a settings file */
    static importSettings(canvas: LGraphCanvas | null, text: string | SettingsFile): SettingsLoadResult | null;
    /** every visible setting back to its default; returns how many were reset */
    static resetSettings(): number;
    /** builds the node details panel */
    static showNode(canvas: LGraphCanvas, node: LGraphNode): PanelElement;
    static extraEditors(): Record<string, PanelEditor>;
    /** choices of any shape LiteGraph allows (array, enum object, function, built-in source name) as `{value, label}`; never throws */
    static normalizeChoices(source: unknown, ctx?: { target?: LGraphNode; name?: string; options?: object }): { value: string; label: string }[];
    /** offers `choices` (any shape `normalizeChoices` takes) while typing in `input` */
    static suggest(input: HTMLInputElement, choices: unknown, ctx?: { target?: LGraphNode; name?: string; options?: object }): void;
}
/** Places panels: docking side and width (settings LiteGraph.Panel.Side / Width), resize handle. */
export declare class PanelHost {
    static place(panel: PanelElement, parent: HTMLElement | null, options?: { side?: "left" | "right"; width?: number }): PanelElement;
    static setSide(panel: PanelElement, side: "left" | "right"): void;
}
/** The built-in panel editors. */
export declare function defaultPanelEditors(): Record<string, PanelEditor>;

/** A value type definition (see LiteGraph.registerValueType). Every field is optional. */
export interface ValueTypeDefinition {
    autoInputWidget?: string | boolean;
    /** a type whose fields are inherited; options are merged, the base's first */
    base?: string;
    aliases?: string[];
    label?: string;
    description?: string;
    examples?: string[];
    /** canvas widget type (LiteGraph.widget_types) */
    widget?: string;
    /** panel editor (LiteGraph.panel_editors) */
    editor?: string;
    /** default widget and editor options; a property's own info wins */
    options?: Record<string, any>;
    default?: any;
    coerce?(value: any, options: Record<string, any>): any;
    /** null, or why the value is refused */
    validate?(value: any, options: Record<string, any>): string | null;
    format?(value: any, options: Record<string, any>): string;
    parse?(text: string, options: Record<string, any>): any;
    [key: string]: any;
}
export interface ResolvedValueType extends ValueTypeDefinition {
    name: string;
    aliases: string[];
    /** names of the base chain, nearest first */
    bases: string[];
    options: Readonly<Record<string, any>>;
}
/** Value types: one type -> canvas widget, panel editor, options, coercion, validation and help. */
export declare class ValueTypeRegistry {
    constructor();
    register(name: string, def: ValueTypeDefinition, options?: { replace?: boolean }): () => void;
    has(name: string): boolean;
    get(name: string): Readonly<ResolvedValueType> | null;
    list(): Readonly<ResolvedValueType>[];
    defaultValue(name: string, options?: Record<string, any>): any;
    coerce(name: string, value: any, options?: Record<string, any>): any;
    validate(name: string, value: any, options?: Record<string, any>): string | null;
    format(name: string, value: any, options?: Record<string, any>): string;
    parse(name: string, text: string, options?: Record<string, any>): any;
    /** the panel editor for a property: info.editor, info.widget, info.type, then the JS type of the value; else "readonly" */
    resolveEditor(info: Record<string, any> | null | undefined, value?: any, editors?: Record<string, any>): { editor: string; type: string | null; options: Record<string, any>; valueType: Readonly<ResolvedValueType> | null };
    /** the canvas widget class for a type: a registered widget type wins, then the value type's widget */
    resolveWidgetClass(type: string, widgetTypes?: Record<string, typeof BaseWidget>): { cls: typeof BaseWidget; options: Record<string, any>; valueType: Readonly<ResolvedValueType> | null } | null;
    autoInputWidget(type: string): string | null;
    static formatAny(value: any): string;
    static clampNumber(value: number, options?: { min?: number; max?: number }): number;
    static builtins(): Record<string, ValueTypeDefinition>;
}
export declare function defaultWidgetTypes(): Record<string, typeof BaseWidget>;
/** The object whose draw/onPointer applies to a widget (its class, or its type's class for plain objects), or null. */
export declare function widgetImplementation(widget: IWidget | null | undefined, types?: Record<string, typeof BaseWidget>): BaseWidget | null;
/** Arithmetic for number entry (+ - * / % **, parentheses, pi, e); NaN for anything else. Nothing is executed. */
export declare function evaluateMathExpression(text: string): number;

export interface NodeBadge {
    text: string;
    fgColor?: string;
    bgColor?: string;
}

export interface NodeTitleButton {
    name: string;
    text?: string;
    tooltip?: string;
    fgColor?: string;
    bgColor?: string;
    onClick?(node: LGraphNode, canvas: LGraphCanvas, e: any): void;
}

export interface NodeSearchQueryFilters { i: string[]; o: string[]; c: string[]; s: string[]; p?: string[]; t?: string[]; is?: string[]; [prefix: string]: string[] | undefined }
export interface NodeSearchQueryToken { kind: 'term' | 'phrase' | 'filter'; prefix?: string; value: string; negate: boolean; raw: string; start: number; end: number }
export interface NodeSearchQuery {
    terms: string[];
    filters: NodeSearchQueryFilters;
    /** quoted phrases (parseQuery always sets it) */
    phrases?: string[];
    /** what a leading `-` excludes */
    exclude?: { terms: string[]; phrases: string[]; filters: NodeSearchQueryFilters } | null;
    /** every piece with its position in the text */
    tokens?: NodeSearchQueryToken[];
}
export interface NodeSearchPrefixContext { search: NodeSearch; inputs(): string[]; outputs(): string[]; favorites(): Set<string>; recent(): Set<string> }
/** Node search without a DOM: `add i:number c:math s:core` (see src/nodesearch.js). */
export interface SubgraphComponentEntry {
    type: string;
    id: string;
    revision: number;
    definitions: Map<string, SubgraphDefinition>;
}
/** a subgraph definition (ComfyUI `definitions.subgraphs[]` entry) */
export interface SubgraphDefinition {
    id: string;
    name?: string;
    version?: number;
    revision?: number;
    inputs: SubgraphInterfaceSlot[];
    outputs: SubgraphInterfaceSlot[];
    inputNode?: { id: -10; bounding?: number[] };
    outputNode?: { id: -20; bounding?: number[] };
    widgets?: Array<{ id: GraphId; name: string }>;
    nodes: object[];
    links: object[];
    [key: string]: unknown;
}
export interface SubgraphInterfaceSlot {
    id: string;
    name: string;
    type: string;
    /** LiteGraph type when the string type cannot carry it (event ports: -1) */
    litegraph_type?: number;
    linkIds?: GraphId[];
    [key: string]: unknown;
}
/** limits of the validated loader; each is a setting `LiteGraph.Loader.<Name>` */
export interface GraphLoaderLimits {
    maxNodes: number;
    maxLinks: number;
    maxGroups: number;
    maxDefinitions: number;
    maxDepth: number;
    maxValueDepth: number;
    maxStringLength: number;
    maxPropertiesSize: number;
    maxDocumentSize: number;
    maxCoordinate: number;
}
export interface GraphValidationOptions {
    /** fix what can be fixed (malformed links and slots, coordinates); bounds are never repaired */
    repair?: boolean;
    /** overrides of the settings, per call */
    limits?: Partial<GraphLoaderLimits>;
    /** asked about every node type (not about instances of a definition): true allows, false or a reason refuses */
    allowType?: (type: string, context: { path: string; node: GraphId }) => boolean | string | null | undefined;
}
export interface GraphValidationIssue {
    severity: 'error' | 'warning';
    /** e.g. too-many-nodes, too-deep, value-too-deep, string-too-long, properties-too-large, document-too-large, bad-coordinate, bad-node, duplicate-node-id, bad-link, duplicate-link-id, dangling-link, bad-slot-reference, missing-link, dropped-field, type-refused, non-json-value, cycle */
    code: string;
    /** where, as a JSON path: "$.nodes[2].properties.text" */
    path: string;
    message: string;
    node?: GraphId;
    link?: GraphId;
    limit?: number;
    value?: number;
}
export interface GraphValidationReport {
    ok: boolean;
    repaired: boolean;
    issues: GraphValidationIssue[];
    counts: { nodes: number; links: number; groups: number; definitions: number; depth: number };
}
export interface GraphValidationResult {
    ok: boolean;
    /** the cleaned deep copy; null when not ok */
    data: Record<string, any> | null;
    report: GraphValidationReport;
}
/** the validated loader for untrusted graphs (pure JSON); LiteGraph.validateGraphData is its entry */
export declare const GraphLoader: {
    readonly DEFAULT_LIMITS: Readonly<GraphLoaderLimits>;
    /** limit -> [setting id, setting name] */
    readonly LIMIT_SETTINGS: Readonly<Record<keyof GraphLoaderLimits, readonly [string, string]>>;
    limits(): GraphLoaderLimits;
    defineSettings(settings: { has(id: string): boolean; define(def: object): unknown }): void;
    validate(data: unknown, options?: GraphValidationOptions): GraphValidationResult;
    /** a short text: errors first, at most `max` issues; empty for a clean report */
    formatReport(report: GraphValidationReport | null | undefined, max?: number): string;
    failure(code: string, message: string): GraphValidationReport;
};

/** document transforms between inline subgraphs and definitions (pure JSON) */
export declare const SubgraphDefs: {
    readonly IO_INPUT_NODE: -10;
    readonly IO_OUTPUT_NODE: -20;
    readonly IO_INPUT_BASE: number;
    readonly IO_OUTPUT_BASE: number;
    isInstanceData(node: unknown): boolean;
    linkObject(link: unknown[] | object): { id: GraphId; origin_id: GraphId; origin_slot: number; target_id: GraphId; target_slot: number; type: unknown; parentId?: number };
    canonical(definition: object): string;
    definitionOf(node: object, out?: Map<string, SubgraphDefinition>): SubgraphDefinition;
    materialize(definition: SubgraphDefinition, definitions: Map<string, SubgraphDefinition>, context?: { errors?: object[]; stack?: string[] }): object;
    collectDefinitions(doc: object, out?: Map<string, SubgraphDefinition>, warnings?: object[]): Map<string, SubgraphDefinition>;
    toInline(doc: object): { doc: object; definitions: Map<string, SubgraphDefinition>; errors: object[]; warnings: object[] };
    toDefinitions(doc: object, options?: { definitions?: Map<string, SubgraphDefinition> }): object;
    directDefinitionIds(data: object): Set<string>;
    findCycles(definitions: Map<string, SubgraphDefinition>): Set<string>;
};

/** The search entry of a node definition (see NodeSearch.entryFor). */
export interface NodeSearchValue { text: string; tokens: string[]; starts: number[]; joined: string; initials: string; mask: number; tokenMasks: number[] }
export interface NodeSearchSlot { index: number; name: string | null; type: string | number; grade: number }
/** Options of LGraphCanvas.showSearchBox. */
export interface NodeSearchBoxOptions {
    /** Text to search immediately when opening the dialog. */
    initialQuery?: string;
    /** connect the new node to this node's output `slot_from` */
    node_from?: LGraphNode | null;
    /** connect the new node to this node's input `slot_from` */
    node_to?: LGraphNode | null;
    slot_from?: number | string | { name?: string; slot_index?: number } | null;
    /** the dragged link's type (from an output; `takes …` chip) */
    type_filter_in?: string | number | false;
    /** the dragged link's type (from an input; `gives …` chip) */
    type_filter_out?: string | number | false;
    /** insert the node into this link */
    splice_link?: LLink | null;
    /** only nodes that connect (default LiteGraph.search_filter_enabled); otherwise they rank first */
    do_type_filter?: boolean;
    show_general_if_none_on_typefilter?: boolean;
    show_general_after_typefiltered?: boolean;
    show_all_if_empty?: boolean;
    show_all_on_open?: boolean;
    event?: MouseEvent;
}
/** The node search box (src/searchbox.js). */
export declare class NodeSearchBox {
    static readonly DEFAULTS: Readonly<NodeSearchBoxOptions>;
    static BROWSE_RECENT: number;
    static ROW_SLOTS: number;
    static open(canvas: LGraphCanvas, event?: MouseEvent | null, options?: NodeSearchBoxOptions): NodeSearchBox;
    constructor(canvas: LGraphCanvas, event?: MouseEvent | null, options?: NodeSearchBoxOptions);
    canvas: LGraphCanvas;
    options: NodeSearchBoxOptions;
    dialog: HTMLElement;
    input: HTMLInputElement;
    list: HTMLElement;
    /** rendered rows: results, categories (browsing), a host's names (onSearchBox), headers */
    rows: Array<{ kind: 'result' | 'category' | 'custom' | 'header'; name?: string; result?: NodeSearchResult; def?: NodeDefinition | null; path?: string; label?: string; element?: HTMLElement }>;
    selectedIndex: number;
    /** nodes added while the box stayed open (Shift+Enter) */
    inserted: LGraphNode[];
    readonly limit: number;
    readonly debounce: number;
    /** the connection contexts in force (chips, or the type lists) */
    contexts(): NodeSearchContext[];
    refresh(): void;
    move(step: number): void;
    selectRow(index: number): void;
    /** Tab: completes a prefix value or name, or enters the selected category; false when nothing to complete */
    complete(): boolean;
    enterCategory(path: string): void;
    leaveCategory(): void;
    toggleFavorite(index: number): boolean;
    choose(index: number, options?: { keepOpen?: boolean }): LGraphNode | null;
    /** adds the node for a row name (onSearchBoxSelection may handle it), connected, as one undo step */
    select(name: string, result?: NodeSearchResult | null, options?: { keepOpen?: boolean }): LGraphNode | null;
    close(restoreFocus?: boolean): void;
}
export interface NodeSearchContext { from: 'output' | 'input'; type: string | number; /** the node the link comes from (its category and pack earn a bonus) */ node?: { type: string } | null }
export type NodeSearchSortMode = 'relevance' | 'az' | 'category' | 'recent' | 'frequent';
export type NodeSearchGroupMode = 'none' | 'category' | 'pack';
export type NodeSearchFuzzy = 'off' | 'subsequence' | 'typo';
/** Usage read once per search (NodeSearchUsage.snapshot). */
export interface NodeSearchUsageSnapshot { now: number; remember: boolean; favorites: Set<string>; recent: Map<string, number>; recentLimit: number; frecency(type: string): number }
/** What the non-text ranking terms see (NodeSearch.rankState). */
export interface NodeSearchRankState {
    weights: Readonly<Record<string, number>>; now: number; query: NodeSearchQuery | null; context: NodeSearchContext | null;
    /** the definition of the node a link comes from */
    source: NodeDefinition | null;
    usage: NodeSearchUsageSnapshot;
    /** points of a primitive; 0 when LiteGraph.Search.CommonFirst is off */
    common: number;
    rankers: Array<{ id: string; rank(def: NodeDefinition, state: NodeSearchRankState): number; weight: number }>;
}
/** Favourites, recents (the palette's settings) and frecency counts (LiteGraph.Search.Usage); LiteGraph.nodeSearch.usage. */
export declare class NodeSearchUsage {
    static RECENT_LIMIT: number;
    static COUNT_LIMIT: number;
    /** default half-life of the frecency, in ms (14 days) */
    static HALF_LIFE: number;
    static readonly SETTINGS: Readonly<{ favorites: string; recent: string; counts: string; remember: string }>;
    constructor(settings?: () => SettingsRegistry | null);
    halfLife: number;
    /** calls `listener()` after favourites, recents or counts change through this store */
    subscribe(listener: () => void): () => void;
    /** false when LiteGraph.Search.RememberUsage is off */
    readonly remember: boolean;
    favorites(): string[];
    isFavorite(type: string): boolean;
    toggleFavorite(type: string, on?: boolean): boolean;
    /** newest first */
    recent(): string[];
    count(type: string): number;
    frecency(type: string, now?: number): number;
    /** false when nothing was recorded (RememberUsage off, or no type) */
    record(type: string, options?: { now?: number }): boolean;
    /** forgets recents and counts; `favorites: true` forgets the favourites too */
    clear(options?: { favorites?: boolean }): void;
    snapshot(now?: number): NodeSearchUsageSnapshot;
}
/** An item a search provider lists (NodeSearch.registerSearchProvider). */
export interface NodeSearchItem {
    id: string | number; title?: string;
    /** the node type it makes: the item inherits its definition, and is left out while the type is not registered */
    type?: string;
    description?: string; aliases?: string[]; tags?: string[]; keywords?: string[]; category?: string;
    /** its slots, when they differ from its node type's */
    inputs?: Array<{ name?: string; type?: string | number }>; outputs?: Array<{ name?: string; type?: string | number }>;
    [key: string]: unknown;
}
export interface NodeSearchProviderContext { graph?: LGraph | null; query?: NodeSearchQuery | null; context?: NodeSearchContext | null }
export interface NodeSearchInsertContext {
    graph: LGraph;
    pos?: number[];
    canvas?: LGraphCanvas;
    /** default true: one undo step */
    transact?: boolean;
    /** default true: record the usage */
    record?: boolean;
    /** call the provider's create method without adding the node or recording usage */
    detached?: boolean;
}
export interface NodeSearchProvider {
    id: string; kind?: string; title?: string;
    items(ctx: NodeSearchProviderContext): NodeSearchItem[];
    /** a node not yet in a graph */
    create?(item: NodeSearchItem, ctx: NodeSearchInsertContext): LGraphNode | null;
    /** adds the node itself at ctx.pos and returns it */
    insert?(item: NodeSearchItem, ctx: NodeSearchInsertContext): LGraphNode | null;
    enabled?(ctx: NodeSearchProviderContext): boolean;
}
export interface NodeSearchProviderEntry { provider: Required<Pick<NodeSearchProvider, 'id' | 'kind' | 'title'>> & NodeSearchProvider; item: NodeSearchItem; key: string; def: NodeDefinition }
export interface NodeSearchResult {
    /** "node", or the provider's kind ("preset", "subgraph", ...) */
    kind: string;
    /** the node type, or the provider item's key `provider:item` (also the usage key) */
    id: string;
    /** the node type (a provider item: the type it makes) */
    type: string; score: number; def: NodeDefinition;
    /** provider results: the provider id and the item */
    provider?: string; item?: NodeSearchItem;
    /** matched character ranges of the title */
    ranges: Array<[number, number]>;
    /** the definition's `common`, and the share of the words that match the node's own name (set while common nodes rank) */
    common?: number; named?: number;
    /** with a context: the slot to connect (index -1 when only its type is known), null in the "other" group */
    slot?: Readonly<NodeSearchSlot> | null;
    /** with several contexts: the slot for each (null where it does not connect) */
    slots?: Array<Readonly<NodeSearchSlot> | null>;
    /** with a context: "match" (typed), "generic" (wildcard) or "other" (fallback) */
    group?: 'match' | 'generic' | 'other';
    /** a favourite type */
    favorite: boolean;
}
export declare class NodeSearch {
    /** how much a synonym match counts against a direct match (0.6) */
    static SYNONYM_FACTOR: number;
    /** adds a group of words that mean the same in a search (merged with groups sharing a word) */
    static registerSynonyms(words: string[]): void;
    /** the other words of a word's synonym group, normalized */
    static synonymsOf(word: string): string[];
    /** the 0.18 prefixes; QUERY_PREFIXES lists every built-in */
    static FILTER_PREFIXES: string[];
    static readonly QUERY_PREFIXES: Readonly<Record<string, { describe: string; empty?: boolean; values?(): string[]; match(def: NodeDefinition, value: string, context: NodeSearchPrefixContext): boolean }>>;
    /** `is:` flags: favorite, recent, deprecated, experimental */
    static readonly QUERY_FLAGS: Readonly<Record<string, (def: NodeDefinition, context: NodeSearchPrefixContext) => boolean>>;
    static readonly QUERY_FLAG_ALIASES: Readonly<Record<string, string>>;
    /** the flag an `is:` value names (exact, alias or unique start), else null */
    static resolveFlag(value: string): string | null;
    /** grade of a slot type against the type at the other end: 3 exact, 2 member, 1.5 related (accepted by isValidConnection only), 1 wildcard, 0 none */
    static slotMatch(wanted: string | number, slotType: string | number, direction?: 'input' | 'output'): number;
    /** slotMatch, cached per pair while LiteGraph.isValidConnection stays the same */
    slotGrade(wanted: string | number, slotType: string | number, direction?: 'input' | 'output'): number;
    /** the best slot of a definition for a connection context (frozen, cached) */
    /** `probe: false` never constructs a node: a type whose slots nothing declares gets `unknown: true`; `"safe"` constructs only what `mayProbe` allows */
    contextMatch(def: NodeDefinition, context: NodeSearchContext, options?: { probe?: boolean | "safe" }): Readonly<{ grade: number; slot: Readonly<NodeSearchSlot> | null; unknown?: boolean }>;
    static groupOf(grade: number): 'match' | 'generic' | 'other';
    /** a pack's display title: its manifest title (LiteGraph.packs), else its id; null without a pack */
    static packTitle(pack: { id?: string; title?: string } | null | undefined): string | null;
    /** capabilities whose nodes a "safe" probe may construct: browser, dom, webgl */
    static PROBE_SAFE_CAPABILITIES: Set<string>;
    /** whether a probe may construct a node of this definition: `probe` true, false, or "safe" (every declared capability in PROBE_SAFE_CAPABILITIES) */
    static mayProbe(def: NodeDefinition, probe: boolean | "safe"): boolean;
    /** the probe mode of the setting LiteGraph.Search.ProbeSlots: "safe" (default), true ("all") or false ("off") */
    static probeSetting(): boolean | "safe";
    /** the best slot of a node instance for a connection context (highest grade, first on ties), or null */
    bestNodeSlot(node: { inputs?: Array<{ name?: string; type?: string | number }>; outputs?: Array<{ name?: string; type?: string | number }> }, context: NodeSearchContext): NodeSearchSlot | null;
    /** adds a `prefix:value` filter; built-ins cannot be replaced */
    registerQueryPrefix(prefix: string, spec: { describe?: string; match(def: NodeDefinition, value: string, context: NodeSearchPrefixContext): boolean; values?(): string[] }): () => void;
    listQueryPrefixes(): Array<{ prefix: string; describe: string; builtin: boolean; values: string[] | null }>;
    /** default weights: per field (title, type, aliases, tags, keywords, category, pack, description); points for `context` (per slot grade), `sameCategory`, `samePack`, `favorite`, `recent`, `frequent`, `common`; penalties `deprecated`, `experimental` */
    static readonly WEIGHTS: Readonly<Record<string, number>>;
    /** named weight sets: balanced, strict (no fuzzy, no habits), habit */
    static readonly PRESETS: Readonly<Record<string, Readonly<{ fuzzy?: NodeSearchFuzzy; weights: Readonly<Record<string, number>> }>>>;
    static readonly SORT_MODES: readonly NodeSearchSortMode[];
    /** tier scores: exact, firstWord, word, prefix, wordPrefix, initials, initialsPrefix, substring, typo, typo2, subsequence, orderBonus, sameValue */
    static readonly TIERS: Readonly<Record<string, number>>;
    constructor();
    /** favourites, recents and frecency */
    usage: NodeSearchUsage;
    /** tunes matching and ranking (null: back to the setting; a weight set to null drops its override); returns the options in force */
    configure(options?: { fuzzy?: NodeSearchFuzzy | null; preset?: string | null; weights?: Partial<Record<string, number | null>> | null; sort?: NodeSearchSortMode | null; halfLife?: number }): { fuzzy: NodeSearchFuzzy; preset: string; sort: NodeSearchSortMode; weights: Record<string, number>; halfLife: number };
    /** the fuzzy level in force: configure(), then the preset, then the setting LiteGraph.Search.Fuzzy, else "typo" */
    readonly fuzzy: NodeSearchFuzzy;
    /** configure(), then LiteGraph.Search.Weights, else "balanced" */
    readonly preset: string;
    /** defaults, then the preset, then configure() overrides */
    readonly weights: Readonly<Record<string, number>>;
    /** configure(), then LiteGraph.Search.Sort, else "relevance" */
    readonly sortMode: NodeSearchSortMode;
    readonly groupBy: NodeSearchGroupMode;
    /** adds a ranking term: `rank` returns points, times `weight` (default 1) */
    registerRanker(id: string, rank: (def: NodeDefinition, state: NodeSearchRankState) => number, options?: { weight?: number }): () => void;
    listRankers(): Array<{ id: string; weight: number }>;
    rankState(options?: { context?: NodeSearchContext | null; node?: { type: string } | null; query?: NodeSearchQuery | null; now?: number }): NodeSearchRankState;
    /** favourite, recent, frequency, source node, rankers, minus penalties */
    rankBonus(def: NodeDefinition, state?: NodeSearchRankState): number;
    /** sorts in place and returns the array */
    sortResults<T extends { type: string; id?: string; score: number; def?: NodeDefinition }>(results: T[], mode?: NodeSearchSortMode, state?: NodeSearchRankState | null): T[];
    /** Groups already sorted results, retaining match order within groups. */
    groupResults<T extends { def: NodeDefinition; kind?: string }>(results: T[], by?: NodeSearchGroupMode): { key: string; label: string; items: T[] }[];
    /** adds more kinds of results (built-ins: "presets", "subgraphs"); returns a disposer */
    registerSearchProvider(provider: NodeSearchProvider): () => void;
    /** `detachable`: the provider has `create`, so its items can be spliced into a link */
    listSearchProviders(): Array<{ id: string; kind: string; title: string; detachable: boolean }>;
    /** `provider:item` */
    static itemKey(providerId: string, itemId: string | number): string;
    providerItems(ctx?: NodeSearchProviderContext, which?: boolean | string[]): NodeSearchProviderEntry[];
    /** the item's search definition (its node type's, with the item's text and slots), or null */
    providerDefinition(provider: NodeSearchProvider, item: NodeSearchItem): NodeDefinition | null;
    resolveItem(key: string, ctx?: NodeSearchProviderContext): NodeSearchProviderEntry | null;
    /** inserts an item (key, providerItems entry, or provider search result); returns the node */
    insertItem(keyOrEntry: string | NodeSearchProviderEntry | NodeSearchResult, ctx: NodeSearchInsertContext): LGraphNode | null;
    /** applies registerSearchboxExtra data: properties, inputs/outputs ([name, type] pairs), title, json */
    static applyPresetData<T>(node: T, data?: { properties?: Record<string, unknown>; inputs?: Array<[string, string | number]>; outputs?: Array<[string, string | number]>; title?: string; json?: object } | null): T;
    /** the built-in provider over LiteGraph.searchbox_extras */
    static presetsProvider(): NodeSearchProvider;
    /** the built-in provider over the document's subgraph definitions (inserted linked) */
    static subgraphsProvider(): NodeSearchProvider;
    /** the cached search entry of a definition, rebuilt when the definition object changes */
    entryFor(def: NodeDefinition): { def: NodeDefinition; fields: Record<string, NodeSearchValue[]> };
    /** forgets cached entries (all, or one type) */
    invalidate(type?: string): void;
    /** null when a word matches nothing */
    scoreDefinition(def: NodeDefinition, query: Pick<NodeSearchQuery, "terms" | "phrases" | "tokens">): { score: number; ranges: Array<[number, number]> } | null;
    /** matchesFilters with slot types cached per slot-type registry version */
    matchesQueryFilters(def: NodeDefinition, query: NodeSearchQuery | NodeSearchQueryFilters, options?: { probe?: boolean | "safe" }): boolean;
    static normalize(text: string): string;
    static tokenize(text: string): string[];
    static editDistance(a: string, b: string, max?: number): number;
    static letterMask(text: string): number;
    /** `lift`: an `is:` flag that switches the filter off for that query */
    registerFilter(filter: { id: string; name?: string; predicate(def: NodeDefinition): boolean; enabled?(): boolean; lift?: string | null }): () => void;
    listFilters(): Array<{ id: string; name: string }>;
    passesFilters(def: NodeDefinition, query?: NodeSearchQuery): boolean;
    /**
     * The rule for what an editor offers here, shared by the search box, the palette, Add Node and the wire suggestions:
     * not hidden, passes the filters, runs in this host, belongs in the graph, allowed by the profile and host policy.
     */
    offering(context?: { graph?: LGraph | null; canvas?: LGraphCanvas | null; query?: NodeSearchQuery; anyGraph?: boolean }): (type: string | NodeDefinition) => boolean;
    offers(type: string | NodeDefinition, context?: { graph?: LGraph | null; canvas?: LGraphCanvas | null; query?: NodeSearchQuery; anyGraph?: boolean }): boolean;
    static parseQuery(text: string, search?: NodeSearch): Required<NodeSearchQuery>;
    static matchesFilters(def: NodeDefinition, query: NodeSearchQuery | NodeSearchQueryFilters): boolean;
    /** -1 when a word does not match */
    static score(def: NodeDefinition, query: Pick<NodeSearchQuery, "terms" | "phrases" | "tokens">): number;
    search(text: string | NodeSearchQuery, options?: {
        types?: string[]; limit?: number; applyFilters?: boolean;
        /** several contexts: every one must connect (splicing a node into a link) */
        context?: NodeSearchContext | NodeSearchContext[] | null;
        fallback?: boolean; sort?: NodeSearchSortMode; node?: { type: string } | null; now?: number; providers?: boolean | string[]; graph?: LGraph | null;
        /** "rank": keep the nodes that do not connect, last (group "other") */
        contextMode?: 'filter' | 'rank';
        /** false: drop wildcard-only matches */
        generic?: boolean;
        /** false: never construct a node to learn its slots */
        probe?: boolean | "safe";
        accept?(def: NodeDefinition): boolean;
    }): NodeSearchResult[];
    /** slots known without constructing a node: declared, else the registry (index -1), else null */
    knownSlots(def: NodeDefinition, options?: { probe?: boolean | "safe" }): { inputs: Array<{ index: number; name: string | null; type: string | number }> | null; outputs: Array<{ index: number; name: string | null; type: string | number }> | null };
}

/** How bad a diagnostic is (C4). */
export type DiagnosticSeverity = 'error' | 'warning' | 'info';
/** Entries per severity. */
export interface DiagnosticCounts { error: number; warning: number; info: number }
/** An action that removes a diagnostic's cause; `run` is absent in toJSON. */
export interface DiagnosticFix { label: string; run?: () => unknown }
/** What `graph.diagnostics.report` takes, and what a provider returns. */
export interface DiagnosticInput {
    code: string;
    message: string;
    /** default "warning" */
    severity?: DiagnosticSeverity;
    /** default "host"; a provider's entries take its source */
    source?: string;
    /** node path (LGraphNode.getPath); default the node's, or null for the whole document */
    path?: string | null;
    node?: LGraphNode | null;
    /** every node an aggregated entry names */
    nodes?: LGraphNode[];
    paths?: string[];
    /** tells apart entries with the same source, code and path */
    key?: string;
    fix?: DiagnosticFix;
    data?: unknown;
}
/** One call of a node, or one that was refused (kind "dropped", with its reason). Times in ms. */
export interface ExecutionTraceEntry {
    seq: number;
    kind: 'execute' | 'action' | 'dropped';
    /** see LGraphNode.getPath */
    path: string;
    title: string;
    type: string;
    /** the call scope it ran in; null under the legacy model */
    scope: number | string | null;
    /** 1: called by the step or the host; 2 and more: called by another node */
    depth: number;
    start: number;
    /** with the nodes it called */
    ms: number;
    /** without the nodes it called */
    selfMs: number;
    error: unknown;
    reason?: string;
    message?: string;
    /** with `trace.order`: grows in the order the calls began (`seq`: in which they ended) */
    order?: number;
    /** with `trace.order`, for an event: the action it called */
    action?: string;
    /** with `trace.values`: what the node was given and gave, as text taken at that moment */
    values?: { inputs: RecordedValue[]; outputs: RecordedValue[] | null; param: Omit<RecordedValue, 'name'> };
}
/** A value as it was when it was recorded. Values with names like passwords or keys show as dots. */
export interface RecordedValue {
    name: string;
    text: string;
    /** only for a number, a boolean, null, undefined or a text that was not cut */
    value?: unknown;
}
/** What one node did since the trace was cleared. */
export interface ExecutionTraceRow {
    path: string; title: string; type: string;
    executions: number; actions: number; dropped: number; errors: number;
    ms: number; selfMs: number; maxMs: number; lastMs: number;
}
/** Records which nodes of a document run, in what order, for how long and with what error. Costs nothing until start(). */
export declare class ExecutionTrace {
    static DEFAULT_LIMIT: number;
    /** `values`: characters kept of each value the calls were given and gave; 0 (default) keeps none */
    constructor(graph: LGraph, options?: { limit?: number; dropped?: boolean; copies?: boolean; values?: number });
    readonly graph: LGraph;
    dropped: boolean;
    /** characters kept of a value; 0: values are not recorded */
    values: number;
    /** true: entries also have `order`, the order in which the calls began */
    order: boolean;
    /** also record the graphs `graph.isRunningCopy` accepts */
    copies: boolean;
    /** the most entries kept; the summary counts all */
    limit: number;
    readonly recording: boolean;
    /** entries since the last clear, also those no longer kept */
    readonly total: number;
    /** changes with every entry, start, stop and clear */
    readonly version: number;
    start(): this;
    stop(): this;
    clear(): void;
    /** oldest first, in the order the calls ended */
    entries(): ExecutionTraceEntry[];
    /** one row per node, the highest first */
    summary(sort?: 'selfMs' | 'ms' | 'maxMs' | 'executions' | 'actions' | 'errors' | 'dropped'): ExecutionTraceRow[];
    toJSON(): { limit: number; total: number; summary: ExecutionTraceRow[]; entries: Array<Omit<ExecutionTraceEntry, 'error'> & { error: string | null }> };
}
/** What ExecutionDebugger.configure takes. */
export interface ExecutionDebuggerOptions {
    /** false keeps the breakpoints but stops nowhere */
    enabled?: boolean;
    /** what happens to events from outside while paused: "hold" (default), "run" or "drop" */
    events?: 'hold' | 'run' | 'drop';
    /** the most events that wait (1000); later ones are refused and counted in `lost` */
    heldEvents?: number;
    /** keep the values of "all" calls (default) or only at "breakpoints" */
    values?: 'all' | 'breakpoints';
    /** characters kept of a text or an object (200) */
    valueLength?: number;
    /** the most calls kept of what ran (1000) */
    calls?: number;
    /** values kept per watch (20) */
    watchValues?: number;
    /** also stop the copies `graph.isRunningCopy` accepts (true) */
    copies?: boolean;
}
export interface BreakpointCondition {
    /** the name of an input */
    input: string;
    is?: 'equals' | 'differs' | 'above' | 'below';
    value: unknown;
}
export interface BreakpointOptions {
    enabled?: boolean;
    /** stop only every Nth time */
    every?: number;
    /** keep the values in `hits` and do not stop */
    log?: boolean;
    when?: BreakpointCondition | null;
}
export interface Breakpoint extends Required<BreakpointOptions> {
    /** see LGraphNode.getPath */
    path: string;
    /** how often its node ran and the condition held */
    count: number;
}
/** What a node had when it reached a breakpoint. */
export interface BreakpointHit {
    path: string; title: string; type: string;
    kind: 'execute' | 'action';
    action: string | null;
    count: number;
    log: boolean;
    param: Omit<RecordedValue, 'name'>;
    inputs: RecordedValue[];
    /** null until the node has run */
    outputs: RecordedValue[] | null;
    properties: RecordedValue[];
    scope: number | string | null;
    /** the `order` of its call in `moment.calls` */
    order: number;
    /** the document or the copy it ran in */
    graph: LGraph | null;
}
/** What a pause is about. */
export interface DebugMoment {
    reason: 'breakpoint' | 'step' | 'pause';
    /** the first breakpoint reached, and all of them */
    hit: BreakpointHit | null;
    hits: BreakpointHit[];
    /** what ran since it last went on, in the order the calls began */
    calls: ExecutionTraceEntry[];
    graph: LGraph;
    /** false when the graph was not running, so nothing waits */
    paused: boolean;
}
export interface DebugWatch {
    path: string;
    side: 'input' | 'output';
    slot: string;
    /** equal values in a row are one, with their count */
    values: Array<{ text: string; value?: unknown; count: number }>;
}
/** What is stored of a debugger. */
export interface DebuggerData {
    breakpoints?: Array<{ path: string } & BreakpointOptions>;
    watches?: Array<{ path: string; side: 'input' | 'output'; slot: string }>;
}
/**
 * Breakpoints, pause and step for a document, also inside subgraphs and without a canvas. A breakpoint
 * keeps the values its node had, lets the event or step finish and pauses then, so order and results
 * stay those of a run without it. Costs nothing while there is no enabled breakpoint and no watch.
 */
export declare class ExecutionDebugger {
    static readonly EVENT_MODES: readonly string[];
    static readonly COMPARISONS: readonly string[];
    static readonly DEFAULTS: Readonly<Required<ExecutionDebuggerOptions>>;
    static MAX_HITS: number;
    constructor(graph: LGraph, options?: ExecutionDebuggerOptions);
    readonly graph: LGraph;
    readonly options: Required<ExecutionDebuggerOptions>;
    readonly events: LGraphEventTarget<{
        paused: DebugMoment; resumed: { graph: LGraph }; hit: BreakpointHit; changed: Record<string, never>; held: { count: number };
    }, ExecutionDebugger>;
    /** what it records while it watches */
    readonly trace: ExecutionTrace;
    /** null while the graph runs */
    readonly moment: DebugMoment | null;
    /** the last hits, also of breakpoints that only log */
    readonly hits: BreakpointHit[];
    /** the events that wait, the oldest first */
    readonly held: Array<{ path: string; title: string }>;
    /** events refused because too many waited, or because their node was gone */
    readonly lost: number;
    readonly version: number;
    /** true while it watches the document */
    readonly active: boolean;
    readonly paused: boolean;
    configure(options?: ExecutionDebuggerOptions): this;
    /** adds or changes a breakpoint on a node or its path */
    addBreakpoint(target: LGraphNode | string, options?: BreakpointOptions): Breakpoint;
    removeBreakpoint(target: LGraphNode | string): boolean;
    getBreakpoint(target: LGraphNode | string): Breakpoint | null;
    listBreakpoints(): Breakpoint[];
    /** keeps the last values of a slot, taken each time its node runs */
    addWatch(target: LGraphNode | string, side: 'input' | 'output', slot: string): string;
    removeWatch(target: LGraphNode | string, side: 'input' | 'output', slot: string): boolean;
    listWatches(): DebugWatch[];
    /** pauses now, or after the next step or event when nothing runs yet */
    pause(): boolean;
    /** goes on for the event that waits longest, else one step (`graph.debugStep` when the host gives one), and pauses again */
    step(): boolean;
    /** goes on; the waiting events run first, in order, until one of them stops again */
    resume(): boolean;
    /** ends debugging: nothing stays installed and a paused graph goes on; the breakpoints stay listed */
    detach(): void;
    attach(): this;
    /** removes all breakpoints and watches */
    clear(): this;
    /** the breakpoints and watches to store */
    toJSON(): Required<DebuggerData>;
    /** replaces them by stored ones */
    load(data: DebuggerData | null): this;
}
/** A stored diagnostic. */
export interface DiagnosticEntry extends DiagnosticInput {
    readonly id: number;
    severity: DiagnosticSeverity;
    source: string;
    path: string | null;
    node: LGraphNode | null;
    /** how many times it was reported since it appeared (a provider's entries: 1) */
    count: number;
}
/** Computes a source's entries; its result replaces them (an entry it stops returning is cleared). */
export type DiagnosticProvider = (graph: LGraph) => Iterable<DiagnosticInput>;
/**
 * The diagnostics store of a document (host runtime contract C4), `graph.diagnostics`. Fed by node-error,
 * event-dropped, load-report and dropped links (`load`), and by the providers `missing-nodes`, `execution`,
 * `capabilities` and `references`, rerun after document changes. Nothing is collected until it is first read.
 */
export declare class GraphDiagnostics {
    static readonly SEVERITIES: readonly DiagnosticSeverity[];
    static readonly BUILTIN_SOURCES: readonly string[];
    constructor(graph: LGraph);
    readonly graph: LGraph;
    readonly size: number;
    readonly counts: DiagnosticCounts;
    /** most severe first; path also matches an aggregated entry's paths */
    list(filter?: { source?: string; severity?: DiagnosticSeverity; path?: string | null; code?: string }): DiagnosticEntry[];
    [Symbol.iterator](): Iterator<DiagnosticEntry>;
    get(id: number): DiagnosticEntry | null;
    /** the entry's node, or its path resolved now */
    nodeOf(entry: DiagnosticEntry): LGraphNode | null;
    /** plain data: no nodes, a fix keeps its label */
    toJSON(): Array<Pick<DiagnosticEntry, 'id' | 'code' | 'severity' | 'source' | 'path' | 'message' | 'count'> & { paths?: string[]; key?: string; fix?: { label: string } }>;
    /** adds an entry or updates the same one (source, code, path, key), counting repeats */
    report(entry: DiagnosticInput): DiagnosticEntry;
    /** removes all entries, a source's, or a source's that match; returns how many */
    clear(source?: string, filter?: { path?: string | null; code?: string; key?: string; node?: LGraphNode }): number;
    remove(entry: DiagnosticEntry | { id: number }): boolean;
    /** sets (null: removes, with its entries) the provider of a source; runs it now */
    setProvider(source: string, provider: DiagnosticProvider | null): void;
    listProviders(): string[];
    /** reruns the providers, or one source's, for causes outside the document */
    refresh(source?: string): void;
    /** stops listening; the next graph.diagnostics read makes a new store */
    dispose(): void;
    static missingNodes(graph: LGraph): DiagnosticInput[];
    static execution(graph: LGraph): DiagnosticInput[];
    static capabilities(graph: LGraph): DiagnosticInput[];
}
