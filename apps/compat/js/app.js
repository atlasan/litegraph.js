// The compatibility editor: work with graphs of other node editors. The parts come from the library
// (InteropWorkbench); this page gives them their places and the node list of Node-RED's own nodes.
import { LiteGraph, LGraph, LGraphCanvas } from "/build/litegraph.js";
import { Interop, InteropWorkbench, registerInterop } from "/build/litegraph.interop.js";

const element = (id) => document.getElementById(id);

LiteGraph.actionHistory_enabled = true;
// off for library users, on in this editor; what the user chose in Settings still wins
LiteGraph.settings.load({ litegraph_settings: 1, values: {
    "LiteGraph.Interop.PasteDetection": true,
    "LiteGraph.Interop.CopyToSystemClipboard": true,
} }, { asDefaults: true });

const graph = new LGraph();
const canvas = new LGraphCanvas(element("graph"), graph);
registerInterop({ canvas });

const frame = element("graph-frame");
const resize = () => canvas.resize(frame.clientWidth, frame.clientHeight);
new ResizeObserver(resize).observe(frame);
resize();

const asked = new URLSearchParams(location.search).get("format");
const workbench = new InteropWorkbench(canvas, { toolbar: element("toolbar"), palette: element("palette"), inspector: element("inspector"), format: asked ?? "node-red" });
try {
    const response = await fetch(new URL("../palettes/node-red-core.json", import.meta.url));
    if (!response.ok) throw new Error(`status ${response.status}`);
    Interop.addPalette(await response.json());
} catch (error) {
    console.warn("The Node-RED node list was not loaded:", error);
}
Object.assign(window, { graph, canvas, workbench }); // for the console and the browser checks
document.body.dataset.ready = "true";
