import { CompileGuard, GraphCompiler, compiledGraphHooked, compiledHost, compileGraph, formOf, isEventSlot, isSubgraphNode, stepOrder } from "./plan.js";

// Mixed graphs (native compilation plan, A6): the engine runs the step, so events, errors, timing and
// pulls stay its own, and runs of nodes that only compute take their turn as one compiled region.
// A region reads what engine nodes set when each of its nodes needs it, and writes only the outputs
// that engine nodes read. Only for execution models that pull ("ancestors"): under the others a
// forced read runs any origin again, compiled or not.

const DATA_ORIGIN_MODES = (LiteGraph) => [LiteGraph.ON_REQUEST, LiteGraph.BYPASS];

/**
 * What one reader on the engine needs is computed again for the next when engine nodes feed it. Beyond
 * this many steps and guards, for readers all along a row, the lists would outgrow the graph.
 */
const READ_LIMIT = 20000, READ_LIMIT_PER_NODE = 16;

const LEFT_OUT = "left out by include or exclude";
const RULE_KEYS = ["types", "packs", "nodes"];

/** what an `include` or `exclude` option matches, as a function of a node; null without one */
function nodeRule(LiteGraph, name, rule) {
    if (rule == null) return null;
    if (typeof rule === "function") return rule;
    if (typeof rule === "string" || Array.isArray(rule)) rule = { types: rule };
    const unknown = typeof rule === "object" ? Object.keys(rule).find((key) => !RULE_KEYS.includes(key)) : typeof rule;
    if (unknown) throw new TypeError(`createCompiledStepper: ${name} takes a function, node types or {${RULE_KEYS.join(", ")}}, not ${unknown}`);
    const [types, packs, nodes] = RULE_KEYS.map((key) => (rule[key] == null ? [] : Array.isArray(rule[key]) ? rule[key] : [rule[key]]));
    const paths = nodes.map((entry) => (typeof entry === "object" ? null : String(entry)));
    return (node) => types.some((type) => (type.endsWith("/") ? node.type?.startsWith(type) : node.type === type))
        || (packs.length > 0 && packs.includes(LiteGraph.packs?.packOf(node.type)?.id))
        || (nodes.length > 0 && (nodes.includes(node) || paths.includes(String(node.getPath?.() ?? node.id))));
}

/**
 * Which nodes may compile. A subgraph node stands for its contents: matched itself it takes them
 * along, otherwise it compiles as one when everything in it may. `within` is what the graph around
 * decided for all of its contents: true (included), false (excluded) or undefined (each on its own).
 */
class CompileScope {
    constructor(LiteGraph, { include, exclude }) {
        this.LiteGraph = LiteGraph;
        this.include = nodeRule(LiteGraph, "include", include);
        this.exclude = nodeRule(LiteGraph, "exclude", exclude);
    }

    inside(node, within) {
        if (within === false || this.exclude?.(node)) return false;
        return within === true || this.include?.(node) ? true : undefined;
    }

    allows(node, within) {
        const inside = this.inside(node, within);
        if (inside === false) return false;
        if (isSubgraphNode(node, this.LiteGraph)) return node.subgraph._nodes.every((inner) => this.allows(inner, inside));
        return inside === true || !this.include || node.type === "graph/input" || node.type === "graph/output" || !node.onExecute;
    }

    leftOut(graph, within) { return graph._nodes.filter((node) => !this.allows(node, within)); }
}

/** consecutive compiled nodes of one graph; stands in the engine's step list as if it were a node */
class CompiledRegion {
    /** the engine reports no execution state for it */
    static reportsExecutionStatus = true;

    constructor(part) {
        this.part = part;
        this.graph = part.graph;
        this.mode = part.LiteGraph.ALWAYS;
        this.ran = false;
        /** its last run: the engine's call scope and data version, and its place in the plan's runs */
        this.order = 0;
        this.scope = null;
        this.version = 0;
        /** what to run in order, the node each step belongs to, and that node again when the step runs it (null: a pull) */
        this.steps = [];
        this.owners = [];
        this.runs = [];
        /** how many of the steps the last run finished; kept at the pulls, where the engine can take over */
        this.done = 0;
        /** the nodes whose turn it takes: `{node, end}`, the turn is over after step `end` */
        this.turns = [];
        /** nodes between them that run on request; one made ALWAYS takes a turn */
        this.requests = [];
        this.has = new Set();
        this.guards = new Set();
        /** those as one */
        this.guard = null;
        /** true when it pulls a node that runs once per call scope: a second run in the scope is the engine's */
        this.once = false;
        this.run = null;
        /** a node on the engine whose turn is next, and the on-request nodes it reads, which this computes for it */
        this.reader = null;
        this.reads = null;
    }

    /** the engine pulls for a node when its turn comes: not for one that will not run, or has to act first */
    readerRuns() {
        const { reader } = this;
        return !reader || (reader.graph === this.graph && reader.mode === this.part.LiteGraph.ALWAYS && !reader._fault && !reader._waiting_actions?.length);
    }

    executePendingActions() {}

    /** false after an edit, by the host or in this step, that changes what it does */
    current() {
        if (!this.guard.current()) return false;
        for (const node of this.requests) if (node.mode !== this.part.LiteGraph.ON_REQUEST) return false;
        return true;
    }

    /** step `at`: an engine node runs, if it has to, and may change what this region holds */
    pull(origin, at) {
        const { ExecutionEngine } = this.part.LiteGraph, memo = origin._exec_memo;
        this.done = at;
        const version = this.version = ExecutionEngine._version;
        ExecutionEngine.ensureFresh(origin);
        if ((origin._exec_memo !== memo || ExecutionEngine._version !== version) && !this.current()) this.part.handOver();
    }

    doExecute() {
        const { part } = this, { LiteGraph } = part, { ExecutionEngine } = LiteGraph;
        let passed = -1; // the steps already taken when the engine takes over
        if (!part.stale && this.graph._version === part.version && this.readerRuns() && this.current()
            && !(this.once && this.ran && this.scope && this.scope === ExecutionEngine._scope)) {
            this.ran = true;
            this.order = ++part.runs;
            this.scope = ExecutionEngine._scope;
            this.done = 0;
            this.run(part.compiler.values, this.graph.globaltime);
            if (!part.stale) {
                this.done = this.steps.length;
                this.version = ExecutionEngine._version;
                if (this.reader) part.serving = this;
                return;
            }
            passed = this.done;
        } else { // an event changed one of these nodes in this step
            part.handOver();
        }
        // the engine takes the turns that are left, with all values in place
        for (const { node, end } of this.turns) {
            if (end <= passed || node.graph !== this.graph || node._fault) continue;
            node.executePendingActions();
            if (node.mode !== LiteGraph.ALWAYS && node.mode !== LiteGraph.BYPASS) continue;
            ExecutionEngine.pull(node);
            this.graph._step_node = node;
            try { node.doExecute(); } finally { this.graph._step_node = null; }
        }
    }
}

/** one graph of a mixed plan: which nodes are compiled, its regions and its step list */
class MixedPart {
    /** @param {Map<object, string>} keep nodes to leave to the engine, with the reason */
    constructor(graph, rules, LiteGraph, keep) {
        this.graph = graph;
        this.rules = rules;
        this.LiteGraph = LiteGraph;
        this.stale = false;
        this.runs = 0;
        this.compiler = null;
        /** the region that last computed what an engine node reads; readable: whether engine nodes may read on-request nodes */
        this.serving = null;
        this.readable = true;
        /** why a node stays on the engine, and those whose form said so (their properties decide) */
        this.reasons = new Map(keep);
        this.formSaid = new Set();
        graph.updateExecutionOrder();
        this.version = graph._version;
        this.position = new Map(graph._nodes_in_order.map((node, index) => [node, index]));
        const running = compiledGraphHooked(graph) ? [] : stepOrder(graph, rules, LiteGraph);
        this.compiled = new Set(running.filter((node) => !this.reasons.has(node)));
        for (const node of graph._nodes) if (!this.compiled.has(node) && node.onExecute && this.takesTurn(node) && !this.reasons.has(node)) this.reasons.set(node, "the graph has step hooks");
        for (const node of graph._nodes) if (node.mode === LiteGraph.ON_EVENT || node.mode === LiteGraph.ON_TRIGGER) this.reasons.set(node, `mode ${LiteGraph.NODE_MODES[node.mode] ?? node.mode}`);
        this.build();
        graph._compiled = this;
        LiteGraph.ExecutionEngine._unsettle(); // the engine no longer sees every change
    }

    takesTurn(node) { return !!node.onExecute && (node.mode === this.LiteGraph.ALWAYS || node.mode === this.LiteGraph.BYPASS); }

    /** true for nodes only a pull runs */
    onRequest(node) { return DATA_ORIGIN_MODES(this.LiteGraph).includes(node.mode); }

    origins(node) {
        const { graph, LiteGraph } = this, found = new Set();
        for (const input of node.inputs ?? []) {
            if (input.link == null || isEventSlot(input, LiteGraph)) continue;
            const origin = graph.getNodeById(graph.links[input.link]?.origin_id);
            if (origin) found.add(origin);
        }
        return [...found];
    }

    consumers(node) {
        const { graph, LiteGraph } = this, found = new Set();
        for (const output of node.outputs ?? []) {
            if (isEventSlot(output, LiteGraph)) continue;
            for (const id of output.links ?? []) { const target = graph.getNodeById(graph.links[id]?.target_id); if (target) found.add(target); }
        }
        return [...found];
    }

    /**
     * Nodes that neither a step, an event nor a pull can run. Compiling does not change them: a node
     * a step runs or pulls is never one.
     */
    findIdle() {
        const { LiteGraph } = this, idle = new Set();
        const linked = (node) => [...node.inputs ?? [], ...node.outputs ?? []].some((slot) => isEventSlot(slot, LiteGraph) && (slot.link != null || slot.links?.length));
        const open = [...this.graph._nodes];
        while (open.length) {
            const node = open.pop();
            if (idle.has(node) || this.compiled.has(node)) continue;
            if (node.mode !== LiteGraph.NEVER && (node.mode !== LiteGraph.ON_REQUEST || linked(node) || !this.consumers(node).every((target) => idle.has(target)))) continue;
            idle.add(node);
            open.push(...this.origins(node)); // the last reader may have been this one
        }
        return idle;
    }

    /**
     * The compiled nodes that read, directly or through on-request nodes, one whose turn comes later,
     * or that a cycle of on-request nodes leads to.
     */
    findLateReaders() {
        /** node -> the last turn among those it reads; Infinity: a cycle, or being looked at */
        const last = new Map(), late = [];
        const path = [];
        const enter = (node) => { last.set(node, Infinity); path.push({ node, origins: this.origins(node), next: 0, turn: -1 }); };
        for (const first of this.compiled) {
            if (!last.has(first)) enter(first);
            while (path.length) {
                const frame = path[path.length - 1];
                if (frame.next === frame.origins.length) {
                    last.set(frame.node, frame.turn);
                    path.pop();
                    continue;
                }
                const origin = frame.origins[frame.next];
                if (!this.takesTurn(origin) && this.onRequest(origin) && !last.has(origin)) { enter(origin); continue; } // and then again
                frame.next++;
                if (this.takesTurn(origin)) frame.turn = Math.max(frame.turn, this.position.get(origin));
                else if (this.onRequest(origin)) frame.turn = Math.max(frame.turn, last.get(origin));
            }
            if (last.get(first) >= this.position.get(first)) late.push(first);
        }
        return late;
    }

    /** true for a node on the engine that pulls its data only when its turn in the step comes */
    readsAtTurn(node) {
        return node.mode === this.LiteGraph.ALWAYS && !!node.onExecute && !node._fault && !node._waiting_actions?.length
            && !(node.inputs ?? []).some((slot) => slot.link != null && isEventSlot(slot, this.LiteGraph));
    }

    /** the reason a compiled node cannot stay when one that reads it is on the engine, or null */
    readerConflict(node, target) {
        if (this.idle.has(target)) return null;
        const later = this.position.get(target) > this.position.get(node);
        if (this.onRequest(node)) {
            if (!this.readable) return "too many nodes on the engine read it on request";
            return later && this.readsAtTurn(target) ? null : "a node on the engine reads it on request, outside its own turn";
        }
        return !later ? "an output is a feedback link" : null;
    }

    /** the compiled ALWAYS nodes that an event refreshes before it reads them, directly or through others */
    findEventData() {
        const { ExecutionEngine } = this.LiteGraph, found = new Set();
        if (!ExecutionEngine.valuesAtOnce(this.graph)) return found;
        const open = this.graph._nodes.filter((node) => (node.inputs ?? []).some((input) => input.link != null && isEventSlot(input, this.LiteGraph)));
        const seen = new Set(open);
        while (open.length) for (const node of this.origins(open.pop())) {
            if (seen.has(node)) continue;
            const refreshed = ExecutionEngine.refreshedByEvents(node);
            if (!refreshed && !this.onRequest(node)) continue;
            seen.add(node);
            open.push(node);
            if (refreshed && this.compiled.has(node)) found.add(node);
        }
        return found;
    }

    leave(node, reason) {
        this.compiled.delete(node);
        this.reasons.set(node, reason);
    }

    /**
     * Takes along what cannot stay compiled next to nodes on the engine. Every node is passed on to
     * its neighbours once, so a long row costs no more than its length.
     * @param {object[]} open nodes on the engine whose neighbours were not looked at yet
     */
    spread(open) {
        const { LiteGraph } = this, feeds = [];
        while (open.length || feeds.length) {
            if (open.length) {
                const target = open.pop();
                for (const node of this.origins(target)) {
                    const reason = this.compiled.has(node) ? this.readerConflict(node, target) : null;
                    if (reason) { this.leave(node, reason); open.push(node); }
                }
                feeds.push(target);
                continue;
            }
            // what it gives reaches its readers, and through on-request nodes theirs
            for (const node of this.consumers(feeds.pop())) {
                if (this.fed.has(node)) continue;
                this.fed.add(node);
                if (this.compiled.has(node) && node.mode === LiteGraph.ON_REQUEST && !LiteGraph.ExecutionEngine.isDeterministic(node)) {
                    this.leave(node, "runs on request, with state, on data from the engine");
                    open.push(node);
                } else if (!this.takesTurn(node)) feeds.push(node);
            }
        }
    }

    /** compiles with every node that can be; a refused node goes to the engine and the rest is tried again */
    build() {
        this.idle = this.findIdle();
        /** nodes that engine nodes can give other data within one step, directly or through on-request nodes */
        this.fed = new Set();
        for (const node of this.findLateReaders()) this.leave(node, "an input is a feedback link");
        for (const node of this.findEventData()) this.leave(node, "an event reads its current value");
        // the engine asks an On Event node that holds a value for its first one (ExecutionEngine.requestOrigins)
        const { ExecutionEngine, ON_EVENT } = this.LiteGraph;
        for (const node of [...this.compiled]) if (this.origins(node).some((origin) => origin.mode === ON_EVENT && ExecutionEngine.showsHeld(origin))) this.leave(node, "reads a value kept On Event");
        this.spread(this.graph._nodes.filter((node) => !this.compiled.has(node)));
        for (;;) {
            const refused = this.tryRegions();
            if (!refused) { // those nodes go to the engine, as if they could not be read
                this.readable = false;
                this.spread(this.graph._nodes.filter((node) => !this.compiled.has(node)));
                continue;
            }
            if (!refused.size) break;
            for (const [node, reason] of refused) { this.leave(node, reason); this.formSaid.add(node); }
            this.spread([...refused.keys()]);
        }
    }

    /** @returns {Map<object, string>|null} the refused nodes with the reason; null: too much is computed again for engine nodes */
    tryRegions() {
        const { graph, LiteGraph } = this, { ExecutionEngine } = LiteGraph;
        const compiler = this.compiler = new GraphCompiler(LiteGraph, this.rules);
        compiler.engine = new Set(graph._nodes.filter((node) => !this.compiled.has(node)));
        compiler.idle = this.idle;
        const steps = new Map(), refused = new Map();
        this.guards = new Map();
        this.regions = [];
        this.nodes = []; // the step list
        let region = null;
        /** what an earlier region ran for this one must be unchanged too: the engine would pull it again */
        const rely = (first) => {
            const open = [first];
            while (open.length) for (const origin of this.origins(open.pop())) {
                const guard = this.guards.get(origin);
                if (!guard || region.guards.has(guard)) continue;
                region.guards.add(guard);
                if (this.onRequest(origin)) open.push(origin);
            }
        };
        /** the same for one node an engine node reads, itself included */
        const relyOn = (origin) => {
            const guard = this.guards.get(origin);
            if (!guard || region.guards.has(guard)) return;
            region.guards.add(guard);
            if (this.onRequest(origin)) rely(origin);
        };
        /** adds a node, after the on-request nodes it reads; with a stack of its own, for long rows */
        const emit = (first) => {
            const path = [];
            const enter = (node) => {
                region.has.add(node);
                region.once ||= node.mode === LiteGraph.ON_REQUEST && !ExecutionEngine.isDeterministic(node);
                path.push({ node, origins: this.origins(node), next: 0 });
            };
            enter(first);
            while (path.length) {
                const frame = path[path.length - 1], { node, origins } = frame;
                if (frame.next === origins.length) {
                    path.pop();
                    place(node);
                    continue;
                }
                const origin = origins[frame.next++];
                if (!this.onRequest(origin)) continue;
                if (!this.compiled.has(origin)) { // the engine's own pull, at the place the engine makes it
                    const at = region.steps.length, here = region;
                    region.steps.push(() => here.pull(origin, at));
                    region.owners.push(node);
                    region.runs.push(null);
                } else if (!region.has.has(origin) && (!steps.has(origin) || this.fed.has(origin))) enter(origin);
            }
        };
        const place = (node) => {
            rely(node);
            if (!steps.has(node)) {
                const before = compiler.issues.length;
                compiler.guard = new CompileGuard(LiteGraph);
                compiler.part = region;
                // whether an engine node is pulled here depends on its mode, which an event can change
                for (const origin of this.origins(node)) if (!this.compiled.has(origin)) compiler.watch(() => origin.mode);
                steps.set(node, compiler.node(node, this.compiled));
                this.guards.set(node, compiler.guard);
                if (compiler.issues.length > before) refused.set(node, compiler.issues[before].reason);
            }
            region.steps.push(steps.get(node));
            region.owners.push(node);
            region.runs.push(node);
            region.guards.add(this.guards.get(node));
        };
        const open = () => {
            region = new CompiledRegion(this);
            this.regions.push(region);
            this.nodes.push(region);
        };
        let room = READ_LIMIT + READ_LIMIT_PER_NODE * graph._nodes.length;
        for (const node of graph._nodes_executable) {
            if (!this.compiled.has(node)) {
                const reads = this.readsAtTurn(node) ? this.origins(node).filter((origin) => this.onRequest(origin) && this.compiled.has(origin)) : [];
                if (reads.length) {
                    open();
                    region.reader = node;
                    region.reads = new Set(reads);
                    for (const origin of reads) {
                        if (!region.has.has(origin) && (!steps.has(origin) || this.fed.has(origin))) emit(origin);
                        relyOn(origin);
                    }
                    room -= region.steps.length + region.guards.size;
                    if (room < 0) return null;
                }
                this.nodes.push(node);
                region = null;
            } else {
                if (!region) open();
                if (!this.takesTurn(node)) region.requests.push(node);
                else if (!region.has.has(node)) emit(node);
                region.turns.push({ node, end: region.steps.length });
            }
        }
        if (refused.size) return refused;
        for (const entry of this.regions) entry.run = compiler.sequence(graph, entry.steps, entry.owners, this);
        // what an edit can change: the compiled nodes in full, each region's in every turn, and
        // the others, only where it could make them compile, before a step
        for (const [node, guard] of this.guards) {
            guard.addNode(node, true, true);
            if (node.mode !== LiteGraph.BYPASS && isSubgraphNode(node, LiteGraph)) guard.addTree(node.subgraph, true);
        }
        for (const entry of this.regions) entry.guard = CompileGuard.merge(LiteGraph, entry.guards);
        const rest = this.rest = new CompileGuard(LiteGraph);
        rest.addGraph(graph);
        for (const node of graph._nodes) if (!this.guards.has(node)) rest.addNode(node, this.formSaid.has(node) && !!(node.subgraph || formOf(node, LiteGraph)));
        return refused;
    }

    /** the regions look after their own nodes: one that is edited gives the step back to the engine */
    current() { return !this.stale && this.rest.current(); }

    /** true for a compiled node that ran: the engine has no memo of that until handOver() */
    hasRun(node) {
        return !this.stale && this.compiled.has(node) && this.regions.some((region) => {
            const at = region.ran ? region.runs.indexOf(node) : -1;
            return at >= 0 && at < region.done;
        });
    }

    /**
     * True when a node the engine is about to pull was computed for that read: nothing to run. Asked
     * again after a change in the same turn (a forced read), it looks for newer data.
     */
    serves(node) {
        const { serving } = this, { ExecutionEngine } = this.LiteGraph;
        if (this.stale || !serving?.reads.has(node) || !serving.scope || serving.scope !== ExecutionEngine._scope || this.graph._version !== this.version) return false;
        // pulled right before the reader's turn; during it, the reader may have changed anything
        if (serving.version === ExecutionEngine._version && this.graph._step_node !== serving.reader) return true;
        if (!serving.current()) return false;
        const open = [node], seen = new Set(open);
        while (open.length) for (const input of open.pop().inputs ?? []) {
            if (input.link == null || isEventSlot(input, this.LiteGraph)) continue;
            const link = this.graph.links[input.link], origin = link && this.graph.getNodeById(link.origin_id);
            if (!origin) continue;
            // an event and a forced read also refresh calculations in ALWAYS mode
            const pulled = this.onRequest(origin) || (ExecutionEngine._forEvent && ExecutionEngine.refreshedByEvents(origin));
            if (this.compiled.has(origin)) {
                if (pulled && !seen.has(origin)) { seen.add(origin); open.push(origin); }
                continue;
            }
            if (pulled) ExecutionEngine.ensureFresh(origin);
            if (link._data_version > serving.version || this.stale) return false;
        }
        return true;
    }

    /**
     * Gives the graph back to the engine, which then knows what ran in this step already. The engine
     * calls it with a node it is about to run: one that is compiled, or that nothing could run, was changed.
     */
    handOver(node) {
        if (this.stale || (node && !this.compiled.has(node) && !this.idle.has(node))) return;
        this.flush();
        this.stale = true;
        const { ExecutionEngine, BYPASS } = this.LiteGraph;
        const lastRun = new Map();
        for (const region of this.regions) {
            if (region.ran) for (const node of region.runs.slice(0, region.done)) if (node && !(lastRun.get(node)?.order > region.order)) lastRun.set(node, region);
        }
        for (const [node, region] of lastRun) {
            if (node.graph !== this.graph) continue;
            const [ran] = this.guards.get(node).nodes;
            ExecutionEngine.remember(node);
            const memo = node._exec_memo;
            memo.scope = region.scope;
            // edited since: the engine runs it again
            memo.props = ran.props;
            memo.bypassed = ran.mode === BYPASS;
            // so it does when an input ran or was set later
            if (this.origins(node).some((origin) => !this.compiled.has(origin) || lastRun.get(origin)?.order > region.order)) memo.stamp = Math.min(memo.stamp, region.version);
        }
    }

    flush() { if (!this.stale && this.regions.some((region) => region.ran)) this.compiler.flush(); }
}

/** a mixed plan of a graph the whole of which cannot be compiled: one part per graph the engine steps */
class MixedPlan {
    constructor(graph, scope = null) {
        const LiteGraph = this.LiteGraph = compiledHost(), { ExecutionEngine } = LiteGraph;
        this.graph = graph;
        this.scope = scope;
        this.model = ExecutionEngine.modelNameFor(graph);
        this.atOnce = ExecutionEngine.valuesAtOnce(graph);
        this.parts = [];
        this.issues = [];
        this.add(graph, ExecutionEngine.rulesFor(graph), new Map());
        /** how many nodes run compiled; a compiled subgraph counts with its inner nodes */
        this.nodes = this.parts.reduce((sum, part) => sum + part.compiler.outputs.size, 0);
    }

    /** false when a graph's model or state leaves no room for compiled regions */
    static supports(graph) {
        const { ExecutionEngine } = compiledHost(), rules = ExecutionEngine.rulesFor(graph);
        return !graph._subgraph_node && !graph.getExecutionBlockReason() && !rules.legacy && rules.frame_pull && rules.refresh === "ancestors" && !rules.once_per_frame;
    }

    add(graph, rules, keep, within) {
        const { LiteGraph, scope } = this;
        for (const node of scope?.leftOut(graph, within) ?? []) if (node.mode !== LiteGraph.NEVER && !keep.has(node)) keep.set(node, LEFT_OUT);
        const part = new MixedPart(graph, rules, LiteGraph, keep);
        this.parts.push(part);
        for (const [node, reason] of part.reasons) {
            const before = this.issues.length;
            if (this.steps(node)) this.add(node.subgraph, rules, this.keptInside(node), scope?.inside(node, within));
            if (this.issues.length === before) this.issues.push({ node: node.id, type: node.type, path: node.getPath?.() ?? null, reason });
        }
    }

    /** a subgraph that only its own turn in the step runs: its inner graph gets regions of its own */
    steps(node) {
        const { LiteGraph } = this;
        return isSubgraphNode(node, LiteGraph) && node.mode === LiteGraph.ALWAYS
            && !(node.inputs ?? []).some((slot) => slot.link != null && isEventSlot(slot, LiteGraph) && LiteGraph.LGraphNode.isExecSlot(slot));
    }

    /** inner nodes the engine also runs or writes outside their turn */
    keptInside(owner) {
        const keep = new Map(), { LiteGraph } = this;
        for (const { node } of owner._promoted ?? []) keep.set(node, "shows a promoted widget");
        if ((owner.inputs ?? []).some((slot) => slot.link != null && isEventSlot(slot, LiteGraph))) {
            for (const node of owner.subgraph._nodes) if (node.type === "graph/input") keep.set(node, "an event entering the subgraph sets it");
        }
        return keep;
    }

    isCurrent() { const { ExecutionEngine } = this.LiteGraph; return ExecutionEngine.modelNameFor(this.graph) === this.model && ExecutionEngine.valuesAtOnce(this.graph) === this.atOnce && this.parts.every((part) => part.current()); }

    step(timing) {
        for (const { graph, nodes } of this.parts) graph._step_nodes = nodes;
        try {
            return this.graph.step(timing);
        } finally {
            for (const { graph } of this.parts) graph._step_nodes = null;
        }
    }

    release() {
        for (const { graph } of this.parts) graph._compiled = null;
        this.LiteGraph.ExecutionEngine._unsettle();
    }

    runs(node) { return this.parts.some((part) => !part.stale && part.compiler.outputs.has(node)); }

    value(node, slot = 0) {
        const owner = typeof node === "object" ? node : this.graph.getNodeById(node);
        for (const { compiler, stale } of this.parts) {
            const found = stale ? null : compiler.read(owner, slot);
            if (found) return found.value;
        }
        return owner?.getOutputValue(slot);
    }

    flush() { for (const part of this.parts) part.flush(); }
}

/** the state of a graph that is not to be compiled in parts, while some of its nodes are left out */
function leftToEngine(graph, nodes) {
    const guard = new CompileGuard(compiledHost());
    guard.addTree(graph);
    return { ok: false, issues: nodes.map((node) => ({ node: node.id, type: node.type, path: node.getPath?.() ?? null, reason: LEFT_OUT })), isCurrent: () => guard.current() };
}

/** steps on the engine before trying again, when a graph changes in every step: doubled each time */
const SETTLE_STEPS = 16, SETTLE_STEPS_MAX = 1024;

/**
 * Steps a graph compiled as far as it can be, and switches by itself after an edit: `mode` is
 * "compiled" (all of it), "mixed" (the engine steps, with compiled regions) or "engine".
 * `step(timing)` takes and does what `graph.step(timing)` does; `flush()` before reading links or
 * outputs. In a compiled graph an error a node throws reaches the caller with `error.node`; in the
 * other modes the graph's error policy applies.
 * `include` and `exclude` choose the nodes to compile: node types ("math/operation", or "math/" for all
 * that begin so), `{types, packs, nodes}` (nodes by id, path or object) or a function of the node.
 * The rest runs on the engine. They are asked when the graph is compiled, not in every step.
 * @param {LGraph} graph
 * @param {{mixed?: boolean, include?: *, exclude?: *, onChange?: (state: {mode: string, compiled: boolean, issues: object[], compiledNodes: number}) => void}} [options]
 *   mixed false: compile the whole graph or nothing
 */
export function createCompiledStepper(graph, { mixed = true, include, exclude, onChange } = {}) {
    const scope = include == null && exclude == null ? null : new CompileScope(compiledHost(), { include, exclude });
    let plan = null, mode = "engine", steps = 0, quick = 0, rest = 0;
    const state = () => ({ mode, compiled: mode === "compiled", issues: plan?.issues ?? [], compiledNodes: mode === "engine" ? 0 : plan.nodes });
    const refresh = () => {
        if (rest > 0) { rest--; return; }
        if (plan?.isCurrent()) return;
        if (mode !== "engine") plan.flush();
        plan?.release?.();
        // something changes the graph in every step: compiling again each time costs more than it saves
        // (a mixed plan sees an edit within the step, so it is replaced one step later)
        const short = !!plan && !plan.resting && steps < (mode === "mixed" ? 3 : 2);
        if (short) quick++;
        else if (!plan?.resting) quick = 0;
        steps = 0;
        if (short && quick >= 4) {
            rest = Math.min(SETTLE_STEPS_MAX, SETTLE_STEPS * 2 ** (quick - 4)) - 1;
            plan = { resting: true, issues: [{ node: null, type: null, path: null, reason: "the graph changes in every step" }], isCurrent: () => false };
            mode = "engine";
        } else {
            const leftOut = scope?.leftOut(graph) ?? [];
            plan = leftOut.length ? leftToEngine(graph, leftOut) : compileGraph(graph);
            mode = plan.ok ? "compiled" : "engine";
            if (!plan.ok && mixed && MixedPlan.supports(graph)) {
                plan = new MixedPlan(graph, scope);
                if (plan.nodes) mode = "mixed";
                else plan.release();
            }
        }
        onChange?.(state());
    };
    return {
        get mode() { return mode; },
        get compiled() { return mode === "compiled"; },
        get compiledNodes() { return state().compiledNodes; },
        get issues() { return plan?.issues ?? []; },
        step(timing) {
            if (graph.paused) return true;
            refresh();
            steps++;
            if (mode === "mixed") return plan.step(timing);
            if (mode === "engine") return graph.step(timing);
            const { time } = graph._beginStep(timing);
            plan.step(time);
            return graph.status === graph.constructor.STATUS_RUNNING;
        },
        value(node, slot = 0) {
            if (mode !== "engine") return plan.value(node, slot);
            return (typeof node === "object" ? node : graph.getNodeById(node))?.getOutputValue(slot);
        },
        /** true while a node runs compiled; the engine sets the links of all others */
        runs(node) { return mode !== "engine" && plan.runs(typeof node === "object" ? node : graph.getNodeById(node)); },
        flush() { if (mode !== "engine") plan.flush(); },
    };
}
