import { GL } from "/vendor/litegl.js";
import { createDemoMenu, exampleGroups, fetchExampleManifest } from "./examples.js";

// Texture and geometry nodes in the upstream bundle register only if LiteGL is already loaded.
const runtime = document.createElement("script");
runtime.src = "/editor/legacy-runtime.js";
await new Promise((resolve, reject) => {
    runtime.onload = resolve;
    runtime.onerror = () => reject(new Error("Could not load the legacy LiteGraph runtime"));
    document.head.append(runtime);
});
await import("./upstream-editor.js");
await import("./upstream-demo-nodes.js");

const { LiteGraph, LGraph } = window;
LiteGraph.node_images_path = "imgs/";
const editor = new LiteGraph.Editor("main");
const { graph, graphcanvas } = editor;
Object.assign(window, { graph, graphcanvas });

const toolbar = document.createElement("div");
toolbar.id = "LGEditorTopBarSelector";
toolbar.innerHTML = `
    <button class="btn" id="save" type="button">Save</button>
    <button class="btn" id="load" type="button">Load</button>
    <button class="btn" id="open" type="button">Open JSON</button>
    <input id="file" type="file" accept=".json,application/json" aria-label="Open workflow JSON" hidden>
    <button class="btn" id="download" type="button">Download</button>
    <button class="btn" id="webgl" type="button">WebGL</button>
    <button class="btn" id="multiview" type="button">Multiview</button>
    <a class="lg-editor-switch" href="editor_build.html">Current editor</a>`;
editor.tools.append(toolbar);
const status = document.createElement("output");
status.id = "legacy-status";
status.setAttribute("aria-live", "polite");
editor.footer.querySelector(".tools-left").append(status);
const file = toolbar.querySelector("#file");
const saveKey = "litegraph legacy saved workflow";
const backupKey = "litegraph legacy backup workflow";

function resize() {
    graphcanvas.resize();
    if (editor.graphcanvas2) {
        const { width, height } = editor.canvas;
        graphcanvas.viewport = [0, 0, width / 2 - 2, height];
        editor.graphcanvas2.viewport = [width / 2, 0, width / 2, height];
    }
}
window.addEventListener("resize", resize);
document.addEventListener("fullscreenchange", resize);

function showError(error) {
    status.textContent = `Could not open the workflow. ${error.message}`;
}

function showWorkflow(workflow) {
    checkNodes(workflow);
    if (graph.status === LGraph.STATUS_RUNNING) editor.onPlayButton();
    graph.configure(workflow);
    graphcanvas.ds.reset();
    graphcanvas.setDirty(true, true);
    status.textContent = "Workflow opened";
}

function checkNodes(workflow) {
    if (!Array.isArray(workflow?.nodes)) throw new Error("Expected a workflow with a nodes array");
    for (const node of workflow.nodes) {
        if (!Object.hasOwn(LiteGraph.registered_node_types, node.type)) {
            throw new Error(`Unknown legacy node type: ${node.type}`);
        }
        if (node.subgraph) checkNodes(node.subgraph);
    }
}

let pendingDemo;
const setDemoGroups = createDemoMenu(toolbar, async (item) => {
    pendingDemo?.abort();
    const request = pendingDemo = new AbortController();
    try {
        if (item.id === "autobackup") {
            restore(backupKey);
        } else if (!item.url) {
            showWorkflow({ nodes: [] });
        } else {
            const response = await fetch(item.url, { signal: request.signal });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const workflow = await response.json();
            if (!request.signal.aborted) showWorkflow(workflow);
        }
    } catch (error) {
        if (!request.signal.aborted) showError(error);
    } finally {
        if (pendingDemo === request) pendingDemo = null;
    }
}, [{ id: "empty", title: "Empty" }, { id: "autobackup", title: "Auto backup" }]);
setDemoGroups([]);
fetchExampleManifest("legacy-examples/")
    .then((manifest) => setDemoGroups(exampleGroups(manifest, [], { base: "legacy-examples/" })))
    .catch((error) => { status.textContent = `Could not load the Demo catalog. ${error.message}`; });

function restore(key) {
    const saved = localStorage.getItem(key);
    if (saved) showWorkflow(JSON.parse(saved));
    else status.textContent = "No saved workflow";
}

async function openFile(selected) {
    pendingDemo?.abort();
    try {
        showWorkflow(JSON.parse(await selected.text()));
    } catch (error) {
        showError(error);
    }
}
graphcanvas.onDropItem = (event) => {
    const selected = [...event.dataTransfer.files].find((item) => /\.json$/i.test(item.name));
    if (selected) openFile(selected);
};
toolbar.querySelector("#open").addEventListener("click", () => file.click());
file.addEventListener("change", () => {
    if (file.files[0]) openFile(file.files[0]);
    file.value = "";
});
toolbar.querySelector("#save").addEventListener("click", () => {
    localStorage.setItem(saveKey, JSON.stringify(graph.serialize()));
    status.textContent = "Workflow saved";
});
toolbar.querySelector("#load").addEventListener("click", () => {
    pendingDemo?.abort();
    try {
        restore(saveKey);
    } catch (error) {
        showError(error);
    }
});
window.addEventListener("beforeunload", () => {
    localStorage.setItem(backupKey, JSON.stringify(graph.serialize()));
});
toolbar.querySelector("#download").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(graph.serialize(), null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "workflow.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});

toolbar.querySelector("#multiview").addEventListener("click", () => {
    if (editor.graphcanvas2) {
        editor.graphcanvas2.stopRendering();
        editor.graphcanvas2.setGraph(null);
        editor.graphcanvas2.unbindEvents();
        editor.graphcanvas2 = null;
        graphcanvas.viewport = null;
        graphcanvas.setDirty(true, true);
    } else {
        editor.addMultiview();
    }
});

let preview;
toolbar.querySelector("#webgl").addEventListener("click", () => {
    if (preview) {
        preview.hidden = !preview.hidden;
        return;
    }
    const canvas = document.createElement("canvas");
    canvas.className = "legacy-webgl-preview";
    canvas.setAttribute("aria-label", "WebGL preview");
    canvas.width = 400;
    canvas.height = 300;
    try {
        const gl = GL.create({ canvas });
        graph.onBeforeStep = () => {
            gl.makeCurrent();
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        };
        const area = editor.content.querySelector(".editor-area");
        let expanded = false;
        canvas.addEventListener("click", () => {
            expanded = !expanded;
            canvas.width = expanded ? area.clientWidth : 400;
            canvas.height = expanded ? area.clientHeight : 300;
        });
        area.append(canvas);
        preview = canvas;
    } catch (error) {
        status.textContent = `WebGL is unavailable. ${error.message}`;
    }
});
