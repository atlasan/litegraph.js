// Runs flows.cjs inside LiteGraph graphs, with the unmodified node files of Node-RED packs, and compares
// the messages with those of the real runtime (run-node-red.cjs). An experiment: the packs run with the
// full rights of this process.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

const work = path.resolve(process.argv[2] ?? fileURLToPath(new URL("./work", import.meta.url)));
const print = console.log;
for (const level of ["log", "info", "warn", "debug"]) console[level] = () => {};
const { LiteGraph } = await import(new URL("../../build/litegraph.headless.js", import.meta.url).href);
const require = createRequire(import.meta.url);
const flows = require("./flows.cjs");
const redUtil = require(`${work}/node_modules/@node-red/util`).util;

// --- the part of RED that node files use ---

function contextStore() {
    const values = new Map();
    return {
        get(key, store, done) {
            const callback = typeof store === "function" ? store : done;
            return callback ? callback(null, values.get(key)) : values.get(key);
        },
        set(key, value, store, done) {
            values.set(key, value);
            (typeof store === "function" ? store : done)?.();
        },
        keys: () => [...values.keys()],
    };
}

const constructors = new Map(); // Node-RED type -> constructor
const nodes = new Map(); // id -> running node
const globalContext = contextStore();
let flowContext = contextStore();

function RedNode(definition) {
    EventEmitter.call(this);
    Object.assign(this, { id: definition.id, type: definition.type, z: definition.z, name: definition.name, wires: definition.wires, credentials: {} });
    const context = Object.assign(contextStore(), { flow: flowContext, global: globalContext });
    this.context = () => context;
    this._flow = { path: this.z, flow: { id: this.z, label: this.z }, getSetting: (key) => process.env[key] };
    nodes.set(this.id, this);
}
Object.setPrototypeOf(RedNode.prototype, EventEmitter.prototype);
Object.assign(RedNode.prototype, {
    log() {}, warn() {}, debug() {}, trace() {}, status() {}, metric: () => false,

    /** Node-RED delivers asynchronously */
    receive(message = {}) {
        message._msgid ??= redUtil.generateId();
        setImmediate(() => this.emit("input", message, (out) => this.send(out), (error) => error && this.error(error, message)));
    },

    /** every delivery after the first gets its own copy */
    send(out) {
        if (out === null || out === undefined) return;
        let sent = false;
        (Array.isArray(out) ? out : [out]).forEach((messages, port) => {
            for (const link of [...(this.graphNode.outputs[port]?.links ?? [])]) {
                for (const message of [messages].flat()) {
                    if (message === null || message === undefined) continue;
                    message._msgid ??= redUtil.generateId();
                    const copy = sent ? redUtil.cloneMessage(message) : message;
                    sent = true;
                    this.graphNode.triggerSlot(port, copy, link);
                }
            }
        });
    },

    /** errors go to the Catch nodes of the same flow */
    error(error, message) {
        if (!message) return;
        for (const node of nodes.values()) {
            if (node.type !== "catch" || node.z !== this.z) continue;
            const copy = redUtil.cloneMessage(message);
            if ("error" in copy) copy._error = copy.error;
            node.receive({ ...copy, error: { message: String(error), source: { id: this.id, type: this.type } } });
        }
    },
});

const routes = new Proxy({}, { get: () => () => {} });
const RED = {
    util: redUtil,
    events: new EventEmitter(),
    settings: { functionExternalModules: false, httpNodeRoot: "/", get: () => undefined },
    log: { info() {}, warn() {}, error() {}, debug() {}, trace() {}, log() {}, audit() {}, metric: () => false, addHandler() {}, removeHandler() {} },
    hooks: { add() {}, remove() {}, trigger: (_name, _payload, done) => done?.() },
    auth: { needsPermission: () => (_request, _response, next) => next?.() },
    httpAdmin: routes,
    httpNode: routes,
    comms: { publish() {} },
    library: { register() {} },
    plugins: { registerPlugin() {}, get() {} },
    _: (key) => key,
    nodes: {
        registerType(type, constructor) {
            constructors.set(type, constructor);
            if (!(constructor.prototype instanceof RedNode)) Object.setPrototypeOf(constructor.prototype, RedNode.prototype);
        },
        createNode: (node, definition) => RedNode.call(node, definition),
        getNode: (id) => nodes.get(id),
        eachNode: (visit) => nodes.forEach(visit),
        getCredentials: () => ({}),
        addCredentials() {},
    },
};

// --- the node files ---

function nodeFiles() {
    const files = [];
    const walk = (folder) => {
        for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
            const full = path.join(folder, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (full.endsWith(".js") && fs.existsSync(full.replace(/js$/, "html"))) files.push(full);
        }
    };
    walk(`${work}/node_modules/@node-red/nodes/core`);
    for (const pack of Object.keys(JSON.parse(fs.readFileSync(`${work}/package.json`)).dependencies)) {
        const manifest = JSON.parse(fs.readFileSync(`${work}/node_modules/${pack}/package.json`));
        for (const file of Object.values(manifest["node-red"]?.nodes ?? {})) files.push(`${work}/node_modules/${pack}/${file}`);
    }
    return files;
}

const files = nodeFiles();
const failed = [];
for (const file of files) {
    try {
        require(file)(RED);
    } catch (error) {
        failed.push(`${path.basename(file)}: ${error.message.split("\n")[0]}`);
    }
}

// --- LiteGraph nodes around them ---

class RedGraphNode extends LiteGraph.LGraphNode {
    start(definition) {
        const outputs = definition.outputs ?? definition.wires.length;
        for (let i = 0; i < Math.max(1, outputs); i++) this.addOutput(`out${i + 1}`, LiteGraph.EVENT);
        const constructor = constructors.get(definition.type);
        this.red = Object.create(constructor.prototype);
        this.red.graphNode = this;
        constructor.call(this.red, definition);
    }

    onAction(_action, message) {
        this.red.receive(message);
    }
}
LiteGraph.registerNodeType("probe/node-red", RedGraphNode);

const received = flows.map(() => []);
class SinkNode extends LiteGraph.LGraphNode {
    onAction(_action, message) {
        received[this.flowIndex].push(flows.clean(message));
    }
}
LiteGraph.registerNodeType("probe/sink", SinkNode);

/** an input holds one link here: every further wire gets a slot of its own */
function connect(from, port, to) {
    let slot = to.inputs?.findIndex((input) => input.link === null || input.link === undefined) ?? -1;
    if (slot === -1) {
        to.addInput("msg", LiteGraph.EVENT);
        slot = to.inputs.length - 1;
    }
    from.connect(port, to, slot);
}

flows.forEach((flow, index) => {
    const z = `f${index}`;
    const graph = new LiteGraph.LGraph();
    const placed = new Map();
    flowContext = contextStore();
    const definitions = flows.expand(flow, z);
    for (const definition of definitions) {
        // the Node-RED runtime turns the links of a Link Out node into wires before it starts
        if (definition.type === "link out" && definition.mode === "link") definition.wires = [definition.links];
        const node = LiteGraph.createNode("probe/node-red");
        graph.add(node);
        node.start(definition);
        placed.set(definition.id, node);
    }
    const sink = LiteGraph.createNode("probe/sink");
    sink.flowIndex = index;
    graph.add(sink);
    placed.set(`${z}-sink`, sink);
    for (const { id, wires } of definitions) wires.forEach((targets, port) => targets.forEach((target) => connect(placed.get(id), port, placed.get(target))));
    for (const message of flow.msgs) nodes.get(definitions[0].id).receive(structuredClone(message));
});

await new Promise((resolve) => setTimeout(resolve, 900));
const reference = JSON.parse(fs.readFileSync(`${work}/node-red.json`));
let same = 0;
flows.forEach((flow, i) => {
    if (reference[i].length && JSON.stringify(reference[i]) === JSON.stringify(received[i])) same++;
    else print("different:", flow.name, "\n  Node-RED ", reference[i], "\n  LiteGraph", received[i]);
});
print({ files: files.length, failed, types: constructors.size, flows: flows.length, same });
process.exit(same === flows.length && !failed.length ? 0 : 1);
