// Builds Node-RED flows in LiteGraph from the generated node list and writes them as Node-RED files:
// one node of every core type, and a small flow that is wired and edited here. check-authored.cjs
// gives the files to a real Node-RED.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bundlePath } from "../../tools/local-build.mjs";

const work = path.resolve(process.argv[2] ?? fileURLToPath(new URL("./work", import.meta.url)));
const load = (file) => import(pathToFileURL(bundlePath(`build/${file}`)).href);
const print = console.log;
for (const level of ["log", "info", "debug"]) console[level] = () => {};
const { LiteGraph, LGraph } = await load("litegraph.js");
const { Interop, registerInterop } = await load("litegraph.interop.js");
registerInterop({ only: ["node-red"] });
Interop.addPalette(fs.readFileSync(new URL("../../apps/compat/palettes/node-red-core.json", import.meta.url), "utf8"));

const create = (graph, type, pos, settings = {}) => {
    const { ok, node, issues } = Interop.create(graph, "node-red", type, { pos });
    if (!ok) throw new Error(`${type}: ${issues[0].message}`);
    for (const [name, value] of Object.entries(settings)) node.setProperty(name, value);
    return node;
};
const save = (graph, name) => {
    const { ok, text, issues } = Interop.write(graph, { format: "node-red", complete: true });
    if (!ok) throw new Error(`${name}: ${issues[0].message}`);
    fs.mkdirSync(work, { recursive: true });
    fs.writeFileSync(path.join(work, name), text);
    return JSON.parse(text).length;
};

const all = new LGraph();
const types = Interop.paletteTypes("node-red");
types.forEach((entry, i) => create(all, entry.type, [(i % 6) * 260, Math.floor(i / 6) * 90]));
const allCount = save(all, "authored-all.json");

// change → switch → a function or a template → the checker's sink
const flow = new LGraph();
const start = create(flow, "change", [0, 0], { name: "start", rules: [{ t: "set", p: "topic", pt: "msg", to: "sorted", tot: "str" }] });
const branch = create(flow, "switch", [260, 0], { property: "payload", rules: [{ t: "gt", v: "10", vt: "num" }, { t: "else" }], checkall: "false" });
const double = create(flow, "function", [520, -60], { func: "msg.payload = msg.payload * 2;\nreturn msg;" });
const words = create(flow, "template", [520, 60], { template: "small: {{payload}} ({{topic}})" });
const sink = create(flow, "function", [780, 0], { name: "sink", func: "global.get('sink')(msg.payload);" });
start.connect(0, branch, 0);
branch.connect(0, double, 0);
branch.connect(1, words, 0);
double.connect(0, sink, 0);
words.connect(0, sink, sink.inputs.findIndex((input) => input.link == null) === -1 ? 0 : sink.inputs.findIndex((input) => input.link == null));
save(flow, "authored-flow.json");
print(`written: ${types.length} types in ${allCount} items, and a flow with ${flow._nodes.length} nodes`);
process.exit(0);
