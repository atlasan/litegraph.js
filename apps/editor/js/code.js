
import { LiteGraph } from "../../../src/litegraph.js";
import { Editor } from "../../../src/litegraph-editor.js";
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
window.graph = editor.graph;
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
    localStorage.setItem("litegraphg demo backup", JSON.stringify(editor.graph.serialize()));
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

function frameDemo() {
    const { graph, graphcanvas } = editor;
    graphcanvas.setGraph(graph);
    const { ds, cssWidth, cssHeight } = graphcanvas;
    ds.reset();
    if (graph._nodes.length && cssWidth > 96 && cssHeight > 96) {
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        const bounds = new Float32Array(4);
        for (const node of graph._nodes) {
            const [x, y, width, height] = node.getBounding(bounds);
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
        <button class="btn" id="load" type="button">Load</button>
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
        frameDemo();
    });
    let pendingDemo;
    const setDemoGroups = createDemoMenu(elem, async (item) => {
        if (graph.isModified && !window.confirm("Discard unsaved changes and open this demo?")) return;
        pendingDemo?.abort();
        graph.stop();
        clearWorkflowOverlays();
        const { url } = item;
        renderExampleHelp(exampleHelp, null);
        if (url) {
            const request = pendingDemo = new AbortController();
            try {
                const response = await fetch(url, { signal: request.signal });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const text = await response.text();
                if (request.signal.aborted || !graph._configureOpened(text, url).ok) return;
            } catch (error) {
                if (!request.signal.aborted) editor.graphcanvas.showExecutionNotice(`Demo could not be opened: ${error.message}`);
                return;
            } finally {
                if (pendingDemo === request) pendingDemo = null;
            }
        } else if (item.data) {
            graph.configure(item.data);
        } else if (item.callback) {
            item.callback();
        } else {
            graph.clear();
            graph.markSaved?.();
        }
        if ((item.url || item.data) && LiteGraph.actionHistory_enabled) {
            graph.onGraphChanged({ action: "openDemo" });
            graph.markSaved();
        }
        renderExampleHelp(exampleHelp, item.url || item.data ? item : null);
        graphcanvas.resize();
        frameDemo();
    }, [
        { id: "empty", title: "Empty" },
        { id: "autobackup", title: "Auto backup", callback: () => {
            const data = localStorage.getItem("litegraphg demo backup");
            if (data) graph._configureOpened(data, "auto backup");
        } },
    ]);
    const starter = editor.root.querySelector("#starter_button");
    if (starter) elem.querySelector(".lg-demo-menu").after(starter);
    setDemoGroups([]);

    elem.querySelector("#new-workflow").addEventListener("click", () => {
        if (graph.isModified && !window.confirm("Discard unsaved changes and start a new workflow?")) return;
        pendingDemo?.abort();
        graph.stop();
        clearWorkflowOverlays();
        graph.clear();
        graph.markSaved();
        editor.draft_bar?.remove();
        editor.draft_bar = null;
        renderExampleHelp(exampleHelp, null);
        frameDemo();
    });

    const askWorkflowName = () => window.prompt("Workflow name", graph.extra?.workflowName ?? "Workflow")?.trim();
    const serializeNamed = (name) => {
        (graph.extra ??= {}).workflowName = name;
        return JSON.stringify(graph.serialize(), null, 2);
    };
    elem.querySelector("#save").addEventListener("click", () => {
        const name = askWorkflowName();
        if (!name) return;
        try {
            const data = serializeNamed(name);
            localStorage.setItem(`litegraph.workflow:${name}`, data);
            localStorage.setItem("graphdemo_save", data);
            graph.markSaved();
        } catch (error) {
            editor.graphcanvas.showExecutionNotice(`Could not save the workflow. ${error.message}`);
        }
    });

    elem.querySelector("#load").addEventListener("click", () => {
        const latest = localStorage.getItem("graphdemo_save");
        if (!latest) return;
        let defaultName;
        try { defaultName = JSON.parse(latest).extra?.workflowName ?? ""; }
        catch (error) {
            editor.graphcanvas.showExecutionNotice(`Could not read the saved workflow. ${error.message}`);
            return;
        }
        const name = window.prompt("Name of saved workflow", defaultName);
        if (name === null) return;
        const data = name.trim() ? localStorage.getItem(`litegraph.workflow:${name.trim()}`) : latest;
        if (!data) {
            editor.graphcanvas.showExecutionNotice("No saved workflow with that name.");
            return;
        }
        if (graph.isModified && !window.confirm("Discard unsaved changes and open this workflow?")) return;
        pendingDemo?.abort();
        clearWorkflowOverlays();
        if (graph._configureOpened(data, name || "saved workflow").ok) {
            renderExampleHelp(exampleHelp, null);
            frameDemo();
        }
    });

    elem.querySelector("#download").addEventListener("click", () => {
        const name = askWorkflowName();
        if (!name) return;
        const file = new Blob([serializeNamed(name)], { type: "application/json" });
        const url = URL.createObjectURL(file);
        const element = document.createElement("a");
        element.href = url;
        element.download = name.replace(/[\\/:*?"<>|]/g, "-").replace(/\.json$/i, "") + ".json";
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
        setDemoGroups(exampleGroups(manifest, LiteGraph.packs?.listTemplates?.() ?? []));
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
