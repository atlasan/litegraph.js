// src/lgraphnode.js

import { LiteGraph } from "./litegraph.js";
import { CallbackHandler, installHooks } from "./callbackhandler.js";
import { InvalidData } from "./invaliddata.js";
import { ExecutionEngine } from "./execution.js";
import { PackRegistry } from "./packs.js";
import { getRuntime, isBrowser, isNode } from "./global.js";

/** node classes whose getTitle() throws before the node has properties (computeSize) */
const titleNeedsProperties = new WeakSet();
const localInputProperties = new WeakMap();
const automaticInputEditors = new WeakMap();

/*
title: string
pos: [x,y]
size: [x,y]
size_basic: [x,y] minimum size for the node beforeRecalculation

input|output: every connection
    +  { name:string, type:string, pos: [x,y]=Optional, direction: "input"|"output", links: Array });

general properties:
    + clip_area: if you render outside the node, it will be clipped
    + unsafe_execution: not allowed for safe execution
    + skip_repeated_outputs: when adding new outputs, it wont show if there is one already connected
    + resizable: if set to false it wont be resizable with the mouse
    + horizontal: slots are distributed horizontally
    + widgets_start_y: widgets start at y distance from the top of the node

flags object:
    + collapsed: if it is collapsed

supported callbacks:
    + onAdded: when added to graph (warning: this is called BEFORE the node is configured when loading)
    + onRemoved: when removed from graph
    + onStart:	when the graph starts playing
    + onStop:	when the graph stops playing
    + onDrawForeground: render the inside widgets inside the node
    + onDrawBackground: render the background area inside the node (only in edit mode)
    + onMouseDown
    + onMouseMove
    + onMouseUp
    + onMouseEnter
    + onMouseLeave
    + onExecute: execute the node
    + onPropertyChanged: after assigning a property (return false to veto and restore its previous value)
    + onGetInputs: returns an array of possible extra inputs
    + onGetOutputs: returns an array of possible extra outputs
    + onBounding: in case this node has a bigger bounding than the node itself (the callback receives the bounding as [x,y,w,h])
    + onDblClick: double clicked in the node
    + onInputDblClick: input slot double clicked (can be used to automatically create a node connected)
    + onOutputDblClick: output slot double clicked (can be used to automatically create a node connected)
    + onConfigure: called after the node has been configured
    + onSerialize: to add extra info when serializing (the callback receives the object that should be filled with the data)
    + onSelected
    + onDeselected
    + onDropItem : DOM item dropped over the node
    + onDropFile : file dropped over the node
    + onConnectInput : if returns false the incoming connection will be canceled
    + onConnectionsChange : a connection changed (new one or removed) (LiteGraph.INPUT or LiteGraph.OUTPUT, slot, true if connected, link_info, input_info )
    + onAction: action slot triggered
    + getExtraMenuOptions: to add option to context menu
*/

/**
 * Base Class for all the node type classes
 * @class LGraphNode
 * @param {String} name a name for the node
 */

export class LGraphNode {

    // trace() keeps at most this many messages in node.console
    static MAX_CONSOLE = 100;

    // size arrays created as the generic default (slot changes may resize them in place)
    static _default_sizes = new WeakSet();

    /** true while the node still uses the generic default size, i.e. no size was assigned */
    hasDefaultSize() {
        return LGraphNode._default_sizes.has(this.size);
    }

    executionEnvironment = "all"; // 'browser', 'node', 'all'
    requiredLibraries = []; // List of library keys

    constructor(title = "") {
        this.title = title;
        this.initializeNodeState();
        if (new.target === LGraphNode) {
            this.post_constructor();
        } else {
            // Subclass fields and constructor code must exist before initialization hooks.
            this.ready = Promise.resolve().then(() => this.post_constructor());
            this.ready.catch(() => {}); // The caller can still observe failure through ready.
        }
    }

    initializeNodeState() {
        this.executionEnvironment ??= "all";
        this.requiredLibraries ??= [];
        this.libraries ??= [];
        this.graph ??= null;
        this.id ??= LiteGraph.use_uuids ? LiteGraph.uuidv4() : -1;
        this.type ??= this.constructor.type ?? null;
        this.title ??= this.constructor.title ?? "";
        this.inputs ??= [];
        this.outputs ??= [];
        this.connections ??= [];
        this.properties ??= {};
        this.properties_info ??= [];
        this.flags ??= {};
        this.mode ??= LiteGraph.ALWAYS;
        this._pos ??= new Float32Array(LiteGraph.DEFAULT_POSITION);
        if (this.size == null) {
            this.size = [LiteGraph.NODE_WIDTH, 60];
            LGraphNode._default_sizes.add(this.size);
        }
        this.size_basic ??= this.size;
    }

    /**
     * Whether a declared runtime ("node", "browser", "bun", "all", ...) matches the current one.
     * Bun implements the Node.js APIs, so a "node" declaration also runs on Bun; "bun" means Bun only.
     */
    static runtimeMatches(declared, runtime = getRuntime()) {
        return !declared || ["all", "both", "any", "*", runtime].includes(declared) ||
            (declared === "node" && runtime === "bun");
    }

    validateExecutionEnvironment() {
        return LGraphNode.runtimeMatches(this.executionEnvironment);
    }

    validateRuntime() {
        return LGraphNode.runtimeMatches(this.runtime);
    }

    /** Initialize exactly once; basic nodes are ready synchronously, dependencies asynchronously. */
    post_constructor() {
        if (this._initializationPromise) return this._initializationPromise;
        this.initializeNodeState();
        let resolveReady;
        let rejectReady;
        this.ready = this._initializationPromise = new Promise((resolve, reject) => {
            resolveReady = resolve;
            rejectReady = reject;
        });
        // Creation remains synchronous. Consumers may await ready to handle dependency errors.
        this.ready.catch(() => {});
        this.initialization_state = "loading";
        const fail = (error) => {
            this.loading_lib = false;
            this.initialization_state = "error";
            this.initialization_error = error;
            rejectReady(error);
        };
        const complete = () => {
            this.loading_lib = false;
            this.processCallbackHandlers("onPostConstruct", { def_cb: this.onPostConstruct });
            LiteGraph.processCallbackHandlers("on_lgraphnode_construct", {
                def_cb: LiteGraph.on_lgraphnode_construct,
            }, this);
            this.initialization_state = "ready";
            resolveReady(this);
        };
        try {
            this.wrong_environment = !this.validateExecutionEnvironment() || !this.validateRuntime();
            if (this.wrong_environment) {
                this.mode = LiteGraph.NEVER;
                throw new Error(`Node ${this.type || this.title} cannot run in ${getRuntime()}`);
            }
            if (this.libraries.length || this.requiredLibraries.length) {
                this.loading_lib = true;
                this.loadLibraries().then(complete).catch(fail);
            } else {
                complete();
            }
        } catch (error) {
            fail(error);
        }
        return this.ready;
    }

    async loadLibraries(keys = [...this.libraries, ...this.requiredLibraries]) {
        for (const key of new Set(keys)) {
            if (!LiteGraph.LibraryManager) throw new Error("LiteGraph.initialize() must be called before loading node libraries");
            await LiteGraph.LibraryManager.loadLibrary(key);
        }
    }

    loadRequiredLibraries() {
        return this.loadLibraries(this.requiredLibraries || []);
    }

    /** the node's place in the execution order; the graph computes it when it is read after a change */
    get order() {
        this.graph?._syncOrder?.();
        return this._order;
    }

    set order(value) {
        this._order = value;
    }

    set pos(v) {
        if (!v || v.length < 2) {
            return;
        }
        this._pos ??= new Float32Array(2); // was Float32Array(10, 10): a 10-element array (Comfy e25c210)
        this._pos[0] = v[0];
        this._pos[1] = v[1];
    }
    get pos() {
        return this._pos;
    }

    /**
     * configure a node from an object containing the serialized info
     * @method configure
     */
    configure(info) {
        // Resolve before property callbacks can acquire resources (notably Image).
        if (info.litegraph_compatibility !== undefined) this.litegraph_compatibility = LiteGraph.LGraph.compatibilityMarker(info.litegraph_compatibility);
        
        LiteGraph.log_debug("lgraphnode", "configure",this,info);

       if(this.graph)
           this.graph.onGraphChanged({action: "nodeBeforeConfigure", doSave: false});

        if (!this.properties) this.properties = {};
        Object.entries(info).forEach(([key, value]) => {
            if (key === "properties") {
                for (var k in value) {
                    this.properties[k] = value[k];
                    this.processCallbackHandlers("onPropertyChanged",{
                        def_cb: this.onPropertyChanged
                    }, k, value[k]);
                }
                return;
            }

            // a placeholder keeps the inner graph of its missing type as saved data only: it cannot run it
            if (key === "subgraph" && this.has_errors && this.last_serialization === info) return;

            if (LiteGraph.reprocess_slot_while_node_configure && !this.constructor.preserveSlotIndices) {
                // process inputs and outputs, checking for name to handle node changes
                if(key === "inputs" || key === "outputs"){
                    LiteGraph.log_debug("lgraphnode", "syncObjectByProperty", key, JSON.stringify(info[key]), JSON.stringify(this[key]));
                    const resSync = this.syncObjectByProperty(info[key], this[key], "name");
                    this[key] = resSync.ob_dest;
                    if(resSync.keys_remap && Object.keys(resSync.keys_remap).length){
                        if(this.graph){
                            for(let slotFrom in resSync.keys_remap){
                                let slotTo = resSync.keys_remap[slotFrom];
                                this.graph.updateNodeLinks(this, key==="inputs", slotFrom, slotTo);
                            }
                        }
                    }
                    return;
                }
            }
            if (value === null) {
                // CHECK THIS should copy null value key? probably should
                LiteGraph.log_verbose("lgraphnode", "configure", "should copy null value key? probably should", key, this[key])
                return;
            } else if (typeof value === "object") {
                if (this[key] && typeof(this[key].configure)=="function") {
                    this[key].configure(value);
                    LiteGraph.log_verbose("lgraphnode","configure","use var internal configure method",key,value);
                } else {
                    LiteGraph.log_verbose("lgraphnode","configure","set ob var key",key,value,this[key]);
                    this[key] = LiteGraph.cloneObject(value, this[key]);
                }
            } else {
                LiteGraph.log_verbose("lgraphnode","configure","set node var",key,value);
                this[key] = value;
            }
        });

        // a restored size is a chosen one: adding the node to a graph (as a paste does) keeps it
        if (info.size) LGraphNode._default_sizes.delete(this.size);

        if (!info.title) {
            this.title = this.constructor.title;
        }

        this.inputs?.forEach((input, i) => {
            if(!input.link)
                return;
            const link_info = this.graph ? this.graph.links[input.link] : null;
            this.processCallbackHandlers("onConnectionsChange",{
                def_cb: this.onConnectionsChange
            }, LiteGraph.INPUT, i, true, link_info, input);
            this.processCallbackHandlers("onInputAdded",{
                def_cb: this.onInputAdded
            }, input);
        });

        this.outputs?.forEach((output, i) => {
            if (!output.links)
                return;
            output.links.forEach((link, link_index) => {
                const link_info = this.graph?.links[link] || null; // fixed
                LiteGraph.log_verbose("lgraphnode", "configure","cycle outputlinks",link,link_index,link_info);
                this.processCallbackHandlers("onConnectionsChange",{
                    def_cb: this.onConnectionsChange
                }, LiteGraph.OUTPUT, i, true, link_info, output);
            });
            this.processCallbackHandlers("onOutputAdded",{
                def_cb: this.onOutputAdded
            }, output);
        });

        if (this.widgets) {
            this.widgets.forEach((w) => {
                if (!w) {
                    return;
                }
                if (w.options && w.options.property && this.properties[w.options.property] !== undefined) {
                    w.value = JSON.parse(JSON.stringify(this.properties[w.options.property]));
                }
            });

            info.widgets_values?.forEach((value, i) => {
                if (this.widgets[i]) {
                    this.widgets[i].value = value;
                }
            });
        }
        const size = this.size;
        for (const slot of [...(this.inputs ?? []), ...(this.outputs ?? [])]) {
            const widget = slot.widget?.type ? this._restoreSlotWidget(slot) : this.getWidgetFromSlot(slot);
            if (widget && slot.widget.fallback && Object.hasOwn(slot.widget, "value")) widget.value = slot.widget.value;
        }
        for (const [property, spec] of Object.entries(this.property_widgets ?? {})) {
            const widget = this._restoreSlotWidget({ widget: spec, property }) ?? this.findWidget(spec.name, true);
            if (widget && widget !== -1) {
                widget.options.property = property;
                if (!this.isWidgetLinked(widget)) widget.value = this.properties[property];
            }
        }
        this.size = size;
        if (this.outputs?.some((slot) => slot.property || slot.widget?.fallback)) this.doUpdateBindedOutputProperties();
        this.processCallbackHandlers("onConfigure",{
            def_cb: this.onConfigure
        }, info);
        this.graph?.onGraphChanged({action: "nodeConfigure", doSave: false});
        LiteGraph.log_debug("lgraphnode", "configure complete",this);
    }

    /**
     * Selects the properties `serialize` saves, before their JSON clone (B1, a documented hook).
     * Override it to keep transient state out of saved properties: return a new object without
     * those keys (never edit `this.properties`). The default saves every property.
     * @returns {object}
     */
    _propertiesForSerialization() {
        return this.properties;
    }

    /** the value an input falls back to: the saved property, also while a wire drives that property */
    getLocalInputValue(name, property = name) {
        const input = this.inputs?.find((slot) => slot.name === name);
        return input && localInputProperties.has(input) ? localInputProperties.get(input) : this.properties?.[property];
    }

    // ---- invalid data (src/invaliddata.js) ----

    /**
     * The value of an input, or of its saved property when nothing is wired; `undefined` when it is
     * missing, or not usable under the invalid-data policy. Saved values are never changed.
     * @param {string} name - input name
     * @param {{expected?: string, property?: string, accept?: (value: *) => boolean, fallback?: *, reason?: string}} options
     *   expected: number, string, boolean, array or object, or any words together with `accept`;
     *   fallback: the replacement under the `fallback` policy (default: the saved property)
     */
    getValidInput(name, options) {
        return InvalidData.read(this, name, options);
    }

    /**
     * Reports data this node cannot use and applies the policy (see InvalidData).
     * @param {{slot?: string, expected?: string, reason?: string, fallback?: *}} issue - reason: shown to
     *   the user; never put the value in it
     * @returns {*} the replacement to go on with, or undefined
     */
    reportInvalidData(issue) {
        return InvalidData.report(this, issue);
    }

    /** the data is valid again: for one slot, or for all */
    clearInvalidData(slot) {
        InvalidData.clear(this, slot);
        InvalidData.publish(this);
    }

    /** @returns {ReadonlyArray<object>} what this node reported and has not cleared: {slot, expected, reason, policy, substituted} */
    getInvalidData() {
        return InvalidData.listOf(this);
    }

    /** @returns {"recover"|"fallback"|"stop"|"keep"} what this node does with invalid data */
    getInvalidDataPolicy() {
        return InvalidData.policyOf(this);
    }

    /** @returns {*} the host context of this node's root graph (`graph.host`, A3), or null */
    getHost() {
        return this.graph?.host ?? null;
    }

    /**
     * What a property points at (C1): its value, resolved by the reference kind the property
     * declares (`LiteGraph.registerReferenceKind`). Without a kind that resolves, the value itself.
     * @param {string} name - the property
     */
    getReference(name) {
        return LiteGraph.referenceKinds.resolve(this, name);
    }

    /**
     * The value an output holds now (A6): what the node last set with `setOutputData`, the value
     * its links carry. `serialize` clears the output's own copy; the links keep it, so it is read
     * from them then.
     * @param {number|string} slot - index or name
     * @returns {*} the value, or undefined for an unknown slot
     */
    getOutputValue(slot) {
        const index = typeof slot === "string" ? this.findOutputSlot(slot) : slot;
        const output = Number.isInteger(index) ? this.outputs?.[index] : null;
        if (!output) return undefined;
        if (output._data !== undefined) return output._data;
        for (const id of output.links ?? []) {
            const link = this.graph?.links?.[id];
            if (link && "data" in link) return link.data;
        }
        return undefined;
    }

    /**
     * The fault the isolate error policy set (A4): `{error, phase, time}`, or null. A faulted node is
     * skipped by steps, actions and phases until `clearFault()` or the next start.
     */
    get fault() {
        return this._fault ?? null;
    }

    /** faults this node under the isolate policy: its data outputs go `undefined` */
    _setFault(error, phase) {
        const root = this.graph?.rootGraph;
        this._fault = { error, phase: phase ?? null, time: LiteGraph.getTime() };
        (root ? (root._faults ??= new Set()) : null)?.add(this);
        this.outputs?.forEach((output, index) => {
            if (output.type === LiteGraph.EVENT || output.type === LiteGraph.ACTION) return;
            this.setOutputData(index, undefined);
        });
    }

    /**
     * Clears a fault the isolate policy set: the node runs again.
     * @returns {boolean} true when the node was faulted
     */
    clearFault() {
        if (!this._fault) return false;
        this._fault = undefined; // not deleted: that makes every later read of the node slower
        this.graph?.rootGraph._faults?.delete(this);
        this.graph?.rootGraph._diagnostics?._faultCleared(this);
        if (this.execution_state?.status === "error") this.graph?.reportExecutionState(this, "reset");
        return true;
    }

    /**
     * serialize the content
     * @method serialize
     */

    getCompatibilityProfile() {
        if (this.litegraph_compatibility !== undefined) return LiteGraph.LGraph.compatibilityMarker(this.litegraph_compatibility).profile;
        return this.graph?.getCompatibilityProfile() ?? "current";
    }

    serialize() {
        // create serialization object
        var o = {
            id: this.id,
            type: this.type,
            // plain arrays: typed arrays stringify as {"0":x,"1":y}
            pos: this.pos ? Array.from(this.pos) : this.pos,
            size: this.size ? Array.from(this.size) : this.size,
            flags: LiteGraph.cloneObject(this.flags),
            order: this.order,
            mode: this.mode,
        };

        if (LiteGraph.LGraph?.compatibilityNodeTypes.includes(this.type) || this.litegraph_compatibility !== undefined) {
            o.litegraph_compatibility = { version: 1, profile: this.getCompatibilityProfile() };
        }

        // placeholder for a missing node type: serialize current state (position, title, links, ...)
        // and keep every stored field this runtime does not model, so edits persist and nothing is lost
        const placeholderSource = this.constructor === LGraphNode ? this.last_serialization : null;

        if (this.tooltip !== undefined) o.tooltip = this.tooltip;
        if (this.exec_slot_layout != null) o.exec_slot_layout = typeof this.exec_slot_layout === "string" ? this.exec_slot_layout : LiteGraph.cloneObject(this.exec_slot_layout);

        if (this.inputs) {
            o.inputs = LiteGraph.cloneObject(this.inputs);
        }

        if (this.outputs) {
            // clear outputs last data (because data in connections is never serialized but stored inside the outputs info)
            this.outputs.forEach((output) => {
                output._data = undefined; // undefined fields are not saved; deleting makes the slot slow to read
            });
            o.outputs = LiteGraph.cloneObject(this.outputs);
        }

        for (const [live, saved] of [[this.inputs, o.inputs], [this.outputs, o.outputs]]) {
            live?.forEach((slot, index) => {
                const widget = this.getWidgetFromSlot(slot);
                if (widget && slot.widget.fallback) saved[index].widget.value = LiteGraph.cloneObject(widget.value);
            });
        }

        if (this.title && this.title != this.constructor.title) {
            o.title = this.title;
        }

        if (this.properties) {
            o.properties = LiteGraph.cloneObject(this._propertiesForSerialization());
            for (const slot of this.inputs ?? []) {
                const property = this._inputWidgetProperty(slot);
                if (localInputProperties.has(slot)) {
                    const local = localInputProperties.get(slot);
                    o.properties[property] = local === undefined ? undefined : LiteGraph.cloneObject(local);
                    continue;
                }
                const widget = slot.property && this.getWidgetFromSlot(slot);
                if (widget && !widget.options?.readsInput && slot.link != null) o.properties[slot.property] = LiteGraph.cloneObject(widget.value);
            }
        }

        if (this.property_widgets && Object.keys(this.property_widgets).length) {
            o.property_widgets = LiteGraph.cloneObject(this.property_widgets);
        }

        if (this.widgets && this.serialize_widgets) {
            o.widgets_values = this.widgets.map((widget) => widget?.value ?? null);
        }

        o.type ??= this.constructor.type;

        if (this.color) {
            o.color = this.color;
        }
        if (this.bgcolor) {
            o.bgcolor = this.bgcolor;
        }
        if (this.boxcolor) {
            o.boxcolor = this.boxcolor;
        }
        if (this.shape) {
            o.shape = this.shape;
        }

        if (placeholderSource) {
            LiteGraph.log_debug("lgraphnode", "serialize placeholder merging last_serialization");
            o.type = placeholderSource.type;
            for (const key in placeholderSource) {
                if (!(key in o)) {
                    o[key] = LiteGraph.cloneObject(placeholderSource[key]);
                }
            }
            if (o.title === undefined || (!("title" in placeholderSource) && o.title === placeholderSource.type)) delete o.title;
            for (const key of ["inputs", "outputs", "properties"]) {
                const v = o[key];
                const empty = Array.isArray(v) ? !v.length : (v && typeof v === "object" && !Object.keys(v).length);
                if (!(key in placeholderSource) && empty) delete o[key];
            }
        }

        let r = this.processCallbackHandlers("onSerialize",{
            def_cb: this.onSerialize
        }, o);
        // DBG EXCESS
        LiteGraph.log_verbose("lgraphnode", "serialize", "onSerialize", o, r);

        if(r!==null && (typeof(r)=="object" && r.return_value!==null)){
            LiteGraph.log_warn("lgraphnode", "onSerialize shouldnt return anything, data should be stored in the object pass in the first parameter");
        }
        return o;
    }

    /* Creates a clone of this node */
    clone() {
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("clone", this.graph, { type: PackRegistry.storedNodeType(this) })) return null;
        var node = LiteGraph.createNode(this.type);
        if (!node) {
            return null;
        }

        // we clone it because serialize returns shared containers
        var data = LiteGraph.cloneObject(this.serialize());

        // remove links
        data.inputs?.forEach((input) => {
            input.link = null;
        });

        data.outputs?.forEach((output) => {
            if(output.links)
                output.links.length = 0;
        });

        delete data["id"];

        if (LiteGraph.use_uuids) {
            data["id"] = LiteGraph.uuidv4()
        }

        // remove links
        node.configure(data);
        return node;
    }

    /**
     * serialize and stringify
     * @method toString
     */

    toString() {
        return JSON.stringify(this.serialize());
    }

    // LGraphNode.prototype.deserialize = function(info) {} //this cannot be done from within, must be done in LiteGraph

    /**
     * get the title string
     * @method getTitle
     */

    /**
     * The title a rename starts from. A type with `static titleProperty` shows a property as its
     * title (the name of a Variable), and renaming edits that property.
     */
    getEditableTitle() {
        const property = this.constructor.titleProperty;
        return String((property ? this.properties?.[property] : this.title) ?? "");
    }

    /** renames the node: its title, or the property its type shows as the title */
    setEditableTitle(title) {
        const property = this.constructor.titleProperty;
        if (!property) this.title = title;
        else if (typeof this.switchTo === "function") this.switchTo(title);
        else this.setProperty(property, title);
    }

    /**
     * The node's address from the root graph: node ids joined by ":", outermost first
     * (e.g. "3:7:2" is node 2 inside subgraph node 7 inside subgraph node 3).
     * @returns {string}
     */
    getPath() {
        const ids = [];
        for (let node = this; node; node = node.graph?._subgraph_node) ids.unshift(node.id);
        return ids.join(":");
    }

    getTitle() {
        return this.title ?? this.constructor.title;
    }

    /**
     * Reports this node's progress (execution-state protocol): drawn as a bar on the node and
     * sent to listeners of the root graph's `execution-state` event (the runner forwards them).
     * @param {number} value
     * @param {number} [max=1]
     * @param {string} [message]
     */
    reportProgress(value, max = 1, message) {
        return this.graph?.reportExecutionState(this, "progress", { value, max, message }) ?? null;
    }

    /**
     * Sets this node's execution status: "queued", "running", "done", "error" or "skipped"
     * (null clears it). Long-running nodes use it to show work in progress.
     */
    setExecutionStatus(status, message) {
        if (!this.graph) return null;
        if (status === null || status === undefined) return this.graph.reportExecutionState(this, "reset");
        return this.graph.reportExecutionState(this, status === "error" ? "error" : "status", { status, message });
    }

    /**
     * sets the value of a property
     * @method setProperty
     * @param {String} name
     * @param {*} value
     */
    setProperty(name, value) {
        this.properties ||= {};

        // Check if the new value is the same as the current value
        if (value === this.properties[name]) {
            return;
        }
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("edit", this.graph)) return;

        const prevValue = this.properties[name];
        this.properties[name] = value;

        // onPropertyChanged returning false vetoes: the value is reverted and no event fires
        const r = CallbackHandler.fireHookThenEvent(this, "onPropertyChanged", [name, value, prevValue], this.graph, "node-property-changed",
            () => this.properties[name] !== prevValue ? { node: this, name, value: this.properties[name], previous: prevValue } : null,
            { veto: false });
        if(CallbackHandler.is(r, false)){
            this.properties[name] = prevValue;
            LiteGraph.log_debug("lgraphnode","setProperty","prevent property set by cbHandler",name,value,prevValue,r);
        } else if (this.properties[name] !== prevValue) {
            ExecutionEngine.touch(this); // a property version: a pulled node sees the edit at once (FLW-04)
        }

        // Update the widget value associated with the property name
        const widgetToUpdate = this.widgets?.find((widget) => widget && widget.options?.property === name);

        if (widgetToUpdate && (widgetToUpdate.options?.readsInput || !(this.isWidgetLinked(widgetToUpdate) && this.getSlotFromWidget(widgetToUpdate)?.property))) {
            widgetToUpdate.value = this.properties[name];
        }
        if (this.outputs?.some((slot) => slot.property === name)) this.doUpdateBindedOutputProperties();
    }



    // Execution *************************
    /**
     * sets the output data
     * @method setOutputData
     * @param {number|string} slot
     * @param {*} data
     */
    setOutputData(slot, data) {
        if (!this.outputs) {
            return;
        }

        if(slot?.constructor === String) {
            // not a niche case: consider that removable and optional slots will move indexes! just pass int value if preferred
            slot = this.findOutputSlot(slot);
        }
        if (slot == -1 || slot >= this.outputs.length) {
            return;
        }
        if (typeof slot !== "number") slot = this.getOutputSlot(slot);

        var output_info = this.outputs[slot];
        if (!output_info) {
            return;
        }

        // store data in the output itself in case we want to debug
        output_info._data = data;

        // if there are connections, pass the data to the connections
        const links = output_info.links;
        if (!links?.length) return;
        // a new data version on the links: the ancestors model re-runs pure consumers only on newer data
        const version = ++ExecutionEngine._version;
        const graphLinks = this.graph.links, skips = ExecutionEngine._regime > 0;
        for (let index = 0; index < links.length; index++) {
            const link = graphLinks[links[index]];
            if (!link) continue;
            if (skips && ExecutionEngine.isNewValue(link.data, data)) ExecutionEngine._newValue(link, this.graph, version);
            link.data = data;
            link._data_version = version;
        }
    }

    /**
     * sets the output data type, useful when you want to be able to overwrite the data type
     * @method setOutputDataType
     * @param {number|string} slot
     * @param {String} datatype
     */
    setOutputDataType(slot, type) {
        if (!this.outputs) {
            return;
        }
        if(slot?.constructor === String) {
            // not a niche case: consider that removable and optional slots will move indexes! just pass int value if preferred
            slot = this.findOutputSlot(slot);
        }
        if (slot == -1 || slot >= this.outputs.length) {
            return;
        }
        var output_info = this.outputs[slot];
        if (!output_info) {
            return;
        }
        // store data in the output itself in case we want to debug
        output_info.type = type;

        // if there are connections, pass the data to the connections
        this.outputs[slot]?.links?.forEach((link_id) => {
            if (this.graph.links[link_id]) {
                this.graph.links[link_id].type = type;
            }
        });
    }

    /**
     * Retrieves the input data (data traveling through the connection) from one slot
     * @method getInputData
     * @param {number|string} slot
     * @param {boolean} force_update if set to true it will force the connected node of this slot to output data into this link
     * @return {*} linked data (including undefined); local input value or null when unconnected; undefined for a missing slot
     */
    getInputData(slot, force_update, refresh_tree) {
        if (!this.inputs) {
            return;
        } // undefined;

        if(slot?.constructor === String) {
            // not a niche case: consider that removable and optional slots will move indexes! just pass int value if preferred
            slot = this.findInputSlot(slot);
        }
        if (!Number.isInteger(slot) || !this.inputs[slot]) {
            return;
        }

        if(this.inputs[slot].type==LiteGraph.ACTION){
            // DBG EXCESS LiteGraph.log_verbose("lgraphnode", "getInputData", "skip getting data for event type", this.inputs[slot]);
            return;
        }

        let ob_input = this.inputs[slot];


        let link_id = ob_input.link;
        let link = this.graph?.links[link_id];
        if (!link) {
            // DBG EXCESS LiteGraph.log_verbose("lgraphnode", "getInputData", "No link", link_id, slot, this);
            if (Object.hasOwn(ob_input, "localValue")) {
                const property = this._inputWidgetProperty(ob_input);
                return property ? this.properties[property] : ob_input.localValue;
            }
            return ob_input.widget?.fallback ? this.getWidgetFromSlot(ob_input)?.value : null;
        }

        if (!force_update || this.graph.getExecutionBlockReason()) {
            return link.data;
        }

        // forcing origin data update
        // will execute the node (eventually after updating ancestors)

        let node = this.graph.getNodeById(link.origin_id);
        if (!node) {
            LiteGraph.log_debug("lgraphnode", "getInputData","No origin node, return the link data", link.data, link, slot, this);
            return link.data;
        }

        const rules = ExecutionEngine.rulesFor(this.graph);
        if (!rules.legacy) {
            // a forced pull runs the origin once per frame or call (or again on newer input data); under
            // the ancestors model only ON_REQUEST origins and the ALWAYS ones an event refreshes: the
            // others give this frame's value; a node that ticks (Timer, Delay) is never re-run by a pull
            if (rules.refresh === "ancestors") ExecutionEngine.refreshOrigin(node);
            else if (node.mode === LiteGraph.ON_REQUEST || node.mode === LiteGraph.BYPASS || !ExecutionEngine.declarationOf(node)?.ticks) ExecutionEngine.ensureFresh(node);
            return link.data;
        }

        if (refresh_tree) {
            LiteGraph.log_debug("lgraphnode", "getInputData","Refreshing ancestors tree by ForcedUpdateSlotData", link, slot, this);
            let uIdRand = ExecutionEngine.newCallId(this, "getInputData_forced");
            let optsAncestors = {action: uIdRand, options: {action_call: uIdRand}};
            this.refreshAncestors(optsAncestors);
        }

        if (node.updateOutputData) { // tag: node event entrypoint
            node.updateOutputData(link.origin_slot);
        } else {
            node.doExecute();
        }

        return link.data;
    }

    /**
     * Retrieves the input data type (in case this supports multiple input types)
     * @method getInputDataType
     * @param {number|string} slot
     * @return {String} datatype in string format
     */
    getInputDataType(slot) {
        if (!this.inputs) {
            return null;
        } // undefined;
        if(slot?.constructor === String) {
            // not a niche case: consider that removable and optional slots will move indexes! just pass int value if preferred
            slot = this.findInputSlot(slot);
        }
        if (!Number.isInteger(slot) || !this.inputs[slot] || this.inputs[slot].link == null) {
            return null;
        }

        if(this.inputs[slot].type==LiteGraph.ACTION){
            // DBG EXCESS LiteGraph.log_verbose("lgraphnode", "getInputDataType", "skip getting data for event type", this.inputs[slot]);
            return null;
        }

        var link_id = this.inputs[slot].link;
        var link = this.graph?.links[link_id];
        if (!link) {
            // bug: weird case but it happens sometimes
            LiteGraph.log_warn("lgraphnode", "getInputDataType", "No link", link_id, slot, this);
            return null;
        }
        var node = this.graph.getNodeById(link.origin_id);
        if (!node) {
            return link.type;
        }
        var output_info = node.outputs[link.origin_slot];
        if (output_info) {
            return output_info.type;
        }
        return null;
    }

    /**
     * Retrieves the input data from one slot using its name instead of slot number
     * OLD: IMPLEMENTED in getInputData,use that instead
     * @method getInputDataByName
     * @param {String} slot_name
     * @param {boolean} force_update if set to true it will force the connected node of this slot to output data into this link
     * @return {*} data or if it is not connected returns null
     */
    getInputDataByName(slot_name, force_update) {
        var slot = this.findInputSlot(slot_name);
        if (slot == -1) {
            return null;
        }
        return this.getInputData(slot, force_update);
    }

    /**
     * tells you if there is a connection in one input slot
     * @method isInputConnected
     * @param {number} slot
     * @return {boolean}
     */
    isInputConnected(slot) {
        if (!this.inputs) {
            return false;
        }
        return Number.isInteger(slot) && this.inputs[slot]?.link != null;
    }

    /**
     * tells you info about an input connection (which node, type, etc)
     * @method getInputInfo
     * @param {number} slot
     * @return {Object} object or null { link: id, name: string, type: string or 0 }
     */
    getInputInfo(slot) {
        if (!this.inputs) {
            return null;
        }
        if (Number.isInteger(slot) && this.inputs[slot]) {
            return this.inputs[slot];
        }
        return null;
    }

    /**
     * Returns the link info in the connection of an input slot
     * @method getInputLink
     * @param {number} slot
     * @return {LiteGraph.LLink} object or null
     */
    getInputLink(slot) {
        const input = this.getInputInfo(slot);
        return this.graph?.links[input?.link] ?? null;
    }

    /**
     * returns the node connected in the input slot
     * @method getInputNode
     * @param {number} slot
     * @return {LGraphNode} node or null
     */
    getInputNode(slot) {
        if (!this.inputs) {
            return null;
        }
        if (slot >= this.inputs.length) {
            return null;
        }
        var input = this.inputs[slot];
        if (!input || input.link === null) {
            return null;
        }
        var link_info = this.graph?.links[input.link];
        if (!link_info) {
            return null;
        }
        return this.graph.getNodeById(link_info.origin_id);
    }

    /**
     * returns the value of an input with this name, otherwise checks if there is a property with that name
     * @method getInputOrProperty
     * @param {string} name input name
     * @param {string} [property=name] fallback property name
     * @return {*} linked or local input value (including null and undefined), otherwise the saved property
     */
    getInputOrProperty(name, property = name) {
        if (this.inputs) {
            for (var i = 0, l = this.inputs.length; i < l; ++i) {
                var input_info = this.inputs[i];
                if (name !== input_info.name) continue;
                if (this.graph?.links[input_info.link] || input_info.widget?.fallback || Object.hasOwn(input_info, "localValue")) return this.getInputData(i);
            }
        }
        return this.properties ? this.properties[property] : null;
    }

    /**
     * tells you the last output data that went in that slot
     * @method getOutputData
     * @param {number} slot
     * @return {Object}  object or null
     */
    getOutputData(slot) {
        if (!this.outputs) {
            return null;
        }
        if (!Number.isInteger(slot) || !this.outputs[slot]) {
            return null;
        }

        var info = this.outputs[slot];
        return info._data;
    }

    /**
     * tells you info about an output connection (which node, type, etc)
     * @method getOutputInfo
     * @param {number} slot
     * @return {Object}  object or null { name: string, type: string, links: [ ids of links in number ] }
     */
    getOutputInfo(slot) {
        if (!this.outputs) {
            return null;
        }
        if (Number.isInteger(slot) && this.outputs[slot]) {
            return this.outputs[slot];
        }
        return null;
    }

    /**
     * tells you if there is a connection in one output slot
     * @method isOutputConnected
     * @param {number} slot
     * @return {boolean}
     */
    isOutputConnected(slot) {
        return Boolean(this.getOutputInfo(slot)?.links?.length);
    }

    /**
     * tells you if there is any connection in the output slots
     * @method isAnyOutputConnected
     * @return {boolean}
     */
    isAnyOutputConnected() {
        return this.outputs ? this.outputs.some((output) => output.links && output.links.length) : false;
    }

    /**
     * retrieves all the nodes connected to this output slot
     * @method getOutputNodes
     * @param {number} slot
     * @return {array}
     */
    getOutputNodes(slot) {
        if (!Number.isInteger(slot) || !this.outputs?.[slot] || !this.graph) {
            return null;
        }

        const output = this.outputs[slot];
        if (!output.links || output.links.length === 0) {
            return null;
        }

        return output.links
            .map((link_id) => this.graph.links[link_id])
            .filter((link) => link)
            .map((link) => this.graph.getNodeById(link.target_id))
            .filter((target_node) => target_node);
    }

    /**
     * Adds the built-in exec input `onTrigger` (an event there executes the node) unless it exists.
     * It is appended, so the indices of the other slots never change.
     * @returns {number} its index
     */
    addOnTriggerInput() {
        var trigS = this.findInputSlot("onTrigger");
        if (trigS == -1) { // !trigS ||
            this.addInput("onTrigger", LiteGraph.EVENT, {removable: true, nameLocked: true, exec: "trigger"});
            return this.findInputSlot("onTrigger");
        }
        return trigS;
    }

    /**
     * Adds the built-in exec output `onExecuted` (fired after the node executed or ran an action)
     * unless it exists. It is appended, so the indices of the other slots never change.
     * @returns {number} its index
     */
    addOnExecutedOutput() {
        var trigS = this.findOutputSlot("onExecuted");
        if (trigS == -1) { // !trigS ||
            this.addOutput("onExecuted", LiteGraph.ACTION, {removable: true, nameLocked: true, exec: "executed"});
            return this.findOutputSlot("onExecuted");
        }
        return trigS;
    }

    /**
     * The kind of a built-in exec slot: "trigger" for `onTrigger`, "executed" for `onExecuted`, else
     * null. Slots made by addOnTriggerInput / addOnExecutedOutput carry `slot.exec`; slots saved before
     * the marker are recognised by name, event type and the helpers' flags (`nameLocked`, `removable`),
     * so an `onTrigger` input a node type declares itself (e.g. logic/IF) is not one.
     * @param {object} slot
     * @returns {"trigger"|"executed"|null}
     */
    static isExecSlot(slot) {
        if (!slot) return null;
        if (slot.exec === "trigger" || slot.exec === "executed") return slot.exec;
        if ((slot.type !== LiteGraph.EVENT && slot.type !== LiteGraph.ACTION) || !slot.nameLocked || !slot.removable) return null;
        return slot.name === "onTrigger" ? "trigger" : slot.name === "onExecuted" ? "executed" : null;
    }

    /** the exec-slot layout this node uses (LiteGraph.resolveExecSlotLayout), or null for slot rows */
    getExecSlotLayout() {
        return LiteGraph.resolveExecSlotLayout(this.exec_slot_layout ?? this.constructor.exec_slot_layout ?? LiteGraph.execSlotLayoutName());
    }

    /**
     * The placement of an exec slot under the node's layout: `{x, y, dx, dy, dir}`, or null when the
     * slot is not an exec slot of that side or the layout keeps it in the slot rows.
     */
    getExecSlotPlacement(is_input, slot) {
        const kind = LGraphNode.isExecSlot(slot);
        if (!kind || (kind === "trigger") !== !!is_input) return null;
        const layout = this.getExecSlotLayout();
        return (this.horizontal ? layout?.vertical : layout?.normal)?.[kind] ?? null;
    }

    /**
     * Where an exec slot sits, relative to the node (title above y = 0), or null when it is in the
     * slot rows. x anchors: left, center, right, pin (the title box); y anchors: top (of the title),
     * title (its middle), body (the line between title and body), middle, bottom. `dx` / `dy` are
     * canvas units, or "N%" of the width / body height.
     * @param {boolean} is_input
     * @param {number} slot_number
     * @param {number[]} [out]
     * @returns {number[]|null}
     */
    getExecSlotPos(is_input, slot_number, out = [0, 0]) {
        const place = this.getExecSlotPlacement(is_input, (is_input ? this.inputs : this.outputs)?.[slot_number]);
        if (!place) return null;
        const title = LiteGraph.NODE_TITLE_HEIGHT;
        const [w, h] = this.size;
        const anchorsX = { left: 0, center: w * 0.5, right: w, pin: title * 0.5 };
        const anchorsY = { top: -title, title: -title * 0.5, body: 0, middle: h * 0.5, bottom: h };
        const offset = (value, size) => (typeof value === "string" && value.trim().endsWith("%") ? (parseFloat(value) / 100) * size : Number(value) || 0);
        out[0] = (typeof place.x === "number" ? place.x : anchorsX[place.x] ?? 0) + offset(place.dx, w);
        out[1] = (typeof place.y === "number" ? place.y : anchorsY[place.y] ?? 0) + offset(place.dy, h);
        return out;
    }

    /** the direction links leave or enter a slot: an exec layout's `dir`, the slot's own `dir`, or the default */
    getSlotDir(is_input, slot_number) {
        const slot = (is_input ? this.inputs : this.outputs)?.[slot_number];
        const dir = this.getExecSlotPlacement(is_input, slot)?.dir ?? slot?.dir;
        if (dir) return dir;
        if (this.horizontal) return is_input ? LiteGraph.UP : LiteGraph.DOWN;
        return is_input ? LiteGraph.LEFT : LiteGraph.RIGHT;
    }

    /** true when an exec slot of this node is placed by its exec-slot layout (not in the rows) */
    _hasPlacedExecSlot() {
        for (const slot of this.inputs ?? []) if ((slot?.exec || slot?.name === "onTrigger") && this.getExecSlotPlacement(true, slot)) return true;
        for (const slot of this.outputs ?? []) if ((slot?.exec || slot?.name === "onExecuted") && this.getExecSlotPlacement(false, slot)) return true;
        return false;
    }

    /**
     * true when a slot takes a row (or a column on a vertical node): not a placed exec slot and, unless
     * `widgetInputs` is true, not a widget input (those sit on their widget's row)
     */
    _takesSlotRow(is_input, slot, widgetInputs = false) {
        const widget = !widgetInputs && this.getWidgetFromSlot(slot);
        if (widget && this.isSlotWidgetVisible(widget)) return false;
        return !LGraphNode.isExecSlot(slot) || !this.getExecSlotPlacement(is_input, slot);
    }

    onAfterExecuteNode(param, options) {
        var trigS = this.findOutputSlot("onExecuted");
        if (trigS != -1) {
            LiteGraph.log_verbose("lgraphnode","onAfterExecuteNode",this.id+":"+this.order+" triggering slot onAfterExecute", param, options);
            this.triggerSlot(trigS, param, null, options);
        }
    }

    onAfterActionedNode(param, options) {
        var trigS = this.findOutputSlot("onExecuted");
        if (trigS != -1) {
            LiteGraph.log_verbose("lgraphnode","onAfterActionedNode",this.id+":"+this.order+" triggering slot onAfterActionedNode",this, trigS, param, options);
            this.triggerSlot(trigS, param, null, options);
        }
    }

    // ComfyUI compatiblity
    onResize(size){
        // empty, will eventually implement
    }

    changeMode(modeTo) {
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("edit", this.graph)) {
            this.mode_refusal = LiteGraph.profiles.canPerform("edit", { graph: this.graph }).reason || "Editing this graph is not allowed.";
            return false;
        }
        // a declared type refuses modes it cannot run in (LiteGraph.Execution.AllowAnyMode lifts this)
        if (this.type && !ExecutionEngine.isModeValid(this, modeTo)) {
            this.mode_refusal = ExecutionEngine.modeRefusal(this, modeTo);
            LiteGraph.log_warn("lgraphnode", "changeMode", this.mode_refusal);
            return false;
        }
        this.mode_refusal = null;
        switch(modeTo) {

            case LiteGraph.ON_TRIGGER:
                this.addOnTriggerInput();
                this.addOnExecutedOutput();
                break;

            case LiteGraph.ON_EVENT:
                // this.addOnExecutedOutput();
                break;
            case LiteGraph.NEVER:
                break;
            case LiteGraph.ALWAYS:
                break;
            case LiteGraph.ON_REQUEST:
                break;
            case LiteGraph.BYPASS:
                break;

            default:
                return false;
        }
        this.mode = modeTo;
        ExecutionEngine._wiring++;
        ExecutionEngine._unsettle();
        return true;
    }

    /**
     * Triggers the execution of actions that were deferred when the action was triggered
     * @method executePendingActions
     */
    executePendingActions() {
        if (this.mode === LiteGraph.NEVER) { this._waiting_actions = []; return; }
        if (this.initialization_state === "loading" || this.initialization_error || this.wrong_environment) return;
        // New actions remain queued for the next step. Consume a failing action once,
        // retaining the remaining queue so recovery cannot replay its side effects.
        const count = this._waiting_actions?.length || 0;
        for (let i = 0; i < count && this._waiting_actions.length; i++) {
            const action = this._waiting_actions.shift();
            this.actionDo(...action);
        }
        if (!this._waiting_actions?.length) this._stopped_queue_reported = false;
    }

    /**
     * Triggers the node code execution, place a boolean/counter to mark the node as being executed
     * @method doExecute
     * @param {*} param
     * @param {*} options
     */
    doExecute(param, options = {}) {
        if (this.graph?.getExecutionBlockReason()) return;
        if (!(LiteGraph._dispatch_depth > 0) && this.graph) return this._dispatchEvent(() => this.doExecute(param, options));
        const graph = this.graph;
        if (!graph || this.mode === LiteGraph.NEVER || this.initialization_state === "loading" || this.initialization_error || this.wrong_environment || this._fault) return;
        graph._compiled?.handOver(this); // src/compile/mixed.js
        const rules = ExecutionEngine.rulesFor(graph);
        // outside legacy the call id is the scope id (one call id, flows step 4)
        options.action_call ??= (!rules.legacy && ExecutionEngine.scopeId) || ExecutionEngine.newCallId(this, "exec");
        if (!rules.legacy) {
            if (!ExecutionEngine.enter(this, "execute", options, rules)) return;
        } else {
            if (graph.nodes_executing[this.id]) { ExecutionEngine.drop(this, "reentry", { message: `${this.type} ${this.id}: executed again while it was executing` }); return; }
            if (LiteGraph.ensureNodeSingleExecution && this.exec_version != null && this.exec_version >= graph.iteration) return;
            if (LiteGraph.ensureUniqueExecutionAndActionCall && graph.nodes_executedAction[this.id] === options.action_call) return;
        }

        const previousExecution = this.exec_version;
        const previousAction = graph.nodes_executedAction[this.id];
        graph.nodes_executedAction[this.id] = options.action_call;
        graph.nodes_executing[this.id] = true;
        ExecutionEngine._depth++;
        // run by an action, a trigger or a pull (not its own turn in the step): running -> done, once per change
        const reportRun = graph._step_node !== this && this._reportRunStart();
        this.last_run_time = LiteGraph.getTime(); // the pin's recent-run state
        try {
            const bypassed = this.mode === LiteGraph.BYPASS;
            if (bypassed) ExecutionEngine.passThrough(this); // a wire: data only, its own code does not run
            else {
                this.doUpdateBindedInputProperties();
                if (!CallbackHandler.runsOnlyDefault(this)) this.processCallbackHandlers("onExecute", { def_cb: this.onExecute }, param, options);
                else if (typeof this.onExecute === "function") this.onExecute(param, options);
            }
            if (!rules.legacy) ExecutionEngine.remember(this);
            this.exec_version = graph.iteration;
            this.action_call = options.action_call;
            graph.nodes_executedAction[this.id] = options.action_call;
            if (!bypassed) this.doUpdateBindedOutputProperties();
            this.execute_triggered = 2;
            if (!bypassed) {
                if (!CallbackHandler.runsOnlyDefault(this)) this.processCallbackHandlers("onAfterExecuteNode", { def_cb: this.onAfterExecuteNode }, param, options);
                else if (typeof this.onAfterExecuteNode === "function") this.onAfterExecuteNode(param, options);
            }
            if (reportRun) this._reportRunDone();
        } catch (error) {
            this.exec_version = previousExecution;
            graph.nodes_executedAction[this.id] = previousAction;
            // the innermost failing node names itself; outer graphs (subgraphs) report it and its path
            const innermost = !(error && typeof error === "object" && error.node);
            if (error && typeof error === "object" && !error.node) {
                try { error.node = this; } catch { /* a frozen error keeps its fields */ }
            }
            // the isolate and continue policies stop the error here (A4); stop rethrows, as before
            if (innermost && graph._handleNodeError(error, this, "execute")) return;
            throw error;
        } finally {
            // A callback may remove this node or clear its graph.
            graph.nodes_executing[this.id] = false;
            ExecutionEngine._depth--;
        }
    }
    /**
     * Runs an event entry point (an action, a trigger or an execution started outside a step).
     * An error that leaves the outermost entry is reported on the root graph as `node-error`, with
     * an `error` execution state on the failing node, the same way `runStep` reports it (B9); it is
     * then rethrown to the caller, as before.
     */
    _dispatchEvent(run) {
        if (this.graph?.getExecutionBlockReason()) return;
        // a debugger that paused the graph may keep an event from outside for later
        if (LiteGraph._debug_gate && !(LiteGraph._dispatch_depth > 0) && LiteGraph._debug_gate.holds(this, run)) return;
        // starting work by hand while the graph is stopped; the timers and events of a running graph go on
        if (LiteGraph.profiles?.active && this.graph?.rootGraph.status !== LiteGraph.LGraph.STATUS_RUNNING && !LiteGraph.profiles.permits("trigger", this.graph)) return;
        LiteGraph._dispatch_depth = (LiteGraph._dispatch_depth || 0) + 1;
        const outerScope = ExecutionEngine.openRoot("call");
        try {
            return run();
        } catch (error) {
            if (error && typeof error === "object" && !error.node) {
                try { error.node = this; } catch { /* a frozen error keeps its fields */ }
            }
            const root = this.graph?.rootGraph ?? this.graph;
            try { root?._reportNodeError(error); } catch (reportError) { LiteGraph.log_error("lgraphnode", "event error report failed", reportError); }
            if (error?.stops_graph) root?.stop({ reason: "error", error, node: error.node });
            // legacy rethrows always (as before); the other models follow LiteGraph.throw_errors
            if (!root || ExecutionEngine.rulesFor(root).legacy || LiteGraph.throw_errors) throw error;
            LiteGraph.log_warn("lgraphnode", "Error in an event chain", error);
            return undefined;
        } finally {
            LiteGraph._dispatch_depth--;
            ExecutionEngine._scope = outerScope;
            if (LiteGraph._debug_gate && !LiteGraph._dispatch_depth) LiteGraph._debug_gate.settle();
        }
    }

    /** reports "running" for a run outside the node's own step turn, unless it already reported done */
    _reportRunStart() {
        const status = this.execution_state?.status;
        if (this.constructor.reportsExecutionStatus || status === "done" || status === "running" || !this.graph) return false;
        this.graph.reportExecutionState(this, "status", { status: "running" });
        return true;
    }

    _reportRunDone() {
        if (!this.constructor.reportsExecutionStatus && this.graph && this.execution_state?.status === "running") this.graph.reportExecutionState(this, "status", { status: "done" });
    }

    /**
     * retrocompatibility :: old doExecute
     * @method doExecute
     * @param {*} param
     * @param {*} options
     */
    execute(param, options = {}) {
        LiteGraph.log_debug("lgraphnode","execute","You should replace .execute with .doExecute, has been renamed");
        return this.doExecute(param, options);
    }

    /**
     * Triggers an action, wrapped by logics to control execution flow
     * @method actionDo
     * @param {String} action name
     * @param {*} param
     */
    actionDo(action, param, options = {}, action_slot) {
        if (this.graph?.getExecutionBlockReason()) return;
        if (!(LiteGraph._dispatch_depth > 0) && this.graph) {
            // a host call is an event entry: under refresh "ancestors" its data is pulled first, as for a delivered event
            return this._dispatchEvent(() => {
                if (this.mode !== LiteGraph.NEVER && ExecutionEngine.rulesFor(this.graph).refresh === "ancestors") ExecutionEngine.pullForEvent(this);
                return this.actionDo(action, param, options, action_slot);
            });
        }
        const graph = this.graph;
        if (!graph || this.mode === LiteGraph.NEVER || this.initialization_state === "loading" || this.initialization_error || this.wrong_environment || this._fault) return;
        graph._compiled?.handOver(this); // src/compile/mixed.js
        const rules = ExecutionEngine.rulesFor(graph);
        options.action_call ??= (!rules.legacy && ExecutionEngine.scopeId) || ExecutionEngine.newCallId(this, action || "action");
        if (!rules.legacy) {
            if (!ExecutionEngine.enter(this, "action", options, rules)) return;
            // a refresh input (FLW-03): run the node again now, whatever its own actions do
            const input = action_slot != null ? this.inputs?.[action_slot] : this.inputs?.find((slot) => slot.name === action);
            if (ExecutionEngine.isRefreshInput(input)) { ExecutionEngine.refresh(this); return; }
        } else {
            if (LiteGraph.ensureNodeSingleAction && graph.nodes_actioning[this.id] === options.action_call) return;
            if (LiteGraph.ensureUniqueExecutionAndActionCall && graph.nodes_executedAction[this.id] === options.action_call) return;
        }
        const previousCall = graph.nodes_executedAction[this.id];
        graph.nodes_executedAction[this.id] = options.action_call;
        const previousAction = graph.nodes_actioning[this.id];
        graph.nodes_actioning[this.id] = options.action_call;
        ExecutionEngine._depth++;
        const reportRun = this._reportRunStart();
        this.last_run_time = LiteGraph.getTime(); // the pin's recent-run state
        try {
            const bypassed = this.mode === LiteGraph.BYPASS;
            if (bypassed) {
                // a wire: data passes through and the event goes on to the event outputs
                ExecutionEngine.passThrough(this, { events: true, param, options });
            } else {
                this.doUpdateBindedInputProperties();
                this.processCallbackHandlers("onAction", { def_cb: this.onAction }, action, param, options, action_slot);
                if (!rules.legacy) ExecutionEngine.publishHeld(this, action);
                this.doUpdateBindedOutputProperties();
            }
            this.action_call = options.action_call;
            graph.nodes_executedAction[this.id] = options.action_call;
            this.action_triggered = 2;
            if (!bypassed) this.processCallbackHandlers("onAfterActionedNode", { def_cb: this.onAfterActionedNode }, param, options);
            if (reportRun) this._reportRunDone();
        } catch (error) {
            graph.nodes_executedAction[this.id] = previousCall;
            const innermost = !(error && typeof error === "object" && error.node);
            if (error && typeof error === "object" && !error.node) {
                try { error.node = this; } catch { /* a frozen error keeps its fields */ }
            }
            if (innermost && graph._handleNodeError(error, this, "action")) return;
            throw error;
        } finally {
            graph.nodes_actioning[this.id] = previousAction || false;
            ExecutionEngine._depth--;
        }
    }

    /**
     * Triggers an event in this node, this will trigger any output with the same name
     * @method trigger
     * @param {String} event name ( "on_play", ... ) if action is equivalent to false then the event is send to all
     * @param {*} param
     */
    trigger(action, param, options) {
        if (!this.outputs || this.outputs.length === 0) {
            return;
        }

        // TODO check this, investigate, _last_trigger_time ? who calls trigger ?
        this.graph && (this.graph._last_trigger_time = LiteGraph.getTime());

        let triggered = 0;
        this.outputs.forEach((output, i) => {
            if (output && output.type === LiteGraph.EVENT && (!action || output.name === action)) {
                // TODO add callback handler onTriggerSlot
                LiteGraph.log_verbose("lgraphnode", "trigger", "triggering slot", i, param, options);
                this.triggerSlot(i, param, null, options);
                triggered++;
            }else{
                LiteGraph.log_verbose("lgraphnode", "trigger", "skip slot", output);
            }
        });
        if(!triggered){
            LiteGraph.log_debug("lgraphnode", "trigger", "nothing found", ...arguments);
        }
    }

    /**
     * Triggers a slot event in this node: cycle output slots and launch execute/action on connected nodes
     * @method triggerSlot
     * @param {Number|string} slot the output slot
     * @param {*} param
     * @param {Number} link_id [optional] in case you want to trigger and specific output link in a slot
     */
    triggerSlot(slot, param, link_id, options = {}) {
        if (!this.outputs || this.graph?.getExecutionBlockReason()) {
            return;
        }
        if (!(LiteGraph._dispatch_depth > 0) && this.graph) return this._dispatchEvent(() => this.triggerSlot(slot, param, link_id, options));
        var output = null;
        if(slot === null) {
            LiteGraph.log_error("lgraphnode", "triggerSlot","wrong slot",slot);
            return;
        }
        if (this.mode === LiteGraph.NEVER){
            return;
        }
        if(slot.constructor !== Number){
            // LiteGraph.log_warn("lgraphnode", "triggerSlot","slot must be a number, use node.trigger('name') if you want to use a string");
            LiteGraph.log_verbose("lgraphnode", "triggerSlot","slot not a number, find it", slot, param);
            slot = this.getOutputSlot(slot);
            LiteGraph.log_verbose("lgraphnode", "triggerSlot","looked for slot not a number", slot);
        }
        output = this.outputs[slot];
        if (!output) {
            LiteGraph.log_debug("lgraphNODE", "triggerSlot", "output slot not found", slot, param);
            return;
        }else{
            LiteGraph.log_debug("lgraphNODE", "triggerSlot", output, slot, param);
        }

        var links = output.links;
        if (!links || !links.length) {
            return;
        }

        const rules = this.graph ? ExecutionEngine.rulesFor(this.graph) : ExecutionEngine.LEGACY;
        if (!rules.legacy) return ExecutionEngine.triggerSlot(this, slot, param, link_id, options, rules);

        // check for ancestors calls
        if (this.graph && this.graph.ancestorsCall) {
            LiteGraph.log_debug("ancestors call, prevent triggering slot "+slot+" on "+this.id+":"+this.order);
            ExecutionEngine.drop(this, "refreshing", { message: `${this.type} ${this.id}: an event fired while ancestors were refreshed is dropped` });
            return;
        }

        if (this.graph) {
            this.graph._last_trigger_time = LiteGraph.getTime();
        }

        // for every link attached here
        for (var k = 0; k < links.length; ++k) {
            var id = links[k];
            if (link_id != null && link_id != id) {
                // to skip links
                continue;
            }
            var link_info = this.graph.links[links[k]];
            if (!link_info) {
                // not connected
                LiteGraph.log_debug("lgraphNODE", "triggerSlot", "invalid link", k, links[k], output, slot, param);
                continue;
            }
            link_info._last_time = LiteGraph.getTime();
            var node = this.graph.getNodeById(link_info.target_id);
            if (!node) {
                // node not found?
                LiteGraph.log_warn("lgraphNODE", "triggerSlot", "link has not node", link_info, output, slot, param);
                continue;
            }
            if (node.mode === LiteGraph.NEVER) { ExecutionEngine.drop(node, "mode", { message: `${node.type} ${node.id}: the node is NEVER; the event is not delivered` }); continue; }
            var target_slot = node.inputs[link_info.target_slot];
            if (node.mode === LiteGraph.BYPASS) {
                // a bypassed node is a wire: the event passes through now
                if (!options.action_call) options.action_call = ExecutionEngine.newCallId(this, "act");
                node.actionDo(target_slot?.name, param, options, link_info.target_slot);
            } else if (node.mode === LiteGraph.ON_TRIGGER || target_slot?.name === "onTrigger") {
                // generate unique trigger ID if not present
                if (!options.action_call)
                    options.action_call = ExecutionEngine.newCallId(this, "trigg");
                if (LiteGraph.refreshAncestorsOnTriggers)
                    node.refreshAncestors({action: "trigger", param: param, options: options});
                if (node.onExecute) {
                    // -- wrapping node.onExecute(param); --
                    node.doExecute(param, options);
                }
            } else if (node.onAction) {
                // generate unique action ID if not present
                if (!options.action_call) options.action_call = ExecutionEngine.newCallId(this, "act");
                // pass the action name
                let target_connection = node.inputs[link_info.target_slot];
                
                // METHOD 1 ancestors
                if (LiteGraph.refreshAncestorsOnActions){
                    LiteGraph.log_verbose("lgraphNODE", "triggerSlot", "refreshAncestorsOnActions", target_connection.name, output, slot, options);
                    node.refreshAncestors({action: target_connection.name, param: param, options: options});
                }

                // if using use_deferred_actions (alternative to ancestors) instead of executing them now, it will be executed in the next graph loop, to ensure data flow
                if(LiteGraph.use_deferred_actions && node.onExecute) {
                    node._waiting_actions ??= [];
                    node._waiting_actions.push([target_connection.name, param, { ...options }, link_info.target_slot]);
                    if (node.graph.status !== node.graph.constructor.STATUS_RUNNING && !node._stopped_queue_reported) {
                        node._stopped_queue_reported = true;
                        ExecutionEngine.drop(node, "stopped-queue", { message: `${node.type} ${node.id}: an action waits in the queue until the graph runs (graph.stop({dropQueued: true}) clears it)` });
                    }
                    LiteGraph.log_verbose("lgraphnode", "triggerSlot","push to deferred", target_connection.name, param, options, link_info.target_slot);//+this.id+":"+this.order+" :: "+target_connection.name);
                } else {
                    // trigger now the action
                    // wrap node.onAction(target_connection.name, param);
                    LiteGraph.log_verbose("lgraphnode", "triggerSlot","call actionDo", node, target_connection.name, param, options, link_info.target_slot);
                    node.actionDo( target_connection.name, param, options, link_info.target_slot );
                }
            } else {
                // TODO CHECK
                // LiteGraph.log_verbose("lgraphnode", "triggerSlot","not executing node, what to do with this Node Mode on slot triggered?", node.mode, this);
                LiteGraph.log_debug("lgraphnode", "triggerSlot", "onAction not implemented on node for triggeringSlot", target_slot, node.title, "arguments", slot, param, link_id, options);
                ExecutionEngine.drop(node, "no-handler", { message: `${node.type} ${node.id}: input "${target_slot?.name}" receives an event but the node has no onAction` });
            }
        }
    }

    /**
     * clears the trigger slot animation
     * @method clearTriggeredSlot
     * @param {Number} slot the index of the output slot
     * @param {Number} link_id [optional] in case you want to trigger and specific output link in a slot
     */
    clearTriggeredSlot(slot, link_id) {
        if (!this.outputs || !this.outputs[slot] || !this.outputs[slot].links) {
            return;
        }

        this.outputs[slot].links.forEach((id) => {
            if (link_id !== null && link_id !== id) {
                // Skip links
                return;
            }

            const link_info = this.graph.links[id];
            if (!link_info) {
                // Not connected
                return;
            }

            link_info._last_time = 0;
        });
    }

    doUpdateBindedInputProperties() {
        const inputs = this.inputs;
        if (!inputs) return;
        for (let index = 0; index < inputs.length; index++) {
            const input = inputs[index];
            if (input.link == null) continue;
            const property = input.property ?? (LiteGraph.properties_allow_input_binding && input.param_bind ? this._inputWidgetProperty(input) : null);
            if (!property || !Object.hasOwn(this.properties ?? {}, property)) continue;
            const widget = this.getWidgetFromSlot(input);
            // These nodes consume the effective widget value directly during execution.
            if (widget?.options?.readsInput) continue;
            if (!localInputProperties.has(input)) localInputProperties.set(input, widget ? widget.value : this.properties[property]);
            const value = this.getInputData(index, LiteGraph.properties_input_binding_check_ancestors);
            try {
                this.setProperty(property, value);
            } finally {
                if (widget) widget.value = localInputProperties.get(input);
            }
        }
    }

    doUpdateBindedOutputProperties() {
        const outputs = this.outputs;
        if (!outputs) return;
        for (let index = 0; index < outputs.length; index++) {
            const output = outputs[index];
            const property = output.property ?? (LiteGraph.properties_allow_output_binding && output.param_bind ? output.name : null);
            const widget = output.widget?.fallback && output.type !== LiteGraph.EVENT && this.isCustomOutput(output) && this.getWidgetFromSlot(output);
            if (widget && (!property || this.isWidgetLinked(widget))) this.setOutputData(index, this.getSlotWidgetValue(widget));
            else if (property && Object.hasOwn(this.properties ?? {}, property)) this.setOutputData(index, this.properties[property]);
        }
    }

    /**
     * set the node size to auto computed
     * @method autoSize
     */
    autoSize(only_greater_than_current){
        let minSize = this.computeSize();
        let newSize = only_greater_than_current && this.size
                        ? [Math.max(this.size[0], minSize[0]),Math.max(this.size[1], minSize[1])]
                        : minSize;
        const was_default = this.hasDefaultSize();
        this.setSize(newSize);
        // fitting the slots is not choosing a size
        if (was_default) LGraphNode._default_sizes.add(this.size);
    }

    /**
     * changes node size and triggers callback
     * @method setSize
     * @param {vec2} size
     */
    setSize(size) {
        this.size = size;
        this.processCallbackHandlers("onResize",{
            def_cb: this.onResize
        }, this.size);
    }

    /**
     * add a new property to this node
     * @method addProperty
     * @param {string} name
     * @param {*} default_value
     * @param {string} type string defining the output type ("vec3","number",...)
     * @param {Object} extra_info this can be used to have special properties of the property (like values, etc)
     */
    addProperty(name, default_value, type, extra_info) {
        default_value ??= null;
        type ??= null;
        const o = { name, type, default_value, ...extra_info };
        this.properties_info = this.properties_info ?? [];
        this.properties_info.push(o);

        this.properties = this.properties ?? {};
        this.properties[name] = default_value;

        return o;
    }

    /**
     * Adds a button to the title bar (right-aligned; not serialized). A click calls
     * `button.onClick(node, canvas, e)`, then the node's `onTitleButtonClick(button, canvas, e)`.
     * A button with the same name is replaced.
     * @param {{name: string, text: string, tooltip?: string, fgColor?: string, bgColor?: string,
     *   onClick?: (node: LGraphNode, canvas: object, e: Event) => void}} button
     * @returns {object} the button
     */
    addTitleButton(button) {
        if (!button || typeof button.name !== "string" || !button.name) throw new TypeError("a title button needs a name");
        this.title_buttons = (this.title_buttons ?? []).filter((other) => other.name !== button.name);
        this.title_buttons.push(button);
        this.setDirtyCanvas?.(true, false);
        return button;
    }

    /** @returns {boolean} true when a title button with that name was removed */
    removeTitleButton(name) {
        const before = this.title_buttons?.length ?? 0;
        this.title_buttons = (this.title_buttons ?? []).filter((button) => button.name !== name);
        this.setDirtyCanvas?.(true, false);
        return this.title_buttons.length !== before;
    }

    /**
     * Add a new input or output slot to use in this node.
     * @param {string} name - Name of the slot.
     * @param {string} type - Type of the slot ("vec3", "number", etc). For a generic type, use 0.
     * @param {Object} extra_info - Additional information for the slot (e.g., label, color, position).
     * @param {boolean} isInput - Whether the slot being added is an input slot.
     * @returns {Object} The newly added slot (input or output).
     *
     * @NOTE: These methods are slightly different, and it would be optimal to keep them separate,
     * but our goal here is to refactor them so they *aren't* slightly different.
     */
    addInput(name, type, extra_info) {
        return this.addSlot(name, type, extra_info, true);
    }
    addOutput(name, type, extra_info) {
        return this.addSlot(name, type, extra_info, false);
    }
    addSlot(name, type, extra_info, isInput) {
        const slot = isInput ?
            { name, type, link: null, ...extra_info }:
            { name, type, links: null, ...extra_info };
        if (isInput) {
            this.inputs = this.inputs ?? [];
            this.inputs.push(slot);
            this.processCallbackHandlers("onInputAdded",{
                def_cb: this.onInputAdded
            }, slot);
            LiteGraph.registerNodeAndSlotType(this, type);
        } else {
            this.outputs = this.outputs ?? [];
            this.outputs.push(slot);
            this.processCallbackHandlers("onOutputAdded",{
                def_cb: this.onOutputAdded
            }, slot);
            if (LiteGraph.auto_load_slot_types) {
                LiteGraph.registerNodeAndSlotType(this, type, true);
            }
        }

        this.autoSize(true);
        this.setDirtyCanvas(true, true);
        return slot;
    }

    /**
     * Add multiple input or output slots to use in this node.
     * @param {Array} array - Array of triplets like [[name, type, extra_info], [...]].
     * @param {boolean} isInput - Whether the slots being added are input slots.
     *
     * @NOTE: These methods are slightly different, and it would be optimal to keep them separate,
     * but our goal here is to refactor them so they *aren't* slightly different.
     */
    addInputs(array) {
        this.addSlots(array, true);
    }
    addOutputs(array) {
        this.addSlots(array, false);
    }
    addSlots(array, isInput) {
        if(typeof array === 'string')
            array = [[array]]; // a single slot name, not a list of [name, type] entries

        array.forEach((info) => {
            const slot = isInput ? {
                name: info[0],
                type: info[1],
                link: null,
                ...(info[2] ?? {}),
            } : {
                name: info[0],
                type: info[1],
                links: null,
                ...(info[2] ?? {}),
            };

            if (isInput) {
                this.inputs = this.inputs ?? [];
                this.inputs.push(slot);
                this.processCallbackHandlers("onInputAdded",{
                    def_cb: this.onInputAdded
                }, slot);
                LiteGraph.registerNodeAndSlotType(this, info[1]);
            } else {
                this.outputs = this.outputs ?? [];
                this.outputs.push(slot);
                this.processCallbackHandlers("onOutputAdded",{
                    def_cb: this.onOutputAdded
                }, slot);
                if (LiteGraph.auto_load_slot_types) {
                    LiteGraph.registerNodeAndSlotType(this, info[1], true);
                }
            }
        });

        this.autoSize();
        this.setDirtyCanvas(true, true);
    }

    /**
     * remove an existing input slot
     * @method removeInput
     * @param {number} slot
     *
     * @NOTE: These two are different enough yet I can't even mash them together meaningfully.
     */
    removeInput(slot) {
        this.disconnectInput(slot, { preserveSlot: true });
        const removedInput = this.inputs.splice(slot, 1)[0];
        const widget = this.getWidgetFromSlot(removedInput);
        if (removedInput?.property && widget) this.setProperty(removedInput.property, widget.value);
        this._removeUnusedSlotWidget(removedInput);

        this.inputs.slice(slot).filter((input) => !!input).forEach((input) => {
            const link = this.graph.links[input.link];
            link?.target_slot && link.target_slot--;
        });

        this.autoSize();
        this.processCallbackHandlers("onInputRemoved",{
            def_cb: this.onInputRemoved
        }, slot, removedInput);
        this.setDirtyCanvas(true, true);
    }

    /**
     * remove an existing output slot
     * @method removeOutput
     * @param {number} slot
     */
    removeOutput(slot) {
        this.disconnectOutput(slot, null, { preserveSlot: true });
        const removedOutput = this.outputs[slot];
        this.outputs = this.outputs.filter((_, index) => index !== slot);
        this._removeUnusedSlotWidget(removedOutput);

        this.outputs.slice(slot).forEach((output) => {
            if (!output || !output.links) {
                return;
            }
            output.links.forEach((linkId) => {
                const link = this.graph.links[linkId];
                if (link) {
                    link.origin_slot -= 1;
                }
            });
        });

        this.autoSize();
        this.processCallbackHandlers("onOutputRemoved",{
            def_cb: this.onOutputRemoved
        }, slot);
        this.setDirtyCanvas(true, true);
    }

    /**
     * Add a special connection to this node (used for special kinds of graphs)
     * @method addConnection
     * @param {string} name - The name of the connection
     * @param {string} type - String defining the input type ("vec3", "number", etc.)
     * @param {Float32[]} pos - Position of the connection inside the node as an array [x, y]
     * @param {string} direction - Specifies if it is an input or output connection
     */
    addConnection(name, type, pos, direction) {
        var o = {
            name: name,
            type: type,
            pos: pos,
            direction: direction,
            links: null,
        };
        this.connections.push(o);
        return o;
    }

    getDefaultCanvas(){
        if(!this.graph) return false;
        if(!this.graph.list_of_graphcanvas || !this.graph.list_of_graphcanvas.length) return false;
        return this.graph.list_of_graphcanvas[0];
    }

    /**
     * computes the minimum size of a node according to its inputs and output slots
     * @method computeSize
     * @param {vec2} minHeight
     * @return {vec2} the total size
     */
    computeSize(out) {
        if (this.constructor.size) {
            return this.constructor.size.concat();
        }

        var node = this;
        var size = out || new Float32Array([0, 0]);

        var font_size = LiteGraph.NODE_TEXT_SIZE; // although it should be graphcanvas.inner_text_font size

        // computeWidth
        const get_text_width = (text, isTitle) => {
            if (!text) {
                return 0;
            }
            const lgcanvas = node.getDefaultCanvas();
            if(lgcanvas && lgcanvas.canvas && lgcanvas.ctx){
                if(isTitle){
                    lgcanvas.ctx.font = lgcanvas.title_text_font;
                }else{
                    lgcanvas.ctx.font = lgcanvas.inner_text_font;
                }
                const measuredT = lgcanvas.ctx?.measureText(text);
                if(measuredT){
                    // DBG EXCESS LiteGraph.log_verbose("lgraphnode","computeSize","measured text",text,measuredT,this);
                    return measuredT.width;
                }
            }
            // fallback
            // DBG EXCESS LiteGraph.log_verbose("lgraphnode","computeSize","fallback size",text,font_size * text.length * 0.6,this);
            return font_size * text.length * 0.423; // TODO this is not precise
        };
        var node_title = node.title;
        // a class whose title reads properties throws while its constructor has not set them: once, not
        // for every slot of every node (creating the error costs more than the rest of the node)
        const early = this.properties === undefined;
        if (!early || !titleNeedsProperties.has(this.constructor)) {
            try{
                node_title = this.getTitle();
            }catch(e){
                if (early) titleNeedsProperties.add(this.constructor);
            }
        }
        var title_width = 40 + get_text_width(node_title, true); // this.title
        var input_width = 0;
        var output_width = 0;

        if (this.inputs) {
            input_width = this.inputs.reduce((maxWidth, input) => {
                if (!this._takesSlotRow(true, input)) return maxWidth; // labelled by its widget, or a placed exec slot
                const text = LiteGraph.getSlotLabel(this, input, this.getDefaultCanvas()?.slot_label_mode);
                const text_width = get_text_width(text);
                return Math.max(maxWidth, text_width);
            }, 0);
        }
        if (this.outputs) {
            output_width = this.outputs.reduce((maxWidth, output) => {
                if (!this._takesSlotRow(false, output)) return maxWidth; // a placed exec slot has no label
                const text = LiteGraph.getSlotLabel(this, output, this.getDefaultCanvas()?.slot_label_mode);
                const text_width = get_text_width(text);
                return Math.max(maxWidth, text_width);
            }, 0);
        }

        if(this.horizontal){
            // const lastIPos = this.getConnectionPos();
            size[0] = Math.max(size[0], title_width);
            size[1] = this.outputs.length ? Math.max(size[1], LiteGraph.NODE_SLOT_HEIGHT + 10) : size[1];
        }else{
            // basicWidth
            size[0] = Math.max(input_width + output_width + 40 + 10, title_width);
            // basicHeight
            size[1] = this.getSlotsHeight();
        }
        
        // min Width Height
        size[0] = Math.max(size[0], LiteGraph.NODE_MIN_WIDTH);
        size[0] = Math.max(size[0], LiteGraph.NODE_MIN_SIZE[0]);
        size[1] = Math.max(size[1], LiteGraph.NODE_MIN_SIZE[1]);

        // widgets calc
        let widgetsHeight = 0;
        const visibleWidgets = this.widgets?.filter((widget) => widget && !widget.options?.collapsedOnly);
        if (visibleWidgets?.length) {
            // width fallback
            size[0] = Math.max(size[0], LiteGraph.NODE_MIN_WIDTH * 1.5);
            // cycle widgets
            for (const widget of visibleWidgets) {
                if (widget.computeSize){
                    const wSize = widget.computeSize(size[0]);
                    widgetsHeight += wSize[1] + 4;
                    size[0] = Math.max(size[0], wSize[0]);
                }else{
                    widgetsHeight += LiteGraph.NODE_WIDGET_HEIGHT + 4;
                    size[0] = Math.max(size[0], LiteGraph.NODE_WIDTH); // using node width as widget default WIDHT TODO refcator
                }
            }
            widgetsHeight += 8;
        }

        // process height
        if( this.widgets_up ){
            size[1] = Math.max( size[1], widgetsHeight );
        }else if( this.widgets_start_y != null ){
            size[1] = Math.max( size[1], widgetsHeight + this.widgets_start_y );
        }else{
            size[1] += widgetsHeight;
        }
        if (this.constructor.min_height) {
            size[1] = Math.max( size[1], this.constructor.min_height);
        }

        // size[1] += 6; // y margin
        return size;
    }

    getSlotsHeight(){
        // minimum height calculated by slots or 1
        // widget inputs sit on their widget rows and placed exec slots on the edges, not in the slot rows
        let inputRows = 0;
        let outputRows = 0;
        if (this.inputs) for (const input of this.inputs) if (this._takesSlotRow(true, input)) inputRows++;
        if (this.outputs) for (const output of this.outputs) if (this._takesSlotRow(false, output)) outputRows++;
        const rowHeight = Math.max(inputRows, outputRows, 1) * LiteGraph.NODE_SLOT_HEIGHT + 10;
        // add margin (should this be always?)
        return rowHeight + (this.constructor.slot_start_y || 0);
    }

    /**
     * returns all the info available about a property of this node.
     * common info are
     *  .type (.widget is used if present), "string" is used if both undefined
     *      "code", "boolean", "string", "number", "undefined", "enum", "combo"
        .readonly
        .prevent_input_bind
        .prevent_output_bind
        .label
        .values (Array (or Object))
            values are than passed down to LGraphCanvas-Panel, to Widget and to ContextMenu
     * 
     * @method getPropertyInfo
     * @param {String} property name of the property
     * @return {Object} the object with all the available info
    */
    getPropertyInfo(property) {
        var info = null;

        // there are several ways to define info about a property
        // legacy mode
        if (this.properties_info) {
            for (var i = 0; i < this.properties_info.length; ++i) {
                if (this.properties_info[i].name == property) {
                    info = this.properties_info[i];
                    break;
                }
            }
        }
        // litescene mode using the constructor
        if(this.constructor[`@${property}`]){
            info = this.constructor[`@${property}`];
        }

        if(this.constructor.widgets_info && this.constructor.widgets_info[property]){
            info = this.constructor.widgets_info[property];
        }

        // litescene mode using the constructor
        if (!info) {
            // info = this.onGetPropertyInfo(property);
            let r = this.processCallbackHandlers("onGetPropertyInfo",{
                def_cb: this.onGetPropertyInfo
            }, property);
            if(r!==null && typeof(r)=="object" && r.return_value!==null){
                info = r.return_value;
            }
        }

        // DISABLED: REFACTOR code will use info.type or info. even if not valid
        // if still has no info, that's a "property does not exists and nobody is managing it"
        // if (info === null || typeof(info) == "undefined"){
            // return null;
        // }

        if (!info){
            info = {};
        }
        if(!info.type){
            info.type = typeof this.properties[property];
        }
        /* if(!info.property){
            info.property = property;
        } */
        // todo map types to common (bool-boolean, ..)
        // THINK: should map porpertyType, widgetType, basic_nodeType ..
        if(info.widget == "combo"){
            info.type = "enum";
        }

        return info;
    }

    /**
     * Defines a widget inside the node, it will be rendered on top of the node, you can control lots of properties
     *
     * @method addWidget
     * @param {String} type the widget type (could be "number","string","combo"
     * @param {String} name the text to show on the widget
     * @param {String} value the default value
     * @param {Function|String} callback function to call when it changes (optionally, it can be the name of the property to modify)
     * @param {Object} options the object that contains special properties of this widget
     * @return {Object} the created widget object
     */
    addWidget(type, name, value, callback, options) {
        this.widgets ??= [];

        if(!options && callback && callback.constructor === Object) {
            options = callback;
            callback = null;
        }

        if(options && options.constructor === String) // options can be the property name
            options = { property: options };

        if(callback && callback.constructor === String) { // callback can be the property name
            options ??= {};
            options.property = callback;
            callback = null;
        }

        if(callback && callback.constructor !== Function) {
            LiteGraph.log_warn("lgraphnode", "addWidget", "callback must be a function", callback);
            callback = null;
        }

        const fields = {
            type: type.toLowerCase(),
            name: name,
            value: value,
            callback: callback,
            options: options || {},
        };
        // an instance of the registered widget class (src/widgets.js); a type that is not a widget type
        // resolves through value types ("int" -> number widget with step 1, "color", "vec3", ...) and
        // keeps its own name; anything else stays a plain object (legacy w.draw / w.mouse)
        const resolved = LiteGraph.valueTypes
            ? LiteGraph.valueTypes.resolveWidgetClass(fields.type, LiteGraph.widget_types ?? {})
            : (LiteGraph.widget_types?.[fields.type] ? { cls: LiteGraph.widget_types[fields.type], options: {} } : null);
        if (resolved && Object.keys(resolved.options).length) fields.options = { ...resolved.options, ...fields.options };
        if (resolved?.valueType && fields.value === undefined) fields.value = LiteGraph.valueTypes.defaultValue(fields.type, fields.options);
        var w = resolved ? new resolved.cls(fields) : fields;

        if (w.options.y !== undefined) {
            w.y = w.options.y;
        }

        if (type == "combo" && !w.options.values) {
            // throw Error("LiteGraph addWidget('combo',...) requires to pass values in options: { values:['red','blue'] }");
            LiteGraph.log_warn("lgraphnode", "addWidget", "combo requires to pass values in options eg: { values:['red','blue'] }");
            return;
        }
        this.widgets.push(w);
        // options.socket: also add an input attached to the widget (true, or the slot type)
        if (w.options.socket) {
            this.addWidgetInput(w, typeof w.options.socket === "string" ? w.options.socket : undefined);
        }
        this.setSize( this.computeSize() );
        return w;
    }

    /**Look for a widget by name
     * @method findWidget
     * @param {*} name 
     * @param {*} returnObj 
     * @returns {number|object}
     */
    findWidget(name, returnObj) {
        if (!this.widgets) {
            return -1;
        }
        //LiteGraph.log_debug("lgraphnode", "findWidget", this, name, returnObj);
        for (var i = 0, l = this.widgets.length; i < l; ++i) {
            if (name == this.widgets[i].name) {
                return !returnObj ? i : this.widgets[i];
            }
        }
        return -1;
    }

    /**
     * True for an input attached to a widget (`input.widget = {name}`): it is drawn on the widget's
     * row, and while it is linked the widget is disabled and the link provides the value
     * (see getWidgetValue).
     */
    static isWidgetInputSlot(slot) {
        return !!(slot && slot.widget && typeof slot.widget.name === "string");
    }

    /** @returns {object|null} the widget an input is attached to */
    getWidgetFromSlot(slot) {
        if (!LGraphNode.isWidgetInputSlot(slot)) return null;
        return this.widgets?.find((widget) => widget?.name === slot.widget.name) ?? null;
    }

    /** @returns {object|null} the input attached to a widget */
    getSlotFromWidget(widget) {
        if (!widget || !this.inputs) return null;
        if (widget._autoInputSlot) return this.inputs.includes(widget._autoInputSlot) ? widget._autoInputSlot : null;
        return this.inputs.find((input) => LGraphNode.isWidgetInputSlot(input) && input.widget.name === widget.name) ?? null;
    }

    _effectiveWidgetInput(widget) {
        const attached = this.getSlotFromWidget(widget);
        if (attached || !widget?.options?.property) return attached;
        const native = this.constructor.inputProperties?.[widget.options.property];
        return native != null ? this.inputs?.find((slot) => slot.name === native) : null;
    }

    /** @returns {boolean} true when the widget's input is connected (the widget is then disabled) */
    isWidgetLinked(widget) {
        return this._effectiveWidgetInput(widget)?.link != null;
    }

    _removeUnusedSlotWidget(slot) {
        if (!slot?.widget?.type) return;
        const widget = this.getWidgetFromSlot(slot);
        if (!widget || this.getSlotFromWidget(widget) || this.getOutputFromWidget(widget) ||
            Object.values(this.property_widgets ?? {}).some((spec) => spec.name === widget.name)) return;
        this.widgets.splice(this.widgets.indexOf(widget), 1);
    }

    /**
     * Whether the editor offers custom outputs and output widgets on this node. Off unless the class sets
     * `static allowCustomOutputs = true` or the setting `LiteGraph.Node.CustomOutputs` is on; a class can
     * refuse them with `false` whatever the setting.
     */
    canCreateCustomOutputs() {
        return this.constructor.allowCustomOutputs ?? LiteGraph.settings?.get("LiteGraph.Node.CustomOutputs") ?? false;
    }

    /** An output a user made (Create output, or a property exposed as an output), whose widget is its value. */
    isCustomOutput(slot) {
        return !!slot && (slot.custom === true || slot.property != null || !!slot.param_bind);
    }

    /** A widget on a computed output only shows that output's value. */
    isOutputWidgetReadOnly(widget) {
        const output = this.getOutputFromWidget(widget);
        return !!output && !this.isCustomOutput(output);
    }

    /** The output, if any, using this widget as its source. */
    getOutputFromWidget(widget) {
        return widget && !widget._autoInputSlot ? this.outputs?.find((output) => output.widget?.name === widget.name) : undefined;
    }

    getSlotWidgetValue(widget, mapLocal) {
        if (!widget) return undefined;
        const input = this._effectiveWidgetInput(widget);
        if (input?.link != null) return this.getInputData(this.inputs.indexOf(input));
        const property = widget.options?.property;
        const local = property != null && Object.hasOwn(this.properties ?? {}, property) ? this.properties[property] : widget.value;
        return mapLocal ? mapLocal(local) : local;
    }

    /**
     * What an input holds without its link: the value of its control or bound property.
     * @param {number|object} slot - an input or its index
     * @returns {*} undefined when the input has no value of its own
     */
    getInputLocalValue(slot) {
        const input = typeof slot === "number" ? this.inputs?.[slot] : slot;
        if (!input) return undefined;
        if (localInputProperties.has(input)) return localInputProperties.get(input);
        const widget = this.getWidgetFromSlot(input);
        const property = this._inputWidgetProperty(input) ?? widget?.options?.property;
        if (property != null && Object.hasOwn(this.properties ?? {}, property)) return this.properties[property];
        return Object.hasOwn(input, "localValue") ? input.localValue : widget?.value;
    }

    /**
     * The property an output gives out unchanged: declared by the class
     * (`static outputProperties = { property: "output name" }`) or bound to the output.
     * @returns {string|null}
     */
    getOutputProperty(index) {
        const output = this.outputs?.[index];
        if (!output) return null;
        const declared = this.constructor.outputProperties;
        const property = output.property ?? (declared && Object.keys(declared).find((name) => declared[name] === output.name));
        return property != null && Object.hasOwn(this.properties ?? {}, property) ? property : null;
    }

    /**
     * What a connected input shows in the editor. A source that gives out a property shows its
     * current value: an ON_REQUEST node puts it on the link only when something asks for it.
     * Anything else shows what the link carries. Execution reads getInputData.
     */
    getConnectedValue(index) {
        const link = this.graph?.links?.[this.inputs?.[index]?.link];
        const source = link && this.graph.getNodeById(link.origin_id);
        const property = source?.mode === LiteGraph.ON_REQUEST || link?.data === undefined ? source?.getOutputProperty?.(link.origin_slot) : null;
        if (property == null) return this.getInputData(index);
        const widget = source.widgets?.find((item) => item?.options?.property === property);
        // driven by a link itself: what that link brings is known only when it runs
        return widget && source.isWidgetLinked(widget) ? this.getInputData(index) : source.properties[property];
    }

    isSlotWidgetVisible(widget) {
        const input = this.getSlotFromWidget(widget);
        const output = this.getOutputFromWidget(widget);
        const visible = (slot, linked) => !slot || slot.widget?.visibility !== (linked ? "hide-connected" : "hide-unconnected");
        return visible(input, input?.link != null) && visible(output, !!output?.links?.length);
    }

    getAutoInputWidgetsVisible() {
        const graph = this.graph?.rootGraph ?? this.graph;
        return this.flags?.autoInputWidgets ?? graph?.config?.autoInputWidgets ??
            LiteGraph.settings?.get("LiteGraph.Node.AutoInputWidgets") ?? false;
    }

    refreshAutoInputWidgets() {
        this.setDirtyCanvas(true, true);
    }

    _inputWidgetProperty(slot) {
        if (slot.property) return slot.property;
        const declared = this.constructor.inputProperties;
        const native = declared && Object.keys(declared).find((property) => declared[property] === slot.name);
        if (native) return native;
        return slot.param_bind && LiteGraph.properties_allow_input_binding && Object.hasOwn(this.properties ?? {}, slot.name) ? slot.name : null;
    }

    /** Derived controls never enter widgets_values or change a document merely by displaying it. */
    getAutoInputWidget(slot) {
        if (!slot || slot.widget || slot.type === LiteGraph.EVENT || slot.autoInputWidget === false ||
            !this.getAutoInputWidgetsVisible()) return null;
        const property = this._inputWidgetProperty(slot);
        if (property && this.widgets?.some((widget) => widget.options?.property === property)) return null;
        const info = property ? this.getPropertyInfo(property) : null;
        if (info?.readonly || info?.prevent_input_bind) return null;
        const registry = LiteGraph.valueTypes;
        const type = slot.autoInputWidget ?? registry?.autoInputWidget(info?.type) ?? registry?.autoInputWidget(slot.type);
        const definition = registry?.get(type);
        const valueDefinition = registry?.get(info?.type) ?? registry?.get(slot.type) ?? definition;
        const widgetClass = type && (LiteGraph.widget_types[type] ?? LiteGraph.widget_types[definition?.widget]);
        if (!widgetClass) return null;
        const values = info?.values ?? slot.values ?? valueDefinition?.options?.values ?? definition?.options?.values;
        if (definition?.widget === "combo" && !values) return null;
        let entry = automaticInputEditors.get(slot);
        if (!entry || entry.type !== type || entry.definition !== definition || entry.valueDefinition !== valueDefinition || entry.widget.constructor !== widgetClass ||
            entry.property !== property || entry.values !== values) {
            const options = { ...definition?.options, ...valueDefinition?.options, ...info, ...(values ? { values } : {}), property };
            const widget = new widgetClass({ name: slot.name, type, options });
            widget._autoInputSlot = slot;
            widget._valueType = valueDefinition?.name ?? type;
            entry = { type, definition, valueDefinition, widget, property, values, defaultValue: registry.defaultValue(widget._valueType, options) };
            automaticInputEditors.set(slot, entry);
        }
        const widget = entry.widget;
        const local = property ? this.properties[property] : Object.hasOwn(slot, "localValue") ? slot.localValue : entry.defaultValue;
        if (!Object.hasOwn(entry, "local") || !Object.is(local, entry.local)) {
            entry.local = local;
            widget.value = local;
        }
        return widget;
    }

    getSlotWidgetType(type) {
        if (typeof type !== "string" || /[,|]/.test(type)) return null;
        return LiteGraph.valueTypes?.resolveWidgetClass(type, LiteGraph.widget_types) ? type : null;
    }

    _restoreSlotWidget(slot) {
        const spec = slot.widget;
        if (!spec?.type || !this.getSlotWidgetType(spec.type)) return null;
        const found = this.getWidgetFromSlot(slot);
        if (found) return found;
        const options = { ...spec.options, ...(slot.property ? { property: slot.property } : {}) };
        return this.addWidget(spec.type, spec.name, spec.value, null, options);
    }

    /** Attach one typed editor to a slot or reuse a property’s existing widget. */
    attachSlotWidget(input, index, { widget, type, value } = {}) {
        const slots = input ? this.inputs : this.outputs;
        const slot = slots?.[index];
        if (!slot) return null;
        if (slot.widget && this.getWidgetFromSlot(slot)) return this.getWidgetFromSlot(slot);
        if (slot.type === LiteGraph.EVENT) {
            // an event output gets a button that fires it; an event input gets no widget
            if (input || widget) return null;
            type = "button";
            value = null;
        }
        const property = input ? this._inputWidgetProperty(slot) : slot.property ?? (slot.param_bind ? slot.name : null);
        if (!widget && property) widget = this.widgets?.find((w) => w.options?.property === property);
        const other = widget && (input ? this.getSlotFromWidget(widget) : this.getOutputFromWidget(widget));
        if (other && other !== slot) return null;
        type ??= this.getSlotWidgetType(slot.type);
        if (!widget && !type) return null;
        if (value === undefined && Object.hasOwn(slot, "localValue")) value = slot.localValue;
        if (property && Object.hasOwn(this.properties ?? {}, property)) {
            slot.property = property;
            value ??= this.properties[property];
        }
        if (widget) {
            const shared = this.getSlotFromWidget(widget)?.widget ?? this.getOutputFromWidget(widget)?.widget;
            slot.widget = { ...shared, name: widget.name, fallback: true };
        } else {
            const stem = slot.name || (input ? "Input" : "Output");
            let name = stem;
            for (let suffix = 2; this.findWidget(name) >= 0; suffix++) name = `${stem} ${suffix}`;
            const info = slot.property ? this.getPropertyInfo(slot.property) : null;
            const options = info?.values ? { values: info.values } : {};
            slot.widget = { name, type, options, fallback: true, value: value === undefined ? LiteGraph.valueTypes.defaultValue(type, options) : value };
            widget = this._restoreSlotWidget(slot);
            if (!widget) { delete slot.widget; return null; }
        }
        delete slot.localValue;
        this.autoSize(true);
        this.setDirtyCanvas(true, true);
        return widget;
    }

    /** Show a property in a typed widget or attach an existing widget to that property. */
    bindPropertyWidget(property, widget) {
        if (!property || property in Object.prototype) return null;
        const present = Object.hasOwn(this.properties ?? {}, property);
        const info = present ? this.getPropertyInfo(property) : null;
        if (info?.readonly) return null;
        const existing = this.widgets?.find((item) => item?.options?.property === property);
        if (existing && widget && widget !== existing) return null;
        if (existing) {
            this.attachPropertySlots(property, existing);
            return existing;
        }
        if (widget?.options?.property || widget?.type === "button" || (!present && !widget)) return null;
        const type = widget?.type ?? this.getSlotWidgetType(info?.widget ?? info?.type);
        if (!type || (widget && present && !LiteGraph.isValidConnection(typeof widget.value, typeof this.properties[property]))) return null;
        if (!present) this.addProperty(property, widget.value, LiteGraph.valueTypes?.get(type)?.name ?? type);
        const value = this.properties[property];
        let name = property;
        for (let suffix = 2; !widget && this.findWidget(name) >= 0; suffix++) name = `${property} ${suffix}`;
        const options = info?.values ? { values: info.values } : {};
        const spec = widget ? { name: widget.name } : { name, type, options };
        widget ??= this._restoreSlotWidget({ widget: { ...spec, value }, property });
        if (!widget) return null;
        widget.options.property = property;
        if (!this.isWidgetLinked(widget)) widget.value = value;
        (this.property_widgets ??= {})[property] = spec;
        for (const slot of [this.getSlotFromWidget(widget), this.getOutputFromWidget(widget)]) {
            if (slot) { slot.property = property; slot.param_bind = true; }
        }
        this.attachPropertySlots(property, widget);
        this.doUpdateBindedOutputProperties();
        this.setDirtyCanvas(true, true);
        return widget;
    }

    attachPropertySlots(property, widget) {
        for (const input of [true, false]) {
            const slots = input ? this.inputs : this.outputs;
            const index = slots?.findIndex((slot) => slot.property === property || (slot.param_bind && slot.name === property) ||
                (input && this.constructor.inputProperties?.[property] === slot.name));
            if (index >= 0) this.attachSlotWidget(input, index, { widget });
        }
    }

    /** the slot type a property or widget is exposed with */
    _exposedValueType(property, widget) {
        const info = property ? this.getPropertyInfo(property) : null;
        const value = property ? this.properties?.[property] : widget?.value;
        const valueType = LiteGraph.valueTypes?.get(widget?.type ?? info?.widget ?? info?.type)?.name;
        return valueType === "enum" || (valueType === "object" && Array.isArray(value))
            ? (Array.isArray(value) ? "array" : typeof value)
            : { text: "string", slider: "number", int: "number", code: "string" }[valueType] ?? info?.type ?? valueType ?? typeof value;
    }

    /**
     * Whether addWidgetInput would give this widget an input that takes a link of `type`. False for
     * a button, a disabled or read-only widget, and one that has its input already.
     */
    canAddWidgetInput(widget, type) {
        if (!widget || widget.type === "button" || widget.disabled || widget.options?.read_only || widget.options?.socket === false) return false;
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("expose", this.graph)) return false;
        const property = widget.options?.property;
        const info = property ? this.getPropertyInfo(property) : null;
        if (info?.readonly || info?.prevent_input_bind || this.isOutputWidgetReadOnly(widget) || this.getExposedSlot(true, widget.name, widget)) return false;
        const native = property && this.inputs?.find((slot) => slot.name === this.constructor.inputProperties?.[property]);
        return LiteGraph.isValidConnection(type, native?.type ?? this._exposedValueType(property, widget));
    }

    /** Expose a property or widget through a typed input or output, reusing a matching port. */
    exposeSlotValue(input, name, widget, slotType) {
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("expose", this.graph)) return null;
        const property = widget?.options?.property ?? (!widget ? name : null);
        const info = property ? this.getPropertyInfo(property) : null;
        if (input ? info?.readonly || info?.prevent_input_bind : info?.prevent_output_bind) return null;
        const value = property ? this.properties?.[property] : widget?.value;
        const widgetType = widget?.type ?? info?.widget ?? info?.type;
        const type = this._exposedValueType(property, widget);
        const lookup = input ? this.findInputSlot.bind(this) : this.findOutputSlot.bind(this);
        const slots = input ? this.inputs : this.outputs;
        widget ??= property && this.widgets?.find((item) => item.options?.property === property);
        const previous = (input ? this.getSlotFromWidget(widget) : this.getOutputFromWidget(widget)) ??
            slots?.find((slot) => property && (slot.property === property || (slot.param_bind && slot.name === property)));
        if (previous) {
            if (property) previous.property = property;
            this.attachSlotWidget(input, slots.indexOf(previous), { widget, type: this.getSlotWidgetType(widgetType), value });
            return previous;
        }
        const nativeName = input && property ? this.constructor.inputProperties?.[property] : undefined;
        const native = nativeName != null && slots?.find((slot) => slot.name === nativeName);
        if (native && !native.property && (!native.widget || this.getWidgetFromSlot(native) === widget)) {
            native.property = property;
            this.attachSlotWidget(true, slots.indexOf(native), { widget, type: this.getSlotWidgetType(widgetType), value });
            return native;
        }
        // A matching label alone does not describe how the node reads or computes its native slot.
        if (lookup(name) >= 0) {
            const stem = name + " (property)";
            name = stem;
            for (let n = 2; lookup(name) >= 0; n++) name = stem + " " + n;
        }
        const options = { removable: true, nameLocked: true };
        if (input) this.addInput(name, slotType ?? (type === "undefined" ? "*" : type), options);
        else this.addOutput(name, slotType ?? (type === "undefined" ? "*" : type), options);
        const index = lookup(name);
        const slot = (input ? this.inputs : this.outputs)[index];
        if (property) { slot.property = property; slot.param_bind = true; }
        const editorType = this.getSlotWidgetType(widgetType) ?? this.getSlotWidgetType(slot.type);
        this.attachSlotWidget(input, index, { widget, type: editorType, value });
        if (!input) this.doUpdateBindedOutputProperties();
        return slot;
    }

    /** the slot a property or widget is exposed through, or null */
    getExposedSlot(input, name, widget) {
        const property = widget?.options?.property ?? (!widget ? name : null);
        widget ??= this.widgets?.find((item) => item?.options?.property === property);
        const slots = input ? this.inputs : this.outputs;
        return (input ? this.getSlotFromWidget(widget) : this.getOutputFromWidget(widget)) ??
            slots?.find((slot) => property && (slot.property === property || (slot.param_bind && slot.name === property))) ?? null;
    }

    /** true when a property's widget was added in the editor, so it can be removed; the node type's own cannot */
    isPropertyWidgetRemovable(property) {
        const widget = this.widgets?.find((item) => item?.options?.property === property);
        if (!widget) return false;
        return !!(this.property_widgets?.[property]?.type || this.getSlotFromWidget(widget)?.widget?.type || this.getOutputFromWidget(widget)?.widget?.type);
    }

    /**
     * Undoes exposeSlotValue: removes the input or output added for a property or widget, with its
     * links. The value stays in the property. A slot that belongs to the node type is kept.
     * @returns {boolean} true when a slot was removed
     */
    unexposeSlotValue(input, name, widget) {
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("expose", this.graph)) return false;
        const slot = this.getExposedSlot(input, name, widget);
        if (!slot?.removable) return false;
        if (input) this.removeInput(this.inputs.indexOf(slot));
        else this.removeOutput(this.outputs.indexOf(slot));
        return true;
    }

    /**
     * Undoes bindPropertyWidget: removes the widget added for a property. The property keeps its
     * value, and an input or output of the same property stays as a plain socket.
     * @returns {boolean} true when a widget was removed
     */
    removePropertyWidget(property) {
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("expose", this.graph)) return false;
        if (!this.isPropertyWidgetRemovable(property)) return false;
        const widget = this.widgets.find((item) => item?.options?.property === property);
        for (const slot of [this.getSlotFromWidget(widget), this.getOutputFromWidget(widget)]) if (slot) delete slot.widget;
        if (this.property_widgets) delete this.property_widgets[property];
        this.widgets.splice(this.widgets.indexOf(widget), 1);
        // give the row back, keep the rest of a size chosen by hand
        if (this.size) this.setSize([this.size[0], Math.max(this.computeSize()[1], this.size[1] - LiteGraph.NODE_WIDGET_HEIGHT - 4)]);
        this.setDirtyCanvas(true, true);
        return true;
    }

    /** how far this node can be shrunk by hand: `flags.resize_limit`, else the setting `LiteGraph.Node.ResizeLimit` */
    getResizeLimit() {
        const own = this.flags?.resize_limit;
        if (own === "free" || own === "slots" || own === "content") return own;
        return LiteGraph.settings?.get?.("LiteGraph.Node.ResizeLimit") ?? "free";
    }

    /**
     * The smallest size a resize by hand may give, or null for no limit of its own. `slots`: every
     * socket stays on the node; `content`: the computed size (sockets, labels and widgets).
     * @returns {number[]|null}
     */
    getMinResize(limit = this.getResizeLimit()) {
        if (limit !== "slots" && limit !== "content") return null;
        const size = [...this.computeSize()];
        if (limit === "content" || this.horizontal) return size;
        let bottom = 0;
        for (const input of [true, false]) {
            const slots = (input ? this.inputs : this.outputs) ?? [];
            for (let i = 0; i < slots.length; i++) {
                if (this.getExecSlotPlacement(input, slots[i])) continue; // sits on the edge, wherever that is
                bottom = Math.max(bottom, this.getConnectionPos(input, i)[1] - this.pos[1]);
            }
        }
        return [0, bottom ? bottom + LiteGraph.NODE_SLOT_HEIGHT * 0.5 : 0];
    }

    /**
     * Adds an input attached to a widget, so a link can drive the widget's value.
     * @param {object|string} widgetOrName
     * @param {string} [type] - slot type; default from the widget type (number, boolean, string, or "*")
     * @returns {object|null} the input
     */
    addWidgetInput(widgetOrName, type) {
        const widget = typeof widgetOrName === "string" ? this.widgets?.find((w) => w?.name === widgetOrName) : widgetOrName;
        if (!widget) {
            LiteGraph.log_warn("lgraphnode", "addWidgetInput", "widget not found", widgetOrName);
            return null;
        }
        return this.exposeSlotValue(true, widget.name, widget, type);
    }

    /**
     * The value of a widget for execution: the data of its linked input when connected,
     * otherwise its bound property or standalone value. mapLocal can normalize an older saved value.
     * @param {string} name - widget name
     * @param {Function} [mapLocal] - optional conversion for disconnected values
     */
    getWidgetValue(name, mapLocal) {
        const widget = this.widgets?.find((w) => w?.name === name);
        return this.getSlotWidgetValue(widget, mapLocal);
    }

    addCustomWidget(custom_widget) {
        this.widgets ??= [];
        this.widgets.push(custom_widget);
        return custom_widget;
    }

    /**Add a button widget that triggers an action
     * @method addActionWidget
     * @param {*} action_name 
     * @param {*} action_slot 
     */
    addActionWidget(action_name, action_slot){
        let wNode = this;
        let options = {};
        let param = null;
        let callback = ()=>{
            wNode.actionDo(action_name, param, options = {}, action_slot);
        };
        this.addWidget("button", action_name, null, callback, options);
    }

    /**Toggle a button widget for an action
     * @method toggleActionWidget
     * @param {*} action_name 
     * @param {*} action_slot 
     */
    toggleActionWidget(action_name, action_slot){
        const widgetIndex = this.findWidget(action_name, false); //this.widgets?.find((widget) => widget && widget.name === action_name);
        LiteGraph.log_debug("lgraphnode", "toggleActionWidget", this, action_name, action_slot, widgetIndex, widgetIndex>-1?"REMOVE":"ADD");
        if(widgetIndex>-1){
            this.widgets.splice(widgetIndex, 1);
        }else{
            this.addActionWidget(action_name, action_slot);
        }
    }

    /**
     * Returns the bounding box of the object, used for rendering purposes
     * @method getBounding
     * @param {Float32[]} [out] - [Optional] A place to store the output to reduce garbage
     * @param {boolean} [compute_outer] - [Optional] Set to true to include the shadow and connection points in the bounding calculation
     * @return {Float32[]} The bounding box in the format of [topLeftCornerX, topLeftCornerY, width, height]
     */
    getBounding(out = new Float32Array(4), compute_outer) {
        const nodePos = this.pos;
        const isCollapsed = this.flags?.collapsed;
        const nodeSize = this.size;

        let left_offset = 0;
        // 1 offset due to how nodes are rendered
        let right_offset = 1 ;
        let top_offset = 0;
        let bottom_offset = 0;

        if (compute_outer) {
            // 4 offset for collapsed node connection points
            left_offset = 4;
            // 6 offset for right shadow and collapsed node connection points
            right_offset = 6 + left_offset;
            // 4 offset for collapsed nodes top connection points
            top_offset = 4;
            // 5 offset for bottom shadow and collapsed node connection points
            bottom_offset = 5 + top_offset;
        }

        out[0] = nodePos[0] - left_offset;
        out[1] = nodePos[1] - LiteGraph.NODE_TITLE_HEIGHT - top_offset;
        out[2] = isCollapsed ?
            (this._collapsed_width || LiteGraph.NODE_COLLAPSED_WIDTH) + right_offset :
            nodeSize[0] + right_offset;
        out[3] = isCollapsed ?
            LiteGraph.NODE_TITLE_HEIGHT + bottom_offset :
            nodeSize[1] + LiteGraph.NODE_TITLE_HEIGHT + bottom_offset;

        // TODO should retrieve bounding back if overriding
        this.processCallbackHandlers("onBounding",{
            def_cb: this.onBounding
        }, out)
        // TAG this callback could return behavior
        return out;
    }

    /**
     * checks if a point is inside the shape of a node
     * @method isPointInside
     * @param {number} x
     * @param {number} y
     * @return {boolean}
     */
    isPointInside(x, y, margin = 0, skip_title) {
        // exec slots placed on the edges stick out: half a slot around the node belongs to it
        // (groups borrow this method, so the helper may be missing)
        if (this._hasPlacedExecSlot?.()) margin += LiteGraph.NODE_SLOT_HEIGHT * 0.5;
        var margin_top = this.graph && this.graph.isLive() ? 0 : LiteGraph.NODE_TITLE_HEIGHT;
        if (skip_title) {
            margin_top = 0;
        }
        if (this.flags && this.flags.collapsed) {
            // if ( distance([x,y], [this.pos[0] + this.size[0]*0.5, this.pos[1] + this.size[1]*0.5]) < LiteGraph.NODE_COLLAPSED_RADIUS)
            if (
                LiteGraph.isInsideRectangle(
                    x,
                    y,
                    this.pos[0] - margin,
                    this.pos[1] - LiteGraph.NODE_TITLE_HEIGHT - margin,
                    (this._collapsed_width || LiteGraph.NODE_COLLAPSED_WIDTH) +
                        2 * margin,
                    LiteGraph.NODE_TITLE_HEIGHT + 2 * margin,
                )
            ) {
                return true;
            }
        } else if (
            this.pos[0] - 4 - margin < x &&
            this.pos[0] + this.size[0] + 4 + margin > x &&
            this.pos[1] - margin_top - margin < y &&
            this.pos[1] + this.size[1] + margin > y
        ) {
            return true;
        }
        return false;
    }

    /** how far around its drawing a slot is hit, in graph units (setting `LiteGraph.Canvas.SlotHitMargin`) */
    static slotHitMargin() {
        const margin = LiteGraph.settings?.get?.("LiteGraph.Canvas.SlotHitMargin");
        return margin >= 0 ? margin : 2;
    }

    /**
     * The box a slot is drawn in, relative to its connection point. Keep it in step with the slot
     * shapes in LGraphCanvas.drawNode.
     * @param {boolean} is_input
     * @param {object} slot
     * @param {number[]} [out] [left, top, right, bottom]
     * @returns {number[]}
     */
    getSlotDrawBounds(is_input, slot, out = [0, 0, 0, 0]) {
        const event = slot.type === LiteGraph.EVENT || slot.type === LiteGraph.ACTION;
        const exec = LGraphNode.isExecSlot(slot) || slot.name == (is_input ? "onTrigger" : "onExecuted");
        out[0] = out[1] = -4;
        out[2] = out[3] = 4;
        if (slot.type == "array") return out; // the grid
        if (exec || (!event && slot.shape === LiteGraph.ARROW_SHAPE)) {
            // the arrow: 8 ahead of the point, 4 behind it, 6 to each side
            const dir = this.getExecSlotPlacement(is_input, slot)?.dir;
            const vertical = dir === LiteGraph.UP || dir === LiteGraph.DOWN;
            const back = dir === (is_input ? LiteGraph.RIGHT : LiteGraph.LEFT) || dir === (is_input ? LiteGraph.DOWN : LiteGraph.UP);
            const along = vertical ? 1 : 0;
            out[1 - along] = -6;
            out[3 - along] = 6;
            out[along] = back ? -8 : -4;
            out[along + 2] = back ? 4 : 8;
        } else if (!event && slot.shape === LiteGraph.BOX_SHAPE) {
            out[0] = this.horizontal ? -4.5 : -5.5;
            out[1] = this.horizontal ? -7.5 : -4.5;
            out[2] = this.horizontal ? 5.5 : 8.5;
            out[3] = this.horizontal ? 6.5 : 5.5;
        }
        return out;
    }

    /**
     * checks if a point is on a node slot, and returns info about which slot: the nearest one whose
     * drawing, grown by `margin`, holds the point
     * @method getSlotInPosition
     * @param {number} x
     * @param {number} y
     * @param {number} [margin] graph units around the drawn slot; the setting LiteGraph.Canvas.SlotHitMargin by default
     * @return {Object} if found the object contains { input|output: slot object, slot: number, link_pos: [x,y] }
     */
    getSlotInPosition(x, y, margin = LGraphNode.slotHitMargin()) {
        const pos = new Float32Array(2);
        const box = [0, 0, 0, 0];
        let found = null;
        let best = Infinity;
        for (const is_input of [true, false]) {
            const slots = (is_input ? this.inputs : this.outputs) ?? [];
            for (let i = 0; i < slots.length; ++i) {
                this.getConnectionPos(is_input, i, pos);
                const dx = x - pos[0];
                const dy = y - pos[1];
                this.getSlotDrawBounds(is_input, slots[i], box);
                if (dx < box[0] - margin || dx > box[2] + margin || dy < box[1] - margin || dy > box[3] + margin) continue;
                const distance = dx * dx + dy * dy;
                if (distance >= best) continue;
                best = distance;
                found = { [is_input ? "input" : "output"]: slots[i], slot: i, link_pos: new Float32Array(pos) };
            }
        }
        return found;
    }

    /**
     * returns the input slot with a given name (used for dynamic slots), -1 if not found
     * @method findInputSlot
     * @param {string} name the name of the slot
     * @param {boolean} returnObj if the obj itself wanted
     * @return {number|object} the slot (-1 if not found)
     */
    findInputSlot(name, returnObj) {
        if (!this.inputs) {
            return -1;
        }
        for (var i = 0, l = this.inputs.length; i < l; ++i) {
            if (name === this.inputs[i].name) {
                return !returnObj ? i : this.inputs[i];
            }
        }
        return -1;
    }

    /**
     * returns the output slot with a given name (used for dynamic slots), -1 if not found
     * @method findOutputSlot
     * @param {string} name the name of the slot
     * @param {boolean} returnObj if the obj itself wanted
     * @return {number|object} the slot (-1 if not found)
     */
    findOutputSlot(name, returnObj = false) {
        if (!this.outputs) {
            return -1;
        }
        for (var i = 0, l = this.outputs.length; i < l; ++i) {
            if (name === this.outputs[i].name) {
                return !returnObj ? i : this.outputs[i];
            }
        }
        return -1;
    }

    /**
     * Get a slot from his index or name
     * @param {boolean} is_input use look for input / output 
     * @param {number|string} slot_index_or_name 
     * @param {boolean} [returnObj=false] return the slot object instead of its index
     * @returns {number|Object} the slot index (or the slot with returnObj); -1 when not found
     */
    getSlot(is_input, slot_index_or_name, returnObj = false){
        if(!is_input || is_input===LiteGraph.OUTPUT){
            if(typeof(this.outputs[slot_index_or_name])!=="undefined"){
                LiteGraph.log_verbose("lgraphnode","getSlot","output slot_index_or_name found", slot_index_or_name, this.outputs[slot_index_or_name]);
                return !returnObj ? slot_index_or_name : this.outputs[slot_index_or_name];
            }else{
                LiteGraph.log_verbose("lgraphnode","getSlot","output slot_index_or_name NOT found, find it", slot_index_or_name);
                return this.findOutputSlot(slot_index_or_name, returnObj);
            }
        }else{
            if(typeof(this.inputs[slot_index_or_name])!=="undefined"){
                LiteGraph.log_verbose("lgraphnode","getSlot","input slot_index_or_name found", slot_index_or_name, this.inputs[slot_index_or_name]);
                return !returnObj ? slot_index_or_name : this.inputs[slot_index_or_name];
            }else{
                LiteGraph.log_verbose("lgraphnode","getSlot","input slot_index_or_name NOT found, find it", slot_index_or_name);
                return this.findInputSlot(slot_index_or_name, returnObj);
            }
        }
    }
    getOutputSlot(index_or_name, returnObj = false){
        return this.getSlot(false, index_or_name, returnObj);
    }
    getInputSlot(index_or_name, returnObj = false){
        return this.getSlot(true, index_or_name, returnObj);
    }

    // TODO refactor: USE SINGLE findInput/findOutput functions! :: merge options

    /**
     * Returns the first free input slot, can filter by types (supports multiple types per slot).
     * @method findInputSlotFree
     * @param {object} options
     * @return {number|object} the slot (-1 if not found)
     */
    findInputSlotFree(optsIn = {}) {
        let optsDef = {
            returnObj: false,
            typesNotAccepted: [],
        };
        let opts = Object.assign(optsDef, optsIn);

        if (!this.inputs) return -1;

        for (let i = 0, l = this.inputs.length; i < l; ++i) {
            let slot = this.inputs[i];

            if (slot.link != null) continue; // Skip occupied slots

            if (opts.typesNotAccepted.length > 0) {
                let slotTypes = slot.type ? slot.type.split("|") : [];
                let isNotAccepted = slotTypes.some(type => opts.typesNotAccepted.includes(type));

                if (isNotAccepted) continue; // Skip unwanted types
            }

            return opts.returnObj ? slot : i;
        }

        return -1;
    }

    /**
     * Returns the first free output slot, can filter by types (supports multiple types per slot).
     * @method findOutputSlotFree
     * @param {object} options
     * @return {number|object} the slot (-1 if not found)
     */
    findOutputSlotFree(optsIn = {}) {
        let optsDef = {
            returnObj: false,
            typesNotAccepted: [],
        };
        let opts = Object.assign(optsDef, optsIn);

        if (!this.outputs) return -1;

        for (let i = 0, l = this.outputs.length; i < l; ++i) {
            let slot = this.outputs[i];

            if (slot.links && slot.links.length > 0) continue; // Skip occupied slots

            if (opts.typesNotAccepted.length > 0) {
                let slotTypes = slot.type ? slot.type.split("|") : [];
                let isNotAccepted = slotTypes.some(type => opts.typesNotAccepted.includes(type));

                if (isNotAccepted) continue; // Skip unwanted types
            }

            return opts.returnObj ? slot : i;
        }

        return -1;
    }


    /**
     * findSlotByType for INPUTS
     */
    findInputSlotByType(type, returnObj, preferFreeSlot, doNotUseOccupied) {
        return this.findSlotByType(true, type, returnObj, preferFreeSlot, doNotUseOccupied);
    }

    /**
     * findSlotByType for OUTPUTS
     */
    findOutputSlotByType(type, returnObj, preferFreeSlot, doNotUseOccupied) {
        return this.findSlotByType(false, type, returnObj, preferFreeSlot, doNotUseOccupied);
    }

    /**
     * Returns the output (or input) slot with a given type, -1 if not found.
     * @method findSlotByType
     * @param {boolean} is_input Use inputs (true) or outputs (false)
     * @param {string|number} type The type of the slot to look for (supports multiple types separated by "," or "|")
     * @param {boolean} returnObj If true, returns the slot object instead of index
     * @param {boolean} preferFreeSlot If true, prioritizes free slots
     * @param {boolean} doNotUseOccupied If true, ignores already occupied slots
     * @return {number|object} The slot index or object (-1 if not found)
     */
    findSlotByType(is_input = false, type, returnObj = false, preferFreeSlot = false, doNotUseOccupied = false) {
        let slots = is_input ? this.inputs : this.outputs;
        if (!slots || slots.length === 0) return -1;

        // Normalize input type
        let normalizedTypes;
        if (typeof type === "number") {
            normalizedTypes = [type]; // Directly use the number type
        } else if (typeof type === "string" && type.length > 0) {
            normalizedTypes = type.toLowerCase().split(/[|,]/).map(t => (t === "_event_" ? LiteGraph.EVENT : t));
        } else {
            normalizedTypes = [0]; // Default to general type
        }

        let fallbackSlot = -1;

        for (let i = 0, l = slots.length; i < l; ++i) {
            let slot = slots[i];

            // Normalize slot type
            let slotTypes;
            if (typeof slot.type === "number") {
                slotTypes = [slot.type]; // Directly use the number type
            } else if (typeof slot.type === "string") {
                slotTypes = slot.type.toLowerCase().split(/[|,]/).map(t => (t === "_event_" ? LiteGraph.EVENT : t));
            } else {
                slotTypes = [0]; // Default to general type
            }

            for (let sourceType of normalizedTypes) {
                for (let slotType of slotTypes) {
                    if (LiteGraph.isValidConnection(sourceType, slotType)) {
                        let isOccupied = slot.link !== null || (slot.links && slot.links.length > 0);

                        if (preferFreeSlot && isOccupied) {
                            LiteGraph.log_verbose("lgraphnode", "findSlotByType", "preferFreeSlot but has link", sourceType, slotType, "for slot", i);
                            fallbackSlot = fallbackSlot === -1 ? i : fallbackSlot;
                            continue;
                        }

                        LiteGraph.log_verbose("lgraphnode", "findSlotByType", "found right type", i, slot);
                        return returnObj ? slot : i;
                    }
                }
            }
        }

        // If no free slot was found, check if we can use occupied ones
        if (preferFreeSlot && !doNotUseOccupied && fallbackSlot !== -1) {
            LiteGraph.log_verbose("lgraphnode", "findSlotByType", "Returning occupied slot", fallbackSlot);
            return returnObj ? slots[fallbackSlot] : fallbackSlot;
        }

        return -1;
    }



    /**
     * Connect this node output to the input of another node BY TYPE.
     * @method connectByType
     * @param {number|string} slot Slot number or name of the output slot
     * @param {LGraphNode} target_node The target node
     * @param {string} target_slotType The expected input slot type of the target node
     * @param {object} [optsIn] - `preferFreeSlot`: free inputs first; with `doNotUseOccupied` too,
     *   an input that already has a link is never used (its link is never replaced)
     * @return {Object|null} Link info if created, otherwise null
     */
    connectByType(slot, target_node, target_slotType = "*", optsIn = {}) {
        let opts = Object.assign({
            createEventInCase: true,
            firstFreeIfOutputGeneralInCase: true,
            generalTypeInCase: true,
            preferFreeSlot: false,
            doNotUseOccupied: false,
        }, optsIn);

        if (typeof target_node === "number") {
            target_node = this.graph.getNodeById(target_node);
        }
        if (!target_node) return null;

        let target_slot = target_node.findSlotByType(true, target_slotType, false, opts.preferFreeSlot || opts.doNotUseOccupied, opts.doNotUseOccupied);
        if (target_slot >= 0) {
            LiteGraph.log_debug("lgraphnode", "connectByType", "Connecting type", target_slotType, "to slot", target_slot);
            return this.connect(slot, target_node, target_slot);
        }

        if (opts.createEventInCase && target_slotType === LiteGraph.EVENT) {
            LiteGraph.log_debug("lgraphnode", "connectByType", "Creating onTrigger for", target_slotType, "on", target_node);
            return this.connect(slot, target_node, -1);
        }

        if (opts.generalTypeInCase) {
            target_slot = target_node.findSlotByType(true, 0, false, true, opts.doNotUseOccupied);
            if (target_slot >= 0) {
                return this.connect(slot, target_node, target_slot);
            }
        }

        if (opts.firstFreeIfOutputGeneralInCase && [0, "*", ""].includes(target_slotType)) {
            target_slot = target_node.findInputSlotFree({ typesNotAccepted: [LiteGraph.EVENT] });
            if (target_slot >= 0) {
                return this.connect(slot, target_node, target_slot);
            }
        }

        LiteGraph.log_debug("lgraphnode", "connectByType", "No way to connect type", target_slotType, "to target", target_node);
        return null;
    }

    /**
     * Connect this node input to the output of another node BY TYPE.
     * @method connectByTypeOutput
     * @param {number|string} slot Slot number or name of the input slot
     * @param {LGraphNode} source_node The source node
     * @param {string} source_slotType The expected output slot type of the source node
     * @return {Object|null} Link info if created, otherwise null
     */
    connectByTypeOutput(slot, source_node, source_slotType = "*", optsIn = {}) {
        let opts = Object.assign({
            createEventInCase: true,
            firstFreeIfInputGeneralInCase: true,
            generalTypeInCase: true,
        }, optsIn);

        if (typeof source_node === "number") {
            source_node = this.graph.getNodeById(source_node);
        }
        if (!source_node) return null;

        let source_slot = source_node.findSlotByType(false, source_slotType, false, opts.preferFreeSlot);
        if (source_slot >= 0) {
            LiteGraph.log_debug("lgraphnode", "connectByTypeOutput", "Connecting type", source_slotType, "to slot", source_slot);
            return source_node.connect(source_slot, this, slot);
        }

        if (opts.generalTypeInCase) {
            source_slot = source_node.findSlotByType(false, 0, false, true);
            if (source_slot >= 0) {
                return source_node.connect(source_slot, this, slot);
            }
        }

        if (opts.createEventInCase && source_slotType === LiteGraph.EVENT) {
            if (ExecutionEngine.execSlotsFor(this.graph)) {
                source_slot = source_node.addOnExecutedOutput();
                return source_node.connect(source_slot, this, slot);
            }
        }

        if (opts.firstFreeIfInputGeneralInCase && [0, "*", "", "undefined"].includes(source_slotType)) {
            source_slot = source_node.findOutputSlotFree({ typesNotAccepted: [LiteGraph.EVENT] });
            if (source_slot >= 0) {
                return source_node.connect(source_slot, this, slot);
            }
        }

        LiteGraph.log_debug("lgraphnode", "connectByTypeOutput", "No way to connect type", source_slotType, "to source", source_node);
        return null;
    }


    /**
     * connect this node output to the input of another node
     * @method connect
     * @param {number|string} slot (could be the number of the slot or the string with the name of the slot)
     * @param {LGraphNode} node the target node
     * @param {number|string} target_slot the input slot of the target node (could be the number of the slot or the string with the name of the slot, or -1 to connect a trigger)
     * @return {Object} the link_info is created, otherwise null
     */
    connect(slot, target_node, target_slot = 0, { keepEventLinks = false, fixedInput = false } = {}) {
        if (!this.graph) {
            // could be connected before adding it to a graph
            LiteGraph.log_warn("lgraphnode","connect", "Error, node doesn't belong to any graph. Nodes must be added first to a graph before connecting them.", this); // due to link ids being associated with graphs
            return null;
        }

        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("connect", this.graph)) return null;

        let r = null;

        // seek for the output slot
        /* if (slot.constructor === String) {
            slot = this.findOutputSlot(slot);
            if (slot == -1) {
                LiteGraph.log_warn("lgraphnode","connect", "Error, string slot not found",this,slot);
                return null;
            }
        } else if (!this.outputs || slot >= this.outputs.length) {
            LiteGraph.log_warn("lgraphnode","connect", "Error, number slot not found",this,slot);
            return null;
        } */
        slot = this.getOutputSlot(slot);
        if(slot == -1){
            LiteGraph.log_warn("lgraphnode","connect", "Slot not found",this,slot);
            return null;
        }

        if (target_node && target_node.constructor === Number) { // check this ? Number constructor falling back to ID ?
            LiteGraph.log_debug("lgraphnode","connect", "Target node constructor is number",target_node);
            target_node = this.graph.getNodeById(target_node);
            LiteGraph.log_debug("lgraphnode","connect", "Target node number constructor, looked for node by ID",target_node);
        }
        if (!target_node) {
            // throw new Error("target node is null");
            LiteGraph.log_warn("lgraphnode","connect", "Target node null",target_node);
            return;
        }

        // A removal callback must not recreate links to a node being detached.
        if (target_node.graph !== this.graph || this.graph._clearing ||
            this.graph._removingNodes?.has(this) || this.graph._removingNodes?.has(target_node)) return null;

        // avoid loopback
        if (target_node == this) {
            return null;
        }

        if (target_slot === LiteGraph.EVENT) {

            if (ExecutionEngine.execSlotsFor(this.graph)) {
                // ON_TRIGGER adds both exec slots; a type that refuses the mode keeps its mode and still
                // gets onTrigger (an event on an input named onTrigger executes the node in any mode)
                if (!target_node.changeMode(LiteGraph.ON_TRIGGER)) {
                    LiteGraph.log_info("lgraphnode", "connect", "onTrigger added without changing the mode", target_node.mode_refusal);
                }
                target_slot = target_node.addOnTriggerInput();
                LiteGraph.log_debug("lgraphnode","connect", "Created onTrigger slot",target_slot);
            }else{
                return null; // -- break --
            }

        }else{
            target_slot = target_node.getInputSlot(target_slot);
        }

        // you can specify the slot by name
        /* if (target_slot.constructor === String) {
            target_slot = target_node.findInputSlot(target_slot);
            if (target_slot == -1) {
                LiteGraph.log_warn("lgraphnode","connect", "Target string slot not found",target_slot);
                return null;
            }
        } else */
        
        if (
            !target_node.inputs || target_slot == -1
            // target_slot >= target_node.inputs.length
        ) {
            LiteGraph.log_warn("lgraphnode","connect", "Target slot not found",target_slot,target_node.inputs);
            return null;
        }

        var changed = false;

        var input = target_node.inputs[target_slot];
        var link_info = null;
        var output = this.outputs[slot];

        if (!this.outputs[slot]) {
            LiteGraph.log_warn("lgraphnode","connect", "Invalid processed output slot: ",slot,this.outputs);
            return null;
        }

        // callback, allow the node to change target slot: it gets the slot and returns
        // another slot index (plain or as {return_value}), or false to refuse
        r = target_node.processCallbackHandlers("onBeforeConnectInput",{
            def_cb: target_node.onBeforeConnectInput
        }, target_slot);
        var redirect = CallbackHandler.valueOf(r);
        if (redirect === false) {
            LiteGraph.log_debug("lgraphnode","connect", "Node onBeforeConnectInput refused the connection",target_slot);
            return null;
        }
        if (typeof(redirect)=="number" && redirect !== target_slot) {
            if (fixedInput) return null; // a rebind must never replace a different input
            LiteGraph.log_debug("lgraphnode","connect", "Node onBeforeConnectInput changing target_slot",target_slot,redirect);
            target_slot = redirect;
            input = target_node.inputs[target_slot];
            if (!input) {
                LiteGraph.log_warn("lgraphnode","connect", "onBeforeConnectInput returned a missing slot",target_slot);
                return null;
            }
        }

        // callback, allow the node to stop connection
        r = this.processCallbackHandlers("onConnectOutput",{
            def_cb: this.onConnectOutput
        }, slot, input.type, input, target_node, target_slot);
        if(CallbackHandler.is(r, false)){
            LiteGraph.log_debug("lgraphnode","connect", "Node onConnectOutput stopping connection",r.return_value);
            return null;
        }

        // check target_slot and check connection types
        if (target_slot===false || target_slot===null || !LiteGraph.isValidConnection(output.type, input.type)) {
            LiteGraph.log_warn("lgraphnode", "connect", "target_slot is NOT valid",target_slot,output.type,input.type);
            this.setDirtyCanvas(false, true);
            if(changed)
                this.graph.connectionChange(this, link_info);
            return null;
        } else {
            LiteGraph.log_debug("lgraphnode", "connect", "target_slot is valid",target_slot);
        }

        // callback, allow the target node to stop connection
        r = target_node.processCallbackHandlers("onConnectInput",{
            def_cb: target_node.onConnectInput
        }, target_slot, output.type, output, this, slot);
        if(CallbackHandler.is(r, false)){
            LiteGraph.log_debug("lgraphnode","connect", "targetNode onConnectInput stopping connection",r.return_value);
            return null;
        }
        // check :: was already called just few steps here above
        // if ( this.onConnectOutput?.(slot, input.type, input, target_node, target_slot) === false ) {
        //     return null;
        // }

        // if there is something already plugged there, disconnect
        if (target_node.inputs[target_slot] && target_node.inputs[target_slot].link != null) {
            this.graph.beforeChange();
            target_node.disconnectInput(target_slot, { doProcessChange: false, preserveSlot: true });
            changed = true;
        }
        if (output.links?.length) {
            switch(output.type) {
                case LiteGraph.EVENT:
                    if (!keepEventLinks && !LiteGraph.allow_multi_output_for_events) {
                        this.graph.beforeChange();
                        this.disconnectOutput(slot, false, { doProcessChange: false, preserveSlot: true });
                        changed = true;
                    }
                    break;
                default:
                    break;
            }
        }

        var nextId
        if (LiteGraph.use_uuids)
            nextId = LiteGraph.uuidv4();
        else
            nextId = ++this.graph.last_link_id;

        // create link class
        link_info = new LiteGraph.LLink(
            nextId,
            input.type || output.type,
            this.id,
            slot,
            target_node.id,
            target_slot,
        );

        // add to graph links list
        this.graph.links[link_info.id] = link_info;

        // connect in output
        if (output.links == null) {
            output.links = [];
        }
        output.links.push(link_info.id);
        // connect in input
        if(typeof target_node.inputs[target_slot] == "undefined") {
            LiteGraph.log_warn("lgraphnode", "connect", "FIXME error, target_slot does not exists on target_node",target_node,target_slot);
        }
        target_node.inputs[target_slot].link = link_info.id;

        this.processCallbackHandlers("onConnectionsChange",{
            def_cb: this.onConnectionsChange
        }, LiteGraph.OUTPUT, slot, true, link_info, output,);

        target_node.processCallbackHandlers("onConnectionsChange",{
            def_cb: target_node.onConnectionsChange
        }, LiteGraph.INPUT, target_slot, true, link_info, input,);

        if (this.graph) {

            this.graph.processCallbackHandlers("onNodeConnectionChange",{
                def_cb: this.graph.onNodeConnectionChange
            }, LiteGraph.INPUT, target_node, target_slot, this, slot,);
    
            this.graph.processCallbackHandlers("onNodeConnectionChange",{
                def_cb: this.graph.onNodeConnectionChange
            }, LiteGraph.OUTPUT, this, slot, target_node, target_slot,);

        }

        this.graph._markChange?.("link");
        this.graph.onGraphChanged({action: "connect"});
        this.setDirtyCanvas(false, true);
        this.graph.afterChange();
        this.graph.connectionChange(this, link_info);
        this.graph._emit?.("link-connected", { link: link_info, origin: this, originSlot: slot, target: target_node, targetSlot: target_slot }, { recorded: true });

        return link_info;
    }

    /**
     * disconnect one output to an specific node
     * @method disconnectOutput
     * @param {number|string} slot (could be the number of the slot or the string with the name of the slot)
     * @param {LGraphNode} target_node the target node to which this slot is connected [Optional, if not target_node is specified all nodes will be disconnected]
     * @return {boolean} if it was disconnected successfully
     */
    disconnectOutput(slot, target_node, optsIn = {}) {
        slot = this.getOutputSlot(slot);
        const output = this.outputs[slot];
        const graph = this.graph;
        if (!graph || !output?.links?.length) return false;
        if (this._linksLocked()) return false;
        let links = output.links.slice();
        if (target_node !== undefined && target_node !== null && target_node !== false) {
            const targetId = typeof target_node === "object" ? target_node.id : target_node;
            const link = links.find((id) => graph.links[id]?.target_id === targetId);
            if (link === undefined) return false;
            links = [link];
        } else {
            // Detach this list before notifications, which can reconnect or remove nodes.
            output.links = null;
        }
        this._disconnectLinks(links, "disconnectOutput", optsIn);
        return true;
    }

    /** the host policy keeps the links as they are; a node being removed still lets go of its own */
    _linksLocked() {
        return !!LiteGraph.profiles?.active && !this.graph._removingNodes?.has(this) && !LiteGraph.profiles.permits("connect", this.graph);
    }

    /** Disconnect one input, accepting its slot number or name. */
    disconnectInput(slot, optsIn = {}) {
        slot = this.getInputSlot(slot);
        const input = this.inputs[slot];
        if (!input || !this.graph || (input.link != null && this._linksLocked())) return false;
        const link = input.link;
        input.link = null;
        this._disconnectLinks(link == null ? [] : [link], "disconnectInput", optsIn);
        return true;
    }

    /** Commit every link removal before invoking user callbacks, then report failures. */
    _disconnectLinks(ids, action, opts) {
        if (!ids.length) return;
        if (opts.doProcessChange === false) return this._disconnectLinksAndNotify(ids, action, opts);
        return this.graph.transact(action, () => this._disconnectLinksAndNotify(ids, action, opts));
    }

    _disconnectLinksAndNotify(ids, action, opts) {
        const graph = this.graph;
        const notifications = [];
        for (const id of ids) {
            const link = graph.links[id];
            if (!link) continue;
            const origin = graph.getNodeById(link.origin_id);
            const target = graph.getNodeById(link.target_id);
            const output = origin?.outputs?.[link.origin_slot];
            const input = target?.inputs?.[link.target_slot];
            if (output?.links) {
                const index = output.links.indexOf(id);
                if (index !== -1) output.links.splice(index, 1);
            }
            if (input?.link === id) input.link = null;
            delete graph.links[id];
            // its reroutes stay, attached to the other end (the one not being disconnected)
            graph._keepFloatingLink?.(link, this === target ? "origin" : "target");
            notifications.push({ link, origin, target, output, input });
        }
        const errors = [];
        const notify = (fn) => { try { fn(); } catch (error) { errors.push(error); } };
        for (const { link, origin, target, output, input } of notifications) {
            if (input && (input.property || localInputProperties.has(input)) && input.link == null) {
                const widget = target?.getWidgetFromSlot(input);
                const captured = localInputProperties.has(input);
                const local = captured ? localInputProperties.get(input) : widget?.value;
                localInputProperties.delete(input);
                if (captured || (widget && !widget.options?.readsInput)) notify(() => target.setProperty(target._inputWidgetProperty(input), local));
            }
            if (input?.widget && input.link == null && target.getOutputFromWidget(target.getWidgetFromSlot(input))) {
                notify(() => target.doUpdateBindedOutputProperties());
            }
            const recorded = opts.doProcessChange ?? true;
            if (recorded) graph._markChange?.("link");
            notify(() => graph.onGraphChanged({ action, doSave: recorded }));
            notify(() => graph._emit?.("link-removed", { link, origin: origin ?? null, target: target ?? null }, { recorded }));
            const previousSlot = this._preservedConnectionSlot;
            if (opts.preserveSlot) this._preservedConnectionSlot = action === "disconnectInput" ? input : output;
            try {
                if (target) notify(() => target.processCallbackHandlers("onConnectionsChange", {
                    def_cb: target.onConnectionsChange,
                }, LiteGraph.INPUT, link.target_slot, false, link, input));
                if (origin) notify(() => origin.processCallbackHandlers("onConnectionsChange", {
                    def_cb: origin.onConnectionsChange,
                }, LiteGraph.OUTPUT, link.origin_slot, false, link, output));
            } finally {
                if (opts.preserveSlot) this._preservedConnectionSlot = previousSlot;
            }
            notify(() => graph.processCallbackHandlers("onNodeConnectionChange", {
                def_cb: graph.onNodeConnectionChange,
            }, LiteGraph.INPUT, target, link.target_slot, origin, link.origin_slot));
            notify(() => graph.processCallbackHandlers("onNodeConnectionChange", {
                def_cb: graph.onNodeConnectionChange,
            }, LiteGraph.OUTPUT, origin, link.origin_slot, target, link.target_slot));
        }
        notify(() => graph.setDirtyCanvas(false, true));
        notify(() => graph.connectionChange(this));
        if (errors.length === 1) throw errors[0];
        if (errors.length) throw new AggregateError(errors, "Link disconnection failed");
    }

    /**
     * Returns the center of a connection point in canvas coordinates
     * @method getConnectionPos
     * @param {boolean} is_input - True if it is an input slot, false if it is an output slot
     * @param {number | string} slot - Could be the number of the slot or the string with the name of the slot
     * @param {vec2} [out] - [Optional] A place to store the output to reduce garbage
     * @return {Float32[]} The position as [x, y]
     */
    getConnectionPos(is_input, slot_number, out = new Float32Array(2)) {
        var num_slots = 0;
        if (is_input && this.inputs) {
            num_slots = this.inputs.length;
        }
        if (!is_input && this.outputs) {
            num_slots = this.outputs.length;
        }

        var offset = LiteGraph.NODE_SLOT_HEIGHT * 0.5;

        if (this.flags.collapsed) {
            var w = this._collapsed_width || LiteGraph.NODE_COLLAPSED_WIDTH;
            if (this.horizontal) {
                out[0] = this.pos[0] + w * 0.5;
                if (is_input) {
                    out[1] = this.pos[1] - LiteGraph.NODE_TITLE_HEIGHT;
                } else {
                    out[1] = this.pos[1];
                }
            } else {
                if (is_input) {
                    out[0] = this.pos[0];
                } else {
                    out[0] = this.pos[0] + w;
                }
                out[1] = this.pos[1] - LiteGraph.NODE_TITLE_HEIGHT * 0.5;
            }
            return out;
        }

        // if not specifing a slot fallback to title center, similar to collapsed
        if (is_input && slot_number == -1) {
            LiteGraph.log_debug("lgraphnode", "getConnectionPos", "asking for connection slot -1");
            out[0] = this.pos[0] + LiteGraph.NODE_TITLE_HEIGHT * 0.5;
            out[1] = this.pos[1] + LiteGraph.NODE_TITLE_HEIGHT * 0.5;
            return out;
        }

        // an exec slot placed by the exec-slot layout (LiteGraph.Node.ExecSlotLayout)
        if (num_slots > slot_number && this.getExecSlotPos(is_input, slot_number, out)) {
            out[0] += this.pos[0];
            out[1] += this.pos[1];
            return out;
        }

        // hard-coded pos
        if (
            is_input &&
            num_slots > slot_number &&
            this.inputs[slot_number].pos
        ) {
            out[0] = this.pos[0] + this.inputs[slot_number].pos[0];
            out[1] = this.pos[1] + this.inputs[slot_number].pos[1];
            return out;
        } else if (
            !is_input &&
            num_slots > slot_number &&
            this.outputs[slot_number].pos
        ) {
            out[0] = this.pos[0] + this.outputs[slot_number].pos[0];
            out[1] = this.pos[1] + this.outputs[slot_number].pos[1];
            return out;
        }

        // slots before this one that take a row (placed exec slots and widget inputs do not)
        const list = is_input ? this.inputs : this.outputs;
        let row = 0;
        let rows = 0;
        for (let i = 0; i < num_slots; i++) {
            // a vertical node spreads widget inputs with the others, as before
            if (!this._takesSlotRow(is_input, list[i], !!this.horizontal)) continue;
            if (i < slot_number) row++;
            rows++;
        }

        // horizontal distributed slots
        if (this.horizontal) {
            // an exec slot placed in the pin column keeps that column: the others share the rest
            const reserved = rows < num_slots && list.some((slot) => {
                const x = this.getExecSlotPlacement(is_input, slot)?.x;
                return x === "pin" || x === "left";
            }) ? LiteGraph.NODE_TITLE_HEIGHT : 0;
            out[0] =
                this.pos[0] + reserved + (row + 0.5) * ((this.size[0] - reserved) / Math.max(rows, 1));
            if (is_input) {
                out[1] = this.pos[1] - LiteGraph.NODE_TITLE_HEIGHT;
            } else {
                out[1] = this.pos[1] + this.size[1];
            }
            return out;
        }

        // default vertical slots
        const widget = this.getWidgetFromSlot(list?.[slot_number]);
        if (widget?.last_y != null && this.isSlotWidgetVisible(widget)) {
            out[0] = this.pos[0] + (is_input ? offset : this.size[0] + 1 - offset);
            out[1] = this.pos[1] + widget.last_y + LiteGraph.NODE_WIDGET_HEIGHT * 0.5;
            return out;
        }
        if (is_input) {
            out[0] = this.pos[0] + offset;
            out[1] = this.pos[1] + (row + 0.7) * LiteGraph.NODE_SLOT_HEIGHT + (this.constructor.slot_start_y || 0);
            return out;
        }
        out[0] = this.pos[0] + this.size[0] + 1 - offset;
        out[1] =
            this.pos[1] +
            (row + 0.7) * LiteGraph.NODE_SLOT_HEIGHT +
            (this.constructor.slot_start_y || 0);
        return out;
    }

    /* Force align to grid */
    alignToGrid() {
        if(!this.pos) this.pos = [0,0];
        this.pos[0] =
            LiteGraph.CANVAS_GRID_SIZE *
            Math.round(this.pos[0] / LiteGraph.CANVAS_GRID_SIZE);
        this.pos[1] =
            LiteGraph.CANVAS_GRID_SIZE *
            Math.round(this.pos[1] / LiteGraph.CANVAS_GRID_SIZE);
    }

    /* Console output */
    trace(msg) {
        if (!this.console) {
            this.console = [];
        }

        this.console.push?.(msg);
        if (this.console.length > LGraphNode.MAX_CONSOLE) {
            this.console.shift?.();
        }

        this.graph?.processCallbackHandlers("onNodeTrace",{
            def_cb: this.graph?.onNodeTrace
        }, this, msg);
    }

    /* Forces to redraw or the main canvas (LGraphNode) or the bg canvas (links) */
    setDirtyCanvas(dirty_foreground, dirty_background) {
        if (!this.graph) {
            return;
        }
        this.graph.sendActionToCanvas("setDirty", [
            dirty_foreground,
            dirty_background,
        ]);
    }

    // XXX: not used, could implement background image (? should do it graphcanvas to share same image or trust cache)
    loadImage(url) {
        var img = new Image();
        img.src = LiteGraph.node_images_path + url;
        img.ready = false;

        var that = this;
        img.onload = function() {
            this.ready = true;
            that.setDirtyCanvas(true);
        };
        return img;
    }

    // safe LGraphNode action execution (not sure if safe)
    /*
    LGraphNode.prototype.executeAction = function(action)
    {
    if(action == "") return false;

    if( action.indexOf(";") != -1 || action.indexOf("}") != -1)
    {
        this.trace("Error: Action contains unsafe characters");
        return false;
    }

    var tokens = action.split("(");
    var func_name = tokens[0];
    if( typeof(this[func_name]) != "function")
    {
        this.trace("Error: Action not found on node: " + func_name);
        return false;
    }

    var code = action;

    try
    {
        var _foo = eval;
        eval = null;
        (new Function("with(this) { " + code + "}")).call(this);
        eval = _foo;
    }
    catch (err)
    {
        this.trace("Error executing action {" + action + "} :" + err);
        return false;
    }

    return true;
    }
    */

    /* Allows to get onMouseMove and onMouseUp events even if the mouse is out of focus */
    captureInput(v) {
        if (!this.graph || !this.graph.list_of_graphcanvas) {
            return;
        }

        var list = this.graph.list_of_graphcanvas;

        for (var i = 0; i < list.length; ++i) {
            var c = list[i];
            // releasing somebody elses capture?!
            if (!v && c.node_capturing_input != this) {
                continue;
            }

            // change
            c.node_capturing_input = v ? this : null;
        }
    }

    /**
     * Collapse the node to make it smaller on the canvas
     * @method collapse
     **/
    collapse(force) {
        if (this.constructor.collapsable === false && !force) {
            return;
        }
        this.flags.collapsed = !this.flags.collapsed;
        this.graph?.onGraphChanged({action: "collapse"});
        this.setDirtyCanvas(true, true);
    }

    /**
     * Forces the node to do not move or realign on Z
     * @method pin
     **/

    pin(v) {
        this.graph?.onGraphChanged({action: "pin"}); // a node may be pinned before it is added (Comfy a0b50dc)
        if (v === undefined) {
            this.flags.pinned = !this.flags.pinned;
        } else {
            this.flags.pinned = v;
        }
    }

    localToScreen(x, y, graphcanvas) {
        return [
            (x + this.pos[0]) * graphcanvas.scale + graphcanvas.offset[0],
            (y + this.pos[1]) * graphcanvas.scale + graphcanvas.offset[1],
        ];
    }

    refreshAncestors(optsIn = {}) {
        var optsDef = {
            action: "",
            param: null,
            options: null,
            passParam: true,
        };
        var opts = Object.assign(optsDef,optsIn);

        if (!this.inputs || !this.graph) {
            return;
        }
        if (LiteGraph.preventAncestorRecalculation) {
            if (this.graph.node_ancestorsCalculated && this.graph.node_ancestorsCalculated[this.id]) {
                LiteGraph.log_verbose("lgraphnode", "refreshAncestors", "already calculated subtree! Prevent! "+this.id+":"+this.order, this);
                return;
            }
        }

        if (!opts.action || opts.action == "")
            opts.action = this.id+"_ancestors";
        if (opts.param == null)
            opts.param = this.id+"_ancestors";
        if (!opts.options)
            opts.options = {};
        opts.options = Object.assign({action_call: opts.action},opts.options);

        LiteGraph.log_verbose("lgraphnode", "refreshAncestors", "ancestors processing", this.id+":"+this.order+" "+opts.options.action_call, this);

        const graph = this.graph;
        const previousAncestorsCall = graph.ancestorsCall;
        graph.ancestorsCall = true; // prevent triggering slots

        var optsAncestors = {
            modesSkip: [LiteGraph.NEVER, LiteGraph.ON_EVENT, LiteGraph.ON_TRIGGER],
            modesOnly: [LiteGraph.ALWAYS, LiteGraph.ON_REQUEST, LiteGraph.BYPASS],
            typesSkip: [LiteGraph.ACTION],
            typesOnly: [],
        };
        try {
            const ancestors = graph.getAncestors(this, optsAncestors);
            for (const ancestor of ancestors) {
                ancestor.doExecute(opts.param, opts.options);
                graph.node_ancestorsCalculated[ancestor.id] = true;
            }
            graph.node_ancestorsCalculated[this.id] = true;
        } finally {
            graph.ancestorsCall = previousAncestorsCall;
        }

        return true;
    }

    /**
     * syncObjectByProperty ensures that duplicate slots are merged in a controlled way:
     * - For each unique slot (as defined by the given property), the total count in the result
     *   will be the maximum number of occurrences found in either the source or destination.
     * - When a slot appears in both arrays, the destination order is preserved for those slots.
     *   However, if the source array provides extra copies (or a different order), those items are
     *   used (or appended) so that the new order reflects any changes from the source.
     * - If a destination slot has no matching source item, fallback checks (if provided) are applied.
     *
     * @param {Array} ob_from - The source array (new configuration).
     * @param {Array} ob_dest - The destination array (current configuration).
     * @param {string} property - The property name used for matching (e.g. a slot name).
     * @param {object} optsIn - Optional parameters. Options include:
     *    - only_in_source: "append" (if extra source slots exist, append them)
     *    - fallback_checks: an array of alternative property checks (e.g. [{name:"type"}])
     *
     * @returns {object} An object containing:
     *   - ob_dest: the new merged array.
     *   - keys_remap: a mapping from each source item’s original index to its new index.
     *   - only_in_source: any items found only in the source.
     *   - only_in_target: any items found only in the destination.
     */
    syncObjectByProperty_NEW_DISABLED_WIP(ob_from, ob_dest, property, optsIn) {
        // Default options.
        const optsDef = {
            only_in_source: "append",
            fallback_checks: [{ name: "type" }]
        };
        const opts = Object.assign({}, optsDef, optsIn);

        // Ensure we have arrays to work with.
        ob_from = ob_from || [];
        ob_dest = ob_dest || [];

        // Compute the unique keys (slots) in order.
        // Start with the order from destination, then add any keys from source that aren’t already included.
        const keyOrder = [];
        const seenKeys = new Set();
        ob_dest.forEach(item => {
            const keyVal = item[property];
            if (!seenKeys.has(keyVal)) {
                keyOrder.push(keyVal);
                seenKeys.add(keyVal);
                LiteGraph.log_verbose("lgraphnode","syncObjectByProperty","ob_dest seen",keyVal,item);
            }
        });
        ob_from.forEach(item => {
            const keyVal = item[property];
            if (!seenKeys.has(keyVal)) {
                keyOrder.push(keyVal);
                seenKeys.add(keyVal);
                LiteGraph.log_verbose("lgraphnode","syncObjectByProperty","ob_from seen",keyVal,item);
            }
        });

        // Group items by their key.
        const groupFrom = {};
        ob_from.forEach((item, idx) => {
            const keyVal = item[property];
            if (!groupFrom[keyVal]) groupFrom[keyVal] = [];
            groupFrom[keyVal].push({ idx, item });
        });
        LiteGraph.log_warn("lgraphnode","syncObjectByProperty","groupFrom",JSON.stringify(groupFrom));
        const groupDest = {};
        ob_dest.forEach((item, idx) => {
            const keyVal = item[property];
            if (!groupDest[keyVal]) groupDest[keyVal] = [];
            groupDest[keyVal].push({ idx, item });
        });
        LiteGraph.log_warn("lgraphnode","syncObjectByProperty","groupDest",JSON.stringify(groupDest));

        // Global set to record which source indices have been used.
        const usedSource = new Set();
        // Mapping from source index to new index.
        const keys_remap = {};
        // The new merged destination array.
        const new_dest = [];

        // Process each unique key in the order defined by destination (with extras from source appended).
        keyOrder.forEach(keyVal => {
            const srcGroup = groupFrom[keyVal] || [];
            const destGroup = groupDest[keyVal] || [];
            // Allowed number is the greatest count in either array.
            const allowedCount = Math.max(srcGroup.length, destGroup.length);
            // For each copy of this slot…
            for (let i = 0; i < allowedCount; i++) {
                let chosen = null;
                if (i < destGroup.length) {
                    // This slot exists in destination.
                    LiteGraph.log_warn("lgraphnode","syncObjectByProperty","slot exists in destination (i?)",i);
                    if (i < srcGroup.length) {
                        // Prefer the source item to update the slot.
                        chosen = LiteGraph.cloneObject(srcGroup[i].item);
                        usedSource.add(srcGroup[i].idx);
                        keys_remap[srcGroup[i].idx] = new_dest.length;
                        LiteGraph.log_warn("lgraphnode","syncObjectByProperty","prefer source",i,chosen);
                    } else {
                        // No matching source item in this position.
                        // Try fallback matching: search all unused source items for a match on any fallback property.
                        let fallbackMatched = false;
                        const destItem = destGroup[i].item;
                        LiteGraph.log_warn("lgraphnode","syncObjectByProperty","no matching (i?)",destItem);
                        if (opts.fallback_checks && opts.fallback_checks.length) {
                            for (const check of opts.fallback_checks) {
                                for (let j = 0; j < ob_from.length; j++) {
                                    if (usedSource.has(j)) continue;
                                    if (ob_from[j][check.name] === destItem[check.name]) {
                                        chosen = LiteGraph.cloneObject(ob_from[j]);
                                        usedSource.add(j);
                                        keys_remap[j] = new_dest.length;
                                        fallbackMatched = true;
                                        break;
                                    }
                                }
                                if (fallbackMatched){
                                    LiteGraph.log_warn("lgraphnode","syncObjectByProperty","fallbackMatched",i,chosen);
                                    break;
                                }else{
                                    LiteGraph.log_warn("lgraphnode","syncObjectByProperty","fallback NOT Matched");
                                }
                            }
                        }
                        // If no fallback match, retain the destination item.
                        if (!fallbackMatched) {
                            chosen = LiteGraph.cloneObject(destItem);
                            LiteGraph.log_warn("lgraphnode","syncObjectByProperty","fallback NOT Matched chosen is dest",chosen);
                        }
                    }
                } else {
                    // i >= destGroup.length: destination had fewer copies than source.
                    if (i < srcGroup.length) {
                        chosen = LiteGraph.cloneObject(srcGroup[i].item);
                        usedSource.add(srcGroup[i].idx);
                        keys_remap[srcGroup[i].idx] = new_dest.length;
                        LiteGraph.log_warn("lgraphnode","syncObjectByProperty","destination had fewer copies than source",i,chosen,srcGroup[i].idx,usedSource);
                    }
                }
                if (chosen !== null) {
                    new_dest.push(chosen);
                }else{
                    LiteGraph.log_verbose("lgraphnode","syncObjectByProperty","destination had fewer copies than source",i,chosen);
                }
            }
        });

        // Compute any items present only in source (unused items) and only in destination.
        const only_in_source = ob_from.filter((item, idx) => !usedSource.has(idx));
        const only_in_target = ob_dest.filter(destItem =>
            !ob_from.some(srcItem => srcItem[property] === destItem[property])
        );

        LiteGraph.log_verbose("syncObjectByProperty", "Merge Result", {
            ob_from,
            ob_dest,
            new_dest,
            keys_remap,
            only_in_source,
            only_in_target
        });

        return {
            ob_dest: new_dest,
            keys_remap: keys_remap,
            only_in_source: only_in_source,
            only_in_target: only_in_target
        };
    }

    /**
    * syncObjectByProperty will ensure using the right index for node inputs and outputs when onConfigure (de-serializing) 
    * @param {*} ob_from 
    * @param {*} ob_dest 
    * @param {*} property 
    * @param {*} optsIn 
    * @returns {object} return the result object and differences if found
    */
    syncObjectByProperty(ob_from, ob_dest, property, optsIn) {
        var optsDef = {
            only_in_source: "append",
            // only_in_dest: "keep"
            fallback_checks: [
                {name: "type"}
            ]
        };
        var opts = Object.assign({}, optsDef, optsIn);
        
        if (ob_from === null || !ob_from) ob_from = [];
        if (ob_dest === null || !ob_dest) ob_dest = [];
        var new_dest = [];

        let keys_remap = {};

        let only_in_target = ob_dest.filter(input => !ob_from.some(srcInput => srcInput[property] === input[property]));
        /* if (opts.only_in_dest !== "keep") {
            new_dest = ob_dest.filter(input => ob_from.some(srcInput => srcInput[property] === input[property]) || opts.only_in_dest === "keep");
        } */

        let sourceUsedIds = [];
        let aNotFoundInSource = [];
        // cycle dest, for each cycle source for matching
        ob_dest.forEach((destInput, destIndex) => {
            let hasChangedIndex = false;
            let foundInSource = false;
            ob_from.forEach((sourceInput, sourceIndex) => {
                if(foundInSource) return;
                if(sourceUsedIds.includes(sourceIndex)){
                    LiteGraph.log_verbose("syncObjectByProperty", "skip used", sourceInput, sourceIndex);
                }else if(sourceInput[property] === destInput[property]){
                    foundInSource = true;
                    sourceUsedIds.push(sourceIndex);
                    new_dest[destIndex] = LiteGraph.cloneObject(sourceInput);
                    if(destIndex!=sourceIndex){
                        LiteGraph.log_debug("syncObjectByProperty", "push SHIFTED", destInput[property], destInput, sourceIndex, destIndex);
                        hasChangedIndex = true;
                        keys_remap[sourceIndex] = destIndex;
                    }else{
                        LiteGraph.log_verbose("syncObjectByProperty", "found ok, same index", destInput[property], sourceInput, destIndex);
                    }
                }
            });
            if(!foundInSource){ //} && !hasChangedIndex){
                aNotFoundInSource.push({ob: destInput, index: destIndex});
                // TODO: should check link ?!
                // TODO: should try to connect by type before than pushing, check AUDIO example (has invalid link or bad behavior?)
            }
        });
        if(aNotFoundInSource.length){
            if(!opts.fallback_checks.length){
                aNotFoundInSource.forEach((ob, i) => {
                    LiteGraph.log_debug("syncObjectByProperty", "!using fallback checks", "push !foundInSource", ob.ob[property], ob);
                    new_dest[ob.index] = LiteGraph.cloneObject(ob.ob);
                });
            }else{
                aNotFoundInSource.forEach((ob, i) => {
                    let destInput = ob.ob;
                    let destIndex = ob.index;
                    // LiteGraph.log_warn("syncObjectByProperty", "CHECKING", destIndex, destInput);
                    let foundInSource = false;
                    let hasChangedIndex = false;
                    opts.fallback_checks.forEach((checkX, ckI) => {
                        if(foundInSource) return;
                        ob_from.forEach((sourceInput, sourceIndex) => {
                            if(foundInSource) return;
                            if(sourceUsedIds.includes(sourceIndex)){
                                LiteGraph.log_verbose("syncObjectByProperty", "aNotFoundInSource skip used slot", sourceInput, sourceIndex);
                            }else if(
                                sourceInput[checkX.name] === destInput[checkX.name]
                                // && (!checkX.dest_valid || )
                            ){
                                foundInSource = true;
                                sourceUsedIds.push(sourceIndex);
                                new_dest[destIndex] = LiteGraph.cloneObject(sourceInput);
                                LiteGraph.log_debug("syncObjectByProperty", "aNotFoundInSource", checkX, "push SHIFTED", destInput[checkX], destInput, sourceIndex, destIndex);
                                hasChangedIndex = true;
                                keys_remap[sourceIndex] = destIndex;
                            }
                        });
                    });
                    if(!foundInSource){
                        LiteGraph.log_debug("syncObjectByProperty", "aNotFoundInSource, push !foundInSource",ob.ob[property],ob);
                        new_dest[ob.index] = LiteGraph.cloneObject(ob.ob);
                    }
                });
            }
        }

        // check only in source
        /* let only_in_source = ob_from.filter(input => !ob_dest.some(destInput => destInput[property] === input[property]));
        if (opts.only_in_source === "append" && only_in_source.length) {
            LiteGraph.log_debug("syncObjectByProperty", "push only_in_source", only_in_source);
            new_dest.push(...only_in_source);
        } */
        let destUsedIds = [];
        // cycle source, for each cycle dest
        let only_in_source = [];
        ob_from.forEach((sourceInput, sourceIndex) => {
            let foundInDest = false;
            if(sourceUsedIds.includes(sourceIndex)){
                return;
            }
            ob_dest.forEach((destInput, destIndex) => {
                if(foundInDest) return;
                if(destUsedIds.includes(destIndex)){
                    LiteGraph.log_verbose("syncObjectByProperty", "only_in_source", "skip checked slot", sourceInput, sourceIndex);
                }else if(sourceInput[property] === destInput[property]){
                    destUsedIds.push(destIndex);
                    foundInDest = true;
                }
            });
            if(!foundInDest){
                // TODO: should try to connect by type before than pushing, check AUDIO example (has invalid link or bad behavior?)
                LiteGraph.log_debug("syncObjectByProperty", "push only_in_source", sourceInput[property], sourceInput);
                new_dest.push(LiteGraph.cloneObject(sourceInput));
                keys_remap[sourceIndex] = new_dest.length-1;
                only_in_source.push(sourceInput);
            }
        });


        LiteGraph.log_verbose("lgraphnode", "syncByProperty", {
            only_in_source: only_in_source,
            only_in_target: only_in_target,
            ob_from: ob_from,
            ob_dest: ob_dest,
            new_dest: new_dest,
            keys_remap: keys_remap,
        });

        return {
            ob_dest: new_dest,
            keys_remap: keys_remap,
            only_in_source: only_in_source,
            only_in_target: only_in_target,
        };
    }
}

// the hook API (registerCallbackHandler, processCallbackHandlers, onHook, ...)
installHooks(LGraphNode);

// the canvas may skip a link from the boxes of its nodes; a node class with a getConnectionPos of its
// own, or a patched one, does not have this mark and is asked every time
LGraphNode.prototype.getConnectionPos.staysInside = true;
