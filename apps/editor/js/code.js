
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
window.graphcanvas = editor.graphcanvas;
window.graph = editor.graph;
updateEditorHiPPICanvas();
window.addEventListener("resize", function() { 
 	editor.graphcanvas.resize();
  	updateEditorHiPPICanvas();
});
//window.addEventListener("keydown", editor.graphcanvas.processKey.bind(editor.graphcanvas) );
window.onbeforeunload = function(){
	var data = JSON.stringify( graph.serialize() );
	localStorage.setItem("litegraphg demo backup", data );
}

function updateEditorHiPPICanvas() {
  	const ratio = window.devicePixelRatio;
  	if(ratio == 1) { 
		return 
	}
  	const rect = editor.canvas.parentNode.getBoundingClientRect();
  	const { width, height } = rect;
  	editor.canvas.width = width * ratio;
  	editor.canvas.height = height * ratio;
  	editor.canvas.style.width = width + "px";
  	editor.canvas.style.height = height + "px";
  	editor.canvas.getContext("2d").scale(ratio, ratio);
  	return editor.canvas;
}

// allow_scripts is decided by js/defaults.js (on for the default page, off for the mobile and
// event_based presets); do not set it here, this script runs after the presets.

//test
//editor.graphcanvas.viewport = [200,200,400,400];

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
        ds.scale = Math.max(ds.min_scale, Math.min(1, (cssWidth - 96) / (right - left), (cssHeight - 96) / (bottom - top)));
        ds.offset[0] = (cssWidth / ds.scale - left - right) / 2;
        ds.offset[1] = (cssHeight / ds.scale - top - bottom) / 2;
    }
    graphcanvas.setDirty(true, true);
}

window.addEventListener("load", (event) => {
		
	const elem = document.createElement("span");
	elem.id = "LGEditorTopBarSelector";
	elem.innerHTML = `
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
    let pendingDemo;
    const setDemoGroups = createDemoMenu(elem, async (item) => {
        pendingDemo?.abort();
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
        frameDemo();
        renderExampleHelp(exampleHelp, item.url || item.data ? item : null);
    }, [
        { id: "empty", title: "Empty" },
        { id: "autobackup", title: "Auto backup", callback: () => {
            const data = localStorage.getItem("litegraphg demo backup");
            if (data) graph.configure(JSON.parse(data));
        } },
    ]);
    setDemoGroups([]);

	elem.querySelector("#save").addEventListener("click",function(){
		console.log?.("saved");
		localStorage.setItem( "graphdemo_save", JSON.stringify( graph.serialize() ) );
		graph.markSaved?.();
	});

	elem.querySelector("#load").addEventListener("click",function(){
		var data = localStorage.getItem( "graphdemo_save" );
		if(data)
			graph.configure( JSON.parse( data ) );
		console.log?.("loaded");
	});

	elem.querySelector("#download").addEventListener("click",function(){
		var data = JSON.stringify( graph.serialize() );
		var file = new Blob( [ data ] );
		var url = URL.createObjectURL( file );
		var element = document.createElement("a");
		element.setAttribute('href', url);
		element.setAttribute('download', "graph.JSON" );
		element.style.display = 'none';
		document.body.appendChild(element);
		element.click();
		document.body.removeChild(element);
		graph.markSaved?.();
		setTimeout( function(){ URL.revokeObjectURL( url ); }, 1000*60 ); //wait one minute to revoke url	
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
