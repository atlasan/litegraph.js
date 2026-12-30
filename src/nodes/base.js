import { LiteGraph } from "../litegraph.js";
import { InvalidData } from "../invaliddata.js";
import { NodeDefinitions } from "../nodedefs.js";
import { DataProblem, addBoundInput, dataInput, defineDataNode, growingInputs } from "./datanodes.js";

// built-in pack: node types registered below belong to "litegraph/basic" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/basic", version: LiteGraph.VERSION, title: "Basic", description: "Constants, variables, watches, arrays, JSON and console helpers, scripts: the everyday data nodes.", tags: ["data"], tier: "essential", builtin: true });

class Time {

    static title = "Time";
    static def = {
        display_name: "Time",
        description: "Get the time since the graph started, in milliseconds and in seconds.",
        usage: "Read in ms or in sec while the graph runs. This is graph time, not the time of day: it stands still while the graph is paused.",
        search_aliases: ["elapsed", "timer value"],
        keywords: ["clock", "seconds"],
        inputs: [],
        outputs: [
            { name: "in ms", type: "number", tooltip: "The time in milliseconds." },
            { name: "in sec", type: "number", tooltip: "The time in seconds." },
        ],
        examples: ["After the graph has run for two seconds, in ms gives 2000 and in sec gives 2."],
    };

    constructor() {
        this.addOutput("in ms", "number");
        this.addOutput("in sec", "number");
    }

    onExecute() {
        this.setOutputData(0, this.graph.globaltime * 1000);
        this.setOutputData(1, this.graph.globaltime);
    }
}
LiteGraph.registerNodeType("basic/time", Time);

class Empty {

    static title = "Empty";
    static def = {
        display_name: "Empty",
        description: "An empty node for layout and custom extensions.",
        usage: "Use it as a placeholder. It has no slots and does nothing.",
        search_aliases: ["placeholder"],
        inputs: [],
        outputs: [],
        examples: ["Place one where a node will come later."],
    };

    constructor() {
        
    }

    onExecute() {
        
    }
}
LiteGraph.registerNodeType("basic/empty", Empty);

// Constant
class ConstantNumber {

    static title = "Const Number";
    static def = {
        display_name: "Const Number",
        description: "A numeric value, positive or negative, with configurable editor precision, step and bounds.",
        usage: "Edit value on the node, or expose it as an input. Turn unsigned on in Details for a number that does not go below 0, and set precision to 0 for whole numbers. Search also offers these as Integer, Unsigned Number and Unsigned Integer. Precision, step and bounds affect editing only: a wired value is not rounded or limited.",
        keywords: ["value", "float", "constant", "signed"],
        properties: {
            value: { default: 1, type: "number", description: "The number." },
            precision: { default: 12, type: "number", min: 0, max: 12, description: "Decimals shown while editing." },
            step: { default: 1, type: "number", description: "How far the control moves the value at a time." },
            min: { default: -Number.MAX_SAFE_INTEGER, type: "number", description: "The lowest value the control accepts." },
            max: { default: Number.MAX_SAFE_INTEGER, type: "number", description: "The highest value the control accepts." },
            unsigned: { default: false, type: "boolean", description: "Keep the value at 0 or above, whatever min says." },
        },
        inputs: [],
        outputs: [{ name: "value", type: "number", tooltip: "The number." }],
        examples: [{ title: "Pi", properties: { value: 3.14159 }, outputs: { value: 3.14159 } }],
    };

    constructor() {
        this.addOutput("value", "number");
        this.addProperty("value", 1.0, "number");
        this.addProperty("precision", 12, "number", {min: 0, max: 12});
        this.addProperty("step", 1, "number");
        this.addProperty("min", -Number.MAX_SAFE_INTEGER, "number");
        this.addProperty("max", Number.MAX_SAFE_INTEGER, "number");
        this.addProperty("unsigned", false, "boolean");
        this.widget = this.addWidget("number", "value", 1, "value", { readsInput: true, precision: this.properties.precision, step: this.properties.step, min: this.properties.min, max: this.properties.max });
        this.widgets_up = true;
        this.size = [180, 30];
    }

    onPropertyChanged(name, value) {
        if (name === "unsigned") {
            this.properties.unsigned = !!value;
            this._applyMinimum();
            if (value && this.properties.value < 0) this.setProperty("value", 0);
            return;
        }
        if (name === "value" && value < 0 && this.properties.unsigned) this.properties.value = 0;
        if (!["precision", "step", "min", "max"].includes(name)) return;
        if (typeof value !== "number" || !Number.isFinite(value)) return false;
        if (name === "precision") value = Math.max(0, Math.min(Math.floor(value), 12));
        if (name === "step" && value <= 0) return false;
        this.properties[name] = value;
        if (name === "min") this._applyMinimum();
        else this.widget.options[name] = value;
    }

    _applyMinimum() {
        const { min, unsigned } = this.properties;
        this.widget.options.min = unsigned ? Math.max(0, min) : min;
    }

    onExecute() {
        this.setOutputData(0, this.getWidgetValue("value", parseFloat));
    }

    getTitle() {
        if (this.flags?.collapsed) {
            return this.properties?.value;
        }
        return this.title;
    }

    setValue(v) {
        this.setProperty("value", v);
    }

    onDrawBackground() {
        // show the current value
        this.outputs[0].label = LiteGraph.formatNumber(this.getWidgetValue("value"), 3);
    }
}
LiteGraph.registerNodeType("basic/const", ConstantNumber);
LiteGraph.registerSearchboxExtra("basic/const", "Integer", { title: "Integer", properties: { precision: 0 } });
LiteGraph.registerSearchboxExtra("basic/const", "Unsigned Number", { title: "Unsigned Number", properties: { unsigned: true } });
LiteGraph.registerSearchboxExtra("basic/const", "Unsigned Integer", { title: "Unsigned Integer", properties: { precision: 0, unsigned: true } });

class ConstantBoolean {

    static title = "Const Boolean";
    static def = {
        display_name: "Const Boolean",
        description: "A true or false value.",
        usage: "Edit value on the node. Add the optional toggle input to switch it with an event.",
        search_aliases: ["toggle", "bool", "true", "false"],
        properties: {
            value: { default: true, type: "boolean", description: "The value." },
        },
        inputs: [{ name: "toggle", type: LiteGraph.ACTION, optional: true, tooltip: "Switches the value when an event arrives." }],
        outputs: [{ name: "bool", type: "boolean", tooltip: "The value." }],
        examples: [{ title: "False", properties: { value: false }, outputs: { bool: false } }],
    };
    static icon = "◉";

    constructor() {
        this.addOutput("bool", "boolean");
        this.addProperty("value", true, "boolean");
        this.widget = this.addWidget("toggle", "value", true, "value", { readsInput: true, on: "true", off: "false" });
        this.serialize_widgets = true;
        this.widgets_up = true;
        this.size = [160, 30];
    }

    onExecute() {
        this.setOutputData(0, this.getWidgetValue("value"));
    }

    onConfigure() {
        // The saved property is authoritative when legacy widget values disagree.
        this.widget.value = this.properties.value;
    }

    onDrawBackground() {
        this.outputs[0].label = String(this.getWidgetValue("value"));
    }

    onGetInputs() {
        return [["toggle", LiteGraph.ACTION]];
    }

    onAction() {
        this.setValue(!this.properties?.value);
    }
}
ConstantBoolean.prototype.getTitle = ConstantNumber.prototype.getTitle;
ConstantBoolean.prototype.setValue = ConstantNumber.prototype.setValue;
LiteGraph.registerNodeType("basic/boolean", ConstantBoolean);


class ConstantString {

    static title = "Const String";
    static def = {
        display_name: "Const String",
        description: "A text that you edit on the node.",
        usage: "Edit value, expose it as an input, or drop a text file on the node to load it. Turn multiline on for several lines.",
        search_aliases: ["Const Text", "text"],
        keywords: ["text", "multiline"],
        tags: ["text"],
        properties: {
            value: { default: "", type: "string", description: "The text." },
            multiline: { default: false, type: "boolean", description: "Edit in a text box and show several lines on the node." },
        },
        inputs: [],
        outputs: [{ name: "string", type: "string", tooltip: "The text." }],
        examples: [{ title: "A greeting", properties: { value: "Hello" }, outputs: { string: "Hello" } }],
    };

    constructor() {
        this.addOutput("string", "string");
        this.addProperty("value", "", "string");
        this.addProperty("multiline", false, "boolean", { tooltip: "Edit the value in a text box (Enter adds a line) and show several lines of it on the node." });
        this.widget = this.addWidget("text", "value", "", "value", { readsInput: true }); // link to property value
        this.widgets_up = true;
        this.size = [180, 30];
    }

    /** Lines a multi-line Const String shows on the node. */
    static multilineRows = 4;

    _applyMultiline() {
        const on = !!this.properties.multiline;
        if (!this.widget) return;
        this.widget.options.multiline = on;
        if (on) this.widget.options.lines = ConstantString.multilineRows;
        else delete this.widget.options.lines;
        const min = this.computeSize();
        this.setSize([Math.max(this.size[0], min[0]), on ? Math.max(this.size[1], min[1]) : min[1]]);
    }

    onPropertyChanged(name) {
        if (name === "multiline") this._applyMultiline();
    }

    onConfigure() {
        if (this.properties.multiline) this._applyMultiline();
    }

    // saved only when on, so documents without it keep their exact form
    onSerialize(o) {
        if (o.properties && !o.properties.multiline) delete o.properties.multiline;
    }

    onExecute() {
        this.setOutputData(0, this.getWidgetValue("value"));
    }

    onDropFile(file) {
        var that = this;
        var reader = new FileReader();
        reader.onload = function (e) {
            that.setProperty("value", e.target.result);
        };
        reader.readAsText(file);
    }
}
ConstantString.prototype.getTitle = ConstantNumber.prototype.getTitle;
ConstantString.prototype.setValue = ConstantNumber.prototype.setValue;
LiteGraph.registerNodeType("basic/string", ConstantString);


class ConstantObject {

    static title = "Const Object";
    static def = {
        display_name: "Const Object",
        description: "A new empty object.",
        usage: "The output is an empty object on every run. Set property adds fields to it. To name the fields on one node, use Make Object.",
        search_aliases: ["empty object"],
        inputs: [],
        outputs: [{ name: "obj", type: "object", tooltip: "An empty object." }],
        examples: [{ title: "An empty object", outputs: { obj: {} } }],
    };

    constructor() {
        this.addOutput("obj", "object");
        this.size = [120, 30];
        this._object = {};
    }

    onExecute() {
        this.setOutputData(0, this._object);
    }
}
LiteGraph.registerNodeType("basic/object", ConstantObject);


class ConstantFile {
    static reportsExecutionStatus = true;
    static inputProperties = { url: "url" };

    static title = "Const File";
    static def = {
        display_name: "Load File",
        description: "Load text, JSON, an ArrayBuffer or a Blob from a URL.",
        usage: "Connect url or set the url property; choose the response format with type. Dropped files must be selected again after reopening. Loading is asynchronous.",
        search_aliases: ["read file", "open file", "fetch text", "import json"],
        properties: {
            url: { default: "", description: "The address of the file." },
            type: { default: "text", description: "How to read the content: text, json, arraybuffer or blob." },
        },
        inputs: [{ name: "url", type: "string", property: "url", widget: false, tooltip: "The address of the file. Used instead of the setting while connected." }],
        outputs: [{ name: "file", type: "string,number,boolean,array,object,arraybuffer,blob", tooltip: "The loaded content, in the format chosen in type." }],
        examples: ["Set url to data.json and type to json: file gives the parsed value once it has loaded."],
    };

    constructor() {
        this.addInput("url", "string");
        this.addOutput("file", "string,number,boolean,array,object,arraybuffer,blob");
        this.addProperty("url", "");
        this.addProperty("type", "text");
        this.widget = this.addWidget("text", "url", "", "url", { readsInput: true });
        this._data = null;
    }

    onPropertyChanged(name) {
        if (name !== "url" && name !== "type") return;
        // Hydration and vetoable edits can assign several tentative values in one turn.
        const ticket = {};
        this._queued = ticket;
        queueMicrotask(() => {
            if (this._queued === ticket) this.reconcileFile();
        });
    }

    cancelFile() {
        this._queued = null;
        this._request?.abort();
        this._request = null;
        this._type = null;
        this._source = undefined;
    }

    onStop() {
        if (this._request || this._queued) {
            this.cancelFile();
            this.reportFileStatus(null);
        }
    }

    onRemoved() {
        this.cancelFile();
        this._droppedFile = null;
        this.reportFileStatus(null);
    }

    onConfigure(info) {
        this.cancelFile();
        this._droppedFile = null;
        this._data = null;
        this.reportFileStatus(null);
        if (info.properties && !Object.hasOwn(info.properties, "dropped_file")) {
            delete this.properties.dropped_file;
        }
        this.onPropertyChanged("url");
    }

    onSerialize(info) {
        // An explicit URL takes precedence even if saved before the deferred edit reconciles.
        if (info.properties.url) delete info.properties.dropped_file;
    }

    reconcileFile() {
        this._queued = null;
        const url = this.getInputOrProperty("url");
        if (this.properties.url) {
            this._droppedFile = null;
            delete this.properties.dropped_file;
        }
        const source = this.isInputConnected(0) ? url : url || this._droppedFile || null;
        if (this._source !== source || this._type !== this.properties.type) {
            this.fetchFile(source);
        }
    }

    onExecute() {
        this.reconcileFile();
        this.setOutputData(0, this._data);
        // A graph start resets the overlay even if the current request or result is still valid.
        if (this._fileStatus) this.reportFileStatus(this._fileStatus.status, this._fileStatus.message);
    }

    getTitle() {
        return this._fileStatus?.status === "skipped" ? "Drop file again" : this.title;
    }

    reportFileStatus(status, message) {
        if (this._fileStatus?.status !== (status ?? undefined) || this._fileStatus?.message !== message) {
            this._fileStatus = status ? { status, message } : null;
        }
        const current = this.execution_state;
        if (current?.status !== (status ?? undefined) || current?.message !== message) {
            this.setExecutionStatus(status, message);
        }
    }

    async fetchFile(source) {
        this.cancelFile();
        const type = this.properties.type;
        this._source = source;
        this._type = type;
        if (!source || (typeof source !== "string" && source !== this._droppedFile)) {
            this._data = this.isInputConnected(0) && !source ? source : null;
            this.boxcolor = null;
            this.setOutputData(0, this._data);
            const filename = this.properties.dropped_file;
            if (!this.isInputConnected(0) && !this.properties.url && typeof filename === "string" && filename) {
                this.reportFileStatus("skipped", `Drop ${filename} again`);
            } else {
                this.reportFileStatus(null);
            }
            return;
        }

        const request = new AbortController();
        this._request = request;
        this.reportFileStatus("running", "Loading file");
        let failure = null;
        try {
            let resource = source;
            if (typeof source === "string") {
                const url = LiteGraph.proxy && /^https?:\/\//i.test(source)
                    ? LiteGraph.proxy + source.slice(source.indexOf("://") + 3) : source;
                resource = await fetch(url, { signal: request.signal });
                if (!resource.ok) throw new Error(`HTTP ${resource.status}`);
            }
            let data;
            switch (type) {
                case "text": data = await resource.text(); break;
                case "json": data = typeof source === "string" ? await resource.json() : JSON.parse(await resource.text()); break;
                case "arraybuffer": data = await resource.arrayBuffer(); break;
                case "blob": data = typeof source === "string" ? await resource.blob() : source; break;
                default: throw new Error(`Unknown file format: ${type}`);
            }
            if (this._request !== request) return;
            this._data = data;
            this.boxcolor = "#AEA";
        } catch (error) {
            if (this._request !== request) return;
            this._data = null;
            this.boxcolor = "red";
            failure = error?.message || "Could not load file";
            LiteGraph.logDiagnostic("error", "basic/file", failure);
        }
        this._request = null;
        this.setOutputData(0, this._data);
        this.reportFileStatus(failure ? "error" : "done", failure ?? undefined);
        this.setDirtyCanvas(true);
    }

    onDropFile(file) {
        const previousUrl = this.properties.url;
        const previousName = this.properties.dropped_file;
        // An empty URL is also safe in runtimes that ignore the dropped-file marker.
        this.setProperty("url", "");
        if (this.properties.url !== "") return false;
        this.setProperty("dropped_file", file.name);
        if (this.properties.dropped_file !== file.name) return false;
        this._droppedFile = file;
        this.reconcileFile();
        if (previousUrl || previousName !== file.name) this.graph?.onGraphChanged({ action: "Drop file", doSave: true });
        return true;
    }

    static "@type" = {
        type: "enum",
        values: ["text", "arraybuffer", "blob", "json"],
    };
}
ConstantFile.prototype.setValue = ConstantNumber.prototype.setValue;


// to store json objects
class JSONParse {

    static title = "JSON Parse";
    static def = {
        display_name: "JSON Parse",
        description: "Parse JSON text when the parse action or button is used.",
        usage: "Connect json and trigger parse. The object output is updated before done fires. When the text is not JSON, on_invalid decides: clear the object (the default), use the fallback, stop the graph, or keep the last object. Add the outputs failed, valid and error to handle it in the graph.",
        keywords: ["decode"],
        properties: {
            on_invalid: { ...InvalidData.PROPERTY, values: { ...InvalidData.CHOICES, "Keep the last result": "keep" }, description: "What to do when the text is not JSON." },
            fallback: { default: "", type: "string", description: "JSON text to use instead of text that is not JSON, when on_invalid is Use the fallback." },
        },
        inputs: [
            { name: "parse", type: LiteGraph.ACTION, tooltip: "Read the text and parse it now." },
            { name: "json", type: "string", tooltip: "The JSON text." },
        ],
        outputs: [
            { name: "done", type: LiteGraph.EVENT, tooltip: "Fires when there is a new object." },
            { name: "object", type: "object,array,string,number,boolean", tooltip: "The parsed value." },
            { name: "failed", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the text is not JSON and no fallback was used." },
            { name: "valid", type: "boolean", optional: true, tooltip: "False after text that is not JSON." },
            { name: "error", type: "string", optional: true, tooltip: "What is wrong, or an empty text." },
        ],
        examples: [{ title: "Read a name", inputs: { json: '{"name": "Ada"}' }, outputs: { object: { name: "Ada" } } }],
    };
    // graphs from before on_invalid keep their last result until someone upgrades them
    static upgrades = [{
        id: "json-parse-clear-invalid",
        title: "clear the object when the text is not JSON",
        description: "Text that is not JSON clears the object, instead of keeping the last one.",
        applies: (node) => node.properties.on_invalid === "keep",
        apply: (node) => node.setProperty("on_invalid", "inherit"),
    }];

    constructor() {
        this.addInput("parse", LiteGraph.ACTION);
        this.addInput("json", "string");
        this.addOutput("done", LiteGraph.EVENT);
        this.addOutput("object", "object,array,string,number,boolean");
        this.widget = this.addWidget("button", "parse", "", this.parse.bind(this));
        for (const [name, { default: value, type, values, description }] of Object.entries(JSONParse.def.properties)) {
            this.addProperty(name, value, type, { ...(values ? { values } : {}), tooltip: description });
        }
        this._str = null;
        this._obj = undefined;
    }

    onGetOutputs() {
        return JSONParse.def.outputs.filter((slot) => slot.optional).map(({ name, type }) => [name, type]);
    }

    onConfigure(info) {
        // saved before the choice existed: it kept its last result, and does so until upgraded
        if (Object.hasOwn(info.properties ?? {}, "on_invalid")) return;
        this.properties.on_invalid = "keep";
        this._obj ??= null;
    }

    parse() {
        // read the text now: the action can come before this node ever executed (graph stopped)
        const str = this.getInputData(1);
        const keeps = this.getInvalidDataPolicy() === "keep";
        if (str == null || str === "") {
            // no text is not an error: the node waits
            if (keeps) return;
            this.clearInvalidData();
            this.publishObject(undefined);
            return;
        }
        this._str = str;
        let value;
        try {
            value = JSON.parse(str);
        } catch (error) {
            this.boxcolor = "red";
            if (keeps) return;
            this.publishObject(undefined);
            // the engine's message quotes the text, which may be private: only its position is reported
            const position = /position (\d+)/.exec(error?.message)?.[1];
            value = this.reportInvalidData({
                slot: "json", expected: "JSON text",
                reason: `not valid JSON${position === undefined ? "" : ` (at character ${Number(position) + 1})`}`,
                fallback: this.readFallback(),
            });
            if (value === undefined) {
                this.triggerFailed();
                return;
            }
            this.publishObject(value);
            this.triggerSlot(0);
            return;
        }
        this.boxcolor = "#AEA";
        this.clearInvalidData();
        this.publishObject(value);
        this.triggerSlot(0);
    }

    /** the object output is set before an event fires, so the nodes it triggers read the new object */
    publishObject(value) {
        this._obj = value;
        this.setOutputData(1, value);
    }

    triggerFailed() {
        const index = this.outputs.findIndex((slot) => slot.name === "failed" && slot.type === LiteGraph.EVENT);
        if (index >= 0) this.triggerSlot(index);
    }

    /** a new copy each time; undefined when the fallback is empty or is not JSON itself */
    readFallback() {
        try { return JSON.parse(this.properties.fallback); } catch { return undefined; }
    }

    onExecute() {
        this._str = this.getInputData(1);
        this.setOutputData(1, this._obj);
    }

    onAction(name) {
        if (name == "parse") this.parse();
    }
}
LiteGraph.registerNodeType("basic/jsonparse", JSONParse);


// to store json objects
class ConstantData {

    static title = "Const Data";
    static def = {
        display_name: "Const Data",
        description: "A value written as JSON.",
        usage: "Write any JSON value in json, such as [1, 2] or {\"name\": \"Ada\"}. Text that is not JSON marks the node red and keeps the last value.",
        search_aliases: ["json value", "literal"],
        properties: {
            value: { default: "", type: "string", description: "The JSON text." },
        },
        inputs: [],
        outputs: [{ name: "data", type: "object,array,string,number,boolean", tooltip: "The value." }],
        examples: [{ title: "A list", properties: { value: "[1, 2]" }, outputs: { data: [1, 2] } }],
    };

    constructor() {
        this.addOutput("data", "object,array,string,number,boolean");
        this.addProperty("value", "", "string");
        this.widget = this.addWidget("text", "json", "", "value");
        this.widgets_up = true;
        this.size = [140, 30];
        this._value = null;
    }

    onPropertyChanged(name, value) {
        if (name !== "value") return;
        this.widget.value = value;
        if (value == null || value == "") {
            this._value = value;
            return;
        }

        try {
            this._value = JSON.parse(value);
            this.boxcolor = "#AEA";
        } catch (err) {
            this.boxcolor = "red";
        }
    }

    onExecute() {
        this.setOutputData(0, this._value);
    }
}
ConstantData.prototype.setValue = ConstantNumber.prototype.setValue;
LiteGraph.registerNodeType("basic/data", ConstantData);


// to store json objects
class ConstantArray {

    static title = "Const Array";
    static def = {
        display_name: "Const Array",
        description: "A list written as JSON or as values separated by commas.",
        usage: "Write the items in array, or connect a list to pass it through. With persistent on, changes other nodes make to the list stay until value is edited.",
        search_aliases: ["list", "const list"],
        properties: {
            value: { default: "[]", type: "string", description: "The items, as JSON or separated by commas." },
            persistent: { default: false, type: "boolean", description: "Keep changes that other nodes make to the list." },
        },
        inputs: [{ name: "array", type: "array", tooltip: "A list to use instead of the saved one." }],
        outputs: [
            { name: "arrayOut", type: "array", tooltip: "The list." },
            { name: "length", type: "number", tooltip: "How many items it has." },
        ],
        examples: [{ title: "Three numbers", properties: { value: "1, 2, 3" }, outputs: { arrayOut: [1, 2, 3], length: 3 } }],
    };

    constructor() {
        this._value = [];
        this.addInput("array", "array");
        this.addOutput("arrayOut", "array");
        this.addOutput("length", "number");
        this.addProperty("value", "[]");
        this.addProperty("persistent", false);
        this.widget = this.addWidget(
            "text",
            "array",
            this.properties.value,
            "value",
        );
        this.addWidget(
            "combo",
            "persistent",
            this.properties.persistent,
            "persistent",
            {values: [true, false]},
        );
        this.widgets_up = true;
        this.size = [140, 50];
    }

    onPropertyChanged(name) {
        if (name === "value") this.processArray(true);
    }

    processArray(reset = false) {
        const persistent = this.properties.persistent === true;
        if (persistent && this._arrayInitialized && !reset) return;
        const text = String(this.properties.value ?? "").trim();
        try {
            const value = JSON.parse(text.startsWith("[") ? text : `[${text}]`);
            if (!Array.isArray(value)) throw new TypeError("Expected an array");
            this._value = value;
            this._arrayInitialized = true;
            this.boxcolor = "#AEA";
        } catch {
            this.boxcolor = "red";
        }
    }

    onExecute() {
        this.processArray();
        const input = this.inputs[0];
        const array = input.link != null || input.widget ? this.getInputData(0) : this._value;
        this.setOutputData(0, array);
        this.setOutputData(1, array?.length ?? 0);
    }

    onAdded(){
        this.processArray();
    }
}
ConstantArray.prototype.setValue = ConstantNumber.prototype.setValue;
LiteGraph.registerNodeType("basic/array", ConstantArray);

class ArrayLength {

    static title = "Array Length";
    static def = {
        display_name: "Array Length",
        description: "Get how many items a list has.",
        usage: "Connect arr. Anything that is not a list gives null. Length also counts the characters of a text.",
        search_aliases: ["list length", "count items"],
        inputs: [{ name: "arr", type: "array", tooltip: "The list." }],
        outputs: [{ name: "length", type: "number", tooltip: "How many items it has, or null." }],
        examples: [{ title: "Two items", inputs: { arr: ["a", "b"] }, outputs: { length: 2 } }],
    };

    constructor() {
        this.addInput("arr", "array");
        this.addOutput("length", "number");
    }

    onExecute() {
        const array = this.getInputData(0);
        const length = array != null && typeof array === "object" && typeof array.length === "number"
            ? array.length : null;
        this.setOutputData(0, length);
    }
}
LiteGraph.registerNodeType("basic/array_length", ArrayLength );


class SetArray {

    static title = "Set Array";
    static def = {
        display_name: "Set Array",
        description: "Replace one item of a list, in the list itself.",
        usage: "Set i to the position, from 0. This changes the connected list, so other nodes that use it see the change. A missing value or a position outside the list changes nothing.",
        search_aliases: ["set item", "replace item"],
        properties: {
            index: { default: 0, type: "number", description: "The position of the item, from 0." },
        },
        inputs: [
            { name: "arr", type: "array", tooltip: "The list to change." },
            { name: "value", type: "", tooltip: "The new item." },
        ],
        outputs: [{ name: "arr", type: "array", tooltip: "The same list." }],
        examples: [{ title: "The first item", inputs: { arr: [1, 2], value: 5 }, outputs: { arr: [5, 2] } }],
    };

    constructor() {
        this.addInput("arr", "array");
        this.addInput("value", "");
        this.addOutput("arr", "array");
        this.properties = { index: 0 };
        this.widget = this.addWidget(
            "number",
            "i",
            this.properties?.index,
            "index",
            { precision: 0, step: 10, min: 0 },
        );
    }

    onExecute() {
        const array = this.getInputData(0);
        const value = this.getInputData(1);
        const index = Math.floor(this.properties.index);
        if (Array.isArray(array) && value !== undefined && Number.isFinite(index) && index >= 0 && index < array.length) {
            array[index] = value;
        }
        this.setOutputData(0, array);
    }
}
LiteGraph.registerNodeType("basic/set_array", SetArray);


class ArrayElement {
    static inputProperties = { index: "index" };

    static title = "Array[i]";
    static def = {
        display_name: "Array[i]",
        description: "Get one item of a list, a table or a text.",
        usage: "Set index on the node or wire it. 0 is the first item. A position outside the list gives no value.",
        search_aliases: ["get item", "item at", "element", "index"],
        properties: {
            index: { default: 0, type: "number", description: "The position while index is not wired." },
        },
        inputs: [
            { name: "array", type: "array,table,string", tooltip: "The list, table or text." },
            { name: "index", type: "number", property: "index", tooltip: "The position, from 0." },
        ],
        outputs: [{ name: "value", type: "", tooltip: "The item, or no value." }],
        examples: [{ title: "The second item", inputs: { array: ["a", "b"], index: 1 }, outputs: { value: "b" } }],
    };

    constructor() {
        this.addInput("array", "array,table,string");
        this.addInput("index", "number");
        this.addOutput("value", "");
        this.addProperty("index", 0);
        addBoundInput(this, "index", { step: 10, precision: 0 });
    }

    onConfigure() {
        // graphs saved before these settings had controls keep their layout
        NodeDefinitions.dropLooseControls(this);
    }

    onExecute() {
        var array = this.getInputData(0);
        var index = this.getInputOrProperty("index");
        if (array == null || index == null) return this.setOutputData(0, undefined);
        this.setOutputData(0, array[Math.floor(Number(index))]);
    }
}
LiteGraph.registerNodeType("basic/array[]", ArrayElement);

class ArrayAppend {
    static title = "Array Append";
    static def = {
        display_name: "Array Append",
        description: "Add an item to the end of a list, in the list itself.",
        usage: "This changes the connected list on every run, so it grows by one item per step. Insert Item gives a new list instead.",
        search_aliases: ["push", "add to list"],
        inputs: [
            { name: "array", type: "array", tooltip: "The list to change." },
            { name: "element", type: 0, tooltip: "The item to add." },
        ],
        outputs: [{ name: "success", type: "boolean", tooltip: "True when it was added." }],
        examples: [{ title: "Add 2", inputs: { array: [1], element: 2 }, outputs: { success: true } }],
    };

    constructor() {
        this.addInput("array", "array");
        this.addInput("element", 0);
        this.addOutput("success", "boolean");
    }

    onExecute() {
        var array = this.getInputData(0);
        var el = this.getInputData(1);
        if(array !== null && array && typeof(array.push) == "function"){
            array.push(el);
            this.setOutputData(0, true);
        }else{
            this.setOutputData(0, false);
        }
    }
}
LiteGraph.registerNodeType("basic/array_append", ArrayAppend);


class TableElement {
    static inputProperties = { row: "row", column: "col" };

    static title = "Table[row][col]";
    static def = {
        display_name: "Table[row][col]",
        description: "Get one cell of a table.",
        usage: "Set row and col on the node or wire them. Both start at 0. A missing row gives null.",
        search_aliases: ["get cell", "cell"],
        properties: {
            row: { default: 0, type: "number", description: "The row while row is not wired." },
            column: { default: 0, type: "number", description: "The column while col is not wired." },
        },
        inputs: [
            { name: "table", type: "table", tooltip: "The table: a list of rows." },
            { name: "row", type: "number", property: "row", tooltip: "The row, from 0." },
            { name: "col", type: "number", property: "column", tooltip: "The column, from 0." },
        ],
        outputs: [{ name: "value", type: "", tooltip: "The cell." }],
        examples: ["With the table [[1, 2], [3, 4]], row 1 and col 0 give 3."],
    };

    constructor() {
        this.addInput("table", "table");
        this.addInput("row", "number");
        this.addInput("col", "number");
        this.addOutput("value", "");
        this.addProperty("row", 0);
        this.addProperty("column", 0);
        addBoundInput(this, "row", { step: 10, precision: 0 });
        addBoundInput(this, "col", { property: "column", step: 10, precision: 0 });
    }

    onConfigure() {
        // graphs saved before these settings had controls keep their layout
        NodeDefinitions.dropLooseControls(this);
    }

    onExecute() {
        var table = this.getInputData(0);
        var row = this.getInputOrProperty("row");
        var col = this.getInputOrProperty("col", "column");
        if (table == null || row == null || col == null) return this.setOutputData(0, undefined);
        row = table[Math.floor(Number(row))];
        if (row) this.setOutputData(0, row[Math.floor(Number(col))]);
        else this.setOutputData(0, null);
    }
}
LiteGraph.registerNodeType("basic/table[][]", TableElement);


// Store as variable
class Variable {

    static title = "Variable";
    /** renaming the node edits this property: the title of a Variable is its name */
    static titleProperty = "varname";
    static def = {
        display_name: "Variable",
        description: "Read or write a named value that other nodes share.",
        usage: "Connect in to write the variable on every run; without a wire, out reads it. Rename the node, or pick a name in its menu under Variable, to switch to another variable; Rename everywhere changes the name on every node that shares it. Choose with container who shares it. Read before it is written in the same step, it gives the value of the step before.",
        search_aliases: ["shared value", "get variable", "set variable"],
        keywords: ["store", "global"],
        properties: {
            varname: { default: "myname", type: "string", description: "The name of the variable. Pick one in use or type a new one." },
            container: { default: 0, type: "enum", values: { litegraph: 0, graph: 1, global: 2, "graph and its parents": 3 }, description: "Who shares it: all graphs, this graph only, the whole page, or this graph and the graphs around it." },
            type: { default: "any", type: "enum", values: ["any", "number", "string", "boolean", "array", "object"], description: "The type of the value, for every node of this variable. It sets which wires fit; the value is not converted." },
        },
        inputs: [{ name: "in", type: 0, tooltip: "The value to store." }],
        outputs: [{ name: "out", type: 0, tooltip: "The stored value." }],
        examples: ["Connect a number to one Variable named score, and read it from another Variable named score."],
    };

    /** the Variable nodes of each graph, so names and scopes are found without a walk over all nodes */
    static _byGraph = new WeakMap();

    constructor() {
        this.size = [60, 30];
        this.addInput("in");
        this.addOutput("out");
        const scope = LiteGraph.settings?.get("LiteGraph.Node.VariableScope");
        this.properties = { varname: "myname", container: Variable["@container"].values[scope] ?? Variable.LITEGRAPH, type: "any" };
        this.value = null;
    }

    onAdded(graph) {
        const nodes = Variable._byGraph.get(graph);
        if (nodes) nodes.add(this);
        else Variable._byGraph.set(graph, new Set([this]));
    }

    onRemoved(graph) {
        Variable._byGraph.get(graph ?? this.graph)?.delete(this);
    }

    onPropertyChanged(name, value) {
        if (name !== "type") return;
        if (!Variable["@type"].values.includes(value)) return false;
        this._applyType();
        if (!this.graph || this.graph.isConfiguring) return;
        for (const node of Variable.uses(this)) if (node.properties.type !== value) node.setProperty("type", value);
    }

    onConfigure(data) {
        // the setting is for new nodes: a document without the property means all graphs
        if (data?.properties && data.properties.container === undefined) this.properties.container = Variable.LITEGRAPH;
        if (this.properties.type && this.properties.type !== "any") this._applyType();
    }

    // saved only when set, so documents without it keep their exact form
    onSerialize(data) {
        if (data.properties?.type === "any") delete data.properties.type;
    }

    _applyType() {
        const type = this.properties.type === "any" ? 0 : this.properties.type;
        for (const slot of [...(this.inputs ?? []), ...(this.outputs ?? [])]) slot.type = type;
        // only a wire writes the variable: an editor on the free input would do nothing
        for (const slot of this.inputs ?? []) slot.autoInputWidget = false;
        this.setDirtyCanvas?.(true, true);
    }

    onExecute() {
        var container = this.getContainer();

        if (this.isInputConnected(0)) {
            this.value = this.getInputData(0);
            container[this.properties?.varname] = this.value;
            this.setOutputData(0, this.value);
            return;
        }

        this.setOutputData(0, container[this.properties?.varname]);
    }

    getContainer() {
        switch (this.properties?.container) {
            case Variable.GRAPH:
                if (this.graph) return this.graph.vars;
                return {};
            case Variable.PARENTS:
                return this.graph ? Variable.ownerOf(this.graph, this.properties.varname).vars : {};
            case Variable.GLOBALSCOPE:
                return globalThis;
            default:
                return LiteGraph.Globals;
        }
    }

    getTitle() {
        return this.properties?.varname;
    }

    /** the Variable nodes in a graph */
    static nodesIn(graph) {
        return [...(Variable._byGraph.get(graph) ?? [])].filter((node) => node.graph === graph);
    }

    /**
     * The graph that holds a variable shared with the graphs around it: the nearest graph around
     * `graph` that has the name (a value, or a Variable node), followed outwards while that one
     * shares it with its own parents too. Without any, the graph itself.
     */
    static ownerOf(graph, name) {
        let owner = graph;
        for (let around = graph._subgraph_node?.graph; around; around = around._subgraph_node?.graph) {
            let shares = false;
            for (const node of Variable._byGraph.get(around) ?? []) {
                if (node.graph !== around || node.properties.varname !== name) continue;
                if (node.properties.container === Variable.GRAPH) return around;
                if (node.properties.container === Variable.PARENTS) shares = true;
            }
            if (shares) owner = around;
            else if (Object.hasOwn(around.vars, name)) return around;
        }
        return owner;
    }

    /** every Variable node of the document that `node` is in, inside subgraphs too */
    static inDocument(graph) {
        const found = [];
        const visit = (inner, depth) => {
            if (depth > (LiteGraph.subgraph_max_depth ?? 32)) return;
            found.push(...Variable.nodesIn(inner));
            for (const node of inner._nodes) if (node.subgraph?._nodes) visit(node.subgraph, depth + 1);
        };
        if (graph) visit(graph.rootGraph ?? graph, 0);
        return found;
    }

    /** the nodes of the document that share the variable of `node`, itself included */
    static uses(node) {
        const container = node.getContainer(), name = node.properties.varname;
        return Variable.inDocument(node.graph).filter((other) => other === node || (other.properties.varname === name && other.getContainer() === container));
    }

    /** the names `node` can switch to: those in use, or with a value, where it looks */
    static namesFor(node) {
        const scope = node.properties.container, names = new Set();
        const own = node.graph;
        const around = new Set();
        for (let graph = own; graph; graph = scope === Variable.PARENTS ? graph._subgraph_node?.graph : null) around.add(graph);
        for (const other of Variable.inDocument(own)) {
            const theirs = other.properties.container;
            const reached = scope === Variable.GRAPH || scope === Variable.PARENTS ? around.has(other.graph) && (theirs === Variable.GRAPH || theirs === Variable.PARENTS) : theirs === scope;
            if (reached) names.add(other.properties.varname);
        }
        const values = scope === Variable.GLOBALSCOPE ? [] : scope === Variable.GRAPH || scope === Variable.PARENTS ? [...around].map((graph) => graph.vars) : [LiteGraph.Globals];
        for (const container of values) for (const name of Object.keys(container)) names.add(name);
        names.delete("");
        return [...names].sort((a, b) => String(a).localeCompare(String(b)));
    }

    /** points this node at another variable, new or in use; it takes the type the variable has */
    switchTo(name) {
        name = String(name ?? "").trim();
        if (!name || name === this.properties.varname) return false;
        this.setProperty("varname", name);
        if (this.properties.varname !== name) return false;
        const other = this.graph && Variable.uses(this).find((node) => node !== this);
        if (other) this.setProperty("type", other.properties.type ?? "any");
        return true;
    }

    /** gives the variable another name on every node of the document that shares it; one undo step */
    renameEverywhere(name) {
        name = String(name ?? "").trim();
        const from = this.properties.varname;
        if (!name || name === from || !this.graph) return 0;
        const nodes = Variable.uses(this), container = this.getContainer();
        const graphs = new Set(nodes.map((node) => node.graph));
        const target = graphs.size === 1 ? this.graph : this.graph.rootGraph;
        target.transact("Rename variable", () => {
            if (container !== globalThis && Object.hasOwn(container, from)) {
                if (!Object.hasOwn(container, name)) container[name] = container[from];
                delete container[from];
            }
            for (const node of nodes) node.setProperty("varname", name);
            for (const graph of graphs) if (graph !== target) graph.onGraphChanged({ action: "Rename variable" });
            target.onGraphChanged({ action: "Rename variable" });
            target.setDirtyCanvas(true, true);
        });
        return nodes.length;
    }

    getExtraMenuOptions(canvas) {
        const current = this.properties.varname, graph = this.graph;
        const pick = (name) => graph.transact("Switch variable", () => {
            if (this.switchTo(name)) graph.onGraphChanged({ action: "Switch variable" });
            this.setDirtyCanvas(true, true);
        });
        const plain = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;");
        const uses = Variable.uses(this).length;
        return [{ id: "node.variable", content: "Variable", submenu: { options: [
            ...Variable.namesFor(this).map((name) => ({ content: (name === current ? "✓ " : "") + plain(name), callback: () => pick(name) })),
            null,
            { id: "node.variable-new", content: "Other name…", callback: (_item, _options, event) => { canvas.prompt("Variable name", current, pick, event, { multiline: false, choices: Variable.namesFor(this) }); } },
            { id: "node.variable-rename", content: `Rename everywhere (${uses})…`, callback: (_item, _options, event) => { canvas.prompt("Rename variable", current, (name) => this.renameEverywhere(name), event, { multiline: false }); } },
        ] } }];
    }

    /** "Get score" and "Set score" in the node search, for the variables of the open document */
    static searchProvider() {
        const items = new WeakMap();
        return {
            id: "variables", kind: "variable", title: "Variables",
            enabled: () => LiteGraph.settings?.get("LiteGraph.Search.Variables") !== false,
            items: ({ graph } = {}) => {
                const out = [], seen = new Set();
                for (const node of Variable.inDocument(graph)) {
                    const { varname, container, type = "any" } = node.properties;
                    if (!varname) continue;
                    // a variable of another graph cannot be reached from here
                    if (container === Variable.GRAPH && node.graph !== graph) continue;
                    if (container === Variable.PARENTS && node.getContainer() !== Variable.ownerOf(graph, varname).vars) continue;
                    const key = `${container}:${type}:${varname}`;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    let made = items.get(node);
                    if (made?.key !== key) {
                        const slot = type === "any" ? 0 : type;
                        const base = { type: "basic/variable", aliases: [varname], properties: { varname, container, type } };
                        made = { key, list: [
                            { ...base, id: `get:${key}`, title: `Get ${varname}`, description: `Read the variable ${varname}.`, reads: true, inputs: [], outputs: [{ name: "out", type: slot }] },
                            { ...base, id: `set:${key}`, title: `Set ${varname}`, description: `Write the variable ${varname}.`, inputs: [{ name: "in", type: slot }], outputs: [{ name: "out", type: slot }] },
                        ] };
                        items.set(node, made);
                    }
                    out.push(...made.list);
                }
                return out;
            },
            create: (item) => {
                const node = LiteGraph.createNode(item.type);
                for (const [name, value] of Object.entries(item.properties)) node.setProperty(name, value);
                if (item.reads) node.removeInput(0);
                return node;
            },
        };
    }

    /** a node made to read has no input; the slot menu gives it back */
    onGetInputs() {
        const type = this.properties.type === "any" ? 0 : this.properties.type;
        return this.inputs?.length ? [] : [["in", type]];
    }

}
// @TODO:Enum
Variable.LITEGRAPH = 0; // between all graphs
Variable.GRAPH = 1; // only inside this graph
Variable.GLOBALSCOPE = 2; // attached to Window
Variable.PARENTS = 3; // this graph and the graphs around it
Variable["@container"] = {
    type: "enum",
    values: {
        litegraph: Variable.LITEGRAPH,
        graph: Variable.GRAPH,
        global: Variable.GLOBALSCOPE,
        "graph and its parents": Variable.PARENTS,
    },
};
Variable["@type"] = { type: "enum", values: ["any", "number", "string", "boolean", "array", "object"] };
Variable["@varname"] = { type: "string", multiline: false, choices: (ctx) => ctx.target ? Variable.namesFor(ctx.target) : [] };
LiteGraph.registerNodeType("basic/variable", Variable);
LiteGraph.nodeSearch?.registerSearchProvider(Variable.searchProvider());


class Length {
    static title = "Length";
    static def = {
        display_name: "Length",
        description: "Get the length of a text or a list.",
        usage: "Connect a text to count its characters or a list to count its items. A value without a length gives 0. Characters count as UTF-16 units: most letters are one, most emoji are two.",
        search_aliases: ["text length", "list length", "count", "size", "number of items"],
        inputs: [{ name: "v", type: 0, tooltip: "A text or a list." }],
        outputs: [{ name: "out", type: "number", tooltip: "Its length, or 0." }],
        examples: [{ title: "A text", inputs: { v: "Hello" }, outputs: { out: 5 } }],
    };

    constructor() {
        this.addInput("v", 0);
        this.addOutput("out", "number");
    }

    onExecute() {
        const value = this.getInputData(0);
        this.setOutputData(0, value != null && value.length != null ? Number(value.length) : 0);
    }
}
LiteGraph.registerNodeType("basic/length", Length);

class Not {
    static title = "Not";
    static def = {
        display_name: "Not",
        description: "Turn true into false and false into true.",
        usage: "0, false, empty text, null and a missing value give true. Everything else gives false. It does the same as NOT in Logic.",
        inputs: [{ name: "a", type: 0, tooltip: "Any value." }],
        outputs: [{ name: "out", type: "boolean", tooltip: "The opposite." }],
        examples: [{ title: "0 is false", inputs: { a: 0 }, outputs: { out: true } }],
    };

    constructor() {
        this.addInput("a", 0);
        this.addOutput("out", "boolean");
    }

    onExecute() {
        this.setOutputData(0, !this.getInputData(0));
    }
}
LiteGraph.registerNodeType("basic/not", Not);


// Browser actions may overlap. Each node owns all its pending callbacks.
function scheduleBrowserAction(node, delay, callback) {
    node._actionTimers ??= new Set();
    const timer = setTimeout(() => {
        node._actionTimers.delete(timer);
        callback();
    }, delay);
    node._actionTimers.add(timer);
}

function cancelBrowserActions(node) {
    for (const timer of node._actionTimers ?? []) clearTimeout(timer);
    node._actionTimers?.clear();
}

class DownloadData {

    static title = "Download";
    static def = {
        display_name: "Download File",
        description: "Download the current data as a browser file.",
        usage: "Connect data and trigger download or press Download. Strings are saved directly; other values use JSON. Requires a browser.",
        search_aliases: ["save file", "export json"],
        properties: {
            filename: { default: "data.json", description: "The name of the saved file." },
        },
        inputs: [
            { name: "data", type: 0, tooltip: "The value to save. Text is saved as it is, other values as JSON." },
            { name: "download", type: LiteGraph.ACTION, tooltip: "Starts the download." },
        ],
        outputs: [],
        examples: ["Connect an object, set filename to settings.json and press Download."],
    };

    constructor() {
        this.size = [60, 30];
        this.addInput("data", 0);
        this.addInput("download", LiteGraph.ACTION);
        this.properties = { filename: "data.json" };
        this.value = null;
        var that = this;
        this.addWidget("button", "Download", "", () => {
            if (that.value == null) return;
            that.downloadAsFile();
        });
    }

    downloadAsFile(value = this.value, filename = this.properties.filename) {
        if (value == null || !globalThis.document?.body || !globalThis.URL?.createObjectURL) return;
        const text = typeof value === "string" ? value : JSON.stringify(value);
        const url = URL.createObjectURL(new Blob([text]));
        this._downloadUrls ??= new Set();
        this._downloadUrls.add(url);
        const release = () => {
            if (this._downloadUrls.delete(url)) URL.revokeObjectURL(url);
        };
        const element = document.createElement("a");
        try {
            element.href = url;
            element.download = filename;
            element.style.display = "none";
            document.body.appendChild(element);
            element.click();
            scheduleBrowserAction(this, 60000, release);
        } catch (error) {
            release();
            throw error;
        } finally {
            element.remove();
        }
    }

    onAction() {
        const value = this.getInputData(0);
        const filename = this.properties.filename;
        if (value != null) scheduleBrowserAction(this, 100, () => this.downloadAsFile(value, filename));
    }

    onRemoved() {
        cancelBrowserActions(this);
        for (const url of this._downloadUrls ?? []) URL.revokeObjectURL(url);
        this._downloadUrls?.clear();
    }

    onExecute() {
        if (this.inputs[0]) {
            this.value = this.getInputData(0);
        }
    }

    getTitle() {
        if (this.flags?.collapsed) {
            return this.properties?.filename;
        }
        return this.title;
    }
}


// Watch a value in the editor
/**
 * Watch: shows the value on its input. One node with three displays (property `display`):
 * - "value": the value as the input's label (the classic watch);
 * - "text": multiline text with font options (was `basic/watch_advanced`);
 * - "tree": a JSON tree viewer (was `watch/value`, registered by watch.js as a display).
 * The old types load as this one through automatic replacement mappings.
 */
class Watch {

    static title = "Watch";
    static def = {
        display_name: "Watch",
        description: "Show a value on the node, without changing it.",
        usage: "Connect any value. Choose in display how to show it: as a line, as text, as a tree, or auto, which also tells when the type does not fit.",
        keywords: ["inspect", "show", "preview"],
        tags: ["debug"],
        properties: {
            display: { default: "value", type: "enum", values: ["value", "auto", "text", "tree"], description: "How to show the value." },
        },
        inputs: [{ name: "value", type: 0, tooltip: "The value to show." }],
        outputs: [],
        examples: ["Connect the result of a calculation to see it while the graph runs."],
    };
    // a display node: drawn whole in Live mode unless the node says otherwise (flags.live)
    static live = true;

    /** displays by name: {setup?(node), execute?(node), connectionChanged?(node), draw?(node, ctx, ...), mouseDown?(node, e, pos), menu?(node, canvas)} */
    static displays = {
        auto: {
            setup(node) {
                if (node.inputs[0]) node.inputs[0].label = "value";
                // Give the new display room once; incoming data never changes the size.
                node.size[0] = Math.max(node.size[0], 240);
                node.size[1] = Math.max(node.size[1], 130);
            },
            execute(node) {
                node.value = node.getInputData(0);
                const link = node.graph?.links[node.inputs[0]?.link];
                const declared = link?.type || "*";
                const observed = node.value === null ? "null" : Array.isArray(node.value) ? "array" : typeof node.value;
                const expected = String(declared).toLowerCase().split(",");
                const known = ["number", "string", "boolean", "object", "array", "null", "undefined"];
                const mismatch = expected.every((type) => known.includes(type)) && !expected.includes(observed);
                const missing = node.inputs[0]?.link == null;
                node.auto_status = missing ? "No input connected" : `${declared} → ${observed}${mismatch ? " · type mismatch" : ""}`;
                node.auto_preview = missing ? "Connect a value to inspect it." : Watch.preview(node.value);
            },
            draw(node, ctx) {
                if (node.flags?.collapsed) return;
                ctx.save();
                ctx.beginPath(); ctx.rect(0, 0, node.size[0], node.size[1]); ctx.clip();
                ctx.font = "12px monospace";
                ctx.textAlign = "left";
                ctx.fillStyle = "#aabace";
                ctx.fillText(node.auto_status ?? "Run the graph to inspect a value", 8, 40);
                ctx.fillStyle = LiteGraph.NODE_TEXT_COLOR;
                const text = node.auto_preview ?? "";
                // Wrap only the bounded preview; node size is a user choice, never data-driven.
                const columns = Math.max(8, Math.floor((node.size[0] - 16) / 7.3));
                const lines = text.match(new RegExp(`.{1,${columns}}`, "g")) ?? [];
                for (let i = 0; i < Math.min(lines.length, 8); i++) ctx.fillText(lines[i], 8, 60 + i * 16);
                ctx.restore();
            },
        },
        value: {
            execute(node) {
                node.value = node.getInputData(0);
                node._valueLabel = Watch.valueLabel(node.value);
            },
            draw(node) {
                // before anything has arrived, show the slot name; a value that is null still reads "null"
                node.inputs[0].label = node._valueLabel ?? node.inputs[0].name ?? "value";
            },
        },
        text: {
            setup(node) {
                if (node.inputs[0]) node.inputs[0].label = "";
                for (const [name, value, type] of [["font_family", "Arial", "string"], ["font_size", 14, "number"], ["clip", false, "toggle"]]) {
                    if (!(name in node.properties)) node.addProperty(name, value, type);
                }
                node.clip_area = node.properties.clip;
                node.contlines = { lines: [], maxW: 0 };
                node.changed = true;
            },
            execute(node) {
                const text = Watch.format(node.getInputData(0), true);
                if (text !== node.value) node.changed = true;
                node.value = text;
            },
            draw(node, ctx) {
                if (node.flags?.collapsed) return;
                const fontSize = Number(node.properties.font_size) || 14;
                const [width, height] = node.size;
                const layout = [width, height, fontSize, node.properties.font_family].join("|");
                ctx.font = `${fontSize}px ${node.properties.font_family || "Arial"}`;
                ctx.fillStyle = "#FFF";
                if (node.changed || node._textLayout !== layout) {
                    const lines = [];
                    let maxW = 0;
                    const availableWidth = Math.max(1, width - 15);
                    for (const paragraph of String(node.value ?? "").split("\n")) {
                        maxW = Math.max(maxW, ctx.measureText(paragraph).width);
                        let line = "";
                        for (const word of paragraph.split(/(?<=\s)/)) {
                            if (line && ctx.measureText(line + word).width > availableWidth) {
                                lines.push(line);
                                line = "";
                            }
                            line += word;
                        }
                        lines.push(line);
                    }
                    node.contlines = { lines, maxW };
                    node._textLayout = layout;
                    node.changed = false;
                }
                const { lines } = node.contlines;
                const visible = Math.max(0, Math.floor((height - LiteGraph.NODE_TITLE_HEIGHT) / fontSize) + 1);
                const shown = lines.length > visible ? Math.max(0, visible - 1) : lines.length;
                for (let i = 0; i < shown; i++) {
                    ctx.fillText(lines[i], 15, LiteGraph.NODE_TITLE_HEIGHT + i * fontSize);
                }
                if (visible && shown < lines.length) {
                    ctx.fillText(`… +${lines.length - shown} lines`, 15, LiteGraph.NODE_TITLE_HEIGHT + shown * fontSize);
                }
            },
            menu(node, canvas) {
                const fit = (axis) => {
                    const size = Array.from(node.size);
                    if (axis !== "height") size[0] = Math.max(60, (node.contlines.maxW || 0) + 15);
                    if (axis !== "width") size[1] = LiteGraph.NODE_TITLE_HEIGHT + (Number(node.properties.font_size) || 14) * (1 + node.contlines.lines.length);
                    if (axis === "both") {
                        const previous = node._previousTextSize;
                        node._previousTextSize = previous ? null : Array.from(node.size);
                        if (previous) size.splice(0, 2, ...previous);
                    }
                    const edit = () => {
                        node.setSize(size);
                        node.graph?.onGraphChanged({ action: "Fit Watch text", doSave: true });
                    };
                    if (node.graph) node.graph.transact("Fit Watch text", edit);
                    else edit();
                    node.setDirtyCanvas(true, true);
                };
                return [
                    { content: "Toggle full", callback: () => fit("both") },
                    { content: "Full Width", callback: () => fit("width") },
                    { content: "Full Height", callback: () => fit("height") },
                    ...(globalThis.navigator?.clipboard?.writeText ? [{
                        content: "Copy displayed text",
                        callback: async () => {
                            try { await navigator.clipboard.writeText(String(node.value ?? "")); }
                            catch { canvas?.showExecutionNotice?.("Could not copy Watch text"); }
                        },
                    }] : []),
                ];
            },
        },
    };

    constructor() {
        this.size = [60, 30];
        this.addInput("value", 0, { label: "" });
        this.addProperty("display", "value", "enum", { values: ["value", "auto", "text", "tree"] });
        this.value = null;
    }

    /** the display in use (an unknown name, e.g. "tree" without watch.js, falls back to "value") */
    getDisplay() {
        return Watch.displays[this.properties?.display] ?? Watch.displays.value;
    }

    onPropertyChanged(name, value) {
        if (name === "display") {
            this._treeViewer = null;
            this._previousTextSize = null;
            this.clip_area = false;
            this.getDisplay().setup?.(this);
            this.setDirtyCanvas?.(true, true);
        } else if (this.properties?.display === "text") {
            this.changed = true;
            if (name === "clip") this.clip_area = value;
        } else if (name === "clip_area") {
            this.clip_area = value;
        }
    }

    onConfigure() {
        this.getDisplay().setup?.(this);
    }

    onConnectionsChange(connection) {
        if (connection !== LiteGraph.INPUT) return;
        const display = this.getDisplay();
        if (display.connectionChanged) {
            display.connectionChanged(this);
            return;
        }
        if (this.properties.display === "text") {
            this.changed = true;
            return;
        }
        // Keep the connection-time refresh expected by existing workflows.
        this.value = this.getInputData(0, true);
        this._valueLabel = Watch.valueLabel(this.value);
    }

    onExecute() {
        const display = this.getDisplay();
        if (display.execute) {
            display.execute(this);
        } else if (this.inputs[0]) {
            this.value = this.getInputData(0);
        }
    }

    getTitle() {
        if (this.flags?.collapsed) {
            return this.inputs[0].label;
        }
        return this.title;
    }

    /** Bounded inspection of own data properties; getters and custom toString are never invoked. */
    static preview(value) {
        const seen = new WeakSet();
        let budget = 32;
        const visit = (item, depth) => {
            if (--budget < 0) return "…";
            if (item === null) return "null";
            if (typeof item === "string") return JSON.stringify(item.slice(0, 100)) + (item.length > 100 ? "…" : "");
            if (typeof item !== "object") return typeof item === "function" ? "[Function]" : String(item);
            if (seen.has(item)) return "[Circular]";
            if (depth >= 3) return "[…]";
            seen.add(item);
            try {
                const array = Array.isArray(item);
                const keys = Object.keys(item);
                const parts = keys.slice(0, 8).map((key) => {
                    const desc = Object.getOwnPropertyDescriptor(item, key);
                    const text = desc && "value" in desc ? visit(desc.value, depth + 1) : "[Accessor]";
                    return array ? text : `${key.slice(0, 40)}: ${text}`;
                });
                if (keys.length > 8) parts.push(`… +${keys.length - 8}`);
                return (array ? "[" : "{") + parts.join(", ") + (array ? "]" : "}");
            } catch { return "[Uninspectable]"; }
            finally { seen.delete(item); }
        };
        return visit(value, 0).slice(0, 600);
    }

    // Copy only own data properties so display code can inspect the copy repeatedly.
    static snapshot(value) {
        const path = new WeakSet();
        let remaining = 128;
        function visit(item, depth) {
            if (--remaining < 0 || depth > 8) return "…";
            if (typeof item === "string") return item.length > 4096 ? item.slice(0, 4096) + "…" : item;
            if (typeof item === "function") return "[Function]";
            if (typeof item === "symbol" || typeof item === "bigint") return String(item);
            if (item === null || typeof item !== "object") return item;
            if (path.has(item)) return "[Circular]";
            path.add(item);
            try {
                const array = Array.isArray(item);
                const copy = array ? [] : Object.create(null);
                const keys = array ? null : Object.keys(item);
                const length = array ? Object.getOwnPropertyDescriptor(item, "length")?.value ?? 0 : keys.length;
                for (let i = 0; i < length; i++) {
                    if (i >= 64 || remaining <= 0) {
                        copy[array ? i : "…"] = "…";
                        break;
                    }
                    const key = array ? i : keys[i];
                    const descriptor = Object.getOwnPropertyDescriptor(item, key);
                    copy[key] = descriptor && "value" in descriptor ? visit(descriptor.value, depth + 1) : "[Accessor]";
                }
                return copy;
            } catch {
                return "[Uninspectable]";
            } finally {
                path.delete(item);
            }
        }
        return visit(value, 0);
    }

    static format(value, multiline) {
        function format(item, objectText) {
            if (item == null) return "null";
            if (typeof item === "number") return item.toFixed(3);
            if (Array.isArray(item)) return "[" + item.map((entry) => format(entry, true)).join(",") + "]";
            if (typeof item === "object") return objectText ? JSON.stringify(item, null, 2) : "[object Object]";
            return String(item);
        }
        return format(Watch.snapshot(value), multiline);
    }

    static toString(value) {
        return Watch.format(value, false);
    }

    // The input label of the value display: nothing (the slot name shows) until a value has arrived.
    static valueLabel(value) {
        return value === undefined ? undefined : Watch.toString(value);
    }

    onDrawBackground(ctx, canvas, element, pos) {
        this.getDisplay().draw?.(this, ctx, canvas, element, pos);
    }

    onMouseDown(e, pos, canvas) {
        return this.getDisplay().mouseDown?.(this, e, pos, canvas);
    }

    getExtraMenuOptions(canvas) {
        return this.getDisplay().menu?.(this, canvas) ?? [];
    }
}
LiteGraph.registerNodeType("basic/watch", Watch);


// basic/watch_advanced is now basic/watch with display "text" (catalog cleanup, Wave 4e)
LiteGraph.registerNodeReplacement({
    old_type: "basic/watch_advanced", new_type: "basic/watch", auto: true,
    properties: { font_family: "font_family", font_size: "font_size", clip: "clip" },
    set: { properties: { display: "text" } },
    reason: "one watch node: basic/watch with display \"text\"",
});


// in case one type doesnt match other type but you want to connect them anyway
class Cast {

    static title = "Cast";
    static def = {
        display_name: "Cast",
        description: "Pass a value on to an input of another type.",
        usage: "Use it where two types cannot be wired but you know that the value fits. The value itself is not converted; use To Number, To String or To Boolean for that.",
        search_aliases: ["bridge types"],
        inputs: [{ name: "in", type: 0, tooltip: "Any value." }],
        outputs: [{ name: "out", type: 0, tooltip: "The same value." }],
        examples: [{ title: "Unchanged", inputs: { in: 5 }, outputs: { out: 5 } }],
    };

    constructor() {
        this.addInput("in", 0);
        this.addOutput("out", 0);
        this.size = [40, 30];
    }

    onExecute() {
        this.setOutputData(0, this.getInputData(0));
    }
}
LiteGraph.registerNodeType("basic/cast", Cast);


// Show value inside the debug console
class Console {
    static inputProperties = { msg: "msg" };

    static title = "Console";
    static def = {
        display_name: "Console",
        description: "Write a message to the console of the browser or host.",
        usage: "Send log, warn or error to choose the level. Set msg in Details or wire it. Turn include_payload on to write what the event carries too.",
        keywords: ["log", "print"],
        tags: ["debug"],
        properties: {
            msg: { default: "", type: "string", description: "The message while msg is not wired." },
            include_payload: { default: false, type: "boolean", description: "Also write what the event carries." },
        },
        inputs: [
            { name: "log", type: LiteGraph.ACTION, tooltip: "Writes the message." },
            { name: "msg", type: 0, property: "msg", widget: false, tooltip: "The message." },
            { name: "warn", type: LiteGraph.ACTION, optional: true, tooltip: "Writes a warning." },
            { name: "error", type: LiteGraph.ACTION, optional: true, tooltip: "Writes an error." },
        ],
        outputs: [],
        examples: ["Connect a button to log and set msg to Clicked."],
    };

    constructor() {
        this.mode = LiteGraph.ON_EVENT;
        this.size = [80, 30];
        this.addProperty("msg", "");
        this.addProperty("include_payload", false, "boolean");
        this.addInput("log", LiteGraph.ACTION);
        this.addInput("msg", 0);
    }

    onAction(action, param) {
        if (["log", "warn", "error"].includes(action)) {
            const message = this.getInputOrProperty("msg");
            console[action](message, this.properties.include_payload ? param : action);
        } else {
            this.onExecute(action, param);
        }
    }

    onExecute(param, options) {
        const message = this.getInputOrProperty("msg");
        if (["log", "warn", "error"].includes(param)) {
            console[param](message, param);
            return;
        }
        console.info("[ConsoleNode]", message, param);
        console.debug("[ConsoleNode]", message, param, "options:", options);
    }

    onGetInputs() {
        return [
            ["log", LiteGraph.ACTION],
            ["warn", LiteGraph.ACTION],
            ["error", LiteGraph.ACTION],
        ];
    }
}
LiteGraph.registerNodeType("basic/console", Console);


// Show value inside the debug console
class Alert {

    static title = "Alert";
    static def = {
        display_name: "Alert",
        description: "Show a browser alert in response to an action.",
        usage: "Set msg or edit Text, then trigger the action input. Requires a browser.",
        search_aliases: ["message box", "popup", "dialog"],
        properties: {
            msg: { default: "", description: "The text of the alert." },
        },
        inputs: [{ name: "", type: LiteGraph.ACTION, tooltip: "Shows the alert." }],
        outputs: [],
        examples: ["Set msg to Done and connect the event of a Button: each press shows the message."],
    };
    static tags = ["debug"];

    constructor() {
        this.mode = LiteGraph.ON_EVENT;
        this.addProperty("msg", "");
        this.addInput("", LiteGraph.ACTION);

        this.widget = this.addWidget("text", "Text", "", "msg");
        this.widgets_up = true;
        this.size = [200, 30];
    }

    onConfigure() {
        this.widget.value = this.properties.msg;
    }

    onAction() {
        const message = this.properties.msg;
        if (typeof globalThis.alert === "function") scheduleBrowserAction(this, 10, () => globalThis.alert(message));
    }

    onRemoved() {
        cancelBrowserActions(this);
    }

    static color = "#510";
}


// Executes simple code
class NodeScript {

    static title = "Script";
    static def = {
        display_name: "Script",
        description: "Execute opt-in JavaScript with a 256-character source limit.",
        usage: "Set onExecute to a function body using A, B, optional C, DATA and node. Requires LiteGraph.allow_scripts and trusted code; this is not a sandbox.",
        search_aliases: ["javascript", "code", "custom function"],
        properties: {
            onExecute: { default: "return A;", description: "The body of the function. It can use A, B, C, DATA and node." },
        },
        inputs: [
            { name: "A", type: 0, tooltip: "A value the code reads as A." },
            { name: "B", type: 0, tooltip: "A value the code reads as B." },
            { name: "C", type: 0, optional: true, tooltip: "A value the code reads as C." },
        ],
        outputs: [{ name: "out", type: 0, tooltip: "What the code returns." }],
        examples: ["With LiteGraph.allow_scripts on, the code return A + B; adds the two inputs."],
    };

    constructor() {
        this.size = [60, 30];
        this.addProperty("onExecute", "return A;");
        this.addInput("A", 0);
        this.addInput("B", 0);
        this.addOutput("out", 0);

        this._func = null;
        this.data = {};
    }

    onConfigure() {
        this._func = null;
        this._needsCompile = true;
    }

    onPropertyChanged(name) {
        if (name === "onExecute") this.onConfigure();
    }

    compileCode(code) {
        this._func = null;
        this._needsCompile = !LiteGraph.allow_scripts;
        if (!LiteGraph.allow_scripts || typeof code !== "string") return;
        if (code.length > 256) {
            LiteGraph.logDiagnostic("warn", "basic/script", "Script too long, max 256 chars");
        } else {
            var code_low = code.toLowerCase();
            var forbidden_words = [
                "script",
                "body",
                "document",
                "eval",
                "nodescript",
                "function",
            ]; // bad security solution
            for (var i = 0; i < forbidden_words.length; ++i) {
                if (code_low.indexOf(forbidden_words[i]) != -1) {
                    LiteGraph.logDiagnostic("warn", "basic/script", "invalid script");
                    return;
                }
            }
            try {
                this._func = new Function("A", "B", "C", "DATA", "node", code);
            } catch (err) {
                LiteGraph.logDiagnostic("error", "basic/script", "Error parsing script");
                LiteGraph.logDiagnostic("error", "basic/script", err);
            }
        }
    }

    onExecute() {
        if (!LiteGraph.allow_scripts) {
            this._func = null;
            this._needsCompile = true;
            return;
        }
        if (this._needsCompile !== false) this.compileCode(this.properties.onExecute);
        if (!this._func) {
            return;
        }

        try {
            var A = this.getInputData(0);
            var B = this.getInputData(1);
            var C = this.getInputData(2);
            this.setOutputData(0, this._func(A, B, C, this.data, this));
        } catch (err) {
            LiteGraph.logDiagnostic("error", "basic/script", "Error in script");
            LiteGraph.logDiagnostic("error", "basic/script", err);
        }
    }

    onGetInputs() {
        return [["C", 0]];
    }

    static widgets_info = { onExecute: { type: "code" } };
}


class GenericCompare {
    static inputProperties = { A: "A", B: "B" };

    static title = "Compare *";
    static def = {
        display_name: "Compare *",
        description: "Compare two values of any type.",
        usage: "Texts and numbers are equal when they are the same and have the same type. Objects and lists are equal when their own fields are; nested objects must be the same object. Use Equal for numbers.",
        search_aliases: ["equal any", "same value", "deep equal"],
        properties: {
            A: { default: 1, type: "number", description: "The first value while A is not wired." },
            B: { default: 1, type: "number", description: "The second value while B is not wired." },
            OP: { default: "==", type: "enum", values: ["==", "!="], description: "Test for equal (==) or different (!=)." },
        },
        inputs: [
            { name: "A", type: 0, property: "A", widget: false, tooltip: "The first value." },
            { name: "B", type: 0, property: "B", widget: false, tooltip: "The second value." },
        ],
        outputs: [
            { name: "true", type: "boolean", tooltip: "The result of the test." },
            { name: "false", type: "boolean", tooltip: "The opposite." },
        ],
        examples: [{ title: "Two texts", inputs: { A: "red", B: "red" }, outputs: { true: true, false: false } }],
    };

    constructor() {
        this.addInput("A", 0);
        this.addInput("B", 0);
        this.addOutput("true", "boolean");
        this.addOutput("false", "boolean");
        this.addProperty("A", 1);
        this.addProperty("B", 1);
        this.addProperty("OP", "==", "enum", { values: GenericCompare.values });
        this.addWidget("combo", "Op.", this.properties?.OP, {
            property: "OP",
            values: GenericCompare.values,
        });

        this.size = [80, 60];
    }

    getTitle() {
        return "*A " + this.properties?.OP + " *B";
    }

    onExecute() {
        const A = this.getInputOrProperty("A");
        const B = this.getInputOrProperty("B");
        let equal = false;
        if (typeof A === typeof B) {
            if (A !== null && B !== null && typeof A === "object") {
                const keys = Object.getOwnPropertyNames(A);
                equal = keys.length === Object.getOwnPropertyNames(B).length &&
                    keys.every((key) => Object.hasOwn(B, key) && A[key] === B[key]);
            } else {
                equal = A === B;
            }
        }
        const result = this.properties.OP === "!=" ? !equal : equal;
        this.setOutputData(0, result);
        this.setOutputData(1, !result);
    }

    static values = ["==", "!="];

    static "@OP" = {
        type: "enum",
        title: "operation",
        values: GenericCompare.values,
    };
}
LiteGraph.registerNodeType("basic/CompareValues", GenericCompare);

// ---- values: tests and conversions ------------------------------------------------------------

/** what a type name in this pack means: JavaScript's typeof, with null, array and NaN told apart */
const typeNameOf = (value) => value === null ? "null" : Array.isArray(value) ? "array" : Number.isNaN(value) ? "nan" : typeof value;
/** a value a calculation can go on with: 0, false and empty text are usable */
const isUsable = (value) => value !== undefined && value !== null && !(typeof value === "number" && !Number.isFinite(value));

defineDataNode("basic/null", {
    display_name: "Null", category: "basic/values", search_aliases: ["nothing", "none", "empty value"],
    description: "The value null: a value that is there, and says there is nothing.",
    usage: "Use it to clear a field, as JSON does. It differs from an input without a wire, which has no value at all.",
    outputs: [{ name: "null", type: 0, tooltip: "Always null." }],
    examples: [{ title: "Null", outputs: { null: null } }],
}, () => null);

defineDataNode("basic/type_of", {
    display_name: "Type Of", category: "basic/values", search_aliases: ["typeof", "kind of value"],
    description: "Get the type of a value as text.",
    usage: "The result is number, nan, string, boolean, array, object, function, null or undefined. A wire without a value gives undefined.",
    inputs: [{ name: "value", type: 0, nullable: true, tooltip: "Any value." }],
    outputs: [{ name: "type", type: "string", tooltip: "The name of the type." }],
    examples: [{ title: "A list", inputs: { value: [1, 2] }, outputs: { type: "array" } }],
}, typeNameOf);

for (const [type, title, aliases, description, usage, test, sample] of [
    ["is_defined", "Is Defined", ["exists", "has value"], "Test whether there is a value.", "Null counts as a value, and so do 0, false and empty text. Only a missing value gives false.", (value) => value !== undefined, 0],
    ["is_null", "Is Null", ["is nothing"], "Test whether a value is null.", "A missing value is not null: it gives false. Use Is Defined to test for that.", (value) => value === null, null],
    ["is_valid", "Is Valid", ["is usable", "check value", "is nan"], "Test whether a value can be used.", "Missing values, null, NaN and infinite numbers give false. 0, false and empty text give true. Put it after a division to catch division by zero.", isUsable, 0],
]) {
    defineDataNode(`basic/${type}`, {
        display_name: title, category: "basic/values", search_aliases: aliases, description, usage,
        inputs: [{ name: "value", type: 0, nullable: true, tooltip: "Any value." }],
        outputs: [{ name: "result", type: "boolean", tooltip: description }],
        examples: [{ title: `${title}: ${sample}`, inputs: { value: sample }, outputs: { result: true } }],
    }, test);
}

defineDataNode("basic/to_boolean", {
    display_name: "To Boolean", category: "basic/values", search_aliases: ["convert to boolean", "yes or no", "parse boolean"],
    description: "Convert a number or a yes/no word to true or false.",
    usage: "0 and NaN are false, other numbers are true. The words true, yes, on and 1 are true; false, no, off, 0 and empty text are false, in any case. Other texts, lists and objects are invalid data. Use NOT to test for any value instead.",
    validates: true,
    inputs: [{ name: "value", type: 0, tooltip: "A boolean, a number or a word." }],
    outputs: [{ name: "result", type: "boolean", tooltip: "True or false." }],
    examples: [{ title: "A word", inputs: { value: "No" }, outputs: { result: false } }],
}, (value) => {
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0 && !Number.isNaN(value);
    const word = typeof value === "string" ? value.trim().toLowerCase() : null;
    if (["true", "yes", "on", "1"].includes(word)) return true;
    if (["false", "no", "off", "0", ""].includes(word)) return false;
    throw new DataProblem(word === null ? `expected a boolean, a number or a word, got ${typeNameOf(value)}` : "the text is not a yes or no word");
});

defineDataNode("basic/json_stringify", {
    display_name: "JSON Stringify", category: "basic/values", search_aliases: ["to json", "encode", "serialize"],
    description: "Turn a value into JSON text.",
    usage: "Set indent to 2 for text that is easy to read. JSON Parse reads it back. A value that JSON cannot hold, such as an object that contains itself, is invalid data.",
    validates: true,
    inputs: [
        { name: "value", type: 0, nullable: true, tooltip: "The value to write. Null gives the text null." },
        dataInput("indent", "number", 0, "Spaces per level, from 0 to 10. 0 writes one line.", { min: 0, max: 10, step: 10, precision: 0 }),
    ],
    outputs: [{ name: "json", type: "string", tooltip: "The JSON text." }],
    examples: [{ title: "An object", inputs: { value: { name: "Ada" } }, outputs: { json: "{\"name\":\"Ada\"}" } }],
}, (value, indent) => {
    if (value === undefined) return undefined; // nothing to write yet
    let text;
    // the engine's message can quote keys of the value, so it is not passed on
    try { text = JSON.stringify(value, null, indent); } catch { throw new DataProblem("the value cannot be written as JSON"); }
    if (text === undefined) throw new DataProblem(`JSON has no ${typeof value} values`);
    return text;
});

defineDataNode("basic/coalesce", {
    display_name: "Coalesce", category: "basic/values", search_aliases: ["first value", "default value", "??"],
    description: "Get the first input that has a value.",
    usage: "Wire the preferred source first and the replacement after it. Null and missing values are skipped; 0, false and empty text are values. A free input appears when the last one is wired.",
    inputs: [{ name: "value 1", type: 0, nullable: true, tooltip: "Used when it has a value." }, { name: "value 2", type: 0, nullable: true, tooltip: "Used when the ones above have none." }],
    outputs: [{ name: "result", type: 0, tooltip: "The first value that is not null or missing." }],
    dynamic: { inputs: { type: 0, pattern: "value #", min: 2 } },
    examples: [{ title: "0 is a value", inputs: { "value 1": 0, "value 2": 5 }, outputs: { result: 0 } }],
}, function () {
    return this.wiredValues().find((value) => value !== null);
}, growingInputs({ name: (index) => `value ${index + 1}` }));

defineDataNode("basic/fallback", {
    display_name: "Fallback", category: "basic/values", search_aliases: ["if missing", "or else", "replace invalid"],
    description: "Replace a value that is missing or invalid, and tell that it was replaced.",
    usage: "Wire the value and what to use instead. Missing values, null, NaN and infinite numbers are replaced. used is true while the fallback is in place, so the graph can show it.",
    inputs: [{ name: "value", type: 0, nullable: true, tooltip: "The preferred value." }, { name: "fallback", type: 0, nullable: true, tooltip: "Used while the value cannot be used." }],
    outputs: [{ name: "result", type: 0, tooltip: "The value, or the fallback." }, { name: "used", type: "boolean", tooltip: "True while the fallback is in place." }],
    examples: [{ title: "Not a number", inputs: { value: NaN, fallback: 0 }, outputs: { result: 0, used: true } }],
}, (value, fallback) => isUsable(value) ? [value, false] : [fallback, true]);

defineDataNode("basic/assert", {
    display_name: "Assert", category: "basic/values", search_aliases: ["check", "validate", "expect", "require"], tags: ["debug"],
    description: "Pass a value on while a condition holds, and report a problem when it does not.",
    usage: "Wire a test to condition and write what went wrong in message. While the condition is false the result is cleared and the message is reported. Set on_invalid to Stop the graph to stop there. The message is shown to the user, so keep private data out of it.",
    validates: true,
    inputs: [
        { name: "value", type: 0, nullable: true, tooltip: "Passed on unchanged." },
        { name: "condition", type: 0, tooltip: "The check. Any value counts as true or false; without one the node waits." },
        dataInput("message", "string", "The check failed", "What to report."),
    ],
    outputs: [{ name: "result", type: 0, tooltip: "The value while the condition holds." }],
    examples: [{ title: "A passed check", inputs: { value: 5, condition: true }, outputs: { result: 5 } }],
}, (value, condition, message) => {
    if (!condition) throw new DataProblem(message || "The check failed");
    return value;
});

// execution needs (Wave 6): pure readers run on request in the ancestors model
LiteGraph.declareNodeExecution(["basic/array_length", "basic/array[]", "basic/table[][]", "basic/cast", "basic/CompareValues"], { pure: true });
// declaration pass (flows track): constants and conversions are pure; alert only reacts to events
LiteGraph.declareNodeExecution(["basic/const", "basic/boolean", "basic/string", "basic/data", "basic/array", "basic/length", "basic/not"], { pure: true });
// volatile (FLW-02, flows step 4): they read time or outside state; ON_REQUEST runs them once per call
// scope (a step, an event, a loop iteration, a Sequence output)
LiteGraph.declareNodeExecution(["basic/time"], { pure: "volatile" });
// Volatile but kept undeclared and ALWAYS until checked in a browser: basic/object, basic/script, basic/file.
// basic/variable is not pure: with its input connected it writes the variable (a setter, often ON_TRIGGER).
// Side effects or state, kept ALWAYS (a mode change would stop them): basic/set_array, basic/array_append,
// basic/console, basic/download, basic/jsonparse, basic/data_store, basic/watch.

// ---- dates and ids ----------------------------------------------------------------------------

defineDataNode("basic/now", {
    display_name: "Now", search_aliases: ["current time", "date", "today", "timestamp", "clock"],
    description: "Get the current date and time.",
    usage: "time counts milliseconds since 1970 and goes into Format Date and Date Difference; text is the same moment in ISO form, in UTC. For the time since the graph started, use Time.",
    inputs: [], execution: { pure: "volatile" },
    outputs: [{ name: "time", type: "number", tooltip: "Milliseconds since 1 January 1970, UTC." }, { name: "text", type: "string", tooltip: "The moment as ISO text, such as 2026-01-31T09:30:00.000Z." }],
    examples: ["Connect time to Format Date to show a clock."],
}, () => {
    const now = new Date();
    return [now.getTime(), now.toISOString()];
});

const DATE = { type: "number,string", tooltip: "A date: milliseconds since 1970, or a text such as 2026-01-31 or 2026-01-31T09:30:00Z." };
function dateOf(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new DataProblem("a date cannot be read");
    return date;
}
defineDataNode("basic/format_date", {
    display_name: "Format Date", search_aliases: ["date to text", "time to text", "strftime"], validates: true,
    description: "Write a date as text.",
    usage: "In the format, YYYY is the year, MM the month, DD the day, HH the hour, mm the minutes, ss the seconds and SSS the milliseconds. Other characters stay as they are. The time is local; turn utc on for UTC. A text with only a date counts as UTC midnight.",
    inputs: [
        { name: "date", ...DATE }, dataInput("format", "string", "YYYY-MM-DD HH:mm:ss", "How to write the date."),
        dataInput("utc", "boolean", false, "Use UTC instead of the local time."),
    ],
    outputs: [{ name: "text", type: "string", tooltip: "The date as text." }],
    examples: [{ title: "A day in UTC", inputs: { date: "2026-01-31T09:05:00Z", format: "DD/MM/YYYY HH:mm", utc: true }, outputs: { text: "31/01/2026 09:05" } }],
}, (value, format, utc) => {
    const date = dateOf(value), get = (part) => date[`get${utc ? "UTC" : ""}${part}`]();
    const parts = { YYYY: [get("FullYear"), 4], MM: [get("Month") + 1, 2], DD: [get("Date"), 2], HH: [get("Hours"), 2], mm: [get("Minutes"), 2], ss: [get("Seconds"), 2], SSS: [get("Milliseconds"), 3] };
    return format.replace(/YYYY|MM|DD|HH|mm|SSS|ss/g, (name) => String(parts[name][0]).padStart(parts[name][1], "0"));
});

const DATE_UNITS = { milliseconds: 1, seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000, weeks: 604800000 };
defineDataNode("basic/date_difference", {
    display_name: "Date Difference", search_aliases: ["days between", "elapsed between", "time until"], validates: true,
    description: "Get the time between two dates.",
    usage: "The result is positive when to is later than from, and has decimals; add Floor for whole days. A day is always 24 hours.",
    inputs: [{ name: "from", ...DATE }, { name: "to", ...DATE }, dataInput("unit", "string", "days", "What to count.", { type: "enum", values: Object.keys(DATE_UNITS) })],
    outputs: [{ name: "difference", type: "number", tooltip: "The time from the first date to the second." }],
    examples: [{ title: "Days in January", inputs: { from: "2026-01-01", to: "2026-02-01", unit: "days" }, outputs: { difference: 31 } }],
}, (from, to, unit) => {
    if (!Object.hasOwn(DATE_UNITS, unit)) throw new DataProblem("the unit is unknown");
    return (dateOf(to) - dateOf(from)) / DATE_UNITS[unit];
});

LiteGraph.defineNodeType("basic/uuid", {
    display_name: "Unique Id", search_aliases: ["uuid", "guid", "random id"],
    description: "Make a text that is different every time.",
    usage: "The id stays the same until new gets an event, and is a new one each time the graph starts. It tells things apart; it is not a secret.",
    inputs: [{ name: "new", type: LiteGraph.ACTION, tooltip: "Makes another id." }],
    outputs: [{ name: "id", type: "string", tooltip: "The id, such as 3f2b8c1e-…" }],
    examples: ["Connect a button to new, and id to a Set Property node: each press names a new record."],
}, {
    onExecute() { this.setOutputData(0, this._id ??= LiteGraph.uuidv4()); },
    onAction() { this.setOutputData(0, this._id = LiteGraph.uuidv4()); },
    onStart() { this._id = null; },
});

LiteGraph.packs.close("litegraph/basic");

// these need a browser, not only data: they have their own pack, and keep their saved type names
LiteGraph.packs.open({ id: "litegraph/browser", version: LiteGraph.VERSION, title: "Browser files and dialogs", description: "Load a file, download data and show a browser alert.", tags: ["browser", "file", "dialog"], tier: "specialist", builtin: true });
LiteGraph.registerNodeType("basic/file", ConstantFile);
LiteGraph.registerNodeType("basic/download", DownloadData);
LiteGraph.registerNodeType("basic/alert", Alert);
LiteGraph.declareNodeExecution(["basic/alert"], { default_mode: LiteGraph.ON_EVENT });
// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("basic/file", ["network"]);
LiteGraph.declareCapabilities(["basic/download", "basic/alert"], ["browser", "dom"]);
LiteGraph.packs.close("litegraph/browser");

// code and live objects: src/nodes/objects.js adds to this pack
LiteGraph.packs.open({ id: "litegraph/scripting", version: LiteGraph.VERSION, title: "Scripting", description: "Run trusted JavaScript and call methods on live objects. Code runs only while LiteGraph.allow_scripts is on.", tags: ["script", "code"], tier: "specialist", builtin: true });
LiteGraph.registerNodeType("basic/script", NodeScript);
LiteGraph.packs.close("litegraph/scripting");

// basic nodes come first in search (def.common)
LiteGraph.declareNodeSearch(["basic/const", "basic/boolean", "basic/string", "basic/object", "basic/array", "basic/variable", "basic/watch"], { common: 1 });
LiteGraph.declareNodeSearch(["basic/time", "basic/jsonparse", "basic/json_stringify", "basic/console"], { common: 0.25 });
