
import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/html" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/html", version: LiteGraph.VERSION, title: "HTML", description: "DOM nodes: select elements, read and set attributes and content, listen to DOM events.", tags: ["html", "dom"], tier: "specialist", builtin: true });

/** Attach a DOM overlay to the canvas displaying this node. */
function nodeEmpower_htmlElement(node) {
    let displayBeforeHide;
    function setVisible(element, visible) {
        if (visible) {
            if (displayBeforeHide !== undefined) element.style.display = displayBeforeHide;
            displayBeforeHide = undefined;
        } else if (element.style.display !== "none") {
            displayBeforeHide = element.style.display;
            element.style.display = "none";
        }
    }

    node.htmlRemoveElement = function () {
        for (const [event, id] of this._htmlCanvasHandlers ?? []) {
            this._htmlCanvas.unregisterCallbackHandler(event, id);
        }
        this._htmlCanvasHandlers = [];
        this._htmlCanvas = null;
        this._el?.remove();
        this._el = this._el_cont = null;
        this._renderedHtml = undefined;
        this._added = false;
        displayBeforeHide = undefined;
    };
    node.htmlCreateElement = function () {
        const canvas = this.graph?.getCanvas();
        const parent = canvas?.canvas?.parentNode;
        if (!parent || (this._htmlCanvas === canvas && this._el?.parentNode === parent)) return;
        this.htmlRemoveElement();
        const document = canvas.canvas.ownerDocument;
        const element = this._el = document.createElement("div");
        element.classList.add("lg-html-element");
        element.style.position = "absolute";
        const content = this._el_cont = document.createElement("div");
        Object.assign(content.style, {
            overflow: "auto", position: "relative", width: "100%", height: "100%", margin: "0px", padding: "0px",
        });
        element.appendChild(content);
        parent.appendChild(element);
        this._added = true;
        this._htmlCanvas = canvas;
        const ownerGraph = this.graph;
        const updateVisibility = (_info, graph) => setVisible(element, graph === ownerGraph && !this.flags.collapsed);
        this._htmlCanvasHandlers = ["onOpenSubgraph", "onCloseSubgraph"].map(event => [
            event, canvas.registerCallbackHandler(event, updateVisibility),
        ]);
    };
    node.htmlRefreshElement = function () {
        const canvas = this.graph?.getCanvas();
        if (!canvas?.canvas?.parentNode || !this.pos || !this.size) {
            if (this._el) setVisible(this._el, false);
            return;
        }
        this.htmlCreateElement();
        if (!this._el) return;
        setVisible(this._el, !this.flags.collapsed);
        if (this._renderedHtml !== this._html) {
            this._el_cont.innerHTML = this._html;
            this._renderedHtml = this._html;
        }
        const position = canvas.convertOffsetToCanvas(this.pos);
        const scale = canvas.ds.scale;
        const slotsHeight = this.getSlotsHeight();
        Object.assign(this._el.style, {
            left: position[0] + "px",
            top: (position[1] + slotsHeight * scale) + "px",
            width: Math.round(this.size[0] * scale) + "px",
            height: Math.max(0, Math.round((this.size[1] - slotsHeight) * scale)) + "px",
        });
    };
    node.setHtml = function (html) {
        this._html = html == null ? "" : String(html);
        this.htmlRefreshElement();
    };
    node.registerCallbackHandler("onConfigure", function () { this.refreshSlots(); });
    node.registerCallbackHandler("onDrawForeground", function () { this.htmlRefreshElement(); });
    node.registerCallbackHandler("onDrawCollapsed", function () { if (this._el) setVisible(this._el, false); });
    node.registerCallbackHandler("onRemoved", function () { this.htmlRemoveElement(); });
}

export class DOMSelector {

    static title = "DOMSelector";
    static def = {
        display_name: "Find Element",
        description: "Select the first element matching a CSS selector.",
        usage: "Wire a selector. The result is null when no element matches and false for invalid CSS.",
        search_aliases: ["query selector", "css selector", "get element"],
        inputs: [{ name: "selector", type: "string", tooltip: "A CSS selector, such as #title." }],
        outputs: [{ name: "result", type: "htmlelement", tooltip: "The first element that matches, or null." }],
        examples: ["The selector #title finds the element with the id title."],
    };

    constructor() {
        this.addInput("selector", "string");
        this.addOutput("result", "htmlelement");
        this.properties = { };
    }

    onExecute() {
        const selector = this.getInputData(0);
        let result = null;
        if (selector && globalThis.document) {
            try {
                result = document.querySelector(selector);
            } catch {
                result = false;
            }
        }
        this.setOutputData(0, result);
    }

}
LiteGraph.registerNodeType("html/dom_selector", DOMSelector);
// the jQuery nodes (never in a build) are folded into the html family; their selector maps here (offered, not automatic)
LiteGraph.registerNodeReplacement({
    old_type: "jquery/select", new_type: "html/dom_selector",
    inputs: { selector: "selector" }, outputs: { elements: "result" }, properties: { selector: null },
    reason: "the jQuery nodes were removed; html/dom_selector selects with a CSS selector",
});

export class HtmlNode {
    static inputProperties = { html: "html" };

    static title = "Html Node";
    static def = {
        display_name: "Show HTML",
        description: "Display trusted HTML inside a graph node.",
        usage: "Set or wire html. The element output exposes the preview container while the node is attached to a canvas.",
        search_aliases: ["html view", "embed", "web content"],
        properties: {
            html: { default: "", description: "The HTML while its input is not connected." },
        },
        inputs: [{ name: "html", type: "string,html", property: "html", widget: false, tooltip: "The HTML to show. Use only HTML you trust." }],
        outputs: [{ name: "element", type: "htmlelement", tooltip: "The element that holds the content." }],
        examples: ["The text <b>Hello</b> shows a bold word on the node."],
    };
    static size = [210, 130];

    constructor() {
        this.addInput("html", "string,html", {param_bind: true});
        this.addOutput("element", "htmlelement");
        this.properties = { html: "" }; // scale_content: false
        this._added = false;
        this._html = "";
        this.size = [210, 210/1.618];
    }
    refreshSlots() {
        try {
            this.setHtml?.(this.getInputOrProperty("html") || "");
        } catch (error) {
            LiteGraph.logDiagnostic("trace", "html/node_html", "Could not set HTML content", error);
            this.setHtml?.("");
        }
        this.setOutputData(0, this._el_cont ?? false);
    }
    onPropertyChanged(){
        this.refreshSlots();
    }
    onExecute() {
        this.refreshSlots();
    }
    onPostConstruct(){
        nodeEmpower_htmlElement(this);
    }
}
LiteGraph.registerNodeType("html/node_html", HtmlNode);

export class JsonViewerNode{
    static title = "Json View";
    static def = {
        display_name: "Show JSON",
        description: "Explore object values as a tree.",
        usage: "Connect a value and expand its entries. Keys and values are displayed as text, and max_depth limits nesting.",
        search_aliases: ["inspect object", "tree view"],
        properties: {
            html: { default: "", description: "Saved for old graphs." },
            collapsed: { default: false, description: "Start with all entries closed." },
            max_depth: { default: 3, description: "How many levels to show." },
        },
        inputs: [{ name: "value", type: 0, tooltip: "The value to show." }],
        outputs: [],
        examples: ["Connect the answer of an API to explore its fields."],
    };
    static size = [210, 130];
    constructor() {
        this.addInput("value", 0);
        this.properties = { html: "", collapsed: false, max_depth: 3 }; // scale_content: false
        this._added = false;
        this._html = "";
        this.size = [210, 210/1.618];
    }
    onPostConstruct(){
        nodeEmpower_htmlElement(this);
    }
    refreshSlots() {
        this.setHtml?.(htmlJsonViewerHelper(this.getInputData(0), this.properties.collapsed, this.properties.max_depth));
        this.setOutputData(0, this._el_cont ?? false);
    }
    onPropertyChanged(){
        this.refreshSlots();
    }
    onExecute() {
        this.refreshSlots();
    }
}
LiteGraph.registerNodeType("html/json_viewer", JsonViewerNode);
// Viewer markup is generated here. Graph data only contributes escaped text.
const jsonViewerEscapes = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
function escapeJsonViewerText(value) {
    return value.replace(/[&<>]/g, character => jsonViewerEscapes[character]);
}

function htmlJsonViewerHelper(value, expanded, maxDepth) {
    const depthLimit = Number.isFinite(Number(maxDepth)) ? LiteGraph.clamp(Number(maxDepth), 0, 12) : 3;
    let budget = 128;
    const path = new WeakSet();
    function item(key, text, type, children = "") {
        const label = '<div class="json__key">' + escapeJsonViewerText(key.slice(0, 256)) + '</div>';
        const content = escapeJsonViewerText(text);
        if (children) {
            const toggle = '<input type="checkbox" class="json__toggle"' + (expanded ? ' checked' : '') + '/>';
            return '<label class="json__item json__item--collapsible">' + toggle + label +
                '<div class="json__value json__value--type-' + type + '">' + content + '</div>' + children + '</label>';
        }
        return '<div class="json__item">' + label + '<div class="json__value json__value--' + type + '">' + content + '</div></div>';
    }

    function childrenOf(object, keys, depth) {
        let html = "";
        for (const key of keys) {
            if (budget <= 0) return html + item("…", "[MORE]", "string");
            const descriptor = Object.getOwnPropertyDescriptor(object, key);
            if (descriptor && "value" in descriptor) html += visit(key, descriptor.value, depth);
            else {
                budget--;
                html += item(key, "[ACCESSOR]", "string");
            }
        }
        return html;
    }

    function visit(key, entry, depth) {
        budget--;
        if (entry === null) return item(key, "[NULL]", "null");
        const type = typeof entry;
        if (type === "string") {
            const text = entry.length > 2048 ? entry.slice(0, 2048) + "…" : entry;
            return item(key, '"' + text + '"', type);
        }
        if (type === "function") return item(key, "[FUNCTION]", type);
        if (type !== "object") return item(key, String(entry), type);
        if (path.has(entry)) return item(key, "[OBJ_CYCLE]", type);
        path.add(entry);
        try {
            const keys = Object.keys(entry);
            const array = Array.isArray(entry);
            const summary = array ? "array [" + Object.getOwnPropertyDescriptor(entry, "length")?.value + "]" : "object {" + keys.length + "}";
            if (depth >= depthLimit) return item(key, summary + " [MAX_DEPTH]", type);
            return item(key, summary, type, childrenOf(entry, keys, depth + 1));
        } catch {
            return item(key, "[ERR]", type);
        } finally {
            path.delete(entry);
        }
    }

    let content = "";
    if (value != null && typeof value === "object") {
        try {
            path.add(value);
            content = childrenOf(value, Object.keys(value), 0);
        } catch {
            content = item("value", "[ERR]", "object");
        }
    } else if (value !== undefined) {
        content = visit("value", value, 0);
    }
    return '<div class="html__json">' + content + '</div>';
}

export class DOMSelectorAll {

    static title = "DOMSelectorAll";
    static def = {
        display_name: "Find All Elements",
        description: "Select all elements matching a CSS selector.",
        usage: "Wire a selector. A valid query returns a static NodeList. Invalid or missing selectors yield null.",
        search_aliases: ["query selector all", "css selector"],
        inputs: [{ name: "selector", type: "string", tooltip: "A CSS selector, such as .item." }],
        outputs: [{ name: "result", type: "array", tooltip: "The elements that match." }],
        examples: ["The selector p finds every paragraph of the page."],
    };

    constructor() {
        this.addInput("selector", "string");
        this.addOutput("result", "array");
        this.properties = { };
    }

    onExecute() {
        const selector = this.getInputData(0);
        let result = null;
        if (typeof selector === "string" && selector && globalThis.document) {
            try {
                result = document.querySelectorAll(selector);
            } catch { /* Invalid selectors have no result. */ }
        }
        this.setOutputData(0, result);
    }

}
LiteGraph.registerNodeType("html/dom_selector_all", DOMSelectorAll);


// DOM listener handles remain plain objects. Ownership stays outside the host element.
const htmlElementListeners = new WeakMap();

function htmlListenerNames(element) {
    return [...new Set(Array.from(htmlElementListeners.get(element) ?? [], subscription => subscription.handle.event))];
}

function updateHtmlListenerNames(element, removedOwner) {
    const owners = new Set(Array.from(htmlElementListeners.get(element) ?? [], subscription => subscription.owner));
    if (removedOwner) owners.add(removedOwner);
    const names = htmlListenerNames(element);
    for (const owner of owners) {
        if (owner.getInputData(0) === element) owner.setOutputData(4, names);
    }
}

function releaseHtmlListener(subscription) {
    const { handle, owner } = subscription;
    const records = htmlElementListeners.get(handle.element);
    if (!records?.delete(subscription)) return;
    if (!records.size) htmlElementListeners.delete(handle.element);
    owner._subscriptions.delete(subscription);
    handle.element.removeEventListener(handle.event, handle.function);
    if (owner.getOutputData(0) === handle) owner.setOutputData(0, null);
    updateHtmlListenerNames(handle.element, owner);
}

export class HtmlEventListener {
    static inputProperties = { eventType: "eventType" };

    static title = "HTML Listener";
    static def = {
        display_name: "Listen to Element",
        description: "Register a DOM event listener.",
        usage: "Connect element, set or wire eventType, then trigger add_listener. Read last_event and current_event when on_event fires.",
        search_aliases: ["click event", "dom event", "add event listener"],
        properties: {
            eventType: { default: "", description: "The kind of event, such as click." },
        },
        inputs: [
            { name: "element", type: "htmlelement", tooltip: "The element." },
            { name: "add_listener", type: LiteGraph.ACTION, tooltip: "Starts listening." },
        ],
        outputs: [
            { name: "listener", type: "htmlelement_listener", tooltip: "A handle for Stop Listening." },
            { name: "on_event", type: LiteGraph.EVENT, tooltip: "Fires on every event." },
            { name: "last_event", type: "", tooltip: "The latest event." },
            { name: "current_event", type: "", tooltip: "The event while on_event fires." },
            { name: "all_listeners", type: "[htmlelement_listener]", tooltip: "All handles made by this node." },
        ],
        examples: ["Find a button on the page, choose click and trigger add_listener: on_event fires on each click."],
    };

    constructor() {
        this.addInput("element", "htmlelement");
        this.addInput("add_listener", LiteGraph.ACTION);
        this.addOutput("listener", "htmlelement_listener");
        this.addOutput("on_event", LiteGraph.EVENT);
        this.addOutput("last_event", "");
        this.addOutput("current_event", "");
        this.addOutput("all_listeners", "[htmlelement_listener]");
        this.addProperty("eventType", "");
        this.addWidget("combo","eventType",this.properties["eventType"],"eventType",{values: ["click","dblclick", "mouseover","mousedown","mouseup","mousemove","mouseout","keydown","keyup","keypress","load","unload","mousewheel","contextmenu", "focus","change","blur","pointerdown","pointerup","pointermove","pointerover","pointerout","pointerenter","pointerleave","pointercancel","gotpointercapture","lostpointercapture", "touchstart","touchmove","touchend","touchcancel","submit","scroll","resize","hashchange"]});
        this._subscriptions = new Set();
        this.mode = LiteGraph.ON_EVENT; // was the undefined ON_ACTION, which left the node ALWAYS (B11)
    }

    onExecute(param, options) {
        if (this.mode === LiteGraph.ON_TRIGGER) {
            const action = this.id + "_action_exectoact_" + LiteGraph.uuidv4();
            this.onAction(action, param, options);
        } else {
            this.setOutputData(3, null);
        }
        const element = this.getInputData(0);
        this.setOutputData(4, typeof element?.addEventListener === "function" ? htmlListenerNames(element) : undefined);
    }

    onAction() {
        const element = this.getInputData(0);
        const event = this.getInputOrProperty("eventType");
        if (typeof element?.addEventListener !== "function" || typeof element.removeEventListener !== "function" ||
            typeof event !== "string" || !event) {
            this.setOutputData(0, null);
            return;
        }
        let records = htmlElementListeners.get(element);
        let subscription = records && Array.from(records).find(record => record.owner === this && record.handle.event === event);
        if (!subscription) {
            const listener = value => {
                if (!this._subscriptions.has(subscription)) return;
                this.setOutputData(2, value);
                this.setOutputData(3, value);
                this.triggerSlot(1);
            };
            element.addEventListener(event, listener);
            const handle = { element, function: listener, event };
            subscription = { handle, owner: this };
            if (!records) htmlElementListeners.set(element, records = new Set());
            records.add(subscription);
            this._subscriptions.add(subscription);
        }
        this.setOutputData(0, subscription.handle);
        updateHtmlListenerNames(element);
    }

    onRemoved() {
        for (const subscription of this._subscriptions) releaseHtmlListener(subscription);
    }

}
LiteGraph.registerNodeType("html/event_listener", HtmlEventListener);


export class HtmlEventListenerRemove {

    static title = "HTML Remove Listener";
    static def = {
        display_name: "Stop Listening",
        description: "Remove a DOM event listener by its handle.",
        usage: "Connect a listener handle and trigger remove_listener. Other registrations on the element stay in place.",
        search_aliases: ["remove event listener"],
        inputs: [
            { name: "listener", type: "htmlelement_listener", tooltip: "The handle from Listen to Element." },
            { name: "remove_listener", type: LiteGraph.ACTION, tooltip: "Stops listening." },
        ],
        outputs: [{ name: "result", type: "boolean", tooltip: "True when it worked." }],
        examples: ["Connect listener and trigger remove_listener when the element is no longer needed."],
    };

    constructor() {
        this.addInput("listener", "htmlelement_listener");
        this.addInput("remove_listener", LiteGraph.ACTION);
        this.addOutput("result","boolean");
        this.mode = LiteGraph.ON_EVENT; // was the undefined ON_ACTION, which left the node ALWAYS (B11)
    }

    onExecute(param, options) {
        // no code?
        if (this.mode == LiteGraph.ON_TRIGGER) {
            var action = this.id+"_action_exectoact_"+LiteGraph.uuidv4();
            this.onAction(action, param, options);
        }
    }

    onAction() {
        const handle = this.getInputData(0);
        const { element, function: listener, event } = handle ?? {};
        if (typeof element?.removeEventListener !== "function" || typeof listener !== "function" || !event) {
            this.setOutputData(0, false);
            return;
        }
        const records = htmlElementListeners.get(element);
        const subscription = records && Array.from(records).find(record =>
            record.handle.event === event && record.handle.function === listener);
        if (subscription) releaseHtmlListener(subscription);
        else element.removeEventListener(event, listener);
        this.setOutputData(0, true);
    }

}
LiteGraph.registerNodeType("html/event_listener_remove", HtmlEventListenerRemove);


function htmlUsesChecked(element) {
    return typeof element.checked === "boolean" &&
        (element.type === "checkbox" || element.type === "radio" || element.value === undefined);
}

export class HtmlValue {

    static title = "HTML GET Value";
    static def = {
        display_name: "Get Element Value",
        description: "Read a control value or an element’s text.",
        usage: "Connect an element. Checkboxes and radio buttons report their checked state.",
        search_aliases: ["read input", "form value", "text content"],
        inputs: [{ name: "element", type: "htmlelement", tooltip: "The element." }],
        outputs: [{ name: "result", type: "string", tooltip: "The value of a field, the state of a checkbox or the text of the element." }],
        examples: ["Find an input field and connect it to read what was typed."],
    };

    constructor() {
        this.addInput("element", "htmlelement");
        // this.addInput("get", LiteGraph.ACTION);
        this.addOutput("result","string");
        // this.mode = LiteGraph.ON_ACTION;
    }

    onExecute() {
        const element = this.getInputData(0);
        let value = false;
        if (element && typeof element === "object") {
            if (htmlUsesChecked(element)) value = element.checked;
            else if (element.value !== undefined) value = element.value;
            else if (element.textContent !== undefined) value = element.textContent;
            else value = "";
        }
        this.setOutputData(0, value);
    }

}
LiteGraph.registerNodeType("html/element_value", HtmlValue);


export class HtmlValueSet {
    static inputProperties = { value: "value" };

    static title = "HTML SET Value";
    static def = {
        display_name: "Set Element Value",
        description: "Set a control value or an element’s text.",
        usage: "Connect an element and set or wire value. Checkboxes and radio buttons use its boolean value.",
        search_aliases: ["write input", "change text"],
        properties: {
            value: { default: "", description: "The value while its input is not connected." },
        },
        inputs: [
            { name: "element", type: "htmlelement", tooltip: "The element." },
            { name: "value", type: "string", property: "value", widget: false, tooltip: "The new value." },
        ],
        outputs: [{ name: "result", type: "boolean", tooltip: "True when it worked." }],
        examples: ["Connect a heading and set value to Hello to change its text."],
    };

    constructor() {
        this.addInput("element", "htmlelement");
        // this.addInput("set", LiteGraph.ACTION);
        this.addInput("value", "string");
        this.addOutput("result","boolean");
        this.addProperty("value","");
        // this.mode = LiteGraph.ON_ACTION;
    }

    onExecute() {
        const element = this.getInputData(0);
        const value = this.getInputOrProperty("value");
        let applied = false;
        if (element && typeof element === "object" && value != null) {
            try {
                if (htmlUsesChecked(element)) {
                    element.checked = Boolean(value);
                    applied = true;
                } else if (element.value !== undefined) {
                    element.value = String(value);
                    applied = true;
                } else if (element.textContent !== undefined) {
                    element.textContent = String(value);
                    applied = true;
                }
            } catch {
                // Some controls, such as file inputs, reject programmatic values.
            }
        }
        this.setOutputData(0, applied);
    }

}
LiteGraph.registerNodeType("html/element_value_set", HtmlValueSet);


export class HtmlCreateElement {
    static inputProperties = { type: "type", content: "content", id: "id", class: "class" };

    static title = "HTML Create El";
    static def = {
        display_name: "Create Element",
        description: "Create a detached HTML element.",
        usage: "Set or wire type, content, id and class, then trigger create. Content is trusted HTML.",
        search_aliases: ["new element", "add div"],
        properties: {
            type: { default: "", description: "The tag while its input is not connected." },
            content: { default: "", description: "The HTML while its input is not connected." },
            id: { default: "", description: "The id while its input is not connected." },
            class: { default: "", description: "The CSS classes while their input is not connected." },
        },
        inputs: [
            { name: "create", type: LiteGraph.ACTION, tooltip: "Creates the element." },
            { name: "type", type: "string", property: "type", widget: false, tooltip: "The tag, such as div." },
            { name: "content", type: "html", property: "content", widget: false, tooltip: "The HTML inside it. Use only HTML you trust." },
            { name: "id", type: "string", property: "id", widget: false, tooltip: "Its id." },
            { name: "class", type: "string", property: "class", widget: false, tooltip: "Its CSS classes." },
        ],
        outputs: [{ name: "element", type: "htmlelement", tooltip: "The new element. It is not on the page yet." }],
        examples: ["Create a p with the content Hello, then place it with Append Element."],
    };

    constructor() {
        this.addInput("create", LiteGraph.ACTION);
        this.addInput("type", "string");
        this.addInput("content", "html");
        this.addInput("id", "string");
        this.addInput("class", "string");
        this.addOutput("element","htmlelement");
        this.addProperty("type", "");
        this.addProperty("content", "");
        this.addProperty("id", "");
        this.addProperty("class", "");
        this.addWidget("combo","type",this.properties["type"],"type",{values: ["div","a","span","input","form","br","hr","table","th","tr","td","h1","h2","h3","h4","h5","h6"]});
        this.mode = LiteGraph.ON_EVENT; // was the undefined ON_ACTION, which left the node ALWAYS (B11)
    }

    onExecute(param, options) {
        // no code?
        if (this.mode == LiteGraph.ON_TRIGGER) {
            var action = this.id+"_action_exectoact_"+LiteGraph.uuidv4();
            this.onAction(action, param, options);
        }
    }

    onAction() {
        const type = this.getInputOrProperty("type");
        let element = null;
        if (typeof type === "string" && type && globalThis.document) {
            try {
                const created = document.createElement(type);
                const id = this.getInputOrProperty("id");
                const className = this.getInputOrProperty("class");
                const content = this.getInputOrProperty("content");
                if (id) created.id = String(id);
                if (className) created.className = String(className);
                if (content != null) created.innerHTML = String(content);
                element = created;
            } catch {
                // An invalid tag name cannot create an element.
            }
        }
        this.setOutputData(0, element);
    }

}
LiteGraph.registerNodeType("html/create_element", HtmlCreateElement);


export class HtmlAppendChild {

    static title = "HTML Append Child";
    static def = {
        display_name: "Append Element",
        description: "Append an element to a DOM parent.",
        usage: "Connect parent and child, then trigger add. An invalid hierarchy returns false.",
        search_aliases: ["add to page", "insert element"],
        inputs: [
            { name: "parent", type: "htmlelement", tooltip: "The element to add to." },
            { name: "child", type: "htmlelement", tooltip: "The element to add." },
            { name: "add", type: LiteGraph.ACTION, tooltip: "Adds the element." },
        ],
        outputs: [{ name: "result", type: "", tooltip: "True when it worked." }],
        examples: ["Append a new paragraph to the body of the page to make it visible."],
    };

    constructor() {
        this.addInput("parent", "htmlelement");
        this.addInput("child", "htmlelement");
        this.addInput("add", LiteGraph.ACTION);
        this.addOutput("result","");
        this.mode = LiteGraph.ON_EVENT; // was the undefined ON_ACTION, which left the node ALWAYS (B11)
    }

    onExecute(param, options) {
        // no code?
        if (this.mode == LiteGraph.ON_TRIGGER) {
            var action = this.id+"_action_exectoact_"+LiteGraph.uuidv4();
            this.onAction(action, param, options);
        }
    }

    onAction() {
        const parent = this.getInputData(0);
        const child = this.getInputData(1);
        let result = null;
        if (child && typeof parent?.appendChild === "function") {
            try {
                result = Boolean(parent.appendChild(child));
            } catch {
                result = false;
            }
        }
        this.setOutputData(0, result);
    }

}
LiteGraph.registerNodeType("html/append_child", HtmlAppendChild);


export class HtmlRemoveElement {

    static title = "HTML Remove element";
    static def = {
        display_name: "Remove Element",
        description: "Detach an element from its DOM parent.",
        usage: "Connect element and trigger remove. The result is true when the element is detached from its parent.",
        search_aliases: ["delete element"],
        inputs: [
            { name: "element", type: "htmlelement", tooltip: "The element." },
            { name: "remove", type: LiteGraph.ACTION, tooltip: "Removes the element from the page." },
        ],
        outputs: [{ name: "result", type: "", tooltip: "True when it worked." }],
        examples: ["Remove a message after the user has read it."],
    };

    constructor() {
        this.addInput("element", "htmlelement");
        this.addInput("remove", LiteGraph.ACTION);
        this.addOutput("result","");
        this.mode = LiteGraph.ON_EVENT; // was the undefined ON_ACTION, which left the node ALWAYS (B11)
    }

    onExecute(param, options) {
        // no code?
        if (this.mode == LiteGraph.ON_TRIGGER) {
            var action = this.id+"_action_exectoact_"+LiteGraph.uuidv4();
            this.onAction(action, param, options);
        }
    }

    onAction() {
        const element = this.getInputData(0);
        let result = null;
        if (typeof element?.remove === "function") {
            const parent = element.parentNode;
            element.remove();
            result = !!parent && element.parentNode !== parent;
        }
        this.setOutputData(0, result);
    }

}
LiteGraph.registerNodeType("html/remove_element", HtmlRemoveElement);


export class HtmlElementStyle {
    static inputProperties = { cssProperty: "cssProperty", cssValue: "cssValue" };

    static title = "HTML Css";
    static def = {
        display_name: "Set Element Style",
        description: "Apply an inline CSS property to an element.",
        usage: "Set or wire cssProperty and cssValue, then trigger apply. CSS names and custom properties use the native style API.",
        search_aliases: ["css", "style", "color element"],
        properties: {
            cssProperty: { default: "", description: "The name while its input is not connected." },
            cssValue: { default: "", description: "The value while its input is not connected." },
        },
        inputs: [
            { name: "element", type: "htmlelement", tooltip: "The element." },
            { name: "apply", type: LiteGraph.ACTION, tooltip: "Applies the style." },
            { name: "cssProperty", type: "string", property: "cssProperty", widget: false, optional: true, tooltip: "The name of the CSS property." },
            { name: "cssValue", type: "", property: "cssValue", widget: false, optional: true, tooltip: "Its value." },
        ],
        outputs: [
            { name: "result", type: "", tooltip: "True when it worked." },
            { name: "some output", type: 0, optional: true, tooltip: "Not used. Kept for old graphs." },
        ],
        examples: ["Set cssProperty to color and cssValue to red, then trigger apply."],
    };

    constructor() {
        this.addInput("element", "htmlelement");
        this.addInput("apply", LiteGraph.ACTION);
        this.addProperty("cssProperty", "");
        this.addProperty("cssValue", "");
        this.addOutput("result","");
        this.mode = LiteGraph.ON_EVENT; // was the undefined ON_ACTION, which left the node ALWAYS (B11)
    }

    static commonProperties = [{"property": "box-decoration-break","values": null},{"property": "hyphens","values": null},{"property": "line-break","values": null},{"property": "overflow-wrap","values": null},{"property": "text-combine-upright","values": null},{"property": "text-underline-position","values": null},{"property": "@font-feature-values","values": null},{"property": "font-feature-settings","values": null},{"property": "font-kerning","values": null},{"property": "font-language-override","values": null},{"property": "font-synthesis","values": null},{"property": "font-variant-alternates","values": null},{"property": "font-variant-caps","values": null},{"property": "font-variant-east-asian","values": null},{"property": "font-variant-ligatures","values": null},{"property": "font-variant-numeric","values": null},{"property": "font-variant-position","values": null},{"property": "text-orientation","values": null},{"property": "text-combine-upright","values": null},{"property": "writing-mode","values": null},{"property": "ime-mode","values": null},{"property": "break-after","values": null},{"property": "break-before","values": null},{"property": "break-inside","values": null},{"property": "widows","values": null},{"property": "orphans","values": null},{"property": "marks","values": null},{"property": "image-orientation","values": null},{"property": "image-rendering","values": null},{"property": "image-resolution","values": null},{"property": "object-fit","values": null},{"property": "object-position","values": null},{"property": "mask","values": null},{"property": "mask-type","values": null},{"property": "mark","values": null},{"property": "mark-after","values": null},{"property": "mark-before","values": null},{"property": "phonemes","values": null},{"property": "rest","values": null},{"property": "rest-after","values": null},{"property": "rest-before","values": null},{"property": "voice-balance","values": null},{"property": "voice-duration","values": null},{"property": "voice-pitch","values": null},{"property": "voice-pitch-range","values": null},{"property": "voice-rate","values": null},{"property": "voice-stress","values": null},{"property": "voice-volume","values": null},{"property": "marquee-direction","values": null},{"property": "marquee-play-count","values": null},{"property": "marquee-speed","values": null},{"property": "marquee-style","values": null},{"property": "color","values": ["color","initial","inherit"]},{"property": "opacity","values": ["number","initial","inherit"]},{"property": "background-position","values": ["left top\r\n      left center\r\n      left bottom\r\n      right top\r\n      right center\r\n      right bottom\r\n      center top\r\n      center center\r\n      center bottom","x% y%","xpos ypos","initial","inherit"]},{"property": "background-image","values": ["url('URL')","none","initial","inherit"]},{"property": "background-color","values": ["color","transparent","initial","inherit"]},{"property": "border","values": ["border-width","border-style","border-color","initial","inherit"]},{"property": "word-wrap","values": ["normal","break-word","initial","inherit"]},{"property": "direction","values": ["ltr","rtl","initial","inherit"]},{"property": "unicode-bidi","values": ["normal","embed","bidi-override","initial","inherit"]},{"property": "font-size","values": ["medium","xx-small","x-small","small","large","x-large","xx-large","smaller","larger","length","%","initial","inherit"]},{"property": "text-decoration-line","values": ["none","underline","overline","line-through","initial","inherit"]},{"property": "border-collapse","values": ["separate","collapse","initial","inherit"]},{"property": "background-size","values": ["auto","length","percentage"," cover"," contain","initial","inherit"]},{"property": "list-style-type","values": ["disc","armenian","circle","cjk-ideographic","decimal","decimal-leading-zero","georgian","hebrew","hiragana","hiragana-iroha","katakana","katakana-iroha","lower-alpha","lower-greek","lower-latin","lower-roman","none","square","upper-alpha","upper-latin","upper-roman","initial","inherit"]},{"property": "@keyframes","values": ["animationname","keyframes-selector","css-styles"]},{"property": "border-top-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "background-blend-mode","values": ["normal","multiply","screen","overlay","darken","lighten","color-dodge","saturation","color","luminosity"]},{"property": "background-repeat","values": ["repeat","repeat-x","repeat-y","no-repeat","initial","inherit"]},{"property": "background-clip","values": ["border-box","padding-box","content-box","initial","inherit"]},{"property": "animation-direction","values": ["normal","reverse","alternate","alternate-reverse","initial","inherit"]},{"property": "animation-duration","values": ["time","initial","inherit"]},{"property": "counter-reset","values": ["none","name","number","initial","inherit"]},{"property": "padding-left","values": ["length","%","initial","inherit"]},{"property": "border-bottom-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "list-style","values": ["list-style-type","list-style-position","list-style-image","initial","inherit"]},{"property": "counter-increment","values": ["none","id number","initial","inherit"]},{"property": "align-self","values": ["auto","stretch","center","flex-start","flex-end","baseline","initial","inherit"]},{"property": "min-height","values": ["length","%","initial","inherit"]},{"property": "visibility","values": ["visible","hidden","collapse","initial","inherit"]},{"property": "max-height","values": ["none","length","%","initial","inherit"]},{"property": "position","values": ["static","absolute","fixed","relative","initial","inherit"]},{"property": "border-left-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "border-image-outset","values": ["length"," number","initial","inherit"]},{"property": "overflow-x","values": ["visible","hidden","scroll","auto","initial","inherit"]},{"property": "border-left-color","values": ["color","transparent","initial","inherit"]},{"property": "quotes","values": ["none","string string string string","initial","inherit","","\"","'","‹","›","«","»","‘","’","“","”","„"]},{"property": "perspective-origin","values": ["x-axis","y-axis","initial","inherit"]},{"property": "flex","values": ["flex-grow","flex-shrink","flex-basis","auto","initial","none","inherit"]},{"property": "border-image","values": [" border-image-source"," border-image-slice"," border-image-width"," border-image-outset"," border-image-repeat","initial","inherit"]},{"property": "animation-delay","values": ["time","initial","inherit"]},{"property": "border-color","values": ["color","transparent","initial","inherit"]},{"property": "clear","values": ["none","left","right","both","initial","inherit"]},{"property": "border-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "overflow\r\n    ","values": ["visible","hidden","scroll","auto","initial","inherit"]},{"property": "column-rule-color","values": [" color","initial","inherit"]},{"property": "border-right-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "border-image-source","values": [" none"," image","initial","inherit"]},{"property": "background-attachment","values": ["scroll","fixed","local","initial","inherit"]},{"property": "border-right","values": ["border-right-width","border-right-style","border-right-color","initial","inherit"]},{"property": "margin-right","values": ["length","%","auto","initial","inherit"]},{"property": "border-bottom","values": ["border-bottom-width","border-bottom-style","border-bottom-color","initial","inherit"]},{"property": "border-right-color","values": ["color","transparent","initial","inherit"]},{"property": "margin-top","values": ["length","%","auto","initial","inherit"]},{"property": "border-radius","values": ["length","%","initial","inherit"]},{"property": "max-width","values": ["none","length","%","initial","inherit"]},{"property": "min-width","values": ["length","%","initial","inherit"]},{"property": "z-index","values": ["auto","number","initial","inherit"]},{"property": "border-bottom-left-radius","values": ["length","%","initial","inherit"]},{"property": "text-transform","values": ["none","capitalize","uppercase","lowercase","initial","inherit"]},{"property": "text-indent","values": ["length","%","initial","inherit"]},{"property": "text-justify","values": ["auto","inter-word","inter-ideograph","inter-cluster","distribute","kashida","trim","none","initial","inherit"]},{"property": "text-align","values": ["left","right","center","justify","initial","inherit"]},{"property": "border-bottom-color","values": ["color","transparent","initial","inherit"]},{"property": "background","values": ["background-color","background-image","background-position","background-size","background-repeat","background-origin","background-clip","background-attachment","initial","inherit"]},{"property": "letter-spacing","values": ["normal","length","initial","inherit"]},{"property": "align-items","values": ["stretch","center","flex-start","flex-end","baseline","initial","inherit"]},{"property": "tab-size","values": ["number","length","initial","inherit"]},{"property": "flex-wrap","values": ["nowrap","wrap","wrap-reverse","initial","inherit"]},{"property": "flex-direction","values": ["row","row-reverse","column","column-reverse","initial","inherit"]},{"property": "flex-basis","values": ["number","auto","initial","inherit"]},{"property": "flex-shrink","values": ["number","initial","inherit"]},{"property": "bottom","values": ["auto","length","%","initial","inherit"]},{"property": "clip","values": ["auto","shape","initial","inherit"]},{"property": "flex-grow","values": ["number","initial","inherit"]},{"property": "font","values": ["font-style","font-variant","font-weight","font-size/line-height","font-family","caption","icon","menu","message-box","small-caption","status-bar","initial","inherit"]},{"property": "margin-left","values": ["length","%","auto","initial","inherit"]},{"property": "text-decoration-color","values": ["color","initial","inherit"]},{"property": "border-bottom-right-radius","values": ["length","%","initial","inherit"]},{"property": "list-style-position","values": ["inside","outside","initial","inherit"]},{"property": "top","values": ["auto","length","%","initial","inherit"]},{"property": "right","values": ["auto","length","%","initial","inherit"]},{"property": "background-origin","values": ["padding-box","border-box","content-box","initial","inherit"]},{"property": "table-layout","values": ["auto","fixed","initial","inherit"]},{"property": "margin-bottom","values": ["length","%","auto","initial","inherit"]},{"property": "padding-bottom","values": ["length","%","initial","inherit"]},{"property": "border-image-slice","values": [" number"," %"," fill","initial","inherit"]},{"property": "flex-flow","values": ["flex-direction","flex-wrap","initial","inherit"]},{"property": "float","values": ["none","left","right","initial","inherit"]},{"property": "vertical-align","values": ["baseline","length","%","sub","super","top","text-top","middle","bottom","text-bottom","initial","inherit"]},{"property": "padding-right","values": ["length","%","initial","inherit"]},{"property": "width","values": ["auto","length","%","initial","inherit"]},{"property": "align-content","values": ["stretch","center","flex-start","flex-end","space-between","space-around","initial","inherit"]},{"property": "padding","values": ["length","%","initial","inherit"]},{"property": "hanging-punctuation","values": ["none","first","last","allow-end","force-end","initial","inherit"]},{"property": "border-bottom-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "border-left-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "text-align-last","values": ["auto","left","right","center","justify","start","end","initial","inherit"]},{"property": "order","values": ["number","initial","inherit"]},{"property": "border-top-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "border-top-color","values": ["color","transparent","initial","inherit"]},{"property": "display","values": ["inline","block","flex","inline-block","inline-flex","inline-table","list-item","run-in","table","table-caption","\r\n      table-column-group","table-header-group","table-footer-group","table-row-group","table-cell","table-column","table-row","none","initial","inherit"]},{"property": "left","values": ["auto","length","%","initial","inherit"]},{"property": "border-top-left-radius","values": ["length","%","initial","inherit"]},{"property": "margin","values": ["length","%","auto","initial","inherit"]},{"property": "border-image-repeat","values": [" stretch"," repeat"," round","space","initial","inherit"]},{"property": "box-shadow","values": ["none","h-shadow","v-shadow","blur","spread","color","inset","initial","inherit"]},{"property": "border-top-right-radius","values": ["length","%","initial","inherit"]},{"property": "text-decoration-style","values": ["solid","double","dotted","dashed","wavy","initial","inherit"]},{"property": "height","values": ["auto","length","%","initial","inherit"]},{"property": "border-right-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "border-left","values": ["border-left-width","border-left-style","border-left-color","initial","inherit"]},{"property": "border-image-width","values": ["length","number","%","auto","initial","inherit"]},{"property": "font-family","values": ["family-name\r\n      generic-family","initial","inherit"]},{"property": "border-top","values": ["border-top-width","border-top-style","border-top-color","initial","inherit"]},{"property": "empty-cells","values": ["show","hide","initial","inherit"]},{"property": "justify-content","values": ["flex-start","flex-end","center","space-between","space-around","initial","inherit"]},{"property": "text-shadow","values": ["h-shadow","v-shadow","blur-radius","color","none","initial","inherit"]},{"property": "overflow-y","values": ["visible","hidden","scroll","auto","initial","inherit"]},{"property": "padding-top","values": ["length","%","initial","inherit"]},{"property": "border-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "border-spacing","values": ["length length","initial","inherit"]},{"property": "word-break","values": ["normal","break-all","keep-all ","initial","inherit"]},{"property": "@font-face","values": ["font-family","src","font-stretch","font-style","font-weight","unicode-range"]},{"property": "text-decoration","values": ["none","underline","overline","line-through","initial","inherit"]},{"property": "white-space","values": ["normal","nowrap","pre","pre-line","pre-wrap","initial","inherit"]},{"property": "font-size-adjust","values": ["number","none","initial","inherit"]},{"property": "font-style","values": ["normal","italic","oblique","initial","inherit"]},{"property": "line-height","values": ["normal","number","length","%","initial","inherit"]},{"property": "font-weight","values": ["normal","bold","bolder","lighter","100\r\n      200\r\n      300\r\n      400\r\n      500\r\n      600\r\n      700\r\n      800\r\n      900","initial","inherit"]},{"property": "word-spacing","values": ["normal","length","initial","inherit"]},{"property": "page-break-after","values": ["auto","always","avoid","left","right","initial","inherit"]},{"property": "outline-color","values": ["invert","color","initial","inherit"]},{"property": "column-gap","values": ["length","normal","initial","inherit"]},{"property": "column-rule","values": [" column-rule-width"," column-rule-style"," column-rule-color","initial","inherit"]},{"property": "columns","values": ["auto","column-width","column-count","initial","inherit"]},{"property": "column-rule-style","values": [" none"," hidden"," dotted"," dashed"," solid"," double"," groove"," ridge"," inset"," outset","initial","inherit"]},{"property": "font-variant","values": ["normal","small-caps","initial","inherit"]},{"property": "column-rule-width","values": [" medium"," thin"," thick"," length","initial","inherit"]},{"property": "cursor","values": ["alias","all-scroll","auto","cell","context-menu","col-resize","copy","crosshair","default","e-resize","ew-resize","grab","grabbing","help","move","n-resize","ne-resize","nesw-resize","ns-resize","nw-resize","nwse-resize","no-drop","none","not-allowed","pointer","progress","row-resize","s-resize","se-resize","sw-resize","text","URL","vertical-text","w-resize","wait","zoom-in","zoom-out","initial","inherit"]},{"property": "column-fill","values": ["balance","auto","initial","inherit"]},{"property": "animation-fill-mode","values": ["none","forwards","backwards","both","initial","inherit"]},{"property": "nav-left","values": ["auto","id","target-name","initial","inherit"]},{"property": "outline-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "nav-right","values": ["auto","id","target-name","initial","inherit"]},{"property": "nav-up","values": ["auto","id","target-name","initial","inherit"]},{"property": "nav-down","values": ["auto","id","target-name","initial","inherit"]},{"property": "outline","values": ["outline-color","outline-style","outline-width","initial","inherit"]},{"property": "animation","values": ["animation-name","animation-duration","\r\n\tanimation-timing-function","animation-delay","\r\n\tanimation-iteration-count","animation-direction","animation-fill-mode","animation-play-state","initial","inherit"]},{"property": "nav-index","values": ["auto","number","initial","inherit"]},{"property": "font-stretch","values": ["ultra-condensed","extra-condensed","condensed","semi-condensed","normal","semi-expanded","expanded","extra-expanded","ultra-expanded","initial","inherit"]},{"property": "list-style-image","values": ["none","url","initial","inherit"]},{"property": "transition-duration","values": ["time","initial","inherit"]},{"property": "perspective","values": ["length","none","initial","inherit"]},{"property": "animation-play-state","values": ["paused","running","initial","inherit"]},{"property": "backface-visibility","values": ["visible","hidden","initial","inherit"]},{"property": "column-count","values": ["number","auto","initial","inherit"]},{"property": "transition-delay","values": ["time","initial","inherit"]},{"property": "transform","values": ["none","matrix(n,n,n,n,n,n)","matrix3d\r\n\t(n,n,n,n,n,n,n,n,n,n,n,n,n,n,n,n)","translate(x,y)","translate3d(x,y,z)","translateX(x)","translateY(y)","translateZ(z)","scale(x,y)","scale3d(x,y,z)","scaleX(x)","scaleY(y)","scaleZ(z)","rotate(angle)","rotate3d(x,y,z,angle)","rotateX(angle)","rotateY(angle)","rotateZ(angle)","skew(x-angle,y-angle)","skewX(angle)","skewY(angle)","perspective(n)","initial","inherit"]},{"property": "resize","values": [" none"," both"," horizontal"," vertical","initial","inherit"]},{"property": "text-overflow","values": ["clip","ellipsis","string","initial","inherit"]},{"property": "caption-side","values": ["top","bottom","initial","inherit"]},{"property": "filter","values": ["none","blur(px)","brightness(%)","contrast(%)","drop-shadow(h-shadow v-shadow blur spread color)","grayscale(%)","hue-rotate(deg)","invert(%)","opacity(%)","saturate(%)","sepia(%)","url()","initial","inherit"]},{"property": "content","values": ["normal","none","counter","attr(attribute)","string","open-quote","close-quote","no-open-quote","no-close-quote","url(url)","initial","inherit"]},{"property": "transition-timing-function","values": ["ease","linear","ease-in","ease-out","ease-in-out","cubic-bezier(n,n,n,n)","initial","inherit"]},{"property": "box-sizing","values": [" content-box"," border-box","initial","inherit"]},{"property": "page-break-before","values": ["auto","always","avoid","left","right","initial","inherit"]},{"property": "animation-timing-function","values": ["linear","ease","ease-in","ease-out","ease-in-out","cubic-bezier(n,n,n,n)","initial","inherit"]},{"property": "outline-offset","values": [" length","initial","inherit"]},{"property": "column-width","values": ["auto","length","initial","inherit"]},{"property": "outline-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "transform-origin","values": ["x-axis","y-axis","z-axis","initial","inherit"]},{"property": "transform-style","values": ["flat","preserve-3d","initial","inherit"]},{"property": "transition","values": ["transition-property","transition-duration","transition-timing-function","transition-delay","initial","inherit"]},{"property": "page-break-inside","values": ["auto","avoid","initial","inherit"]},{"property": "column-span","values": ["1","all","initial","inherit"]},{"property": "transition-property","values": ["none","all","property","initial","inherit"]},{"property": "animation-iteration-count","values": ["number","infinite","initial","inherit"]},{"property": "animation-name","values": ["keyframename","none","initial","inherit"]}][{"property": "box-decoration-break","values": null},{"property": "hyphens","values": null},{"property": "line-break","values": null},{"property": "overflow-wrap","values": null},{"property": "text-combine-upright","values": null},{"property": "text-underline-position","values": null},{"property": "@font-feature-values","values": null},{"property": "font-feature-settings","values": null},{"property": "font-kerning","values": null},{"property": "font-language-override","values": null},{"property": "font-synthesis","values": null},{"property": "font-variant-alternates","values": null},{"property": "font-variant-caps","values": null},{"property": "font-variant-east-asian","values": null},{"property": "font-variant-ligatures","values": null},{"property": "font-variant-numeric","values": null},{"property": "font-variant-position","values": null},{"property": "text-orientation","values": null},{"property": "text-combine-upright","values": null},{"property": "writing-mode","values": null},{"property": "ime-mode","values": null},{"property": "break-after","values": null},{"property": "break-before","values": null},{"property": "break-inside","values": null},{"property": "widows","values": null},{"property": "orphans","values": null},{"property": "marks","values": null},{"property": "image-orientation","values": null},{"property": "image-rendering","values": null},{"property": "image-resolution","values": null},{"property": "object-fit","values": null},{"property": "object-position","values": null},{"property": "mask","values": null},{"property": "mask-type","values": null},{"property": "mark","values": null},{"property": "mark-after","values": null},{"property": "mark-before","values": null},{"property": "phonemes","values": null},{"property": "rest","values": null},{"property": "rest-after","values": null},{"property": "rest-before","values": null},{"property": "voice-balance","values": null},{"property": "voice-duration","values": null},{"property": "voice-pitch","values": null},{"property": "voice-pitch-range","values": null},{"property": "voice-rate","values": null},{"property": "voice-stress","values": null},{"property": "voice-volume","values": null},{"property": "marquee-direction","values": null},{"property": "marquee-play-count","values": null},{"property": "marquee-speed","values": null},{"property": "marquee-style","values": null},{"property": "color","values": ["color","initial","inherit"]},{"property": "opacity","values": ["number","initial","inherit"]},{"property": "background-position","values": ["left top\r\n      left center\r\n      left bottom\r\n      right top\r\n      right center\r\n      right bottom\r\n      center top\r\n      center center\r\n      center bottom","x% y%","xpos ypos","initial","inherit"]},{"property": "background-image","values": ["url('URL')","none","initial","inherit"]},{"property": "background-color","values": ["color","transparent","initial","inherit"]},{"property": "border","values": ["border-width","border-style","border-color","initial","inherit"]},{"property": "word-wrap","values": ["normal","break-word","initial","inherit"]},{"property": "direction","values": ["ltr","rtl","initial","inherit"]},{"property": "unicode-bidi","values": ["normal","embed","bidi-override","initial","inherit"]},{"property": "font-size","values": ["medium","xx-small","x-small","small","large","x-large","xx-large","smaller","larger","length","%","initial","inherit"]},{"property": "text-decoration-line","values": ["none","underline","overline","line-through","initial","inherit"]},{"property": "border-collapse","values": ["separate","collapse","initial","inherit"]},{"property": "background-size","values": ["auto","length","percentage"," cover"," contain","initial","inherit"]},{"property": "list-style-type","values": ["disc","armenian","circle","cjk-ideographic","decimal","decimal-leading-zero","georgian","hebrew","hiragana","hiragana-iroha","katakana","katakana-iroha","lower-alpha","lower-greek","lower-latin","lower-roman","none","square","upper-alpha","upper-latin","upper-roman","initial","inherit"]},{"property": "@keyframes","values": ["animationname","keyframes-selector","css-styles"]},{"property": "border-top-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "background-blend-mode","values": ["normal","multiply","screen","overlay","darken","lighten","color-dodge","saturation","color","luminosity"]},{"property": "background-repeat","values": ["repeat","repeat-x","repeat-y","no-repeat","initial","inherit"]},{"property": "background-clip","values": ["border-box","padding-box","content-box","initial","inherit"]},{"property": "animation-direction","values": ["normal","reverse","alternate","alternate-reverse","initial","inherit"]},{"property": "animation-duration","values": ["time","initial","inherit"]},{"property": "counter-reset","values": ["none","name","number","initial","inherit"]},{"property": "padding-left","values": ["length","%","initial","inherit"]},{"property": "border-bottom-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "list-style","values": ["list-style-type","list-style-position","list-style-image","initial","inherit"]},{"property": "counter-increment","values": ["none","id number","initial","inherit"]},{"property": "align-self","values": ["auto","stretch","center","flex-start","flex-end","baseline","initial","inherit"]},{"property": "min-height","values": ["length","%","initial","inherit"]},{"property": "visibility","values": ["visible","hidden","collapse","initial","inherit"]},{"property": "max-height","values": ["none","length","%","initial","inherit"]},{"property": "position","values": ["static","absolute","fixed","relative","initial","inherit"]},{"property": "border-left-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "border-image-outset","values": ["length"," number","initial","inherit"]},{"property": "overflow-x","values": ["visible","hidden","scroll","auto","initial","inherit"]},{"property": "border-left-color","values": ["color","transparent","initial","inherit"]},{"property": "quotes","values": ["none","string string string string","initial","inherit","","\"","'","‹","›","«","»","‘","’","“","”","„"]},{"property": "perspective-origin","values": ["x-axis","y-axis","initial","inherit"]},{"property": "flex","values": ["flex-grow","flex-shrink","flex-basis","auto","initial","none","inherit"]},{"property": "border-image","values": [" border-image-source"," border-image-slice"," border-image-width"," border-image-outset"," border-image-repeat","initial","inherit"]},{"property": "animation-delay","values": ["time","initial","inherit"]},{"property": "border-color","values": ["color","transparent","initial","inherit"]},{"property": "clear","values": ["none","left","right","both","initial","inherit"]},{"property": "border-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "overflow\r\n    ","values": ["visible","hidden","scroll","auto","initial","inherit"]},{"property": "column-rule-color","values": [" color","initial","inherit"]},{"property": "border-right-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "border-image-source","values": [" none"," image","initial","inherit"]},{"property": "background-attachment","values": ["scroll","fixed","local","initial","inherit"]},{"property": "border-right","values": ["border-right-width","border-right-style","border-right-color","initial","inherit"]},{"property": "margin-right","values": ["length","%","auto","initial","inherit"]},{"property": "border-bottom","values": ["border-bottom-width","border-bottom-style","border-bottom-color","initial","inherit"]},{"property": "border-right-color","values": ["color","transparent","initial","inherit"]},{"property": "margin-top","values": ["length","%","auto","initial","inherit"]},{"property": "border-radius","values": ["length","%","initial","inherit"]},{"property": "max-width","values": ["none","length","%","initial","inherit"]},{"property": "min-width","values": ["length","%","initial","inherit"]},{"property": "z-index","values": ["auto","number","initial","inherit"]},{"property": "border-bottom-left-radius","values": ["length","%","initial","inherit"]},{"property": "text-transform","values": ["none","capitalize","uppercase","lowercase","initial","inherit"]},{"property": "text-indent","values": ["length","%","initial","inherit"]},{"property": "text-justify","values": ["auto","inter-word","inter-ideograph","inter-cluster","distribute","kashida","trim","none","initial","inherit"]},{"property": "text-align","values": ["left","right","center","justify","initial","inherit"]},{"property": "border-bottom-color","values": ["color","transparent","initial","inherit"]},{"property": "background","values": ["background-color","background-image","background-position","background-size","background-repeat","background-origin","background-clip","background-attachment","initial","inherit"]},{"property": "letter-spacing","values": ["normal","length","initial","inherit"]},{"property": "align-items","values": ["stretch","center","flex-start","flex-end","baseline","initial","inherit"]},{"property": "tab-size","values": ["number","length","initial","inherit"]},{"property": "flex-wrap","values": ["nowrap","wrap","wrap-reverse","initial","inherit"]},{"property": "flex-direction","values": ["row","row-reverse","column","column-reverse","initial","inherit"]},{"property": "flex-basis","values": ["number","auto","initial","inherit"]},{"property": "flex-shrink","values": ["number","initial","inherit"]},{"property": "bottom","values": ["auto","length","%","initial","inherit"]},{"property": "clip","values": ["auto","shape","initial","inherit"]},{"property": "flex-grow","values": ["number","initial","inherit"]},{"property": "font","values": ["font-style","font-variant","font-weight","font-size/line-height","font-family","caption","icon","menu","message-box","small-caption","status-bar","initial","inherit"]},{"property": "margin-left","values": ["length","%","auto","initial","inherit"]},{"property": "text-decoration-color","values": ["color","initial","inherit"]},{"property": "border-bottom-right-radius","values": ["length","%","initial","inherit"]},{"property": "list-style-position","values": ["inside","outside","initial","inherit"]},{"property": "top","values": ["auto","length","%","initial","inherit"]},{"property": "right","values": ["auto","length","%","initial","inherit"]},{"property": "background-origin","values": ["padding-box","border-box","content-box","initial","inherit"]},{"property": "table-layout","values": ["auto","fixed","initial","inherit"]},{"property": "margin-bottom","values": ["length","%","auto","initial","inherit"]},{"property": "padding-bottom","values": ["length","%","initial","inherit"]},{"property": "border-image-slice","values": [" number"," %"," fill","initial","inherit"]},{"property": "flex-flow","values": ["flex-direction","flex-wrap","initial","inherit"]},{"property": "float","values": ["none","left","right","initial","inherit"]},{"property": "vertical-align","values": ["baseline","length","%","sub","super","top","text-top","middle","bottom","text-bottom","initial","inherit"]},{"property": "padding-right","values": ["length","%","initial","inherit"]},{"property": "width","values": ["auto","length","%","initial","inherit"]},{"property": "align-content","values": ["stretch","center","flex-start","flex-end","space-between","space-around","initial","inherit"]},{"property": "padding","values": ["length","%","initial","inherit"]},{"property": "hanging-punctuation","values": ["none","first","last","allow-end","force-end","initial","inherit"]},{"property": "border-bottom-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "border-left-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "text-align-last","values": ["auto","left","right","center","justify","start","end","initial","inherit"]},{"property": "order","values": ["number","initial","inherit"]},{"property": "border-top-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "border-top-color","values": ["color","transparent","initial","inherit"]},{"property": "display","values": ["inline","block","flex","inline-block","inline-flex","inline-table","list-item","run-in","table","table-caption","\r\n      table-column-group","table-header-group","table-footer-group","table-row-group","table-cell","table-column","table-row","none","initial","inherit"]},{"property": "left","values": ["auto","length","%","initial","inherit"]},{"property": "border-top-left-radius","values": ["length","%","initial","inherit"]},{"property": "margin","values": ["length","%","auto","initial","inherit"]},{"property": "border-image-repeat","values": [" stretch"," repeat"," round","space","initial","inherit"]},{"property": "box-shadow","values": ["none","h-shadow","v-shadow","blur","spread","color","inset","initial","inherit"]},{"property": "border-top-right-radius","values": ["length","%","initial","inherit"]},{"property": "text-decoration-style","values": ["solid","double","dotted","dashed","wavy","initial","inherit"]},{"property": "height","values": ["auto","length","%","initial","inherit"]},{"property": "border-right-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "border-left","values": ["border-left-width","border-left-style","border-left-color","initial","inherit"]},{"property": "border-image-width","values": ["length","number","%","auto","initial","inherit"]},{"property": "font-family","values": ["family-name\r\n      generic-family","initial","inherit"]},{"property": "border-top","values": ["border-top-width","border-top-style","border-top-color","initial","inherit"]},{"property": "empty-cells","values": ["show","hide","initial","inherit"]},{"property": "justify-content","values": ["flex-start","flex-end","center","space-between","space-around","initial","inherit"]},{"property": "text-shadow","values": ["h-shadow","v-shadow","blur-radius","color","none","initial","inherit"]},{"property": "overflow-y","values": ["visible","hidden","scroll","auto","initial","inherit"]},{"property": "padding-top","values": ["length","%","initial","inherit"]},{"property": "border-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "border-spacing","values": ["length length","initial","inherit"]},{"property": "word-break","values": ["normal","break-all","keep-all ","initial","inherit"]},{"property": "@font-face","values": ["font-family","src","font-stretch","font-style","font-weight","unicode-range"]},{"property": "text-decoration","values": ["none","underline","overline","line-through","initial","inherit"]},{"property": "white-space","values": ["normal","nowrap","pre","pre-line","pre-wrap","initial","inherit"]},{"property": "font-size-adjust","values": ["number","none","initial","inherit"]},{"property": "font-style","values": ["normal","italic","oblique","initial","inherit"]},{"property": "line-height","values": ["normal","number","length","%","initial","inherit"]},{"property": "font-weight","values": ["normal","bold","bolder","lighter","100\r\n      200\r\n      300\r\n      400\r\n      500\r\n      600\r\n      700\r\n      800\r\n      900","initial","inherit"]},{"property": "word-spacing","values": ["normal","length","initial","inherit"]},{"property": "page-break-after","values": ["auto","always","avoid","left","right","initial","inherit"]},{"property": "outline-color","values": ["invert","color","initial","inherit"]},{"property": "column-gap","values": ["length","normal","initial","inherit"]},{"property": "column-rule","values": [" column-rule-width"," column-rule-style"," column-rule-color","initial","inherit"]},{"property": "columns","values": ["auto","column-width","column-count","initial","inherit"]},{"property": "column-rule-style","values": [" none"," hidden"," dotted"," dashed"," solid"," double"," groove"," ridge"," inset"," outset","initial","inherit"]},{"property": "font-variant","values": ["normal","small-caps","initial","inherit"]},{"property": "column-rule-width","values": [" medium"," thin"," thick"," length","initial","inherit"]},{"property": "cursor","values": ["alias","all-scroll","auto","cell","context-menu","col-resize","copy","crosshair","default","e-resize","ew-resize","grab","grabbing","help","move","n-resize","ne-resize","nesw-resize","ns-resize","nw-resize","nwse-resize","no-drop","none","not-allowed","pointer","progress","row-resize","s-resize","se-resize","sw-resize","text","URL","vertical-text","w-resize","wait","zoom-in","zoom-out","initial","inherit"]},{"property": "column-fill","values": ["balance","auto","initial","inherit"]},{"property": "animation-fill-mode","values": ["none","forwards","backwards","both","initial","inherit"]},{"property": "nav-left","values": ["auto","id","target-name","initial","inherit"]},{"property": "outline-width","values": ["medium","thin","thick","length","initial","inherit"]},{"property": "nav-right","values": ["auto","id","target-name","initial","inherit"]},{"property": "nav-up","values": ["auto","id","target-name","initial","inherit"]},{"property": "nav-down","values": ["auto","id","target-name","initial","inherit"]},{"property": "outline","values": ["outline-color","outline-style","outline-width","initial","inherit"]},{"property": "animation","values": ["animation-name","animation-duration","\r\n\tanimation-timing-function","animation-delay","\r\n\tanimation-iteration-count","animation-direction","animation-fill-mode","animation-play-state","initial","inherit"]},{"property": "nav-index","values": ["auto","number","initial","inherit"]},{"property": "font-stretch","values": ["ultra-condensed","extra-condensed","condensed","semi-condensed","normal","semi-expanded","expanded","extra-expanded","ultra-expanded","initial","inherit"]},{"property": "list-style-image","values": ["none","url","initial","inherit"]},{"property": "transition-duration","values": ["time","initial","inherit"]},{"property": "perspective","values": ["length","none","initial","inherit"]},{"property": "animation-play-state","values": ["paused","running","initial","inherit"]},{"property": "backface-visibility","values": ["visible","hidden","initial","inherit"]},{"property": "column-count","values": ["number","auto","initial","inherit"]},{"property": "transition-delay","values": ["time","initial","inherit"]},{"property": "transform","values": ["none","matrix(n,n,n,n,n,n)","matrix3d\r\n\t(n,n,n,n,n,n,n,n,n,n,n,n,n,n,n,n)","translate(x,y)","translate3d(x,y,z)","translateX(x)","translateY(y)","translateZ(z)","scale(x,y)","scale3d(x,y,z)","scaleX(x)","scaleY(y)","scaleZ(z)","rotate(angle)","rotate3d(x,y,z,angle)","rotateX(angle)","rotateY(angle)","rotateZ(angle)","skew(x-angle,y-angle)","skewX(angle)","skewY(angle)","perspective(n)","initial","inherit"]},{"property": "resize","values": [" none"," both"," horizontal"," vertical","initial","inherit"]},{"property": "text-overflow","values": ["clip","ellipsis","string","initial","inherit"]},{"property": "caption-side","values": ["top","bottom","initial","inherit"]},{"property": "filter","values": ["none","blur(px)","brightness(%)","contrast(%)","drop-shadow(h-shadow v-shadow blur spread color)","grayscale(%)","hue-rotate(deg)","invert(%)","opacity(%)","saturate(%)","sepia(%)","url()","initial","inherit"]},{"property": "content","values": ["normal","none","counter","attr(attribute)","string","open-quote","close-quote","no-open-quote","no-close-quote","url(url)","initial","inherit"]},{"property": "transition-timing-function","values": ["ease","linear","ease-in","ease-out","ease-in-out","cubic-bezier(n,n,n,n)","initial","inherit"]},{"property": "box-sizing","values": [" content-box"," border-box","initial","inherit"]},{"property": "page-break-before","values": ["auto","always","avoid","left","right","initial","inherit"]},{"property": "animation-timing-function","values": ["linear","ease","ease-in","ease-out","ease-in-out","cubic-bezier(n,n,n,n)","initial","inherit"]},{"property": "outline-offset","values": [" length","initial","inherit"]},{"property": "column-width","values": ["auto","length","initial","inherit"]},{"property": "outline-style","values": ["none","hidden","dotted","dashed","solid","double","groove","ridge","inset","outset","initial","inherit"]},{"property": "transform-origin","values": ["x-axis","y-axis","z-axis","initial","inherit"]},{"property": "transform-style","values": ["flat","preserve-3d","initial","inherit"]},{"property": "transition","values": ["transition-property","transition-duration","transition-timing-function","transition-delay","initial","inherit"]},{"property": "page-break-inside","values": ["auto","avoid","initial","inherit"]},{"property": "column-span","values": ["1","all","initial","inherit"]},{"property": "transition-property","values": ["none","all","property","initial","inherit"]},{"property": "animation-iteration-count","values": ["number","infinite","initial","inherit"]},{"property": "animation-name","values": ["keyframename","none","initial","inherit"]}];

    onGetInputs() {
        var entries = [];
        entries.push(["cssProperty", "string", {nameLocked: true, removable: true}]);
        entries.push(["cssValue", "", {nameLocked: true, removable: true}]);
        return entries;
    }

    onGetOutputs() {
        var entries = [];
        entries.push(["some output"]);
        return entries;
    }

    onExecute(param, options) {
        // no code?
        if (this.mode == LiteGraph.ON_TRIGGER) {
            var action = this.id+"_action_exectoact_"+LiteGraph.uuidv4();
            this.onAction(action, param, options);
        }
    }

    onAction() {
        const style = this.getInputData(0)?.style;
        const property = this.getInputOrProperty("cssProperty");
        const value = this.getInputOrProperty("cssValue");
        let result = null;
        if (style && typeof property === "string" && property && value !== undefined) {
            const text = value == null ? "" : String(value);
            if (property.includes("-") && typeof style.setProperty === "function") {
                style.setProperty(property, text);
                result = value;
            } else if (typeof style[property] === "string") {
                style[property] = text;
                result = value;
            }
        }
        this.setOutputData(0, result);
    }

}
LiteGraph.registerNodeType("html/apply_element_css", HtmlElementStyle);

// they only read the page; nodes that change it are On Event, or Always when they write in each step
LiteGraph.declareNodeExecution(["html/dom_selector", "html/dom_selector_all", "html/element_value"], { pure: "volatile" });

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("html/", ["browser", "dom"]);

LiteGraph.packs.close("litegraph/html");
