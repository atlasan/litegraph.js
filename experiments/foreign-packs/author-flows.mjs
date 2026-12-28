// Builds Node-RED flows in LiteGraph from the generated node list and writes them as Node-RED files:
// one node of every core type, a small flow that is wired and edited here, the same flow with kept
// nodes in it, and one node of every type of the other packs in apps/compat/palettes. check-authored.cjs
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
    const { ok, node, nodes, issues } = Interop.create(graph, "node-red", type, { pos });
    if (!ok) throw new Error(`${type}: ${issues[0].message}`);
    for (const [name, value] of Object.entries(settings)) node.setProperty(name, value);
    return nodes?.length > 1 ? nodes : node;
};
const save = (graph, name) => {
    const { ok, text, issues } = Interop.write(graph, { format: "node-red", complete: true, verify: true });
    const lost = issues.find((issue) => issue.code === "not-verified");
    if (lost) throw new Error(`${name}: ${lost.message}`);
    if (!ok) throw new Error(`${name}: ${issues[0].message}`);
    fs.mkdirSync(work, { recursive: true });
    fs.writeFileSync(path.join(work, name), text);
    return { count: JSON.parse(text).length, warned: issues.filter((issue) => ["empty-field", "missing-config"].includes(issue.code)).map((issue) => issue.message.split(":")[0]) };
};

const all = new LGraph();
const types = Interop.paletteTypes("node-red");
types.forEach((entry, i) => create(all, entry.type, [(i % 6) * 260, Math.floor(i / 6) * 90]));
const { count: allCount } = save(all, "authored-all.json");

// change → switch → a function or a template → the checker's sink
const wire = (from, slot, to) => from.connect(slot, to, Math.max(0, to.inputs.findIndex((input) => input.link == null)));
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
wire(words, 0, sink);
save(flow, "authored-flow.json");

// the same flow, put together from kept nodes: one entry with four wired nodes, one with a single node
const reused = new LGraph();
const removeKept = Interop.addPalette({ litegraph_palette: 1, format: "node-red", types: [["Sort", [start, branch, double, words]], ["Sink", [sink]]].map(([title, nodes]) => {
    const { ok, entry, issues } = Interop.keep(flow, nodes, { title });
    if (!ok) throw new Error(`${title}: ${issues[0].message}`);
    return entry;
}) });
const id = (title) => Interop.paletteTypes("node-red").find((entry) => entry.title === title).id;
const sort = create(reused, id("Sort"), [0, 0]);
const end = create(reused, id("Sink"), [780, 0]);
wire(sort.find((node) => node.interop.type === "function"), 0, end);
wire(sort.find((node) => node.interop.type === "template"), 0, end);
save(reused, "authored-kept.json");
removeKept();

// every type of the other node lists; the checker uses those whose pack its Node-RED has
const palettes = new URL("../../apps/compat/palettes/", import.meta.url);
const packs = new LGraph();
let packTypes = 0;
for (const pack of JSON.parse(fs.readFileSync(new URL("index.json", palettes), "utf8"))) {
    if (pack.format !== "node-red" || pack.file === "node-red-core.json") continue;
    const palette = JSON.parse(fs.readFileSync(new URL(pack.file, palettes), "utf8"));
    Interop.addPalette(palette);
    for (const { type, hidden } of palette.types) {
        if (hidden) continue;
        create(packs, type, [(packTypes % 6) * 320, Math.floor(packTypes / 6) * 120]);
        packTypes++;
    }
}
// a new node with settings still to fill in may refuse to start: the checker compares this with our warnings
const { warned } = save(packs, "authored-packs.json");
const needy = new Set([...warned, ...Interop.paletteTypes("node-red").filter((entry) => entry.credentials?.length).map((entry) => entry.type)]);
fs.writeFileSync(path.join(work, "authored-packs-warned.json"), JSON.stringify([...needy]));
print(`written: ${types.length} types in ${allCount} items, ${packTypes} types of other packs, and a flow with ${flow._nodes.length} nodes, once more from kept nodes`);
process.exit(0);
