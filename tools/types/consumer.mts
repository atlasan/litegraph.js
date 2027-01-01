import DefaultLibraryManager, {
    LiteGraph, LiteGraphClass, LGraph, LGraphNode, Subgraph, LibraryManager, LGShaderContext,
    CallbackHandler, ContextMenu, CurveEditor, isBrowser, getRuntime, GraphLoader,
    type SerializedLLink,
    type WebRTCNode, type WebSocketClientNode, type RemoteObjectDecoder, type GamepadInputConstructor,
} from '@litegraph/litegraph';
import { LGraph as NodeGraph } from '@litegraph/litegraph/node';
import { registerBundledExtensions, BUNDLED_EXTENSIONS, quickNodeKeys } from '@litegraph/litegraph/extensions';
import { compileGraph, createCompiledStepper, type CompiledForm } from '@litegraph/litegraph/compile';
import { registerInterop, reactFlowFormat, drawflowFormat, reteFormat, n8nFormat, fbpFormat, khrInteractivityPalette, comfyUIFormat, Interop, InteropWorkbench, interopSourceText, copyInteropText, type InteropPack, type InteropPaletteType, type InteropReadResult } from '@litegraph/litegraph/interop';
import HeadlessLibraryManager, { LiteGraph as HeadlessLiteGraph, LGraph as HeadlessGraph, GraphLoader as HeadlessLoader } from '@litegraph/litegraph/headless';

class Scale extends LGraphNode {
    constructor() {
        super('Scale');
        this.addInput('value', 'number');
        this.addOutput('result', 'number');
        this.addProperty('factor', 2);
        this.mode = LiteGraph.ON_REQUEST;
    }
    onExecute() { this.setOutputData('result', this.getInputData<number>('value') * this.properties.factor); }
    async onStop() { await Promise.resolve(); }
    async onRemoved() { await Promise.resolve(); }
}
LiteGraph.registerNodeType('typed/scale', Scale);
const Multiply = LiteGraph.defineNodeType('typed/multiply', {
    display_name: 'Multiply',
    properties: { A: { default: 1, type: 'number' } },
    inputs: [{ name: 'A', type: 'number', property: 'A' }, { name: 'extra', type: 0, optional: true }],
    outputs: [{ name: 'Product', type: 'number' }],
}, { onExecute() { this.setOutputData(0, this.getInputOrProperty('A') * 2); } });
const multiplied: LGraphNode = new Multiply();
const differences: string[] = LiteGraph.checkNodeDefinition('typed/multiply');
const factorDefault: unknown = LiteGraph.getNodeDefinition('typed/multiply')?.properties?.A.default;
void [multiplied, differences, factorDefault];
const graph = new LGraph();
const node = LiteGraph.createNode<Scale>('typed/scale', 'Typed scale');
if (!node) throw new Error('Unregistered type');
graph.add(node, false, { doProcessChange: false });
await graph.whenReady();
node.registerCallbackHandler('onStop', async (_info) => { await Promise.resolve(); });
node.actionDo('go', { value: 1 }, { action_call: 'typed-call' });
node.doExecute();
graph.runStep(2, true, 1);
await graph.stopAsync();
await graph.removeAsync(node);
await graph.clearAsync();
const nodeGraph: LGraph = new NodeGraph();
const sub: Subgraph = LiteGraph.createNode<Subgraph>('graph/subgraph')!;
await sub.subgraph.whenReady();
const manager: LibraryManager = LiteGraph.LibraryManager;
manager.registerLibrary({ key: 'fixture', globalObject: 'Fixture', defaultExport: 'Client', server: { npm: 'fixture' } });
await manager.loadLibrary('fixture');
const constructor: typeof LibraryManager = DefaultLibraryManager;
const singleton: LiteGraphClass = LiteGraph;
const callback = new CallbackHandler(graph);
callback.registerCallbackHandler('event', () => null);
const link: SerializedLLink = ['uuid', 'source', 0, 'target', 1, 'number'];
void [isBrowser(), getRuntime(), new constructor(), singleton, callback, link, ContextMenu, CurveEditor, nodeGraph];
// @ts-expect-error Unknown execution mode.
node.mode = 99;
// @ts-expect-error Missing library key.
manager.registerLibrary({ server: { npm: 'fixture' } });

import { LGraph as CoreGraph } from '@litegraph/litegraph/core';
const coreGraph: LGraph = new CoreGraph();
void coreGraph.clearAsync();

import nodeDefault from '@litegraph/litegraph/node';
const nodeSingleton: LiteGraphClass = nodeDefault.LiteGraph;
void nodeSingleton;

// typed events
{
    const graph = new LGraph();
    const off = graph.events.on("node-added", (event) => { const id: string | number = event.detail.node.id; void id; });
    graph.events.on("changed", (event) => { const revision: number = event.detail.revision; void revision; });
    graph.events.on("configuring", (event) => event.preventDefault());
    graph.events.on("group-added", (event) => { const title: string = event.detail.group.title; void title; }, { priority: 1 });
    graph.events.on("*", (event) => { void event.type; });
    LiteGraph.events.on("node-type-registered", (event) => { const type: string = event.detail.type; void type; });
    const offHook: () => boolean = graph.onHook("onNodeAdded", (info, node: LGraphNode) => { void info.id; void node; }, { priority: 1, once: true });
    const vetoed: boolean = CallbackHandler.is(graph.processCallbackHandlers("onNodeAdded", {}), false);
    const handled: boolean = CallbackHandler.handledAt("onMouseDown", graph.processCallbackHandlers("onMouseDown", {}), CallbackHandler.valueOf);
    const strictId: "LiteGraph.Hooks.StrictHandled" = CallbackHandler.STRICT_HANDLED;
    void offHook; void vetoed; void handled; void strictId; void CallbackHandler.strictHandled();
    off();
    const committed: boolean = graph.commitTransaction();
    const result: number = graph.transact("label", () => 1);
    void committed; void result;
}

// typed hook names: arguments are inferred per host; unknown names still compile
{
    const graph = new LGraph();
    const node = new LGraphNode('typed hooks');
    graph.onHook("onNodeAdded", (info, added) => { const title: string = added.title; void title; void info; });
    node.onHook("onConnectInput", (_info, slot, _type, _output, origin) => { const index: number = slot; void index; void origin.id; return false; });
    node.registerCallbackHandler("onPropertyChanged", (_info, name, value) => { void name.length; void value; });
    LiteGraph.onHook("onNodeTypeRegistered", (_info, type) => { void type.toUpperCase(); });
    node.onHook("onMyCustomHook", (_info, anything) => { void anything; });
    // @ts-expect-error onNodeAdded passes a node, which has no such member
    graph.onHook("onNodeAdded", (_info, added) => added.notAMember);
    const previous = LiteGraph.setDispatchTap((record) => { const ms: number = record.ms; void ms; void record.phase; });
    LiteGraph.setDispatchTap(previous);
}


// HMD first pass: the public starter and glyph-slot contracts compile for consumers.
const starterEntries = LiteGraph.palette.starterPreview({ pack: 'litegraph/basic', category: 'basic' });
const starterReason: string | undefined = starterEntries[0]?.reason;
const glyphLabel: string = LiteGraph.getSlotLabel(node, { name: 'enabled', type: 'boolean', label_icon: '◉', label_mode: 'icon' });
void starterReason; void glyphLabel;

// validated loader (X-04): untrusted documents are checked before anything is constructed.
const checked = LiteGraph.validateGraphData({ nodes: [] }, { repair: true, limits: { maxNodes: 100 }, allowType: (type) => type !== 'sys/runCommand' || 'refused' });
const firstIssue: string | undefined = checked.report.issues[0]?.code;
const loaded = new LGraph().configureValidated(checked.data ?? {}, { source: 'drop' });
const loadedOk: boolean = loaded.ok && !loaded.error;
const loaderSummary: string = GraphLoader.formatReport(loaded.report);
new LGraph().events.on('load-report', (event) => { const refused: boolean = !event.detail.ok; void refused; });
void firstIssue; void loadedOk; void loaderSummary; void GraphLoader.DEFAULT_LIMITS.maxNodes;

// Node-specific host adapters are instance interfaces, not runtime constructors.
{
    const socket = LiteGraph.createNode<WebSocketClientNode>('network/websocket')!;
    const decode: RemoteObjectDecoder = data => {
        if (typeof data.value !== 'number') throw new TypeError('Expected a number');
        return { value: data.value };
    };
    const dispose: () => void = socket.registerObjectDecoder('Packet', decode);
    dispose();
    const peer = LiteGraph.createNode<WebRTCNode>('network/webrtc')!;
    const task: Promise<void> = peer.handleOffer('{"type":"offer","sdp":"fixture"}');
    const answerTask: Promise<void> = peer.applyDescription('{"type":"answer","sdp":"fixture"}', 'answer');
    peer.setupDataChannel();
    peer.setupDataChannel(peer.dataChannel);
    void task; void answerTask;
    // @ts-expect-error A document/string is not an executable host decoder.
    socket.registerObjectDecoder('Packet', 'return value');
    // @ts-expect-error Signaling descriptions are offers or answers.
    peer.applyDescription('{}', 'response');
}

// Historical Gamepad metadata is reached through the registered node type.
{
    const gamepad = LiteGraph.getNodeType('input/gamepad') as GamepadInputConstructor;
    const home: string = gamepad.buttons[12];
    const button: number = gamepad.mapping[gamepad.mapping_array[0]];
    const hat: number = gamepad.UP | gamepad.LEFT;
    const neutral: Float32Array = gamepad.zero;
    void home; void button; void hat; void neutral;
}

// Host codegen remains usable without native rendering; ownership cleanup is explicit.
{
    const context = new LGShaderContext();
    context.addFunction('helper', 'float helper(float v) { return v; }', {fs: true});
    const released: void = context.dispose();
    void released;
}

const semanticGraph = new LGraph();
semanticGraph.unmarkedCompatibilityProfile = 'legacy';
semanticGraph.compatibilityResolver = request => request.profiles.includes('current') ? 'current' : null;
semanticGraph.configure({nodes: [], links: []}, false, {compatibilityProfile: 'current'});
const semanticProfile: 'legacy' | 'current' = semanticGraph.getCompatibilityProfile();
const semanticCopy = LGraph.prepareCompatibility({nodes: [], links: []}, {compatibilityProfile: 'legacy'});
void semanticProfile; void semanticCopy;
// @ts-expect-error Unknown compatibility profiles must not compile.
semanticGraph.configure({}, false, {compatibilityProfile: 'automatic'});

// the extensions module: pick extensions, read the quick node keys
const extensionNames: string[] = registerBundledExtensions({ except: ['litegraph.graph_status'] });
const firstExtension: string = BUNDLED_EXTENSIONS[0].name;
const quickKeys: Record<string, string> = quickNodeKeys(null);
void extensionNames; void firstExtension; void quickKeys;

// the headless entry: load a saved graph and step it on a host clock; canvas-side members may be null
{
    const headless = new HeadlessGraph();
    const loaded = headless.configureValidated({ nodes: [], links: [] }, { source: 'typed' });
    let now = 0;
    headless.setClock({ now: () => now });
    now += 125;
    const running: boolean = headless.step();
    const canvasClass = HeadlessLiteGraph.LGraphCanvas;
    // @ts-expect-error LGraphCanvas may be null in a headless bundle
    new canvasClass(document.createElement('canvas'), headless);
    if (canvasClass) new canvasClass(document.createElement('canvas'), headless);
    const sameGraph: LGraph = headless;
    const coreGraph: LGraph = new CoreGraph();
    void [loaded, running, sameGraph, coreGraph, HeadlessLoader, new HeadlessLibraryManager()];
}

// the compile entry: a node type with its compiled form, a plan and a stepper
{
    class Twice extends LGraphNode {
        static def = {
            compile: { closure: (_node, io) => { const a = io.in(0), out = io.out(0); return (v) => { v[out] = v[a] * 2; }; } } satisfies CompiledForm<Twice>,
        };
    }
    const graph = new LGraph();
    const plan = compileGraph(graph);
    if (plan.ok) { plan.step(0.5); const value: unknown = plan.value(1, 0); plan.flush(); void value; }
    // @ts-expect-error a refused graph has no step
    else plan.step(0.5);
    void graph.start(0, { rate: 'auto' });
    const stepRate: number | 'max' | null = graph.setStepRate(60) ?? graph.step_rate;
    void [stepRate, LiteGraph.StepPacer.RATES.length, LiteGraph.StepPacer.rateFor(graph)];
    // @ts-expect-error not a rate
    void graph.start(0, { rate: 'fast' });
    createCompiledStepper(graph, { include: ['math/'], exclude: { packs: 'mine', nodes: [3, '3:7'] } });
    createCompiledStepper(graph, { include: (node) => node.id === 1 });
    // @ts-expect-error unknown key
    createCompiledStepper(graph, { include: { type: 'math/' } });
    const stepper = createCompiledStepper(graph, { mixed: true, onChange: ({ mode, compiled, compiledNodes, issues }) => void [mode === 'mixed', compiled, compiledNodes, issues.length] });
    const mode: 'compiled' | 'mixed' | 'engine' = stepper.mode;
    void [mode, stepper.runs(1)];
    const running: boolean = stepper.step({ dt: 0.1 });
    void [Twice, running];
}
// graphs of other node editors: pick formats, add one, read and write
const interopIds: string[] = registerInterop({ only: ['node-red'] });
const removeFormat: () => void = Interop.registerFormat({
    id: 'my-tool',
    detect: (_text, json) => (json ? 1 : 0),
    parse: (_text, _json, { issue }) => { issue('info', 'code', 'message'); return { nodes: [{ key: 'a', type: 't', title: 'T', pos: [0, 0], ports: [] }] }; },
    write: (foreign) => JSON.stringify(foreign.nodes.map((node) => node.sourceKey)),
});
const removeTool: () => void = Interop.registerFormat(reactFlowFormat({ id: 'my-tool', title: 'My tool', knows: (item) => !!item.data?.mine, ports: () => [{ key: 'a', dir: 'in' }] }));
void removeTool;
const nextId: string | undefined = drawflowFormat.newKey?.('1', new Set(['1']));
const nextName: string | undefined = n8nFormat.newKey?.('Fetch', new Set(['Fetch']));
const nextProcess: string | undefined = fbpFormat.newKey?.('Read', new Set(['Read']));
void nextName;
const removeOperations: () => void = Interop.addPalette(khrInteractivityPalette());
removeOperations();
void nextProcess;
void [nextId, reteFormat.id];
const interopLoaded: boolean = Interop.load(new LGraph(), '[]', { format: 'node-red', pos: [0, 0] }).inserted;
void interopLoaded;
declare const interopCanvas: Parameters<typeof Interop.insert>[0];
const stopPasteKeys: () => void = interopCanvas.addPasteKeyHandler((event, on) => event.ctrlKey && !!on.graph);
interopCanvas.events.on('graph-text-dropped', (event) => { if (event.detail.name.endsWith('.txt')) event.preventDefault(); });
void stopPasteKeys;
const interopRead: InteropReadResult = Interop.read('[]');
void [interopIds, removeFormat, interopRead.issues[0]?.level];
// nodes of another editor created here
const removePalette: () => void = Interop.addPalette({ litegraph_palette: 1, format: 'node-red', types: [{ type: 'debug', inputs: 1, fields: { name: { value: '' } } }] });
const interopTypes: InteropPaletteType[] = Interop.paletteTypes('node-red');
const interopMade = Interop.create(new LGraph(), 'node-red', 'debug', { pos: [0, 0] });
if (interopMade.node) interopSourceText(interopMade.node);
const workbench = new InteropWorkbench(interopCanvas as unknown as ConstructorParameters<typeof InteropWorkbench>[0], { toolbar: null, format: 'node-red' });
const interopPack: InteropPack = { id: 'mine', title: 'Mine', types: ['debug'], load: async () => ({ litegraph_palette: 1, format: 'node-red', types: [] }) };
new InteropWorkbench(interopCanvas as unknown as ConstructorParameters<typeof InteropWorkbench>[0], { packs: [interopPack], kept: { load: () => null, save: (text) => void text.length }, lists: { load: async () => [], save: (lists) => void lists.length } }).dispose();
const interopComfy: InteropPaletteType[] = Interop.paletteTypes(Interop.readPalette({}).format);
void [interopComfy[0]?.slots?.[0]?.required, interopComfy[0]?.fields.seed?.choices, comfyUIFormat.hint];
const interopKept: InteropPaletteType | null = Interop.keep(new LGraph(), [], { title: 'Mine', category: 'kept' }).entry;
void [interopKept, workbench.setPack('mine', true), workbench.activePacks, workbench.keep('Mine')?.id, copyInteropText(workbench.canvas, 'node-red').then(({ copied, count }) => copied && count)];
workbench.setFormat('node-red');
workbench.dispose();
void [removePalette, interopTypes, Interop.write(new LGraph(), { format: 'node-red', complete: true, verify: true }).text];

// a pack's own operator node, and one that builds on a built-in family
const distances = new LiteGraph.OperatorFamily({
    straight: { run: Math.hypot, label: "Straight line", aliases: ["euclidean"], call: true },
    blocks: (a: number, b: number) => Math.abs(a) + Math.abs(b),
}, { unknown: (a: number) => a });
class Distance extends LiteGraph.OperatorNode {
    static operators = distances.extend({ widest: Math.max });
    static operatorLabel = "how";
    static def = {
        display_name: "Distance",
        keywords: distances.words(),
        properties: { A: 3, B: 4, OP: distances.property("straight") },
        inputs: [{ name: "A", type: "number", property: "A" }, { name: "B", type: "number", property: "B" }],
        outputs: [{ name: "distance", type: "number" }],
    };
    onDrawBackground(ctx: CanvasRenderingContext2D): void { this.drawOperator(ctx); }
}
LiteGraph.registerNodeType("acme/distance", Distance);
// @ts-expect-error an operator needs a run function
new LiteGraph.OperatorFamily({ blocks: { label: "City blocks" } });

// a host's scene objects as references, brought by its pack and gone with it
interface Scene { objects: Map<string, { name: string }> }
const removeScenePack: () => void = LiteGraph.packs.register({ id: "scene", version: "1.0.0" }, (ctx) => {
    ctx.registerReferenceKind<string, Scene>("scene-object", {
        validate: (id, scene) => scene?.objects.has(id) || { message: `no object ${id}`, severity: "error" },
        resolve: (id, scene) => scene?.objects.get(id),
        describe: (id, scene) => scene?.objects.get(id)?.name,
    });
    ctx.registerPhase("late-update", { order: 20 });
    ctx.registerLinkRouter("scene-router", { path() {}, point: () => [0, 0] } as unknown as Parameters<typeof LiteGraph.linkRouters.register>[1]);
    const early: () => void = ctx.track(() => {});
    early();
    // @ts-expect-error a reference kind's functions are functions
    ctx.registerReferenceKind("broken", { validate: "yes" });
});
const sceneGraph = new LGraph();
sceneGraph.events.on("fragment-inserting", (event) => {
    event.detail.references["scene-object"] = new Map([["a", "b"]]);
    if (!event.detail.fragment.nodes.length) event.preventDefault();
});
sceneGraph.events.on("fragment-inserted", ({ detail }) => void detail.nodes.map((node) => node.getReference<{ name: string } | undefined>("target")?.name));
sceneGraph.insertFragment({ nodes: [] }, null, { references: { "scene-object": { a: "b" } } });
const sceneIssues: string[] = sceneGraph.checkReferences().map(({ message, node, property }) => `${node.id} ${property}: ${message}`);
void [sceneIssues, sceneGraph.remapReferences("scene-object", { a: "b" }), LiteGraph.listReferenceKinds()[0]?.name];
removeScenePack();
