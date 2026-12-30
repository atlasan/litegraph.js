import { LiteGraph } from "../litegraph.js";
import { dataInput, defineDataNode, parsePath, readPath } from "./datanodes.js";

// built-in pack: node types registered below belong to "litegraph/objects" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/objects", version: LiteGraph.VERSION, title: "Objects", description: "Plain JavaScript objects: read and set properties, keys, merge, evaluate and inspect.", tags: ["object", "json"], tier: "essential", builtin: true });

class objProperties {
    static title = "OBJ props";
    static def = {
        display_name: "List Properties",
        description: "List an object's own enumerable keys.",
        usage: "Connect obj. Reads the current keys on execution and outputs an empty list when no object is available.",
        search_aliases: ["object keys", "property names"],
        inputs: [{ name: "obj", type: "object", tooltip: "The object to read." }],
        outputs: [{ name: "properties", type: "array", tooltip: "The names of its own fields." }],
        examples: [{ title: "The fields of an object", inputs: { obj: { a: 1, b: 2 } }, outputs: { properties: ["a", "b"] } }],
    };

    constructor() {
        this.addInput("obj", "object");
        this.addOutput("properties", "array");
    }

    onExecute() {
        const object = this.getInputData(0);
        let keys = [];
        if (object != null) {
            try {
                keys = Object.keys(object);
            } catch (error) {
                LiteGraph.logDiagnostic("error", "objects/properties", error);
            }
        }
        this.setOutputData(0, keys);
    }
}

class objPropertyWidget {
    static title = "Obj Prop widget";
    static def = {
        display_name: "Pick Property",
        description: "Select and read a property from a wired object.",
        usage: "Connect obj and choose a key in the widget. The output follows that property and clears when the source is removed.",
        search_aliases: ["select property", "read field", "choose key"],
        properties: {
            prop: { default: 0, description: "The name of the chosen field." },
        },
        inputs: [{ name: "obj", type: "object", tooltip: "The object to read." }],
        outputs: [{ name: "value", type: "*", tooltip: "The value of the chosen field." }],
        examples: [{ title: "Read one field", inputs: { obj: { a: 1, b: 2 } }, properties: { prop: "b" }, outputs: { value: 2 } }],
    };

    constructor() {
        this.addInput("obj", "object");
        this.addOutput("value", "*");
        this.addProperty("prop", 0);
        this.widg_prop = this.addWidget("combo", "prop.", this.properties.prop, { property: "prop", values: [] });
    }

    setValue(value) {
        this.setProperty("prop", value);
    }

    updateFromInput(force = true) {
        const object = this.getInputData(0, force);
        let keys = [];
        let value = null;
        if (object != null) {
            try {
                keys = Object.keys(object).sort();
                value = object[this.properties.prop] ?? null;
            } catch (error) {
                LiteGraph.logDiagnostic("error", "objects/property_widget", error);
            }
        }
        const previous = this.widg_prop.options.values;
        if (previous.length !== keys.length || keys.some((key, index) => key !== previous[index])) {
            this.widg_prop.options.values = keys;
            this.setDirtyCanvas(true);
        }
        this.setOutputData(0, value);
    }

    onConnectionsChange(connection) {
        if (connection === LiteGraph.INPUT) this.updateFromInput();
    }

    onExecute() {
        this.updateFromInput(false);
    }

    getTitle() {
        return this.flags.collapsed ? this.properties.prop : this.title;
    }
}

class objMethodWidget {

    static title = "Obj Method widget";
    static def = {
        display_name: "Call Method",
        description: "Select and call a method on a wired object.",
        usage: "Refresh lists method names. Select a method, wire its arguments and trigger execute. A class changes that port to new. The return value is published before executed fires.",
        search_aliases: ["invoke method", "call function", "object function"],
        properties: {
            method: { default: null, description: "The name of the method to call." },
        },
        inputs: [
            { name: "obj", type: "object", tooltip: "The object that has the method." },
            { name: "refresh", type: LiteGraph.ACTION, tooltip: "Reads the list of methods again." },
            { name: "execute", type: LiteGraph.ACTION, tooltip: "Calls the method." },
        ],
        outputs: [
            { name: "executed", type: LiteGraph.EVENT, tooltip: "Fires after the call." },
            { name: "method", type: "function", tooltip: "The method itself." },
            { name: "return", type: "*", tooltip: "What the method returned." },
        ],
        examples: ["Connect a list as obj, choose the method pop and trigger execute: return gives the item it removed."],
    };

    constructor() {
        // this.addInput("onTrigger", LiteGraph.ACTION);
        this.addInput("obj", "object"); // 0
        this.addInput("refresh", LiteGraph.ACTION); // 1
        this.addInput("execute", LiteGraph.ACTION); // 2 : DYNAMICALLY SWITCH TO "new"
        this.addOutput("executed", LiteGraph.EVENT);
        this.addOutput("method", "function");
        this.addOutput("return", "*");
        this.addProperty("method", null);
        // this.mode = LiteGraph.ON_REQUEST; // to be optimized, could run always
        this.widg_prop = this.addWidget("combo","method",this.properties.method,{ property: "method", values: [] }); // ,this.setValue.bind(this) );
        this._obin = null;
        this._function = null;
        this._methods = [];
    }

    setValue(v) {
        this.setProperty("method", v);
    }

    updateFromInput() {
        this._obin = this.getInputData(0, true) ?? null;
        const methods = [];
        if (this._obin != null) {
            try {
                const seen = new Set();
                const names = new Set();
                for (let object = Object(this._obin); object && !seen.has(object); object = Object.getPrototypeOf(object)) {
                    seen.add(object);
                    for (const name of Object.getOwnPropertyNames(object)) {
                        if (names.has(name)) continue;
                        names.add(name);
                        const member = Object.getOwnPropertyDescriptor(object, name);
                        if (typeof member?.value === "function") methods.push(name);
                    }
                }
                methods.sort();
            } catch (error) {
                LiteGraph.logDiagnostic("warn", "objects/method_widget", "Could not list methods", error);
            }
        }
        this._methods = methods;
        this.widg_prop.options.values = methods;
        this.refreshMethodAndInputs();
        this.setDirtyCanvas(true);
    }

    onConfigure() {
        this.updateFromInput();
    }

    onConnectionsChange(connection, slot) {
        if (connection === LiteGraph.INPUT && slot === 0) this.updateFromInput();
    }

    refreshMethodAndInputs(name = this.properties.method) {
        let method = null;
        try {
            const member = name && this._obin != null ? this._obin[name] : null;
            if (typeof member === "function") method = member;
        } catch (error) {
            LiteGraph.logDiagnostic("warn", "objects/method_widget", "Could not read the selected method", error);
        }

        this._function = method;
        this._isClass = !!method && /^class(?:\s|\{)/.test(Function.prototype.toString.call(method));
        // Preserve the saved action label until an actual receiver can identify the method.
        if (method) {
            this.inputs[2].name = this._isClass ? "new" : "execute";
            for (const name of LiteGraph.getParameterNames(method)) {
                if (this.findInputSlot(name) === -1) this.addInput(name, "", { auto: true, removable: false, nameLocked: true });
            }
        } else {
            this.setOutputData(2, null);
        }
        this.setOutputData(1, method);
    }

    onWidgetChanged(name, value, prev_value) {
        LiteGraph.logDiagnostic("trace", "objects/method_widget", "Widget changed", name, value, prev_value);
        // if changed, reset inputs
        if(this.properties.method !== value) {
            const nInputs = this.inputs.length;
            for (var i = 3; i < nInputs; ++i) {
                this.removeInput(3); // not i
            }
        }
        this.refreshMethodAndInputs(this.widg_prop.value);
    }

    // Legacy delivery uses the presence of onExecute to queue actions for the next turn.
    onExecute() {}

    onAction(action) {
        if (action !== "refresh" && action !== "execute" && action !== "new") return;
        this.updateFromInput();
        if (action === "refresh" || !this._function) return;

        const args = this.inputs.slice(3).map((_, index) => this.getInputData(index + 3));
        try {
            const result = this._isClass ? new this._function(...args) : this._function.apply(this._obin, args);
            this.setOutputData(2, result);
            this.triggerSlot(0);
            this.boxcolor = "#0F0";
        } catch (error) {
            this.setOutputData(2, null);
            this.boxcolor = "#F00";
            LiteGraph.logDiagnostic("warn", "objects/method_widget", "Method execution failed", error);
        }
    }

    getTitle() {
        if (this.flags.collapsed) {
            return this.properties.method;
        }
        return this.title;
    }

    onPropertyChanged(name, value) {
        if(name == "method") { //} "value") {
            this.widg_prop.value = value;
            this.refreshMethodAndInputs(value);
        }
    }

    getExtraMenuOptions() {
        return [{
            content: "NodeObjMethod DBG", // has_submenu: false,
            callback: function(menuitO,obX,ev,htmO,nodeX) {
                LiteGraph.logDiagnostic("trace", "objects/method_widget", "NodeObjMethod", nodeX.widg_prop, nodeX);
            },
        }];
    }
}


// eval a Global object
class objEvalGlo {
    static title = "Eval Obj";
    static def = {
        display_name: "Evaluate Object",
        description: "Evaluate a trusted expression to obtain an object.",
        usage: "Set obj_eval to a JavaScript expression using DATA or node if needed. The result is null unless LiteGraph.allow_scripts is enabled.",
        search_aliases: ["javascript", "global object", "expression"],
        properties: {
            obj_eval: { default: "window", description: "The JavaScript expression." },
        },
        inputs: [],
        outputs: [{ name: "obj", type: "object", tooltip: "The result of the expression, or null while scripts are off." }],
        examples: ["With LiteGraph.allow_scripts on, the expression document.location gives the address object of the page."],
    };
    static widgets_info = { obj_eval: { type: "code" } };

    constructor() {
        this.size = [60, 30];
        this.addProperty("obj_eval", "window");
        this.addOutput("obj", "object");
        this._func = null;
        this.data = {};
    }

    onConfigure() {
        this._source = undefined;
        this._func = null;
    }

    onPropertyChanged(name) {
        if (name === "obj_eval") this.onConfigure();
    }

    compileCode(code) {
        this.onConfigure();
        if (!LiteGraph.allow_scripts) return;
        this._source = code;
        if (typeof code !== "string" || !code) return;
        if (code.length > 256) {
            LiteGraph.logDiagnostic("warn", "objects/evaluate", "Script too long, max 256 chars");
            return;
        }
        try {
            this._func = new Function("DATA", "node", "return " + code);
            this.title = code.substring(0, 33);
        } catch (error) {
            this.title = "Eval ERR";
            LiteGraph.logDiagnostic("error", "objects/evaluate", "Error parsing object expression", error);
        }
        this.autoSize();
    }

    onExecute() {
        if (!LiteGraph.allow_scripts) this.onConfigure();
        else if (this._source !== this.properties.obj_eval) this.compileCode(this.properties.obj_eval);

        let value = null;
        if (this._func) {
            try {
                value = this._func(this.data, this);
            } catch (error) {
                LiteGraph.logDiagnostic("error", "objects/evaluate", "Error in object expression", error);
            }
        }
        this.setOutputData(0, value);
    }
}


// eval a Global object
class EventAsFunction {

    static title = "Event Function";
    static def = {
        display_name: "Function to Event",
        description: "Expose a function that emits an event when called.",
        usage: "Read fun to obtain the callback. Calling it fires executed. Call arguments are not forwarded.",
        search_aliases: ["callback", "handler", "function event"],
        inputs: [],
        outputs: [
            { name: "fun", type: "function", tooltip: "A function that other code can call." },
            { name: "executed", type: LiteGraph.EVENT, tooltip: "Fires each time the function is called." },
        ],
        examples: ["Give fun to a library that expects a callback: executed fires whenever the library calls it."],
    };

    constructor() {
        this.size = [60, 30];
        this.addOutput("fun", "function");
        this.addOutput("executed", LiteGraph.EVENT);
        var that = this;
        this._func = function(){
            that.triggerSlot(1);
            // add arguments on slot
        };
        this.setOutputData("fun",this._func);
        this.data = {};
    }

    onConfigure(o) {
        this.setOutputData("fun",this._func);
    }

    onExecute() {
        if (!this._func) {
            return;
        }
        this.setOutputData("fun",this._func);
    }

}


class ObjectProperty {

    static title = "Object property";
    static def = {
        display_name: "Object property",
        description: "Get one field of an object.",
        usage: "Write the name of the field in prop. A field that is not there gives no value. Use Get Path for nested fields.",
        search_aliases: ["get field", "read property", "get key"],
        properties: {
            value: { default: 0, type: "number", description: "The name of the field." },
        },
        inputs: [{ name: "obj", type: "object", tooltip: "The object." }],
        outputs: [{ name: "property", type: 0, tooltip: "The value of the field." }],
        examples: [{ title: "A name", inputs: { obj: { name: "Ada" } }, properties: { value: "name" }, outputs: { property: "Ada" } }],
    };

    constructor() {
        this.addInput("obj", "object");
        this.addOutput("property", 0);
        this.addProperty("value", 0);
        this.widget = this.addWidget("text", "prop.", "", this.setValue.bind(this));
        this.widgets_up = true;
        this.size = [140, 30];
        this._value = null;
    }

    setValue(v) {
        this.setProperty("value", v);
    }

    getTitle() {
        if (this.flags.collapsed) {
            return "in." + this.properties.value;
        }
        return this.title;
    }

    onPropertyChanged(name, value) {
        if (name === "value") this.widget.value = value;
    }

    onExecute() {
        const object = this.getInputData(0);
        if (object == null && this.getCompatibilityProfile() === "legacy") return;
        this.setOutputData(0, object == null ? object : object[this.properties.value]);
    }
}
LiteGraph.registerNodeType("objects/get_property", ObjectProperty);


class ObjectKeys {
    static title = "Object keys";
    static def = {
        display_name: "Object keys",
        description: "Get the names of the fields of an object, as a list.",
        usage: "The order is the one in which the fields were added, with whole numbers first. Without an object the list is empty.",
        search_aliases: ["field names", "list keys"],
        inputs: [{ name: "obj", type: "object", tooltip: "The object." }],
        outputs: [{ name: "keys", type: "array", tooltip: "The names." }],
        examples: [{ title: "Two fields", inputs: { obj: { a: 1, b: 2 } }, outputs: { keys: ["a", "b"] } }],
    };
    constructor() {
        this.addInput("obj", "object");
        this.addOutput("keys", "array");
        this.size = [140, 30];
    }

    onExecute() {
        const object = this.getInputData(0);
        this.setOutputData(0, object == null ? [] : Object.keys(object));
    }
}
LiteGraph.registerNodeType("objects/object_keys", ObjectKeys);


class SetObject {

    static title = "Set property";
    static def = {
        display_name: "Set property",
        description: "Set one field of an object, in the object itself.",
        usage: "Write the name of the field in prop. and connect the new value. This changes the connected object, so other nodes that use it see the change. Without a value nothing is written.",
        search_aliases: ["set field", "write property", "set key"],
        properties: {
            property: { default: "", type: "string", description: "The name of the field." },
        },
        inputs: [
            { name: "obj", type: "object", tooltip: "The object to change." },
            { name: "value", type: "", tooltip: "The new value." },
        ],
        outputs: [{ name: "obj", type: "object", tooltip: "The same object." }],
        examples: [{ title: "Change a", inputs: { obj: { a: 1 }, value: 2 }, properties: { property: "a" }, outputs: { obj: { a: 2 } } }],
    };

    constructor() {
        this.addInput("obj", "object");
        this.addInput("value", "");
        this.addOutput("obj", "object");
        this.properties = { property: "" };
        this.name_widget = this.addWidget(
            "text",
            "prop.",
            this.properties.property,
            "property",
        );
    }
    onExecute() {
        var obj = this.getInputData(0);
        if (!obj) return;
        var v = this.getInputData(1);
        if (v === undefined) return;
        if (this.properties.property) obj[this.properties.property] = v;
        this.setOutputData(0, obj);
    }
}
LiteGraph.registerNodeType("objects/set_property", SetObject);


class MergeObjects {

    static title = "Merge Objects";
    static def = {
        display_name: "Merge Objects",
        description: "Collect the fields of two objects in one.",
        usage: "When both have a field, B wins. Fields stay in the result after they are gone from A and B; press clear to start again.",
        search_aliases: ["combine objects", "assign", "extend"],
        inputs: [
            { name: "A", type: "object", tooltip: "The first object." },
            { name: "B", type: "object", tooltip: "The object that wins." },
        ],
        outputs: [{ name: "out", type: "object", tooltip: "The collected fields." }],
        examples: [{ title: "B wins", inputs: { A: { a: 1, b: 1 }, B: { b: 2 } }, outputs: { out: { a: 1, b: 2 } } }],
    };

    constructor() {
        this.addInput("A", "object");
        this.addInput("B", "object");
        this.addOutput("out", "object");
        this._result = {};
        var that = this;
        this.addWidget("button", "clear", "", function () {
            that._result = {};
        });
        this.size = this.computeSize();
    }

    onExecute() {
        var A = this.getInputData(0);
        var B = this.getInputData(1);
        var C = this._result;
        if (A)
            for (let i in A)
                C[i] = A[i];
        if (B)
            for (let i in B)
                C[i] = B[i];
        this.setOutputData(0, C);
    }
}
LiteGraph.registerNodeType("objects/merge_objects", MergeObjects);

class ObjectEditorNode {
    static title = "JSON Editor+";
    static def = {
        display_name: "JSON Editor",
        description: "Edit JSON and inspect nested properties.",
        usage: "Enter JSON, choose a property and edit its value. Trigger set to apply the edit. The blank property selection edits the document root.",
        search_aliases: ["edit json", "object editor"],
        properties: {
            value: { default: "{}", description: "The JSON text." },
            selectedProp: { default: "", description: "The path of the chosen property. Empty means the whole document." },
            propValue: { default: "", description: "The new value for the chosen property." },
        },
        inputs: [{ name: "set", type: LiteGraph.ACTION, tooltip: "Writes propValue to the chosen property." }],
        outputs: [{ name: "data", type: "object", tooltip: "The edited value." }],
        examples: ["Enter {\"speed\": 1}, choose speed, set the value to 5 and trigger set: data gives {\"speed\": 5}."],
    };

    constructor() {
        this.addInput("set", LiteGraph.ACTION);
        this.addOutput("data", "object");
        this.addProperty("value", "{}");  // Entire JSON as a string
        this.addProperty("selectedProp", ""); // Selected property path
        this.addProperty("propValue", ""); // Selected property value

        this.widget = this.addWidget("text", "JSON", "{}", "value", this.onJSONChanged.bind(this));

        this.propSelector = this.addWidget("combo", "Property", this.properties.selectedProp, {
            property: "selectedProp",
            values: [],
        });

        this.valueEditor = null; // Will be dynamically created based on value type

        // this.widgets_up = true;
        this.size = [300, 210];
        this._parsedValue = {};
        this._validJSON = true;
        this._currentPath = ""; // Tracks property path
    }

    // When JSON is edited
    onJSONChanged(value) {
        this.parseJSON(value);
    }

    onPropertyChanged(name, value) {
        if (name === "value") {
            this.parseJSON(value);
        } else if (name === "selectedProp") {
            this.updateSelectedProperty();
        }
    }

    parseJSON(jsonString) {
        try {
            this._parsedValue = JSON.parse(jsonString);
            this._validJSON = true;
            this.boxcolor = "#4CAF50"; // Green for valid JSON
            this._currentPath = ""; // Reset path when JSON is updated
            this.updatePropertyList();
        } catch (err) {
            this.boxcolor = "red"; // Red for invalid JSON
            this._validJSON = false;
            this._parsedValue = null;
        }
        this.updateSelectedProperty();
        this.setOutputData(0, this._parsedValue);
    }

    updatePropertyList() {
        if (!this._parsedValue || typeof this._parsedValue !== "object") {
            this.propSelector.options.values = [];
            return;
        }
        const keys = Object.keys(this._parsedValue).sort();
        this.propSelector.options.values = ["", ".."].concat(keys);
    }

    updateSelectedProperty() {
        if (!this._validJSON) {
            this._currentPath = "";
            this.properties.selectedProp = "";
            this.updatePropertyList();
            this.updateValueEditor("");
            return;
        }

        const selectedPath = this.properties.selectedProp;

        if (selectedPath === "..") {
            // Go back up one level
            // this._currentPath = this._currentPath.split('.').slice(0, -1).join('.');
            this.properties.selectedProp = this._currentPath.split('.').slice(0, -1).join('.'); //this._currentPath.split('.').pop() || "";
            this.updateSelectedProperty();
            return;
        }

        this._currentPath = selectedPath;
        if(this._currentPath == ""){
            this.updateValueEditor(this._parsedValue);
            this.updatePropertyList();
            return;
        }
        
        const propValue = this.getValueByPath(this._parsedValue, this._currentPath);
        if (propValue === undefined) {
            // ? this._currentPath = ""; // Reset if path is invalid
            // this.updatePropertyList();
            this.updatePropertyListBasedOnPath(null);
            this.updateValueEditor(""); // this._parsedValue
            return;
        }

        this.updatePropertyListBasedOnPath(propValue);
        this.updateValueEditor(propValue);
    }

    updatePropertyListBasedOnPath(propValue) {
        LiteGraph.logDiagnostic("trace", "objects/json_editor", "UpdateOBWidget",propValue,this.properties,this._currentPath);
        if (typeof propValue === "object" && propValue !== null) {
            const subKeys = Object.keys(propValue).sort();
            if(this._currentPath && this._currentPath != ""){
                this.propSelector.options.values = ["", ".."];
            }else{
                this.propSelector.options.values = [];
            }
            this.propSelector.options.values = this.propSelector.options.values.concat(subKeys.map(subKey => `${this._currentPath}.${subKey}`));
        } else{
            const precCat = this._currentPath.split(".").slice(0,-1).join(".");
            const precValue = this.getValueByPath(this._parsedValue, precCat);
            LiteGraph.logDiagnostic("trace", "objects/json_editor", "UpdateOBWidget preCat",precCat,precValue);
            if (typeof precValue === "object" && precValue !== null) {
                const subKeys = Object.keys(precValue).sort();
                this.propSelector.options.values = ["", ".."].concat(subKeys.map(subKey => `${precCat ? precCat + "." : ""}${subKey}`));
            }else{
                this.propSelector.options.values = ["", ".."];
            }
        }
    }

    updateValueEditor(propValue) {
        if (this.valueEditor) {
            this.widgets.splice(this.widgets.indexOf(this.valueEditor), 1); // Remove old widget
        }

        let widgetType = "text";
        let displayValue = propValue;

        if (typeof propValue === "object") {
            widgetType = "text"; // Use text area for JSON objects
            displayValue = JSON.stringify(propValue, null, 2);
        }

        const [width, height] = this.size;
        this.valueEditor = this.addWidget(widgetType, "Edit Value", displayValue, "propValue");
        // a new control shrinks the node to fit: keep the size the node had, which may be a saved one
        this.setSize([Math.max(width, this.size[0]), Math.max(height, this.size[1])]);
        this.properties.propValue = displayValue;
    }

    getValueByPath(obj, path) {
        if (!path) return obj;
        return path.split(".").reduce((value, key) => (
            value != null && Object.hasOwn(value, key) ? value[key] : undefined
        ), obj);
    }

    setValueByPath(obj, path, newValue) {
        const keys = path.split('.');
        let ref = obj;
        for (let i = 0; i < keys.length - 1; i++) {
            const key = keys[i];
            if (!Object.hasOwn(ref, key) || typeof ref[key] !== "object" || ref[key] === null) {
                this.setOwnProperty(ref, key, {});
            }
            ref = ref[key];
        }

        this.setOwnProperty(ref, keys.at(-1), this.tryParseValue(newValue));
    }

    setOwnProperty(object, key, value) {
        if (Object.hasOwn(object, key)) object[key] = value;
        else Object.defineProperty(object, key, { value, writable: true, configurable: true, enumerable: true });
    }

    onAction(action, value) {
        if(action=="set"){
            this.updatePropertyValue(this.properties.propValue);
        }
    }

    updatePropertyValue(value) {
        if (!this._currentPath) {
            this._parsedValue = this.tryParseValue(value);
            this._validJSON = true;
            this.boxcolor = "#4CAF50";
        } else if (this._parsedValue && typeof this._parsedValue === "object") {
            this.setValueByPath(this._parsedValue, this._currentPath, value);
        } else {
            return;
        }
        this.properties.value = JSON.stringify(this._parsedValue, null, 2);
        this.widget.value = this.properties.value;
        this.setOutputData(0, this._parsedValue);

        this.updateSelectedProperty(); // Refresh UI
    }

    tryParseValue(value) {
        try {
            return JSON.parse(value);
        } catch {
            return value; // Keep as string if parsing fails
        }
    }

    onExecute() {
        this.setOutputData(0, this._parsedValue);
    }
}


// ---- plain data: these return new objects and read own properties only ------------------------

const OBJECT = { name: "object", type: "object", tooltip: "The object. It is not changed." };

defineDataNode("objects/make", {
    display_name: "Make Object", search_aliases: ["create object", "new object", "record", "compose object"],
    description: "Put named values together in an object.",
    usage: "Write the field names in fields, separated by commas: name, age. Each one gets an input. Renaming a field in place keeps its wire. Fields without a wire are left out; a wire without a value gives null.",
    properties: { fields: { default: "name, value", type: "string", description: "The names of the fields, separated by commas." } },
    inputs: [{ name: "name", type: 0, nullable: true, tooltip: "The value of this field." }, { name: "value", type: 0, nullable: true, tooltip: "The value of this field." }],
    outputs: [{ name: "object", type: "object", tooltip: "A new object." }],
    dynamic: { inputs: { type: 0, pattern: "a name from fields", min: 0 } },
    examples: [{ title: "Two fields", inputs: { name: "size", value: 5 }, outputs: { object: { name: "size", value: 5 } } }],
}, function () {
    const entries = [];
    this.inputs.forEach((slot, index) => { if (slot.link != null) entries.push([slot.name, this.getInputData(index) ?? null]); });
    return Object.fromEntries(entries); // defines the keys, so "__proto__" is only a name
}, {
    setup() {
        this.addWidget("text", "fields", this.properties.fields, null, { property: "fields" });
    },
    onPropertyChanged(name) {
        // while a document loads, its saved inputs are the truth
        if (name === "fields" && this.graph && !this.graph.isConfiguring) this.updateFields();
    },
    updateFields() {
        const names = [...new Set(String(this.properties.fields ?? "").split(",").map((name) => name.trim()).filter(Boolean))];
        const edit = () => {
            // a name that stays keeps its input; a new name takes over the input of one that went, in order
            const free = this.inputs.filter((slot) => !names.includes(slot.name));
            for (const name of names) {
                if (this.inputs.some((slot) => slot.name === name)) continue;
                if (free.length) free.shift().name = name;
                else this.addInput(name, 0);
            }
            for (const slot of free) this.removeInput(this.inputs.indexOf(slot));
            this.autoSize(true);
            this.setDirtyCanvas(true, true);
        };
        this.graph.transact("Edit object fields", edit);
    },
});

defineDataNode("objects/has_key", {
    display_name: "Has Key", search_aliases: ["has field", "contains key", "has property"],
    description: "Test whether an object has a field.",
    usage: "A field that holds null, 0 or empty text is there, so the result is true. Use Is Valid on the value to test what it holds.",
    inputs: [OBJECT, dataInput("key", "string", "", "The name of the field.")],
    outputs: [{ name: "result", type: "boolean", tooltip: "True when the object has the field." }],
    examples: [{ title: "An empty field is there", inputs: { object: { name: "" }, key: "name" }, outputs: { result: true } }],
}, (object, key) => Object.hasOwn(object, key));

defineDataNode("objects/values", {
    display_name: "Object Values", search_aliases: ["values of", "list of values"],
    description: "Get the values of an object as a list.",
    usage: "The order is the order of Object keys. The names are left out; use Object Entries to keep them.",
    inputs: [OBJECT], outputs: [{ name: "values", type: "array", tooltip: "A new list of the values." }],
    examples: [{ title: "Two fields", inputs: { object: { a: 1, b: 2 } }, outputs: { values: [1, 2] } }],
}, (object) => Object.values(object));

defineDataNode("objects/entries", {
    display_name: "Object Entries", search_aliases: ["pairs", "key value list"],
    description: "Get the fields of an object as a list of names and values.",
    usage: "Each item is an object with key and value, so Filter by Field, Sort List and Pluck Field can work with it.",
    inputs: [OBJECT], outputs: [{ name: "entries", type: "array", tooltip: "One {key, value} per field." }],
    examples: [{ title: "One field", inputs: { object: { a: 1 } }, outputs: { entries: [{ key: "a", value: 1 }] } }],
}, (object) => Object.entries(object).map(([key, value]) => ({ key, value })));

defineDataNode("objects/remove_key", {
    display_name: "Remove Key", search_aliases: ["delete field", "omit", "remove property"],
    description: "Copy an object without one of its fields.",
    usage: "The input object is not changed. A name it does not have removes nothing. Nested objects are shared with the original.",
    inputs: [OBJECT, dataInput("key", "string", "", "The name of the field to leave out.")],
    outputs: [{ name: "object", type: "object", tooltip: "A new object without the field." }],
    examples: [{ title: "Leave out a field", inputs: { object: { a: 1, b: 2 }, key: "b" }, outputs: { object: { a: 1 } } }],
}, (object, key) => Object.fromEntries(Object.entries(object).filter(([name]) => name !== key)));

defineDataNode("objects/get_path", {
    display_name: "Get Path", search_aliases: ["nested value", "read field", "json path", "deep get"],
    description: "Read a value inside nested objects and lists.",
    usage: "Write the way to it with dots and positions: customer.items[0].name. A field that holds null is found; a step that does not exist gives no value and found is false. An empty path gives the whole value.",
    inputs: [{ name: "data", type: "object,array", tooltip: "An object or a list." }, dataInput("path", "string", "", "The names and positions, such as items[0].name.")],
    outputs: [{ name: "value", type: 0, tooltip: "The value, or no value." }, { name: "found", type: "boolean", tooltip: "True when the path exists." }],
    examples: [{ title: "The first name", inputs: { data: { items: [{ name: "Ada" }] }, path: "items[0].name" }, outputs: { value: "Ada", found: true } }],
}, (data, path) => {
    const value = readPath(data, parsePath(path));
    return [value, value !== undefined];
});

// Volatile (FLW-02): they read time, randomness, outside state or the UI; kept undeclared and ALWAYS until
// checked in a browser (declare them with { pure: "volatile" }, flows step 4):
// objects/evaluate, objects/event_function, objects/method_widget, objects/property_widget, objects/json_editor.
// Pure-ish, left undeclared: objects/get_property, objects/object_keys, objects/properties read an object
// that another node may mutate in place without a new data stamp (audit §2).
// Side effects, kept ALWAYS: objects/set_property, objects/merge_objects.

LiteGraph.packs.close("litegraph/objects");

// editors and inspectors with their own controls
LiteGraph.packs.open({ id: "litegraph/object-tools", version: LiteGraph.VERSION, title: "Object tools", description: "Pick a property from a list, list the keys of an object and edit JSON on the node.", tags: ["object", "json", "editor"], tier: "extended", builtin: true });
LiteGraph.registerNodeType("objects/properties", objProperties);
LiteGraph.registerNodeType("objects/property_widget", objPropertyWidget);
LiteGraph.registerNodeType("objects/json_editor", ObjectEditorNode);
LiteGraph.packs.close("litegraph/object-tools");

// code and live objects, with basic/script (src/nodes/base.js)
LiteGraph.packs.open({ id: "litegraph/scripting", version: LiteGraph.VERSION, title: "Scripting", description: "Run trusted JavaScript and call methods on live objects. Code runs only while LiteGraph.allow_scripts is on.", tags: ["script", "code"], tier: "specialist", builtin: true });
LiteGraph.registerNodeType("objects/method_widget", objMethodWidget);
LiteGraph.registerNodeType("objects/evaluate", objEvalGlo);
LiteGraph.registerNodeType("objects/event_function", EventAsFunction);
LiteGraph.packs.close("litegraph/scripting");

// basic nodes come first in search (def.common)
LiteGraph.declareNodeSearch(["objects/get_property", "objects/set_property"], { common: 0.25 });
