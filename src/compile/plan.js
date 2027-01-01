import { BUILTIN_COMPILED_FORMS } from "./forms.js";

// Compiled execution of a graph (decision 0016): the nodes a step runs, in the order the engine runs
// them, as pre-resolved closures over one value array. No source text is made or evaluated, so it
// works under the script lockdown, a strict content policy and an ahead-of-time compiler. The engine
// is the reference: a graph this cannot reproduce exactly is refused as a whole, with every reason.

/** marks an output its node left alone in this step */
const NOT_SET = Symbol("not set");

/** the LiteGraph all bundles of the realm share; the entry brings none of its own */
export function compiledHost() {
    const { LiteGraph } = globalThis;
    if (!LiteGraph?.ExecutionEngine) throw new Error("litegraph/compile: load a LiteGraph entry first");
    return LiteGraph;
}

const GRAPH_STEP_HOOKS = ["onBeforeStep", "onExecuteStep", "onAfterExecute", "onAfterStep"];

export function compiledGraphHooked(graph) {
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
export function formOf(node, LiteGraph) {
    if (Object.hasOwn(node, "onExecute")) return null;
    return declaredForm(node) ?? (Object.hasOwn(BUILTIN_COMPILED_FORMS, node.type) && isBuiltin(node, node.type, LiteGraph) ? BUILTIN_COMPILED_FORMS[node.type] : null);
}
export const isSubgraphNode = (node, LiteGraph) => !!node.subgraph && isBuiltin(node, "graph/subgraph", LiteGraph);

export const isEventSlot = (slot, LiteGraph) => slot.type === LiteGraph.ACTION || slot.type === LiteGraph.EVENT;

/**
 * The nodes one step runs, in the engine's order: each turn first pulls its ON_REQUEST and BYPASS
 * origins. With a stack of its own: a row of thousands of nodes would overflow the call stack.
 */
export function stepOrder(graph, rules, LiteGraph) {
    const order = [], seen = new Set(), path = [];
    const enter = (node) => {
        if (seen.has(node)) return;
        seen.add(node);
        path.push({ node, inputs: rules.frame_pull ? node.inputs ?? [] : [], next: 0 });
    };
    for (const first of graph._nodes_in_order) {
        if (first.onExecute && (first.mode === LiteGraph.ALWAYS || first.mode === LiteGraph.BYPASS)) enter(first);
        while (path.length) {
            const frame = path[path.length - 1], { node, inputs } = frame;
            if (frame.next === inputs.length) {
                path.pop();
                if (node.onExecute || node.mode === LiteGraph.BYPASS) order.push(node);
                continue;
            }
            const input = inputs[frame.next++];
            if (input.link == null || isEventSlot(input, LiteGraph)) continue;
            const origin = graph.getNodeById(graph.links[input.link]?.origin_id);
            if (origin && (origin.mode === LiteGraph.ON_REQUEST || origin.mode === LiteGraph.BYPASS)) enter(origin);
        }
    }
    return order;
}

/** What was true while compiling, to compare later: everything an edit can change. */
export class CompileGuard {
    constructor(LiteGraph) {
        this.LiteGraph = LiteGraph;
        this.graphs = [];
        this.nodes = [];
        /** values read once: `{read, value}` */
        this.watched = [];
        /** unwired inputs: `{slot, local, value}` */
        this.slots = [];
    }

    static merge(LiteGraph, guards) {
        const merged = new CompileGuard(LiteGraph);
        for (const guard of guards) for (const list of ["graphs", "nodes", "watched", "slots"]) merged[list].push(...guard[list]);
        return merged;
    }

    addGraph(graph) { this.graphs.push({ graph, version: graph._version, hooked: compiledGraphHooked(graph) }); }

    /**
     * `properties` false: only its mode, hooks and readiness count (a node that runs on the engine);
     * `compiled`: a run by the engine counts too (the engine marks it with exec_version)
     */
    addNode(node, properties = true, compiled = false) {
        const state = formOf(node, this.LiteGraph)?.state;
        const names = properties ? Object.keys(node.properties ?? {}).filter((name) => !state?.includes(name)) : [];
        this.nodes.push({ node, compiled, exec: node.exec_version, mode: node.mode, properties, props: node._props_version ?? 0, run: node.onExecute, hooked: compiledNodeHooked(node, this.LiteGraph), fault: node._fault, loading: node.initialization_state, names, values: names.map((name) => node.properties[name]) });
    }

    /** a graph with all its nodes, inner ones included; a type without a form cannot depend on its properties */
    addTree(graph, compiled = false) {
        this.addGraph(graph);
        for (const node of graph._nodes) {
            const subgraph = isSubgraphNode(node, this.LiteGraph);
            this.addNode(node, subgraph || !!formOf(node, this.LiteGraph), compiled);
            if (subgraph) this.addTree(node.subgraph, compiled);
        }
    }

    current() {
        for (const { graph, version, hooked } of this.graphs) if (graph._version !== version || compiledGraphHooked(graph) !== hooked) return false;
        for (const entry of this.nodes) {
            const { node, names, values } = entry;
            if (node.mode !== entry.mode || (entry.compiled && node.exec_version !== entry.exec) || (entry.properties && (node._props_version ?? 0) !== entry.props) || node.onExecute !== entry.run || node._fault !== entry.fault
                || node.initialization_state !== entry.loading || compiledNodeHooked(node, this.LiteGraph) !== entry.hooked) return false;
            for (let index = 0; index < names.length; index++) if (!Object.is(node.properties[names[index]], values[index])) return false;
        }
        for (const { slot, local, value } of this.slots) if (Object.hasOwn(slot, "localValue") !== local || (local && !Object.is(slot.localValue, value))) return false;
        for (const { read, value } of this.watched) if (!Object.is(read(), value)) return false;
        return true;
    }
}

export class GraphCompiler {
    constructor(LiteGraph, rules) {
        this.LiteGraph = LiteGraph;
        this.rules = rules;
        this.values = [];
        this.issues = [];
        /** node -> its output slots: `{at, kept, links, last, own, part}`; own: link id (null: the output) -> index, when they differ */
        this.outputs = new Map();
        /** the guard and the part that what is compiled now belongs to */
        this.guard = new CompileGuard(LiteGraph);
        this.part = { ran: false };
        /** mixed graphs only (mixed.js): the nodes left to the engine, and those of them nothing can run */
        this.engine = null;
        this.idle = null;
        this.loads = [];
        /** never set on a compiler: only a mixed graph's part can end a run (sequence) */
        this.stale = false;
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
        this.guard.watched.push({ read, value });
        return value;
    }

    constant(read) { return this.place(this.watch(read)); }

    /**
     * What an unwired input gives. Its property is in the snapshot and its wiring in the graph version,
     * so only a value typed into the slot itself, or a widget's, is left to watch.
     */
    unwired(slot, read) {
        if (slot?.widget?.fallback) return this.constant(read);
        if (slot) this.guard.slots.push({ slot, local: Object.hasOwn(slot, "localValue"), value: slot.localValue });
        return this.place(read());
    }

    /** the accessors a form resolves its slots with; each returns an index into the value array */
    accessors(node, running) {
        const { LiteGraph } = this, { graph } = node;
        const slots = this.outputs.get(node) ?? this.outputs.set(node, Object.assign([], { exec: node.exec_version })).get(node);
        const input = (index) => {
            const slot = node.inputs?.[index];
            if (!slot || slot.type === LiteGraph.ACTION) return this.place(node.getInputData(index));
            const link = graph.links[slot.link];
            const origin = link && graph.getNodeById(link.origin_id);
            // unwired, or fed by a node this step does not run: one value until an edit
            if (!origin) return this.unwired(slot, () => node.getInputData(index));
            if (this.engine?.has(origin)) { // set by the engine: read in every step, when the node's turn comes
                const at = this.place(link.data);
                this.loads.push({ at, link });
                return at;
            }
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
            slots[index] = { at: this.place(value), kept, links, last: value, part: this.part };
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

    /**
     * Finishes a node's step: loads what the engine set, passes an output on to links that hold values
     * of their own (in the steps that set it), and writes what nodes on the engine read.
     */
    finish(node, step) {
        const { ExecutionEngine } = this.LiteGraph, { graph } = node, { loads } = this;
        const after = [];
        let written = false;
        (this.outputs.get(node) ?? []).forEach((entry, index) => {
            const read = this.engine && !this.optional
                ? entry.links.filter((id) => { const target = graph.getNodeById(graph.links[id].target_id); return this.engine.has(target) && !this.idle.has(target); }) : [];
            if (!entry.own && !read.length) return;
            entry.links = entry.links.filter((id) => !read.includes(id)); // what a flush still has to write
            written ||= read.length > 0;
            after.push({ at: entry.at, kept: entry.kept, own: entry.own ? [...entry.own.values()] : [], slot: node.outputs[index], read, links: read.map((id) => graph.links[id]) });
        });
        if (!after.length && !loads.length) return step ?? (() => {});
        const before = after.map(() => undefined);
        // also after an error: what the node set before it stays
        const pass = (v) => {
            for (let i = 0; i < after.length; i++) {
                const { at, own, slot, read, links } = after[i];
                if (v[at] === NOT_SET) { v[at] = before[i]; continue; }
                for (const to of own) v[to] = v[at];
                if (!read.length) continue;
                slot._data = v[at];
                for (const link of links) link.data = v[at];
                ExecutionEngine.stamp(read, graph);
            }
        };
        return (v, time) => {
            for (const { at, link } of loads) v[at] = link.data;
            for (let i = 0; i < after.length; i++) if (after[i].kept) { before[i] = v[after[i].at]; v[after[i].at] = NOT_SET; }
            try { step?.(v, time); } finally { pass(v); }
            // a node on the engine that pulls runs an origin that never ran: this one did
            if (written && !node._exec_memo) ExecutionEngine.remember(node);
        };
    }

    /** compiles one node; returns what a step does, or null after noting why not */
    node(node, running) {
        const { LiteGraph } = this, before = this.issues.length, outerLoads = this.loads;
        this.loads = [];
        this.checkNode(node);
        const io = this.accessors(node, running);
        const bypassed = node.mode === LiteGraph.BYPASS, form = bypassed ? null : formOf(node, LiteGraph);
        let step = null;
        try {
            if (bypassed) step = this.finish(node, this.bypass(node, io));
            else if (form) step = this.finish(node, form.closure(node, io));
            else if (isSubgraphNode(node, LiteGraph)) step = this.finish(node, this.subgraph(node, io));
            else this.refuse(node, "no compiled form");
        } catch (error) {
            this.refuse(node, error.message);
        }
        this.loads = outerLoads;
        if (this.issues.length === before) return step;
        // a refused node still has outputs: its consumers are checked for reasons of their own
        (node.outputs ?? []).forEach((_, index) => { this.outputs.get(node)[index] ??= { at: this.place(undefined), kept: true, links: [], last: undefined, part: this.part }; });
        return null;
    }

    /** compiles one graph; returns (values, time) => void */
    graph(graph) {
        const { LiteGraph } = this;
        graph.updateExecutionOrder();
        if (compiledGraphHooked(graph)) this.refuse(graph._subgraph_node, "the graph has step hooks");
        for (const node of graph._nodes) if (node.mode === LiteGraph.ON_EVENT || node.mode === LiteGraph.ON_TRIGGER) this.refuse(node, `mode ${LiteGraph.NODE_MODES[node.mode] ?? node.mode}`);
        const owners = stepOrder(graph, this.rules, LiteGraph), running = new Set(owners);
        return this.sequence(graph, owners.map((node) => this.node(node, running)), owners);
    }

    /**
     * Runs steps in order; in a mixed graph an error follows the graph's error policy, as on the engine,
     * and `part` ends the run after the step in which it becomes stale.
     */
    sequence(graph, steps, owners, part = this) {
        const policy = !!this.engine;
        return (values, time) => {
            for (let index = 0; ; index++) {
                try {
                    for (; index < steps.length; index++) {
                        steps[index](values, time);
                        if (part.stale) return;
                    }
                    return;
                } catch (error) {
                    const innermost = !(error && typeof error === "object" && error.node);
                    if (error && typeof error === "object" && !error.node) try { error.node = owners[index]; } catch { /* a frozen error keeps its fields */ }
                    if (!policy || !innermost || !graph._handleNodeError(error, owners[index], "execute")) throw error;
                    if (owners[index]._fault) this.clear(owners[index]);
                }
            }
        };
    }

    /** a faulted node gives nothing (the engine has cleared its outputs and links) */
    clear(node) {
        for (const { at, own } of this.outputs.get(node)) for (const index of [at, ...own?.values() ?? []]) this.values[index] = undefined;
    }

    /** `{value}` of a compiled output, or null */
    read(node, slot) {
        const slots = this.outputs.get(node), entry = slots?.[slot];
        return entry && node.exec_version === slots.exec ? { value: this.values[entry.own?.get(null) ?? entry.at] } : null;
    }

    /** writes the values to outputs and links */
    flush() {
        const { values } = this, { ExecutionEngine } = this.LiteGraph;
        for (const [node, slots] of this.outputs) {
            if (!node.graph || node.exec_version !== slots.exec) continue; // removed, or run by the engine, since
            slots.forEach((entry, index) => {
                const { own, links } = entry, value = values[own?.get(null) ?? entry.at], output = node.outputs?.[index];
                if (!entry.part.ran || !output || (entry.kept && !own && Object.is(value, entry.last))) return;
                entry.last = value;
                output._data = value;
                for (const id of links) if (node.graph.links[id]) node.graph.links[id].data = own ? values[own.get(node.graph.links[id].id)] : value;
                ExecutionEngine.stamp(links, node.graph); // ON_REQUEST consumers see newer data
            });
        }
        for (const { node, show } of this.shows) if (node.graph && node.exec_version === this.outputs.get(node).exec) show();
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
    const { issues, guard, part, values } = compiler;
    guard.addTree(graph, !issues.length);
    const model = ExecutionEngine.modelNameFor(graph);
    const isCurrent = () => ExecutionEngine.modelNameFor(graph) === model && guard.current();
    if (issues.length) return { ok: false, issues, isCurrent };
    return {
        ok: true,
        issues,
        /** how many nodes it runs */
        nodes: compiler.outputs.size,
        isCurrent,
        step(time) { part.ran = true; run(values, time); },
        value(node, slot = 0) {
            const owner = typeof node === "object" ? node : graph.getNodeById(node), found = compiler.read(owner, slot);
            return found ? found.value : owner?.getOutputValue(slot);
        },
        runs: (node) => compiler.outputs.has(node),
        flush() { if (part.ran) compiler.flush(); },
    };
}
