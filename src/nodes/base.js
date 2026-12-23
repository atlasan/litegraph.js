import { LiteGraph } from "../litegraph.js";
import { InvalidData } from "../invaliddata.js";

// built-in pack: node types registered below belong to "litegraph/basic" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/basic", version: LiteGraph.VERSION, title: "Basic", description: "Constants, variables, watches, arrays, JSON and console helpers, scripts: the everyday data nodes.", tags: ["data"], tier: "essential", builtin: true });

class Time {

    static title = "Time";
    static keywords = ["clock", "seconds"];
    static desc = "Elapsed graph time in milliseconds and seconds.";
    static usage = "Read in ms or in sec during graph execution; values use graph time, not wall-clock time.";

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
    static desc = "An empty node for graph layout and custom extensions.";
    static usage = "Use as a placeholder. It has no data or execution behavior.";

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
        description: "A numeric value with configurable editor precision, step and bounds.",
        usage: "Edit value on the node, or expose it as an input. Set precision, step and bounds in Details. They affect editing only: the output is not rounded or limited.",
        keywords: ["value", "float", "integer", "constant"],
        properties: {
            value: { default: 1, type: "number", description: "The number." },
            precision: { default: 12, type: "number", min: 0, max: 12, description: "Decimals shown while editing." },
            step: { default: 1, type: "number", description: "How far the control moves the value at a time." },
            min: { default: 0, type: "number", description: "The lowest value the control accepts." },
            max: { default: Number.MAX_SAFE_INTEGER, type: "number", description: "The highest value the control accepts." },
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
        this.addProperty("min", 0, "number");
        this.addProperty("max", Number.MAX_SAFE_INTEGER, "number");
        this.widget = this.addWidget("number", "value", 1, "value", { readsInput: true, precision: this.properties.precision, step: this.properties.step, min: this.properties.min, max: this.properties.max });
        this.widgets_up = true;
        this.size = [180, 30];
    }

    onPropertyChanged(name, value) {
        if (!["precision", "step", "min", "max"].includes(name)) return;
        if (typeof value !== "number" || !Number.isFinite(value)) return false;
        if (name === "precision") value = Math.max(0, Math.min(Math.floor(value), 12));
        if (name === "step" && value <= 0) return false;
        this.properties[name] = value;
        this.widget.options[name] = value;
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

class ConstantBoolean {

    static title = "Const Boolean";
    static desc = "A true/false value. Edit the toggle or send an action to its optional toggle input.";
    static usage = "Change value in the widget or properties. Add the optional toggle action input to invert it on each action; the bool output remains a boolean value.";
    static search_aliases = ["toggle", "bool", "true", "false"];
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
    static search_aliases = ["Const Text"];
    static tags = ["text"];
    static keywords = ["text", "multiline"];
    static desc = "A string value editable in the node.";
    static usage = "Edit value, expose its widget as an input, or drop a text file to replace the saved string.";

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
    static desc = "A mutable object owned by this node instance.";
    static usage = "The obj output keeps the same object between executions. Mutations are shared with its consumers; the object is not serialized.";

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
    static desc = "Load text, JSON, an ArrayBuffer or a Blob from a URL.";
    static usage = "Connect url or set the url property; choose the response format with type. Dropped files must be selected again after reopening. Loading is asynchronous.";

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
LiteGraph.registerNodeType("basic/file", ConstantFile);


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
    static desc = "A value parsed from JSON text.";
    static usage = "Edit the json widget with any JSON value. Invalid JSON keeps the last successful value and marks the node red.";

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
    static desc = "An array initialized from JSON or comma-separated JSON values.";
    static usage = "Connect array to pass it through. Otherwise persistent retains mutations between executions; changing value resets the local array.";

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
    static desc = "Read the length of an array or array-like object.";
    static usage = "Connect arr. Missing or unsupported input produces null instead of retaining a previous length.";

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
    static desc = "Replace an existing array element in place.";
    static usage = "Set index to a nonnegative position. Missing values and out-of-range indices leave the array unchanged; arr outputs the input reference.";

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
    static desc = "Read an indexed element from an array, table or string.";
    static usage = "Connect index or set its property. Numeric indices are floored; missing elements produce undefined.";

    constructor() {
        this.addInput("array", "array,table,string");
        this.addInput("index", "number");
        this.addOutput("value", "");
        this.addProperty("index", 0);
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
    static desc = "Append one element to a mutable array.";
    static usage = "Each execution mutates the connected array once and outputs success. Repeated execution appends repeatedly.";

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
    static desc = "Read a cell from a table by row and column.";
    static usage = "Connect row and col or use the row and column properties. Indices are floored; a missing row produces null.";

    constructor() {
        this.addInput("table", "table");
        this.addInput("row", "number");
        this.addInput("col", "number");
        this.addOutput("value", "");
        this.addProperty("row", 0);
        this.addProperty("column", 0);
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
    static keywords = ["store", "global"];
    static desc = "Read or write a named value in graph, library or global scope.";
    static usage = "A connected in writes the variable on each execution. Without a wire, out reads it. Choose the scope using container.";

    constructor() {
        this.size = [60, 30];
        this.addInput("in");
        this.addOutput("out");
        this.properties = { varname: "myname", container: Variable.LITEGRAPH };
        this.value = null;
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
            case Variable.GLOBALSCOPE:
                return globalThis;
            default:
                return LiteGraph.Globals;
        }
    }

    getTitle() {
        return this.properties?.varname;
    }

}
// @TODO:Enum
Variable.LITEGRAPH = 0; // between all graphs
Variable.GRAPH = 1; // only inside this graph
Variable.GLOBALSCOPE = 2; // attached to Window
Variable["@container"] = {
    type: "enum",
    values: {
        litegraph: Variable.LITEGRAPH,
        graph: Variable.GRAPH,
        global: Variable.GLOBALSCOPE,
    },
};
LiteGraph.registerNodeType("basic/variable", Variable);


class Length {
    static title = "Length";
    static desc = "Read the numeric length of any value with a length property.";
    static usage = "Connect v to an array, string or array-like value. Missing lengths produce zero.";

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
    static desc = "Invert the JavaScript truthiness of a value.";
    static usage = "Connect a. False, zero, an empty string, null and undefined produce true; truthy values produce false.";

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
    static desc = "Download the current data as a browser file.";
    static usage = "Connect data and trigger download or press Download. Strings are saved directly; other values use JSON. Requires a browser.";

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
LiteGraph.registerNodeType("basic/download", DownloadData);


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
    static tags = ["debug"];
    // a display node: drawn whole in Live mode unless the node says otherwise (flags.live)
    static live = true;
    static keywords = ["inspect", "show", "preview"];
    static desc = "Inspect any input value using a value, text or tree display.";
    static usage = "Connect value and choose display in properties. Watch observes the value without modifying it.";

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
    static desc = "Pass a value through without restricting its slot type.";
    static usage = "Use to bridge slot declarations. The value is not converted or copied.";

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
    static tags = ["debug"];
    static keywords = ["log", "print"];
    static desc = "Write a message to the host console.";
    static usage = "Connect msg or set its property. Trigger log, warn or error to choose the console level. Enable include_payload to log the incoming payload as the second argument.";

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
    static tags = ["debug"];
    static desc = "Show a browser alert in response to an action.";
    static usage = "Set msg or edit Text, then trigger the action input. Requires a browser.";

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
LiteGraph.registerNodeType("basic/alert", Alert);


// Executes simple code
class NodeScript {

    static title = "Script";
    static desc = "Execute opt-in JavaScript with a 256-character source limit.";
    static usage = "Set onExecute to a function body using A, B, optional C, DATA and node. Requires LiteGraph.allow_scripts and trusted code; this is not a sandbox.";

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
LiteGraph.registerNodeType("basic/script", NodeScript);


class GenericCompare {
    static inputProperties = { A: "A", B: "B" };

    static title = "Compare *";
    static desc = "Compare values by type and shallow own-property equality.";
    static usage = "Connect A and B or set their properties. Choose == or !=; true and false are complementary. Nested objects compare by reference.";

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

// execution needs (Wave 6): pure readers run on request in the ancestors model
LiteGraph.declareNodeExecution(["basic/array_length", "basic/array[]", "basic/table[][]", "basic/cast", "basic/CompareValues"], { pure: true });
// declaration pass (flows track): constants and conversions are pure; alert only reacts to events
LiteGraph.declareNodeExecution(["basic/const", "basic/boolean", "basic/string", "basic/data", "basic/array", "basic/length", "basic/not"], { pure: true });
LiteGraph.declareNodeExecution(["basic/alert"], { default_mode: LiteGraph.ON_EVENT });
// volatile (FLW-02, flows step 4): they read time or outside state; ON_REQUEST runs them once per call
// scope (a step, an event, a loop iteration, a Sequence output)
LiteGraph.declareNodeExecution(["basic/time"], { pure: "volatile" });
// Volatile but kept undeclared and ALWAYS until checked in a browser: basic/object, basic/script, basic/file.
// basic/variable is not pure: with its input connected it writes the variable (a setter, often ON_TRIGGER).
// Side effects or state, kept ALWAYS (a mode change would stop them): basic/set_array, basic/array_append,
// basic/console, basic/download, basic/jsonparse, basic/data_store, basic/watch.

LiteGraph.packs.close("litegraph/basic");
