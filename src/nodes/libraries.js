
import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/libraries" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/libraries", version: LiteGraph.VERSION, title: "Libraries", description: "Load JavaScript libraries from a CDN and register them for other nodes.", tags: ["library", "script"], tier: "specialist", builtin: true });

// The library manager itself lives in src/librarymanager.js (LiteGraph.LibraryManager).

// A node owns its notification/request, not the manager's shared library load.
function cancelLibraryWork(node) {
    const request = node._libraryRequest;
    node._libraryRequest = null;
    request?.controller?.abort();
}

function beginLibraryWork(node, controller) {
    cancelLibraryWork(node);
    return node._libraryRequest = { controller };
}

// Utility function to format names
function camelize(str) {
    return str.replace(/[^a-zA-Z0-9_$]/g, '_').replace(/^[0-9]/, '_$&');
}

// LiteGraph Node: CDNLibInclude
class CDNLibInclude {
    static title = "Lib Load";
    static def = {
        display_name: "Load Library",
        description: "Load a registered library through LibraryManager.",
        usage: "Set name or wire it, then trigger load. Ready/error belongs to this request; Stop/removal discards its notification without cancelling other nodes' shared load.",
        search_aliases: ["cdn", "script", "package"],
        properties: {
            name: { default: "", type: "string", description: "The name while its input is not connected." },
        },
        inputs: [
            { name: "load", type: LiteGraph.ACTION, tooltip: "Starts loading." },
            { name: "name", type: "string", tooltip: "The name of a registered library." },
        ],
        outputs: [
            { name: "ready", type: LiteGraph.EVENT, tooltip: "Fires when it has finished." },
            { name: "error", type: LiteGraph.EVENT, tooltip: "Fires when it has failed." },
        ],
        examples: ["Register a library first, set the same name here and wait for ready before you use it."],
    };

    constructor() {
        this.addInput("load", LiteGraph.ACTION);
        this.addInput("name", "string", { param_bind: true });
        this.addOutput("ready", LiteGraph.EVENT);
        this.addOutput("error", LiteGraph.EVENT);

        this.addProperty("name", "", "string");

        this.addWidget("string", "name", "", "name", {});
    }

    load() {
        const name = this.getInputOrProperty("name");
        const request = beginLibraryWork(this);
        if (!name) return;
        let complete = false;
        const loaded = () => {
            if (complete || this._libraryRequest !== request) return;
            complete = true;
            this._libraryRequest = null;
            this.on_loaded(name);
        };
        try {
            const manager = LiteGraph.LibraryManager;
            if (!manager) throw new Error("LibraryManager is unavailable");
            // Retain the callback form for hosts; the manager's Promise is also
            // observed so failed and callback-free implementations cannot leak.
            const task = manager.loadLibrary(name, loaded);
            if (task && typeof task.then === "function") {
                return Promise.resolve(task).then(loaded, error => {
                    if (complete || this._libraryRequest !== request) return;
                    this._libraryRequest = null;
                    this.on_error(name, error);
                });
            }
        } catch (error) {
            if (complete || this._libraryRequest !== request) return;
            this._libraryRequest = null;
            this.on_error(name, error);
        }
    }

    onStop() { cancelLibraryWork(this); }
    onRemoved() { cancelLibraryWork(this); }
    onConfigure() { cancelLibraryWork(this); }

    on_loaded(name) {
        LiteGraph.logDiagnostic("trace", "libraries/load", "Loaded library", name);
        this.boxcolor = "#0F0";
        this.trigger("ready");
    }

    on_error(name, e) {
        this.boxcolor = "#F00";
        this.trigger("error");
        LiteGraph.logDiagnostic("warn", "libraries/load", "Lib loading failed", name, e);
    }

    onAction(evt) {
        if (evt === "load") {
            this.load();
        }
    }

    onExecute() {}

    onGetInputs() {}

    onGetOutputs() {}
}
// Register the node
LiteGraph.registerNodeType("libraries/load", CDNLibInclude);


class CDNLibRegister {
    static title = "Lib Register";
    static def = {
        display_name: "Register Library",
        description: "Register a JS library descriptor without loading it.",
        usage: "Wire lib_spec or set URL/name, then trigger load (the historical register action also works). Ready means registered; use Lib Load to fetch. The saved module flag is retained; LibraryManager determines the actual module format.",
        search_aliases: ["add library", "cdn url"],
        properties: {
            module: { default: true, type: "boolean", description: "Whether the file is an ES module." },
            url: { default: "", type: "string", description: "The address while its input is not connected." },
            name: { default: "", type: "string", description: "The name while its input is not connected." },
        },
        inputs: [
            { name: "load", type: LiteGraph.ACTION, tooltip: "Registers the library." },
            { name: "lib_spec", type: "object,cdn_lib", tooltip: "A description of the library, such as one from CDN Search." },
            { name: "url", type: "string,url", tooltip: "The address of the library." },
            { name: "name", type: "string", tooltip: "The name to register it under." },
        ],
        outputs: [
            { name: "ready", type: LiteGraph.EVENT, tooltip: "Fires when it has finished." },
            { name: "error", type: LiteGraph.EVENT, tooltip: "Fires when it has failed." },
        ],
        examples: ["Set a name and the address of the script, then load it with Load Library."],
    };

    constructor() {
        this.addInput("load", LiteGraph.ACTION);
        this.addInput("lib_spec", "object,cdn_lib");
        this.addInput("url", "string,url", { param_bind: true });
        this.addInput("name", "string", { param_bind: true });
        this.addOutput("ready", LiteGraph.EVENT);
        this.addOutput("error", LiteGraph.EVENT);

        this.addProperty("module", true, "boolean");
        this.addProperty("url", "", "string");
        this.addProperty("name", "", "string");

        this.addWidget("string", "url", "", "url", {});
        this.addWidget("string", "name", "", "name", {});
        this.addWidget("toggle", "module", this.properties.module, "module", {});
    }

    register() {
        let spec;
        try {
            let url = this.getInputOrProperty("url");
            let name = this.getInputOrProperty("name");
            if (!url) {
                spec = this.getInputOrProperty("lib_spec");
                url = spec?.latest;
                if (typeof spec?.name === "string") name = camelize(spec.name);
            }
            if (typeof url !== "string" || !url.trim() || typeof name !== "string" || !name.trim()) {
                throw new TypeError("A library name and URL are required");
            }
            spec = { name, latest: url };
            if (!LiteGraph.LibraryManager) throw new Error("LibraryManager is unavailable");
            const entry = LiteGraph.LibraryManager.registerLibrary({ key: name, version: "latest", globalObject: name, browser: { remote: url } });
            this.on_loaded(spec);
            return entry;
        } catch (error) {
            this.on_error(spec, error);
        }
    }

    on_loaded(lib_spec) {
        LiteGraph.logDiagnostic("trace", "libraries/register", "Loaded library", lib_spec);
        if (lib_spec && lib_spec.name) {
            this.boxcolor = "#0F0";
            this.trigger("ready");
        } else {
            this.on_error(lib_spec);
        }
    }

    on_error(lib_spec, e) {
        this.boxcolor = "#F00";
        this.trigger("error");
        LiteGraph.logDiagnostic("warn", "libraries/register", "Lib registration failed", lib_spec, e);
    }

    onAction(evt) {
        if (evt === "load" || evt === "register") {
            this.register();
        }
    }

    onExecute() {}

    onGetInputs() {}

    onGetOutputs() {}
}
// Register the node
LiteGraph.registerNodeType("libraries/register", CDNLibRegister);


class CDNLibSearch {
    constructor() {
        this.addInput("search", LiteGraph.ACTION);
        this.addProperty("name", "", "string");
        this.addOutput("ready", LiteGraph.EVENT);
        this.addOutput("results", "array");
        this.addOutput("first name", "string");
        this.addOutput("first object", "object");
        this.addOutput("error", LiteGraph.EVENT);

        this.addWidget("string", "name", this.properties.name, "name");

        this._data = null;
        this._fetching = null;
        this.base_url = "https://api.cdnjs.com/libraries";
    }

    static title = "CDN Search";
    static def = {
        display_name: "Search Libraries",
        description: "Search CDN library descriptors and register the first result.",
        usage: "Trigger search with a name. Ready sees the complete results, including an empty array. Pending/failure retains last success. Replacement/Stop/removal prevents obsolete publication; search does not execute the returned script.",
        search_aliases: ["cdn search", "find package"],
        properties: {
            name: { default: "", type: "string", description: "The words while their input is not connected." },
        },
        inputs: [
            { name: "search", type: LiteGraph.ACTION, tooltip: "Starts the search." },
            { name: "name", type: "string", optional: true, tooltip: "The words to search for." },
        ],
        outputs: [
            { name: "ready", type: LiteGraph.EVENT, tooltip: "Fires when it has finished." },
            { name: "results", type: "array", tooltip: "All results." },
            { name: "first name", type: "string", tooltip: "The name of the first result." },
            { name: "first object", type: "object", tooltip: "The description of the first result." },
            { name: "error", type: LiteGraph.EVENT, tooltip: "Fires when it has failed." },
        ],
        examples: ["Search for chart and connect first object to Register Library."],
    };

    search() {
        const controller = new AbortController();
        const request = beginLibraryWork(this, controller);
        let url = this.base_url;
        const name = this.getInputOrProperty("name");
        if (name && name !== "") url += "?search=" + encodeURIComponent(name);

        this._fetching = Promise.resolve().then(() => {
            if (this._libraryRequest !== request) return;
            return fetch(url, { signal: controller.signal });
        }).then(async response => {
            if (this._libraryRequest !== request) return;
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            if (this._libraryRequest !== request) return;
            if (!Array.isArray(data?.results)) throw new TypeError("CDN response has no results array");
            const first = data.results[0];
            let spec = null;
            if (first) {
                if (typeof first.name !== "string" || !first.name || typeof first.latest !== "string" || !first.latest) {
                    throw new TypeError("CDN result needs a name and URL");
                }
                spec = { name: first.name, latest: first.latest, files: [first.latest] };
                LiteGraph.LibraryManager?.registerLibrary({ key: spec.name, version: "latest", globalObject: spec.name, browser: { remote: spec.files } });
            }
            this._libraryRequest = null;
            this._data = data;
            this.setOutputData(1, data.results);
            this.setOutputData(2, spec?.name ?? null);
            this.setOutputData(3, spec);
            this.boxcolor = "#0F0";
            this.trigger("ready");
        }).catch(error => {
            if (this._libraryRequest !== request) return;
            this._libraryRequest = null;
            this.boxcolor = "#F00";
            LiteGraph.logDiagnostic("error", "libraries/search_CDN_lib", "CDN Search error:", error);
            this.trigger("error");
        });
        return this._fetching;
    }

    onStop() { cancelLibraryWork(this); }
    onRemoved() { cancelLibraryWork(this); }
    onConfigure() { cancelLibraryWork(this); }

    onAction(evt) {
        if (evt === "search") {
            this.search();
        }
    }

    onGetInputs() {
        return [["name", "string"]];
    }

    onGetOutputs() {
        return [
            ["error", LiteGraph.EVENT],
            ["results", "array"],
            ["first name", "string"],
            ["first object", "object"]
        ];
    }
}

// Register the node
LiteGraph.registerNodeType("libraries/search_CDN_lib", CDNLibSearch);


class CDNLibrarySelector {
    constructor() {
        this.addInput("refresh", LiteGraph.ACTION);
        this.addOutput("selected lib", "object");
        this.addOutput("libraries", "array");

        this.addProperty("selectedLibrary", "", "string");

        this.librariesList = this.getLibraries(); // Initial list

        this.addWidget("combo", "Library", this.properties.selectedLibrary, "selectedLibrary", { values: this.librariesList });

        this.addWidget("button", "Refresh", null, () => this.refreshLibraries());
    }

    static title = "Library Selector";
    static def = {
        display_name: "Choose Library",
        description: "Choose one of the registered libraries.",
        usage: "Choose a library from the list. Refresh reads the list again after new libraries were registered. The node does not load the library.",
        search_aliases: ["library list", "pick library"],
        properties: {
            selectedLibrary: { default: "", type: "string", description: "The name of the chosen library." },
        },
        inputs: [{ name: "refresh", type: LiteGraph.ACTION, tooltip: "Reads the list again." }],
        outputs: [
            { name: "selected lib", type: "object", tooltip: "The description of the chosen library." },
            { name: "libraries", type: "array", tooltip: "All registered libraries." },
        ],
        examples: ["Choose a library and connect selected lib to an inspector to read its address."],
    };

    // Get list of registered libraries
    getLibraries() {
        return Object.keys(LiteGraph.LibraryManager?.libraries_known || {});
    }

    // Refresh library list
    refreshLibraries() {
        this.librariesList = this.getLibraries();
        this.widgets[0].options.values = this.librariesList;
        this.setDirtyCanvas(true);
    }

    onAction(event) {
        if (event === "refresh") {
            this.refreshLibraries();
        }
    }

    onExecute() {
        this.refreshLibraries();

        const selectedLib = this.properties.selectedLibrary;
        if (selectedLib && LiteGraph.LibraryManager && Object.hasOwn(LiteGraph.LibraryManager.libraries_known, selectedLib)) {
            this.setOutputData(0, LiteGraph.LibraryManager?.libraries_known[selectedLib]);
        }
        
        this.setOutputData(1, this.librariesList);
    }

    onGetInputs() {
        return [["refresh", LiteGraph.ACTION]];
    }

    onGetOutputs() {
        return [["selected lib", "object"], ["libraries", "array"]];
    }
}

// Register the node
LiteGraph.registerNodeType("libraries/selector", CDNLibrarySelector);

LiteGraph.declareNodeExecution(["libraries/search_CDN_lib"], { default_mode: LiteGraph.ON_EVENT }); // only reacts to events

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("libraries/", ["network"]);

LiteGraph.packs.close("litegraph/libraries");
