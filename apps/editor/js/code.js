
import { LiteGraph } from "../../../src/litegraph.js";
import { workflowGroups, workflowPrefix, workflowName, workflowFilename } from "./workflows.js";
import { Editor, DraftAutosave } from "../../../src/litegraph-editor.js";
import { fetchExampleManifest, exampleGroups, createDemoMenu, renderExampleHelp } from "./examples.js";

export var gl = null; // webgl_canvas

// remove to prevent access from the console (why should?)
// if (typeof(global)=="object") global.LiteGraph = LiteGraph;
// if (typeof(window)=="object") window.LiteGraph = LiteGraph;

LiteGraph.log_info("LiteGraph included");
LiteGraph.initialize();

var webgl_canvas = null;

LiteGraph.node_images_path = "../nodes_data/";

var editor = new Editor("main",{miniwindow:false});
editor.graphcanvas.open_node_details_on_double_click = false;
window.graphcanvas = editor.graphcanvas;
loadStartupSettings(editor.graphcanvas);
// `?profile=standard` (essential, all, empty or one a host defined): the packs this editor uses (LiteGraph.profiles)
const startupProfile = new URLSearchParams(location.search).get("profile");
if (startupProfile) {
    try { LiteGraph.profiles.attach(editor.graph, { profile: startupProfile }); }
    catch (error) { editor.graphcanvas.showExecutionNotice(error.message); }
}

/**
 * A host's settings file, as defaults (what the user changed still wins): `?settings=<url>` on the
 * same origin, or `?settings` alone for `settings.json` beside this page. Never fetched otherwise,
 * so a page without it makes no extra request.
 */
async function loadStartupSettings(canvas) {
    const params = new URLSearchParams(location.search);
    if (!params.has("settings")) return;
    const url = new URL(params.get("settings") || "settings.json", location.href);
    if (url.origin !== location.origin) {
        canvas.showExecutionNotice?.(`Settings file not loaded: ${url.origin} is not this page's origin`, 6000);
        return;
    }
    try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
        const result = LiteGraph.settings.load(await response.text(), { asDefaults: true });
        const refused = result.refused.map((r) => `${r.id}: ${r.reason}`);
        canvas.showExecutionNotice?.(`Settings file ${url.pathname.split("/").pop()}: ${result.applied.length} applied` +
            (refused.length ? `, ${refused.length} refused (${refused.slice(0, 2).join("; ")})` : ""), refused.length ? 8000 : 2500);
        canvas.setDirty(true, true);
    } catch (error) {
        canvas.showExecutionNotice?.(`Settings file not loaded: ${error.message}`, 6000);
    }
}
// off for library users, on in this editor; what the user chose in Settings still wins
LiteGraph.settings.load({ litegraph_settings: 1, values: { "LiteGraph.Canvas.LinkDropOnWidget": true } }, { asDefaults: true });
const graph = window.graph = editor.graph;
// The canvas owns its backing-store ratio. Observe its layout so docking guides and
// responsive toolbars use the same CSS-pixel geometry as drawing and pointer input.
const canvasLayout = new ResizeObserver(() => editor.graphcanvas.resize());
canvasLayout.observe(editor.canvas.parentNode);
window.addEventListener("resize", () => editor.graphcanvas.resize());
//window.addEventListener("keydown", editor.graphcanvas.processKey.bind(editor.graphcanvas) );
const confirmExit = (event) => {
    event.preventDefault();
    event.returnValue = true;
};
function updateExitWarning() {
    if (editor.graph.isModified) window.addEventListener("beforeunload", confirmExit);
    else window.removeEventListener("beforeunload", confirmExit);
}
editor.graph.events.on("modified-changed", updateExitWarning);
updateExitWarning();
window.addEventListener("pagehide", () => {
    try { DraftAutosave.defaultStorage()?.setItem("litegraphg demo backup", JSON.stringify(editor.graph.serialize())); }
    catch (error) { LiteGraph.log_warn("Editor:", "Backup unavailable", error); }
});

// allow_scripts is decided by js/defaults.js (on for the default page, off for the mobile and
// event_based presets); do not set it here, this script runs after the presets.

//test
//editor.graphcanvas.viewport = [200,200,400,400];

function clearWorkflowOverlays() {
    graphcanvas.closePanels();
    const host = graphcanvas.canvas.parentNode;
    for (const report of host.querySelectorAll("#missing-nodes-panel")) {
        if (report.canvas === graphcanvas) report.close();
    }
    graphcanvas._executionNotice?.remove();
    graphcanvas._executionNotice = null;
}

function frameWorkflow() {
    const { graph, graphcanvas } = editor;
    graphcanvas.setGraph(graph);
    const { ds, cssWidth, cssHeight } = graphcanvas;
    ds.reset();
    const items = [...graph._nodes, ...graph._groups];
    if (items.length && cssWidth > 96 && cssHeight > 96) {
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        const bounds = new Float32Array(4);
        for (const item of items) {
            const [x, y, width, height] = item.getBounding(bounds);
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x + width);
            bottom = Math.max(bottom, y + height);
        }
        // Below 60% the renderer uses overview shapes. Start narrow canvases at
        // readable zoom and expose the first controls; users can pan or zoom out.
        const minimum = cssWidth < 600 ? Math.max(ds.min_scale, 0.6) : ds.min_scale;
        ds.scale = Math.max(minimum, Math.min(1, (cssWidth - 96) / (right - left), (cssHeight - 96) / (bottom - top)));
        ds.offset[0] = right - left > (cssWidth - 96) / ds.scale ? 48 / ds.scale - left : (cssWidth / ds.scale - left - right) / 2;
        ds.offset[1] = bottom - top > (cssHeight - 96) / ds.scale ? 48 / ds.scale - top : (cssHeight / ds.scale - top - bottom) / 2;
    }
    graphcanvas.setDirty(true, true);
}

window.addEventListener("load", (event) => {
		
	const elem = document.createElement("span");
	elem.id = "LGEditorTopBarSelector";
	elem.innerHTML = `
        <button class="btn" id="new-workflow" type="button">New</button>
        <button class="btn" id="save" type="button">Save</button>
        <button class="btn" id="download" type="button">Download</button>
        <button class="btn" id="webgl" type="button">WebGL</button>
        <button class="btn" id="multiview" type="button">Multiview</button>`;
	editor.tools.appendChild(elem);
    const legacyLink = document.createElement("a");
    legacyLink.className = "lg-editor-switch";
    legacyLink.href = "editor_legacy.html";
    legacyLink.textContent = "Legacy editor";
    elem.append(legacyLink);
    const exampleHelp = document.createElement("details");
    exampleHelp.className = "lg-example-help";
    exampleHelp.hidden = true;
    exampleHelp.open = true;
    editor.content.appendChild(exampleHelp);
    exampleHelp.addEventListener("toggle", () => {
        graphcanvas.resize();
        frameWorkflow();
    });
    let pendingWorkflow, groups = [];
    const storage = DraftAutosave.defaultStorage();
    const notice = message => editor.graphcanvas.showExecutionNotice(message);
    // the host policy, when one is set (LiteGraph.profiles); the refusal is shown on the canvas
    const allowed = action => LiteGraph.profiles?.permits(action, graph, { canvas: editor.graphcanvas }) ?? true;
    const replace = () => !graph.isModified || window.confirm("Discard unsaved changes and open this workflow?");
    const reset = () => {
        if (!replace()) return;
        pendingWorkflow?.abort();
        graph.stop();
        clearWorkflowOverlays();
        graph.clear();
        graph.markSaved();
        editor.draft_bar?.remove();
        editor.draft_bar = null;
        renderExampleHelp(exampleHelp, null);
        frameWorkflow();
    };
    elem.querySelector("#new-workflow").addEventListener("click", reset);

    const setGroups = createDemoMenu(elem, async item => {
        if (item.id === "empty") return reset();
        let data = item.data;
        if (item.key) {
            // check a browser save before asking to discard the current graph for it
            try {
                data = storage.getItem(item.key);
                if (!data) throw new Error("No saved data found.");
                JSON.parse(data);
            } catch (error) {
                return notice(`Could not open the workflow. The saved workflow is not readable (${error.message}).`);
            }
        }
        if (!allowed(item.url ? "template" : "import")) return;
        // ask before fetching, so the answer applies to the graph as it is now
        if (!replace()) return;
        pendingWorkflow?.abort();
        const request = pendingWorkflow = new AbortController();
        try {
            if (item.url) {
                const response = await fetch(item.url, { signal: request.signal });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                data = await response.text();
            }
            if (request.signal.aborted) return;
            if (!data) throw new Error("No workflow data found.");
            graph.stop();
            clearWorkflowOverlays();
            renderExampleHelp(exampleHelp, null);
            if (!graph._configureOpened(data, item.url || item.title).ok) return;
            if (!item.key) graph.extra.workflowName = item.title;
            if (LiteGraph.actionHistory_enabled) graph.onGraphChanged({ action: "openWorkflow" });
            graph.markSaved();
            if (item.key === "litegraphg demo backup") graph.markModified();
            renderExampleHelp(exampleHelp, item.key ? null : item);
            graphcanvas.resize();
            frameWorkflow();
        } catch (error) {
            if (!request.signal.aborted) notice(`Could not open the workflow. ${error.message}`);
        } finally {
            if (pendingWorkflow === request) pendingWorkflow = null;
        }
    }, [{ id: "empty", title: "Empty" }], {
        title: "Workflows",
        onDelete(item) {
            if (!window.confirm(`Delete “${item.title}” from this browser?`)) return;
            try {
                storage.removeItem(item.key);
                if (graph.extra.workflowName === item.title) graph.markModified();
                refresh();
            } catch (error) { notice(`Could not delete the workflow. ${error.message}`); }
        },
    });
    const refresh = () => {
        try { setGroups(workflowGroups(groups, storage)); }
        catch { setGroups(workflowGroups(groups, null)); }
    };
    window.addEventListener("storage", event => {
        if (!event.key || event.key.startsWith(workflowPrefix) || ["graphdemo_save", "litegraphg demo backup"].includes(event.key)) refresh();
    });
    // Workflows first, then Quick start and Jump, so narrow toolbars keep the menu in view
    const starter = editor.root.querySelector("#starter_button");
    const jump = editor.root.querySelector("#jump_button");
    elem.querySelector(".lg-demo-menu").after(...[starter, jump].filter(Boolean));
    refresh();

    const serializeNamed = name => {
        const data = graph.serialize();
        data.extra = { ...data.extra, workflowName: name };
        return JSON.stringify(data, null, 2);
    };
    const save = elem.querySelector("#save");
    let feedbackTimer;
    save.addEventListener("click", () => {
        if (!allowed("export")) return;
        if (!storage) return notice("Browser storage is unavailable. Use Download to keep a copy.");
        const name = window.prompt("Save workflow in this browser", workflowName(graph))?.trim();
        if (!name) return;
        try {
            const key = workflowPrefix + name;
            if (storage.getItem(key) !== null && !window.confirm(`Replace “${name}” in this browser?`)) return;
            const data = serializeNamed(name);
            storage.setItem(key, data);
            storage.setItem("graphdemo_save", data); // the last save, as before; listed under Recovery
            graph.extra.workflowName = name;
            graph.markSaved();
            refresh();
            save.textContent = "Saved";
            clearTimeout(feedbackTimer);
            feedbackTimer = setTimeout(() => { save.textContent = "Save"; }, 1600);
        } catch (error) { notice(`Could not save the workflow. ${error.message}`); }
    });

    elem.querySelector("#download").addEventListener("click", () => {
        if (!allowed("export")) return;
        const name = workflowName(graph);
        const file = new Blob([serializeNamed(name)], { type: "application/json" });
        const url = URL.createObjectURL(file);
        const element = document.createElement("a");
        element.href = url;
        element.download = workflowFilename(name);
        element.click();
        graph.markSaved();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    });

	elem.querySelector("#webgl").addEventListener("click", enableWebGL );
	var is_multi_view = false;
	elem.querySelector("#multiview").addEventListener("click", function(){
		if(!is_multi_view){
			editor.toggleMultiview();
			is_multi_view = true;
		}else{
			// toggling
			editor.toggleMultiview(); //removeMultiView();
			is_multi_view = false;
		}
	} );

	// the examples library (examples/index.json) and the active packs' templates, grouped by category;
	// the example files keep their paths, so old links to them still work
	fetchExampleManifest("examples/").then((manifest) => {
        groups = exampleGroups(manifest, LiteGraph.packs?.listTemplates?.() ?? []);
        refresh();
    }).catch((error) => LiteGraph.log_warn("Editor:", "examples manifest not loaded", error));
});


//allows to use the WebGL nodes like textures
let webgl_setup = null;
function enableWebGL() {
	if( webgl_canvas ) {
		webgl_canvas.style.display = (webgl_canvas.style.display == "none" ? "block" : "none");
		return Promise.resolve(gl);
	}
	// a second click while the libraries are still loading must not set up twice
	webgl_setup ??= setupWebGL().finally(() => { if(!gl) webgl_setup = null; });
	return webgl_setup;
}

async function setupWebGL() {
	// gl-matrix is a classic script every editor page loads before the modules
	if( typeof glMatrix == "undefined" ) {
		LiteGraph.log_warn("Editor:","WebGL needs gl-matrix (vendor/gl-matrix-min.js) loaded first");
		return null;
	}
	let GL;
	try {
		({ GL } = await import("../../../vendor/litegl.js"));
	} catch (error) {
		LiteGraph.log_error("Editor:","could not load litegl",error);
		return null;
	}

	const canvas = document.createElement("canvas");
	canvas.width = 400;
	canvas.height = 300;
	canvas.style.position = "absolute";
	canvas.style.top = "0px";
	canvas.style.right = "0px";
	canvas.style.border = "1px solid #AAA";
	canvas.addEventListener("click", function() {
		var rect = canvas.parentNode.getBoundingClientRect();
		if( canvas.width != rect.width ) {
			canvas.width = rect.width;
			canvas.height = rect.height;
		}
		else {
			canvas.width = 400;
			canvas.height = 300;
		}
	});

	let context = null;
	try {
		context = GL.create({ canvas: canvas }); // throws when WebGL is unavailable
	} catch (error) {
		LiteGraph.log_warn("Editor:","WebGL is not available in this browser",error);
		return null;
	}
	if( !context ) {
		LiteGraph.log_warn("Editor:","WebGL is not available in this browser");
		return null;
	}
	gl = context;
	webgl_canvas = canvas;
	// lets modules that loaded before litegl (geometry.js) register their WebGL nodes
	window.dispatchEvent(new Event("litegl:ready"));
	(document.querySelector(".editor-area") || document.body).appendChild( canvas );

	// module paths resolve from this file (editor/js/)
	for( const lib of [
		"../../../src/nodes/gltextures.js",
		"../../../src/nodes/glfx.js",
		"../../../src/nodes/glshaders.js",
		"../../../src/nodes/geometry.js",
	] ) {
		try {
			await import(lib);
		} catch (error) {
			LiteGraph.log_error("Editor:","could not load",lib,error);
		}
	}

	editor.graph.onBeforeStep = () => {
		gl.clearColor(0,0,0,0);
		gl.clear( gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT );
		gl.viewport(0,0,gl.canvas.width, gl.canvas.height );
	}

	LiteGraph.log_info("Editor:","WebGL ready");
	return gl;
}

// Tests
// CopyPasteWithConnectionToUnselectedOutputTest();
// demo();
