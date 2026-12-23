import { BUILTIN_COMPILED_FORMS } from "./forms.js";

// Compiled execution of a graph (decision 0015): the nodes a step runs, in the order the engine runs
// them, as pre-resolved closures over one value array. No source text is made or evaluated, so it
// works under the script lockdown, a strict content policy and an ahead-of-time compiler. The engine
// is the reference: a graph this cannot reproduce exactly is refused as a whole, with every reason.

/** marks an output its node left alone in this step */
const NOT_SET = Symbol("not set");

/** the LiteGraph all bundles of the realm share; the entry brings none of its own */
function compiledHost() {
    const { LiteGraph } = globalThis;
    if (!LiteGraph?.ExecutionEngine) throw new Error("litegraph/compile: load a LiteGraph entry first");
    return LiteGraph;
}

const GRAPH_STEP_HOOKS = ["onBeforeStep", "onExecuteStep", "onAfterExecute", "onAfterStep"];

function compiledGraphHooked(graph) {
    for (const name of GRAPH_STEP_HOOKS) if (graph[name] || graph.hasCallbackHandlers?.(name)) return true;
    return !!graph._events?.has("execution-step");
}
function compiledNodeHooked(node, LiteGraph) {
    const lists = node._cb_handler?._lists; // read directly: this runs per node in every isCurrent()
    return (!!lists && (!!lists.onExecute?.size || !!lists.onAfterExecuteNode?.size))
        || node.onAfterExecuteNode !== LiteGraph.LGraphNode.prototype.onAfterExecuteNode;
}

/** `def.compile` of the class that also defines the node's onExecute, or null: an override drops the inherited form */
function declaredForm(node) {
    let overridden = false;
    for (let type = node.constructor; typeof type === "function" && type !== Function.prototype; type = Object.getPrototypeOf(type)) {
        const form = Object.hasOwn(type, "def") ? type.def?.compile : null;
        if (typeof form?.closure === "function") return overridden ? null : form;
        overridden ||= Object.hasOwn(type.prototype ?? {}, "onExecute");
    }
    return null;
}
/** true while a built-in type still runs the code it was registered with */
function isBuiltin(node, type, LiteGraph) {
    return !!node.onExecute && node.onExecute === LiteGraph._builtin_execute.get(type);
}
function formOf(node, LiteGraph) {
    if (Object.hasOwn(node, "onExecute")) return null;
    return declaredForm(node) ?? (Object.hasOwn(BUILTIN_COMPILED_FORMS, node.type) && isBuiltin(node, node.type, LiteGraph) ? BUILTIN_COMPILED_FORMS[node.type] : null);
}
const isSubgraphNode = (node, LiteGraph) => !!node.subgraph && isBuiltin(node, "graph/subgraph", LiteGraph);

const isEventSlot = (slot, LiteGraph) => slot.type === LiteGraph.ACTION || slot.type === LiteGraph.EVENT;

/** the nodes one step runs, in the engine's order: each turn first pulls its ON_REQUEST and BYPASS origins */
function stepOrder(graph, rules, LiteGraph) {
    const order = [], seen = new Set();
    const run = (node) => {
        if (seen.has(node)) return;
        seen.add(node);
        if (rules.frame_pull) for (const input of node.inputs ?? []) {
            if (input.link == null || isEventSlot(input, LiteGraph)) continue;
            const origin = graph.getNodeById(graph.links[input.link]?.origin_id);
            if (origin && (origin.mode === LiteGraph.ON_REQUEST || origin.mode === LiteGraph.BYPASS)) run(origin);
        }
        if (node.onExecute || node.mode === LiteGraph.BYPASS) order.push(node);
    };
    for (const node of graph._nodes_in_order) {
        if (node.onExecute && (node.mode === LiteGraph.ALWAYS || node.mode === LiteGraph.BYPASS)) run(node);
    }
    return order;
}

/** everything an edit can change, to compare later */
function snapshotGraph(graph, LiteGraph, stateOf, graphs = [], nodes = []) {
    graphs.push({ graph, version: graph._version, hooked: compiledGraphHooked(graph) });
    for (const node of graph._nodes) {
        const skip = stateOf(node), names = Object.keys(node.properties ?? {}).filter((name) => !skip?.includes(name));
        nodes.push({ node, mode: node.mode, props: node._props_version ?? 0, run: node.onExecute, hooked: compiledNodeHooked(node, LiteGraph), fault: node._fault, loading: node.initialization_state, names, values: names.map((name) => node.properties[name]) });
        if (node.subgraph) snapshotGraph(node.subgraph, LiteGraph, stateOf, graphs, nodes);
    }
    const model = LiteGraph.ExecutionEngine.modelNameFor(graph);
    return () => {
        if (LiteGraph.ExecutionEngine.modelNameFor(graph) !== model) return false;
        for (const entry of graphs) if (entry.graph._version !== entry.version || compiledGraphHooked(entry.graph) !== entry.hooked) return false;
        for (const entry of nodes) {
            const { node, names, values } = entry;
            if (node.mode !== entry.mode || (node._props_version ?? 0) !== entry.props || node.onExecute !== entry.run || node._fault !== entry.fault
                || node.initialization_state !== entry.loading || compiledNodeHooked(node, LiteGraph) !== entry.hooked) return false;
            for (let index = 0; index < names.length; index++) if (!Object.is(node.properties[names[index]], values[index])) return false;
        }
        return true;
    };
}

class GraphCompiler {
    constructor(LiteGraph, rules) {
        this.LiteGraph = LiteGraph;
        this.rules = rules;
        this.values = [];
        this.issues = [];
        /** node -> its output slots: `{at, kept, links, last, own}`; own: link id (null: the output) -> index, when they differ */
        this.outputs = new Map();
        /** what was read once while compiling: `{read, value}` */
        this.watched = [];
        /** the same for unwired inputs: `{slot, local, value}` */
        this.slots = [];
        this.state = new Map();
        /** what display nodes do after a flush */
        this.shows = [];
        /** true inside a subgraph that a step may skip: there no output is sure to be set */
        this.optional = false;
    }

    refuse(node, reason) {
        this.issues.push({ node: node?.id ?? null, type: node?.type ?? null, path: node?.getPath?.() ?? null, reason });
    }

    place(value) { return this.values.push(value) - 1; }

    watch(read) {
        const value = read();
        this.watched.push({ read, value });
        return value;
    }

    constant(read) { return this.place(this.watch(read)); }

    /**
     * What an unwired input gives. Its property is in the snapshot and its wiring in the graph version,
     * so only a value typed into the slot itself, or a widget's, is left to watch.
     */
    unwired(slot, read) {
        if (slot?.widget?.fallback) return this.constant(read);
        if (slot) this.slots.push({ slot, local: Object.hasOwn(slot, "localValue"), value: slot.localValue });
        return this.place(read());
    }

    /** the accessors a form resolves its slots with; each returns an index into the value array */
    accessors(node, running) {
        const { LiteGraph } = this, { graph } = node;
        const slots = this.outputs.get(node) ?? this.outputs.set(node, []).get(node);
        const input = (index) => {
            const slot = node.inputs?.[index];
            if (!slot || slot.type === LiteGraph.ACTION) return this.place(node.getInputData(index));
            const link = graph.links[slot.link];
            const origin = link && graph.getNodeById(link.origin_id);
            // unwired, or fed by a node this step does not run: one value until an edit
            if (!origin) return this.unwired(slot, () => node.getInputData(index));
            if (!running.has(origin)) return this.constant(() => node.getInputData(index));
            const source = this.outputs.get(origin)?.[link.origin_slot], at = source?.own?.get(link.id) ?? source?.at;
            if (at === undefined) throw new Error(`input ${slot.name} is a feedback link, or its source never sets it`);
            return at;
        };
        const output = (index, kept) => {
            if (slots[index]) return slots[index].at;
            const slot = node.outputs?.[index];
            const links = (slot?.links ?? []).filter((id) => graph.links[id]);
            let value = slot?._data;
            if (links.length) {
                value = graph.links[links[0]].data;
            }
            slots[index] = { at: this.place(value), kept, links, last: value };
            // a node that may skip its output leaves each link its own last value (a new link has none yet)
            if (kept && (links.some((id) => !Object.is(graph.links[id].data, value)) || (this.optional && !Object.is(slot?._data, value)))) {
                slots[index].own = new Map([[null, this.place(slot._data)], ...links.map((id) => [graph.links[id].id, this.place(graph.links[id].data)])]);
            }
            return slots[index].at;
        };
        return {
            LiteGraph,
            in: input,
            inOr: (name, property = name) => {
                const inputs = node.inputs ?? [];
                let at;
                for (let index = 0; index < inputs.length; index++) {
                    const slot = inputs[index];
                    if (slot.name !== name) continue;
                    if (graph.links[slot.link]) return input(index);
                    at = this.unwired(slot, () => node.getInputOrProperty(name, property));
                    if (slot.widget?.fallback || Object.hasOwn(slot, "localValue")) return at;
                }
                return at ?? this.place(node.getInputOrProperty(name, property));
            },
            widget: (name, map) => {
                const widget = node.widgets?.find((entry) => entry?.name === name);
                const slot = widget && node._effectiveWidgetInput(widget);
                return slot?.link != null ? input(node.inputs.indexOf(slot)) : this.constant(() => node.getWidgetValue(name, map));
            },
            out: (index) => output(index, this.optional),
            keep: (index) => output(index, true),
            constant: (read) => this.constant(read),
            watch: (read) => this.watch(read),
            onFlush: (show) => { this.shows.push({ node, show }); },
        };
    }

    /** the reasons a running node cannot be compiled, whatever its form */
    checkNode(node) {
        const { LiteGraph } = this;
        if (compiledNodeHooked(node, LiteGraph)) this.refuse(node, "has execution hooks");
        if (node._fault || node.initialization_error || node.wrong_environment || node.initialization_state === "loading") this.refuse(node, "is not ready to run");
        if (node._waiting_actions?.length) this.refuse(node, "has queued actions");
        for (const slot of node.inputs ?? []) {
            if (slot.link == null) continue;
            if (isEventSlot(slot, LiteGraph)) this.refuse(node, `event input ${slot.name}`);
            else if (node.mode !== LiteGraph.BYPASS && (slot.property || slot.param_bind) && !node.getWidgetFromSlot(slot)?.options?.readsInput) this.refuse(node, `input ${slot.name} writes a property`);
        }
        for (const slot of node.outputs ?? []) {
            if (isEventSlot(slot, LiteGraph)) { if (slot.links?.length) this.refuse(node, `event output ${slot.name}`); }
            else if (node.mode !== LiteGraph.BYPASS && (slot.property || slot.param_bind || slot.widget?.fallback)) this.refuse(node, `output ${slot.name} reads a property or widget`);
        }
    }

    /** a bypassed node is a wire */
    bypass(node, io) {
        const { ExecutionEngine } = this.LiteGraph;
        const moves = [];
        (node.outputs ?? []).forEach((slot, index) => {
            if (ExecutionEngine.isEventType(slot.type)) return;
            const source = ExecutionEngine.bypassSource(node, index);
            moves.push([source < 0 ? this.place(undefined) : io.in(source), io.out(index)]);
        });
        return (v) => { for (const [from, to] of moves) v[to] = v[from]; };
    }

    /** a subgraph node: its inputs, the inner nodes and its outputs, in the engine's order */
    subgraph(node, io) {
        if (node._promoted?.length) throw new Error("shows promoted widgets");
        const { LiteGraph } = this, inner = node.subgraph;
        const enabled = io.inOr("enabled"), inputs = [], outputs = [];
        // switched off, or switched by a wire: a step may leave the outputs alone
        const always = !!this.values[enabled] && !(node.inputs ?? []).some((slot) => slot.name === "enabled" && slot.link != null);
        (node.inputs ?? []).forEach((slot, index) => {
            const target = inner.inputs[slot.name];
            if (!isEventSlot(slot, LiteGraph) && target) inputs.push([io.in(index), target]);
        });
        const outer = this.optional;
        this.optional = outer || !always;
        const run = this.graph(inner);
        this.optional = outer;
        (node.outputs ?? []).forEach((slot, index) => outputs.push([inner.outputs[slot.name], always ? io.out(index) : io.keep(index)]));
        return (v, time) => {
            node.enabled = v[enabled];
            if (!node.enabled) return;
            for (const [from, target] of inputs) target.value = v[from];
            run(v, time);
            for (const [source, to] of outputs) v[to] = source ? source.value : null;
        };
    }

    /** passes an output on to links that hold values of their own, in the steps that set it */
    separate(node, step) {
        if (!step) return () => {}; // nothing to do in a step
        const split = (this.outputs.get(node) ?? []).filter((entry) => entry?.own).map(({ at, own }) => ({ at, own: [...own.values()] }));
        if (!split.length) return step;
        return (v, time) => {
            for (const { at } of split) v[at] = NOT_SET;
            step(v, time);
            for (const { at, own } of split) if (v[at] !== NOT_SET) for (const to of own) v[to] = v[at];
        };
    }

    /** compiles one graph; returns (values, time) => void */
    graph(graph) {
        const { LiteGraph } = this;
        graph.updateExecutionOrder();
        if (compiledGraphHooked(graph)) this.refuse(graph._subgraph_node, "the graph has step hooks");
        for (const node of graph._nodes) if (node.mode === LiteGraph.ON_EVENT || node.mode === LiteGraph.ON_TRIGGER) this.refuse(node, `mode ${LiteGraph.NODE_MODES[node.mode] ?? node.mode}`);
        const order = stepOrder(graph, this.rules, LiteGraph), running = new Set(order), steps = [], owners = [];
        for (const node of order) {
            const before = this.issues.length;
            this.checkNode(node);
            const io = this.accessors(node, running);
            const bypassed = node.mode === LiteGraph.BYPASS, form = bypassed ? null : formOf(node, LiteGraph);
            if (form?.state) this.state.set(node, form.state);
            try {
                if (bypassed) steps.push(this.separate(node, this.bypass(node, io)));
                else if (form) steps.push(this.separate(node, form.closure(node, io)));
                else if (isSubgraphNode(node, LiteGraph)) steps.push(this.separate(node, this.subgraph(node, io)));
                else { this.refuse(node, "no compiled form"); continue; }
                owners.push(node);
            } catch (error) {
                this.refuse(node, error.message);
            } finally {
                // a refused node still has outputs: its consumers are checked for reasons of their own
                if (this.issues.length > before) (node.outputs ?? []).forEach((_, index) => { this.outputs.get(node)[index] ??= { at: this.place(undefined), kept: true, links: [], last: undefined }; });
            }
        }
        return (values, time) => {
            let index = 0;
            try {
                for (; index < steps.length; index++) steps[index](values, time);
            } catch (error) {
                if (error && typeof error === "object" && !error.node) try { error.node = owners[index]; } catch { /* a frozen error keeps its fields */ }
                throw error;
            }
        };
    }
}

/**
 * Compiles a graph. Returns `{ok: true, issues: [], step(time), value(node, slot), flush(), isCurrent()}`,
 * or `{ok: false, issues, isCurrent()}` with every blocking node and reason. The host calls
 * `step(time)` instead of `graph.step()`: hooks, events, execution state and link values are left alone
 * until `flush()` writes the values back. `isCurrent()` is false after any edit that could change the result.
 * @param {LGraph} graph a main graph
 */
export function compileGraph(graph) {
    const LiteGraph = compiledHost(), { ExecutionEngine } = LiteGraph;
    const compiler = new GraphCompiler(LiteGraph, ExecutionEngine.rulesFor(graph));
    if (graph._subgraph_node) compiler.refuse(null, "an inner graph runs with its parent");
    const blocked = graph.getExecutionBlockReason();
    if (blocked) compiler.refuse(null, blocked);
    const run = compiler.issues.length ? null : compiler.graph(graph);
    const { values, outputs, watched, slots: unwired, issues, shows } = compiler;
    const unchanged = snapshotGraph(graph, LiteGraph, (node) => compiler.state.get(node));
    const isCurrent = () => {
        if (!unchanged()) return false;
        for (const { slot, local, value } of unwired) if (Object.hasOwn(slot, "localValue") !== local || (local && !Object.is(slot.localValue, value))) return false;
        for (const { read, value } of watched) if (!Object.is(read(), value)) return false;
        return true;
    };
    if (issues.length) return { ok: false, issues, isCurrent };
    let stepped = false;
    return {
        ok: true,
        issues,
        isCurrent,
        step(time) { stepped = true; run(values, time); },
        value(node, slot = 0) {
            const owner = typeof node === "object" ? node : graph.getNodeById(node);
            const entry = outputs.get(owner)?.[slot];
            return entry ? values[entry.own?.get(null) ?? entry.at] : owner?.getOutputValue(slot);
        },
        flush() {
            if (!stepped) return;
            for (const [node, slots] of outputs) {
                if (!node.graph) continue; // removed since
                slots.forEach((entry, index) => {
                    const { own, links } = entry, value = values[own?.get(null) ?? entry.at], output = node.outputs?.[index];
                    if (!output || (entry.kept && !own && Object.is(value, entry.last))) return;
                    entry.last = value;
                    output._data = value;
                    for (const id of links) if (node.graph.links[id]) node.graph.links[id].data = own ? values[own.get(node.graph.links[id].id)] : value;
                    ExecutionEngine.stamp(entry.links, node.graph); // ON_REQUEST consumers see newer data
                });
            }
            for (const { node, show } of shows) if (node.graph) show();
        },
    };
}

/**
 * Steps a graph compiled when it can be and on the engine when it cannot, and switches by itself
 * after an edit. `step(timing)` takes and does what `graph.step(timing)` does; `flush()` before
 * reading links or outputs. An error a compiled node throws reaches the caller with `error.node`.
 * @param {LGraph} graph
 * @param {{onChange?: (state: {compiled: boolean, issues: object[]}) => void}} [options]
 */
export function createCompiledStepper(graph, { onChange } = {}) {
    let plan = null;
    const refresh = () => {
        if (plan?.isCurrent()) return;
        if (plan?.ok) plan.flush();
        plan = compileGraph(graph);
        onChange?.({ compiled: plan.ok, issues: plan.issues });
    };
    return {
        get compiled() { return !!plan?.ok; },
        get issues() { return plan?.issues ?? []; },
        step(timing) {
            refresh();
            if (!plan.ok) return graph.step(timing);
            const { time } = graph._beginStep(timing);
            plan.step(time);
            return graph.status === graph.constructor.STATUS_RUNNING;
        },
        value(node, slot = 0) {
            if (plan?.ok) return plan.value(node, slot);
            return (typeof node === "object" ? node : graph.getNodeById(node))?.getOutputValue(slot);
        },
        flush() { if (plan?.ok) plan.flush(); },
    };
}
