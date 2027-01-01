// Graphs of other node editors as an ES module over a core bundle (build/litegraph.interop.js imports
// build/litegraph.js; build/litegraph.interop.mini.js imports build/litegraph.mini.js).
// Loading it registers nothing: call registerInterop.
import type { LGraph, LGraphCanvas, LGraphGroup, LGraphNode, ExtensionDefinition } from "./litegraph.cjs";

/** 0 none, 1 view, 2 round trip */
export interface InteropSupport { import: number; export: number }
export interface InteropIssue { level: "error" | "warn" | "info"; code: string; message: string; node?: string }
export interface InteropPort {
    key: string;
    dir: "in" | "out";
    name: string;
    type: string | number;
    label?: string;
    /** the other editor lets several wires end here: one slot per wire */
    multi?: boolean;
}
export interface InteropNode {
    /** the other editor's id, unique in the text */
    key: string;
    type: string;
    title: string;
    pos: [number, number];
    /** in LiteGraph units */
    size?: [number, number];
    /** of the title bar */
    color?: string;
    /** the property whose text is shown in the node, as in a note */
    body?: string;
    ports: InteropPort[];
    /** the node's own settings, editable in the graph */
    properties?: Record<string, unknown>;
    /** the format's own data (JSON), handed back to `write` */
    raw?: unknown;
    disabled?: boolean;
    /** its data passes through unchanged */
    bypassed?: boolean;
    /** a point on a wire; becomes a reroute when one wire comes in */
    reroute?: boolean;
}
export interface InteropEdge {
    from: { node: string; port: string };
    to: { node: string; port: string };
    /** bends of the wire, from its source to its target; shown as reroutes */
    points?: Array<[number, number]>;
}
export interface InteropGroup { key: string; title: string; bounding: [number, number, number, number]; color?: string; raw?: unknown }
/** What a format reads: in memory only, never saved. */
export interface InteropGraph { nodes: InteropNode[]; edges?: InteropEdge[]; groups?: InteropGroup[] }

export interface InteropWriteNode {
    /** the id to write; a copied node gets a new one */
    key: string;
    /** the id it was read with */
    sourceKey: string;
    type: string;
    title: string;
    /** the title was changed in the graph */
    retitled: boolean;
    pos: [number, number];
    /** the position it was read with */
    original?: [number, number];
    /** the new size, when the node was read with one and it changed */
    resized?: [number, number];
    properties: Record<string, unknown>;
    disabled: boolean;
    bypassed: boolean;
    raw?: unknown;
    /** port keys */
    outputs: string[];
}
export interface InteropWriteGroup {
    key: string;
    sourceKey: string;
    title: string;
    retitled: boolean;
    bounding: [number, number, number, number];
    original?: [number, number, number, number];
    raw?: unknown;
}
export interface InteropWriteGraph { nodes: InteropWriteNode[]; edges: InteropEdge[]; groups: InteropWriteGroup[] }
export type InteropReporter = (level: InteropIssue["level"], code: string, message: string, node?: string) => void;

export interface InteropFormat {
    /** lower-case letters, digits and dashes; its node type is `interop/<id>` */
    id: string;
    title?: string;
    support?: InteropSupport;
    /** 0 to 1: how sure the format is that the text is its own; `json` is undefined when it is not JSON */
    detect(text: string, json: unknown): number;
    /** throw to refuse the text */
    parse(text: string, json: unknown, context: {
        issue: InteropReporter;
        keepSecrets: boolean;
        limits: { maxDocumentSize: number; maxNodes: number; maxDepth: number };
        /** what the palettes know about a type */
        lookup(type: string): InteropPaletteType | null;
    }): InteropGraph;
    write?(graph: InteropWriteGraph, context: { issue: InteropReporter; complete: boolean; lookup(type: string): InteropPaletteType | null }): string;
    /** a new id for a copied node; `taken` holds every id in use */
    newKey?(key: string, taken: ReadonlySet<string>): string;
    /** LiteGraph units per unit of the other editor */
    scale?: [number, number];
    /** Makes a node from a palette entry. `like(item)` gives the place `at` in the other editor's units, measured from a node or group that came from there; return it as `near`. */
    create?(entry: InteropPaletteType, context: {
        key: string; at: [number, number]; nodes: LGraphNode[]; groups: LGraphGroup[];
        like(item?: LGraphNode | LGraphGroup | null): { pos: [number, number]; drift: [number, number] };
    }): InteropNode & { near?: { drift: [number, number] } };
    /** LiteGraph opens these files itself: a dropped one is caught only on the canvas of a workbench */
    native?: boolean;
    /** where its users find a node list; shown in the workbench */
    hint?: string;
    /** of a saved file, without the dot; default "json" */
    extension?: string;
    /** A node's key is its place in the text, so it changes when the text is written: kept nodes do not remember their ports by it. */
    numbered?: boolean;
    /** The other editor's own list of nodes as a palette, or null when `json` is something else. */
    palette?(json: unknown): InteropPalette | null;
    /** Lines shown in a node without a `body`. Remembered until the graph changes. */
    summary?(node: LGraphNode): string;
    /** a CSS colour for its nodes */
    color?: string;
    /** What a node lacks to work. `has` tells whether the graph has a node with this key. */
    check?(item: Record<string, unknown>, entry: InteropPaletteType, has: (key: string) => boolean, lookup: (type: string) => InteropPaletteType | null, wired: (input: string) => boolean): Array<{ code: string; message: string }>;
    /** Makes a node's `raw` data independent of the place it came from, before it is kept. */
    detach?(raw: Record<string, any>): void;
    /** A setting of a node was edited; not called while a document loads. */
    changed?(node: LGraphNode, name: string, value: unknown): void;
}

/** One node type of another editor, as a palette describes it. */
export interface InteropPaletteType {
    /** what `Interop.create` takes: the type, or an id of its own for a kept entry */
    id: string;
    type: string;
    title: string;
    category: string;
    description: string;
    /** a CSS colour, or empty */
    color: string;
    inputs: number;
    outputs: number;
    /** holds shared settings and has no place in the flow */
    config: boolean;
    /** known, but not offered in the workbench's node list */
    hidden?: boolean;
    /** ref: the value is the id of a node of this type; optional: it may be empty; choices: the values it can have */
    fields: Record<string, { value?: unknown; ref?: string; required?: boolean; optional?: boolean; choices?: Array<string | number | boolean> }>;
    /** its ports, when the list knows their names and types */
    slots?: Array<InteropPort & { required?: boolean }>;
    /** names of the secrets the other editor asks for */
    credentials: string[];
    /** kept nodes, as text of their own editor */
    sample?: string;
    /** the ports of the sample's nodes, by node */
    ports?: Record<string, InteropPort[]>;
}
/** A host's list of nodes as plain data, made by tools/palette.mjs. */
export interface InteropPalette {
    litegraph_palette: 1;
    format: string;
    sources?: Array<{ name: string; version: string; license: string }>;
    types: Array<Partial<InteropPaletteType> & { type: string; module?: string }>;
    /** what could not be read when the list was made */
    problems?: string[];
}

export interface InteropReadResult {
    ok: boolean;
    format: string | null;
    foreign: InteropGraph | null;
    /** for insertFragment of a canvas or graph */
    fragment: object | null;
    issues: InteropIssue[];
    counts: { nodes: number; wires: number; groups: number; reroutes: number } | null;
}

export declare const Interop: {
    NODE_TYPE_PREFIX: "interop/";
    /** Adds a format and its node type; returns a function that removes the format. */
    registerFormat(format: InteropFormat): () => void;
    formats(): Array<{ id: string; title: string; support: InteropSupport; hint?: string; extension?: string }>;
    /** Adds a host's list of nodes; returns a function that removes it. Throws on data that is not a palette. */
    addPalette(palette: InteropPalette | string | object): () => void;
    /** A palette from its text, or from a list in the other editor's own form, such as ComfyUI's `/object_info`. Anything else comes back as it is. */
    readPalette(palette: InteropPalette | string | object): InteropPalette;
    /** The node types known for a format, by category and title. */
    paletteTypes(format: string): InteropPaletteType[];
    paletteType(format: string, type: string): InteropPaletteType | null;
    /** Calls the listener when formats or palettes change; returns a function that stops it. */
    onChange(listener: () => void): () => void;
    /** Creates a node from a palette, as one undo step. */
    create(target: LGraphCanvas | LGraph, format: string, type: string, options?: { pos?: ArrayLike<number>; select?: boolean }): { ok: boolean; node: LGraphNode | null; nodes?: LGraphNode[]; issues: InteropIssue[] };
    /** Turns nodes into a palette entry, without credentials and wires to other nodes. */
    keep(graph: LGraph, nodes: LGraphNode[], options?: { title?: string; category?: string; groups?: LGraphGroup[] }): { ok: boolean; format: string; entry: InteropPaletteType | null; issues: InteropIssue[] };
    /** The formats that recognise a text, best first. */
    detect(text: string, json?: unknown): Array<{ id: string; title: string; score: number }>;
    /** Reads a text without touching a graph. Credentials are removed unless keepSecrets (setting LiteGraph.Interop.KeepSecrets). */
    read(text: string, options?: { format?: string | null; keepSecrets?: boolean }): InteropReadResult;
    /** Adds a text, or a read result, to the graph a canvas shows, as one undo step. */
    insert(canvas: LGraphCanvas, text: string | InteropReadResult, options?: {
        format?: string | null; pos?: ArrayLike<number>; select?: boolean; keepSecrets?: boolean;
        /** what the user does, for a host policy (default "paste") */
        action?: 'paste' | 'drop' | 'import';
    }): InteropReadResult & { nodes: LGraphNode[]; inserted: boolean };
    /** Adds a text, or a read result, to a graph without a canvas. Without `pos` it keeps its places. */
    load(graph: LGraph, text: string | InteropReadResult, options?: {
        format?: string | null; pos?: ArrayLike<number> | null; keepSecrets?: boolean;
        /** for a host policy (default "import") */
        action?: 'paste' | 'drop' | 'import' | 'create';
    }): InteropReadResult & { nodes: LGraphNode[]; inserted: boolean };
    /** The formats with nodes in the graph that can be written. */
    writable(graph: LGraph): Array<{ id: string; title: string; count: number }>;
    /** Writes nodes of a format back to its text (default: the whole graph). `complete`: a file the other editor opens or runs, not nodes to paste into one. `verify`: reads the text again and reports missing nodes or wires. */
    write(graph: LGraph, options: { format: string; nodes?: LGraphNode[]; groups?: LGraphGroup[]; complete?: boolean; verify?: boolean }): { ok: boolean; text: string; issues: InteropIssue[] };
};
/** The "Paste from another editor" dialog; null without a DOM. `name` is the file the text came from: the dialog then also offers to replace the graph. */
export declare function showInteropImport(canvas: LGraphCanvas, options?: { text?: string; pos?: ArrayLike<number>; name?: string }): HTMLElement | null;
/** The "Copy as …" dialog for the selected nodes of a format, or the whole graph. A `node` outside the selection is written alone. */
export declare function showInteropExport(canvas: LGraphCanvas, format: string, options?: { node?: LGraphNode | null }): HTMLElement | null;
/** Is this a node of another editor? */
export declare function isInteropNode(node: unknown): boolean;
/** What the other editor stored for a node, with its settings as they are now. */
export declare function interopSourceText(node: LGraphNode): string;
/** Copies the selected nodes of a format, or all, to the system clipboard as that editor's text; call it inside a click. */
export declare function copyInteropText(canvas: LGraphCanvas, format: string): Promise<{ ok: boolean; copied: boolean; count: number; text: string; issues: InteropIssue[] }>;
/** A node list the workbench can switch on. `types`: what it knows, to offer it for a graph that needs it. */
export interface InteropPack {
    id: string;
    title: string;
    description?: string;
    /** default: "node-red" */
    format?: string;
    types?: string[];
    load(): InteropPalette | string | Promise<InteropPalette | string>;
}
/** Where the workbench keeps node lists the user loads from files. They can be several megabytes. */
export interface InteropListStore {
    load(): Array<{ name: string; palette: InteropPalette }> | Promise<Array<{ name: string; palette: InteropPalette }>>;
    save(lists: Array<{ name: string; palette: InteropPalette }>): void | Promise<void>;
}
/** An editor for another host's graphs around a canvas: toolbar, node list and inspector, each in an element you give. */
export declare class InteropWorkbench {
    constructor(canvas: LGraphCanvas, options?: { toolbar?: HTMLElement | null; palette?: HTMLElement | null; inspector?: HTMLElement | null; format?: string | null; packs?: InteropPack[]; kept?: { load(): string | null; save(text: string): void } | null; lists?: InteropListStore | null });
    readonly canvas: LGraphCanvas;
    format: string;
    tab: "node" | "source" | "report";
    query: string;
    issues: InteropIssue[];
    /** the one selected node of another editor */
    readonly node: LGraphNode | null;
    setFormat(id: string): void;
    create(type: string, pos?: ArrayLike<number> | null): LGraphNode | null;
    /** the name of the file opened last, used again on saving */
    fileName: string;
    /** the ids of the node lists that are on */
    readonly activePacks: string[];
    /** those switched on, also while they load */
    readonly wantedPacks: string[];
    setPack(id: string, on: boolean): Promise<void>;
    /** Keeps the selected nodes as one entry of the node list. */
    keep(title?: string): InteropPaletteType | null;
    forget(id: string): void;
    /** Takes away a node list the user loaded from a file. */
    removeList(name: string): void;
    /** Copies the selected nodes, or all, as the other editor's text; call it inside a click. */
    copy(): Promise<{ ok: boolean; copied: boolean; count: number; text: string; issues: InteropIssue[] }>;
    /** The whole graph as a file for the other editor. */
    exportFile(): { ok: boolean; text: string; issues: InteropIssue[] };
    dispose(): void;
}
/** What the other editor stored for a node. */
export declare function showInteropSource(canvas: LGraphCanvas, node: LGraphNode): HTMLElement | null;

/** The shared part: node menu, canvas menu, commands and settings. */
export declare const interopExtension: ExtensionDefinition;
/** An extension that turns one format on and off. */
export declare function interopFormatExtension(format: InteropFormat): ExtensionDefinition;
export declare const unrealFormat: InteropFormat;
export declare const interopUnrealExtension: ExtensionDefinition;
export declare const nodeRedFormat: InteropFormat;
export declare const interopNodeRedExtension: ExtensionDefinition;
export declare const reteFormat: InteropFormat;
export declare const interopReteExtension: ExtensionDefinition;
export declare const drawflowFormat: InteropFormat;
export declare const interopDrawflowExtension: ExtensionDefinition;
export declare const baklavaFormat: InteropFormat;
export declare const interopBaklavaExtension: ExtensionDefinition;
export declare const jsonCanvasFormat: InteropFormat;
export declare const interopJsonCanvasExtension: ExtensionDefinition;
export declare const n8nFormat: InteropFormat;
export declare const interopN8nExtension: ExtensionDefinition;
export declare const fbpFormat: InteropFormat;
export declare const interopFbpExtension: ExtensionDefinition;
/** Behaviour graphs of glTF files (KHR_interactivity). */
export declare const khrInteractivityFormat: InteropFormat;
export declare const interopKhrInteractivityExtension: ExtensionDefinition;
/** The operations of the KHR_interactivity specification as a node list, for `Interop.addPalette`. */
export declare function khrInteractivityPalette(): InteropPalette;
export declare const comfyUIFormat: InteropFormat;
export declare const interopComfyUIExtension: ExtensionDefinition;

/** A node or edge as React Flow stores it, with the tool's own fields. */
export interface ReactFlowNode { id: string; type?: string; position?: { x: number; y: number }; data?: any; [key: string]: any }
export interface ReactFlowEdge { id?: string; source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null; data?: any; [key: string]: any }
export interface ReactFlowPort { key: string; dir: "in" | "out"; name?: string; type?: string | number; label?: string; multi?: boolean }
/** What a tool built on React Flow does its own way. Everything but `id` and `title` has a default: React Flow's. */
export interface ReactFlowProfile {
    id: string;
    title: string;
    /** the detection score of a file with a node this profile knows (React Flow itself: 0.6) */
    certainty?: number;
    /** LiteGraph units per pixel */
    scale?: [number, number];
    newKey?(key: string): string;
    /** is this node one of the tool's? One is enough to recognise a file */
    knows?(node: ReactFlowNode): boolean;
    type?(node: ReactFlowNode): string;
    name?(node: ReactFlowNode): string;
    /** writes a new title; false when the node has none */
    rename?(node: ReactFlowNode, title: string): boolean | void;
    /** the ports a node states; `used` are the port keys its wires name */
    ports?(node: ReactFlowNode, used: { in: Set<string>; out: Set<string> }): ReactFlowPort[];
    /** the ports to show on a side that has none */
    fallback?(node: ReactFlowNode): { in: boolean; out: boolean; guessed: boolean };
    sourcePort?(edge: ReactFlowEdge, node: ReactFlowNode): string;
    targetPort?(edge: ReactFlowEdge, node: ReactFlowNode): string;
    /** the settings to edit as properties, and writing them back */
    settings?(node: ReactFlowNode): Record<string, unknown>;
    apply?(node: ReactFlowNode, settings: Record<string, unknown>, unknown: (key: string) => void): void;
    /** empties credentials; returns the names of the fields */
    dropSecrets?(node: ReactFlowNode): string[];
    /** a copied node: `ids` pairs the old and new ids of everything copied with it */
    copied?(node: ReactFlowNode, change: { from: string; to: string; ids: [string, string][] }): void;
    rehandle?(handle: any, change: { from: string; to: string }): any;
    /** completes a wire: drawn here (`fresh`), or with new ids at its ends */
    connect?(edge: ReactFlowEdge, ends: { source: ReactFlowNode; target: ReactFlowNode; from: string; to: string; fresh: boolean }): void;
    /** the wires into a port changed: node ids now and before */
    rewired?(node: ReactFlowNode, port: string, change: { sources: string[]; before: string[] }): void;
}
/** A format for a tool built on React Flow; without a profile, React Flow itself. */
export declare function reactFlowFormat(profile?: ReactFlowProfile): InteropFormat;
export declare const interopReactFlowExtension: ExtensionDefinition;
export declare const interopLangflowExtension: ExtensionDefinition;
export declare const interopFlowiseExtension: ExtensionDefinition;
/** Places for nodes whose file has none: a column after the last node that feeds them. For a format of your own. */
export declare function interopLayout(keys: string[], edges: { from: { node: string }; to: { node: string } }[], options: { top?: number; width: number; height: (key: string) => number }): Map<string, [number, number]>;
/** The formats this module brings. */
export declare const INTEROP_EXTENSIONS: ExtensionDefinition[];
/** Registers the shared part and the formats ("unreal", "node-red", "react-flow", "langflow", "flowise", "rete", "drawflow", "baklava", "json-canvas", "n8n", "fbp", "khr-interactivity", "comfyui"): all, `only` some, or all `except` some. Returns the ids it registered; unknown ids throw. */
export declare function registerInterop(options?: { only?: string[]; except?: string[]; canvas?: LGraphCanvas | null }): string[];
