import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/objects" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/objects", version: LiteGraph.VERSION, title: "Objects", description: "Plain JavaScript objects: read and set properties, keys, merge, evaluate and inspect.", tags: ["object", "json"], tier: "essential", builtin: true });

class objProperties {
    static title = "OBJ props";
    static desc = "List an object's own enumerable keys.";
    static usage = "Connect obj. Reads the current keys on execution and outputs an empty list when no object is available.";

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
LiteGraph.registerNodeType("objects/properties", objProperties);

class objPropertyWidget {
    static title = "Obj Prop widget";
    static desc = "Select and read a property from a wired object.";
    static usage = "Connect obj and choose a key in the widget. The output follows that property and clears when the source is removed.";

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
LiteGraph.registerNodeType("objects/property_widget", objPropertyWidget);

class objMethodWidget {

    static title = "Obj Method widget";
    static desc = "Select and call a method on a wired object.";
    static usage = "Refresh lists method names. Select a method, wire its arguments and trigger execute. A class changes that port to new. The return value is published before executed fires.";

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
LiteGraph.registerNodeType("objects/method_widget", objMethodWidget);


// eval a Global object
class objEvalGlo {
    static title = "Eval Obj";
    static desc = "Evaluate a trusted expression to obtain an object.";
    static usage = "Set obj_eval to a JavaScript expression using DATA or node if needed. The result is null unless LiteGraph.allow_scripts is enabled.";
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
LiteGraph.registerNodeType("objects/evaluate", objEvalGlo);


// eval a Global object
class EventAsFunction {

    static title = "Event Function";
    static desc = "Expose a function that emits an event when called.";
    static usage = "Read fun to obtain the callback. Calling it fires executed. Call arguments are not forwarded.";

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
LiteGraph.registerNodeType("objects/event_function", EventAsFunction);


class ObjectProperty {

    static title = "Object property";
    static desc = "Read a named property from an object.";
    static usage = "Connect obj and set the property name. Missing properties produce undefined. An absent object clears the output.";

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
    static desc = "List the own enumerable keys of an object.";
    static usage = "Connect obj to read its keys in enumeration order. An absent object yields an empty array.";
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
    static desc = "Set a property on an object in place.";
    static usage = "Connect obj and value, then enter the property name. The output shares the original object. Undefined values skip the write.";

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
    static desc = "Merge enumerable properties into a retained object.";
    static usage = "Connect A and B. B overwrites matching keys from A. Keys stay until overwritten or cleared. Use Clear to start a new result.";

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
    static desc = "Edit JSON and inspect nested properties.";
    static usage = "Enter JSON, choose a property and edit its value. Trigger set to apply the edit. The blank property selection edits the document root.";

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

        this.valueEditor = this.addWidget(widgetType, "Edit Value", displayValue, "propValue");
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

LiteGraph.registerNodeType("objects/json_editor", ObjectEditorNode);

// Volatile (FLW-02): they read time, randomness, outside state or the UI; kept undeclared and ALWAYS until
// checked in a browser (declare them with { pure: "volatile" }, flows step 4):
// objects/evaluate, objects/event_function, objects/method_widget, objects/property_widget, objects/json_editor.
// Pure-ish, left undeclared: objects/get_property, objects/object_keys, objects/properties read an object
// that another node may mutate in place without a new data stamp (audit §2).
// Side effects, kept ALWAYS: objects/set_property, objects/merge_objects.

LiteGraph.packs.close("litegraph/objects");
