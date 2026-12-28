// The compatibility editor: work with graphs of other node editors. The parts come from the library
// (InteropWorkbench); this page gives them their places, the node lists in ../palettes and a store.
import { LiteGraph, LGraph, LGraphCanvas } from "/build/litegraph.js";
import { Interop, InteropWorkbench, registerInterop } from "/build/litegraph.interop.js";

const KEPT = "litegraph.compat.kept";
const DRAFT = "litegraph.compat.draft";
const LISTS = "litegraph.compat.lists";
const element = (id) => document.getElementById(id);
/** browser storage may be full or switched off: the editor works without it */
const stored = (key) => {
    try { return localStorage.getItem(key); } catch { return null; }
};

LiteGraph.actionHistory_enabled = true;
// off for library users, on in this editor; what the user chose in Settings still wins
LiteGraph.settings.load({ litegraph_settings: 1, values: {
    "LiteGraph.Interop.PasteDetection": true,
    "LiteGraph.Interop.CopyToSystemClipboard": true,
    "LiteGraph.Interop.CopyAsHost": true,
} }, { asDefaults: true });

const graph = new LGraph();
const canvas = new LGraphCanvas(element("graph"), graph);
canvas.show_info = false;
canvas.render_canvas_border = false;
registerInterop({ canvas });

const frame = element("graph-frame");
const resize = () => canvas.resize(frame.clientWidth, frame.clientHeight);
new ResizeObserver(resize).observe(frame);
resize();

const url = (file) => new URL(`../palettes/${file}`, import.meta.url);
const getJson = async (file) => {
    const response = await fetch(url(file));
    if (!response.ok) throw new Error(`${file} was not found (status ${response.status})`);
    return response.json();
};
let packs = [];
try {
    packs = (await getJson("index.json")).map((pack) => ({ ...pack, load: () => getJson(pack.file) }));
} catch (error) {
    console.warn("The node lists were not loaded:", error);
}

// lists loaded from files can be larger than localStorage takes
const database = (mode, run) => new Promise((resolve, reject) => {
    const open = indexedDB.open("litegraph.compat", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("lists");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
        const transaction = open.result.transaction("lists", mode);
        const request = run(transaction.objectStore("lists"));
        transaction.oncomplete = () => { open.result.close(); resolve(request.result); };
        transaction.onerror = transaction.onabort = () => { open.result.close(); reject(transaction.error); };
    };
});

const asked = new URLSearchParams(location.search).get("format");
const workbench = new InteropWorkbench(canvas, {
    toolbar: element("toolbar"), palette: element("palette"), inspector: element("inspector"), format: asked ?? "node-red", packs,
    kept: { load: () => stored(KEPT), save: (text) => localStorage.setItem(KEPT, text) },
    lists: { load: async () => (await database("readonly", (store) => store.get("loaded"))) ?? [], save: (lists) => database("readwrite", (store) => store.put(lists, "loaded")) },
});
let chosen = null;
try { chosen = JSON.parse(stored(LISTS)); } catch { /* the usual lists */ }
const isOn = (pack) => (Array.isArray(chosen) ? chosen.includes(pack.id) : pack.on);
await Promise.all(packs.filter(isOn).map((pack) => workbench.setPack(pack.id, true)));
let lists = String(workbench.wantedPacks);
Interop.onChange(() => { // also when the report turned a list on
    if (String(workbench.wantedPacks) === lists) return;
    lists = String(workbench.wantedPacks);
    try { localStorage.setItem(LISTS, JSON.stringify(workbench.wantedPacks)); } catch { /* not remembered */ }
});

// the draft: what was on the canvas comes back after a reload; nothing leaves this browser
const draft = stored(DRAFT);
if (draft) {
    let result = null;
    try { result = graph.configureValidated(JSON.parse(draft)); } catch (error) { console.warn(error); }
    if (result?.ok) canvas.fitGraph();
    else element("draft").textContent = "The last draft could not be read";
}
let timer = null;
const save = () => {
    clearTimeout(timer);
    timer = null;
    try {
        if (graph._nodes.length || graph._groups.length) localStorage.setItem(DRAFT, JSON.stringify(graph.serialize()));
        else localStorage.removeItem(DRAFT);
        element("draft").textContent = graph._nodes.length ? "Draft saved in this browser" : "";
    } catch {
        element("draft").textContent = "The draft cannot be saved in this browser: use Save file";
    }
};
const hint = () => { element("hint").hidden = graph._nodes.length > 0 || graph._groups.length > 0; };
graph.events.on("graph-changed", () => {
    hint();
    timer ??= setTimeout(save, 800);
});
window.addEventListener("pagehide", () => { if (timer) save(); });
hint();

element("clear").addEventListener("click", () => {
    // one undo step brings everything back
    graph.transact("clear", () => { for (const item of [...graph._nodes, ...graph._groups]) graph.remove(item); });
    workbench.fileName = "";
    canvas.canvas.focus();
});

Object.assign(window, { graph, canvas, workbench }); // for the console and the browser checks
document.body.dataset.ready = "true";
