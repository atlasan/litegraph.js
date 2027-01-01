/**
 * Node definitions as code: builds a node class from a definition, checks definitions, and compares
 * a published definition with the node its class really builds.
 *
 * A definition is the object a class publishes as `static def` (decision 0006). Two ways to write a
 * node lead to the same definition:
 *
 * ```js
 * // Declarative: LiteGraph builds the declared slots, properties and controls.
 * LiteGraph.defineNodeType("acme/multiply", {
 *     display_name: "Multiply", description: "Multiply two numbers.",
 *     properties: { A: { default: 1, type: "number" }, B: { default: 1, type: "number" } },
 *     inputs: [{ name: "A", type: "number", property: "A" }, { name: "B", type: "number", property: "B" }],
 *     outputs: [{ name: "Product", type: "number" }],
 * }, {
 *     onExecute() { this.setOutputData(0, this.getInputOrProperty("A") * this.getInputOrProperty("B")); },
 * });
 *
 * // Manual: the constructor builds them, `static def` describes them.
 * class Multiply { static def = {...}; constructor() { this.addInput("A", "number"); ... } }
 * LiteGraph.registerNodeType("acme/multiply", Multiply);
 * LiteGraph.checkNodeDefinition("acme/multiply"); // [] when the class builds what it describes
 * ```
 */

/** Slot fields that describe the slot; every other field of a declared slot is copied to the built one. */
const SLOT_METADATA = new Set(["name", "type", "property", "widget", "tooltip", "description", "optional", "required", "nullable", "unit"]);
/** Property fields that describe the property; every other field is an editor option (min, max, step, values...). */
const PROPERTY_METADATA = new Set(["default", "type", "description", "tooltip"]);

/** Widget types that are not value types, for entries without widget classes. */
const HEADLESS_WIDGETS = new Set(["button", "combo", "number", "slider", "string", "text", "toggle"]);

const isDefinitionObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);

const isNested = (object) => Object.values(object).some((value) => value !== null && typeof value === "object");

/** definition -> what `build` needs of it (NodeDefinitions.plan) */
const buildPlans = new WeakMap();

export class NodeDefinitions {

    /** A copy of a default value, so two nodes never share an array or object. */
    static copyValue(value) {
        if (Array.isArray(value)) return value.map(NodeDefinitions.copyValue);
        if (ArrayBuffer.isView(value) && typeof value.slice === "function") return value.slice();
        if (isDefinitionObject(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
            return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, NodeDefinitions.copyValue(entry)]));
        }
        return value;
    }

    /** `{name: value}` or `{name: {default, type, ...}}` as `{name: {default, type, ...}}`. */
    static normalizeProperties(properties) {
        if (!isDefinitionObject(properties)) return null;
        return Object.fromEntries(Object.entries(properties).map(([name, info]) =>
            [name, isDefinitionObject(info) && Object.hasOwn(info, "default") ? { ...info } : { default: info }]));
    }

    /**
     * What is wrong with a definition, without creating a node.
     * @param {object} LiteGraph
     * @param {string} type
     * @param {object} def
     * @returns {string[]} problems, empty when the definition can be built
     */
    static validate(LiteGraph, type, def) {
        if (typeof type !== "string" || !type) return ["the type must be a non-empty string"];
        if (!isDefinitionObject(def)) return ["the definition must be an object"];
        const problems = [];
        if (typeof def.display_name !== "string" || !def.display_name.trim()) problems.push("display_name is required");
        if (def.properties !== undefined && !isDefinitionObject(def.properties)) problems.push("properties must be an object");
        const properties = NodeDefinitions.normalizeProperties(def.properties) ?? {};
        const bound = new Set();
        for (const list of ["inputs", "outputs"]) {
            if (def[list] === undefined) continue;
            if (!Array.isArray(def[list])) { problems.push(`${list} must be an array`); continue; }
            const names = new Set();
            def[list].forEach((slot, index) => {
                const label = `${list}[${index}]`;
                if (!isDefinitionObject(slot) || typeof slot.name !== "string") { problems.push(`${label} needs a name`); return; }
                // unnamed slots may repeat: a list that grows (Sequence) is told apart by position
                if (slot.name && names.has(slot.name)) problems.push(`${label}: duplicate name "${slot.name}"`);
                names.add(slot.name);
                if (slot.type === undefined || slot.type === null) problems.push(`${label} "${slot.name}" needs a type (0 accepts any)`);
                if (slot.property === undefined) {
                    if (slot.widget) problems.push(`${label} "${slot.name}": a widget needs a property to edit`);
                    return;
                }
                if (list === "outputs") { problems.push(`${label} "${slot.name}": only inputs bind a property`); return; }
                if (!Object.hasOwn(properties, slot.property)) problems.push(`${label} "${slot.name}": unknown property "${slot.property}"`);
                if (bound.has(slot.property)) problems.push(`${label} "${slot.name}": property "${slot.property}" is already bound`);
                bound.add(slot.property);
                const editor = typeof slot.widget === "string" ? slot.widget : null;
                if (editor && !NodeDefinitions.hasEditor(LiteGraph, editor)) problems.push(`${label} "${slot.name}": unknown widget "${editor}"`);
            });
        }
        return problems;
    }

    /** @returns {boolean} true when a widget or value type can edit it on the node */
    static hasEditor(LiteGraph, type) {
        const name = String(type).toLowerCase();
        // the headless bundles have no widget classes: controls are plain value objects there, so a
        // graph keeps the same slots and saved values in every entry
        if (!Object.keys(LiteGraph.widget_types ?? {}).length) return !!LiteGraph.valueTypes?.get(name)?.widget || HEADLESS_WIDGETS.has(name);
        return !!(LiteGraph.widget_types?.[name] || LiteGraph.valueTypes?.resolveWidgetClass(name, LiteGraph.widget_types ?? {}));
    }

    /** The control type of a bound input, or null when it has none (`widget: false`, or nothing edits its type). */
    static editorOf(LiteGraph, slot, info) {
        if (slot.property === undefined || slot.widget === false) return null;
        if (typeof slot.widget === "string") return slot.widget;
        const type = info?.values ? "combo" : info?.type ?? slot.type;
        return typeof type === "string" && NodeDefinitions.hasEditor(LiteGraph, type) ? type : null;
    }

    /**
     * What `build` needs of a definition, worked out once: a definition is read when its first node
     * is built, and a graph builds thousands. Slot and property options without nested values can be
     * handed over as they are, because `addSlot` and `addProperty` copy them.
     * @private
     */
    static plan(def) {
        let plan = buildPlans.get(def);
        if (plan) return plan;
        const pick = (object, metadata) => Object.fromEntries(Object.entries(object).filter(([key]) => !metadata.has(key)));
        const infos = NodeDefinitions.normalizeProperties(def.properties) ?? {};
        const properties = new Map(Object.entries(infos).map(([name, info]) => {
            const options = pick(info, PROPERTY_METADATA);
            const tooltip = info.tooltip ?? info.description;
            const extra = tooltip === undefined ? options : { ...options, tooltip };
            return [name, { info, options, extra, nested: isNested(extra), type: info.type ?? (info.values ? "enum" : undefined) }];
        }));
        const slots = (list) => (list ?? []).filter((slot) => !slot.optional).map((slot) => ({ slot, own: pick(slot, SLOT_METADATA) }));
        plan = { properties, inputs: slots(def.inputs), outputs: slots(def.outputs) };
        buildPlans.set(def, plan);
        return plan;
    }

    /** Adds the slots, properties and bound controls a definition declares to a node being constructed. */
    static build(LiteGraph, node, def) {
        const { properties, inputs, outputs } = NodeDefinitions.plan(def);
        for (const [name, { info, extra, nested, type }] of properties) {
            node.addProperty(name, NodeDefinitions.copyValue(info.default), type, nested ? NodeDefinitions.copyValue(extra) : extra);
        }
        for (const { slot, own } of outputs) node.addOutput(slot.name, slot.type, own);
        for (const { slot, own } of inputs) {
            node.addInput(slot.name, slot.type, own);
            const property = properties.get(slot.property);
            const editor = NodeDefinitions.editorOf(LiteGraph, slot, property?.info);
            if (!editor) continue;
            const widget = node.addWidget(editor, slot.label ?? slot.name, node.properties[slot.property], null,
                // readsInput: the node reads the wire itself, so an incoming value never replaces the saved one
                { ...NodeDefinitions.copyValue(property?.options), property: slot.property, readsInput: true });
            if (widget) node.attachSlotWidget(true, node.inputs.length - 1, { widget });
        }
    }

    /**
     * For `onConfigure` of a class that gained bound inputs: a document from before has the control
     * and not the input, which would leave a loose row on a node saved without it. The setting stays
     * in Details, where it can be exposed again.
     */
    static dropLooseControls(node) {
        const bound = node.constructor.inputProperties ?? {};
        node.widgets = node.widgets?.filter((widget) => !Object.hasOwn(bound, widget?.options?.property ?? "") || node.getSlotFromWidget(widget) || node.property_widgets?.[widget.options.property]);
    }

    /** `[name, type]` entries for the slot menus, from the definition's optional slots. */
    static optionalSlots(list) {
        const optional = (list ?? []).filter((slot) => slot.optional);
        return optional.length ? optional.map((slot) => [slot.name, slot.type]) : null;
    }

    /**
     * The class of a definition (see LiteGraph.defineNodeType). Its constructor builds the declared
     * parts once, then calls `methods.setup(title)` when there is one.
     */
    static createClass(LiteGraph, type, def, methods = {}) {
        const problems = NodeDefinitions.validate(LiteGraph, type, def);
        if (methods === null || typeof methods !== "object") problems.push("methods must be an object");
        else if (Object.hasOwn(methods, "constructor")) problems.push("methods cannot replace the constructor; use setup()");
        if (problems.length) throw new TypeError(`defineNodeType ${type}: ${problems.join("; ")}`);
        const published = NodeDefinitions.freeze(NodeDefinitions.copyValue(def));
        const DefinedNode = class {
            constructor(title) {
                NodeDefinitions.build(LiteGraph, this, published);
                this.setup?.(title);
            }
        };
        // the type is the class name: unique in LiteGraph.Nodes, and readable in a debugger
        Object.defineProperty(DefinedNode, "name", { value: type, configurable: true });
        DefinedNode.def = published;
        DefinedNode.title = published.display_name;
        const bindings = (published.inputs ?? []).filter((slot) => slot.property !== undefined).map((slot) => [slot.property, slot.name]);
        if (bindings.length) DefinedNode.inputProperties = Object.freeze(Object.fromEntries(bindings));
        const inputs = NodeDefinitions.optionalSlots(published.inputs);
        const outputs = NodeDefinitions.optionalSlots(published.outputs);
        if (inputs) DefinedNode.prototype.onGetInputs = () => inputs.map((slot) => [...slot]);
        if (outputs) DefinedNode.prototype.onGetOutputs = () => outputs.map((slot) => [...slot]);
        // descriptors, so getters and setters stay accessors
        Object.defineProperties(DefinedNode.prototype, Object.getOwnPropertyDescriptors(methods));
        return DefinedNode;
    }

    static freeze(value) {
        if (Array.isArray(value) || (isDefinitionObject(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)))) {
            Object.values(value).forEach(NodeDefinitions.freeze);
            Object.freeze(value);
        }
        return value;
    }

    /**
     * Differences between what a registered type publishes and what one new node of it has. It
     * creates a node, so call it from a test or an authoring tool, not while building a catalog.
     * Parts the definition does not declare are not compared.
     * @param {object} LiteGraph
     * @param {string} type
     * @returns {string[]} empty when the definition matches
     */
    static compare(LiteGraph, type) {
        const base_class = LiteGraph.registered_node_types[type];
        if (!base_class) return [`${type} is not registered`];
        const def = LiteGraph.getNodeDefinition(type);
        const problems = [];
        if (!Object.hasOwn(base_class, "def") && base_class.def) problems.push("def is inherited: declare the type's own static def");
        else if (base_class.def) problems.push(...NodeDefinitions.validate(LiteGraph, type, { ...base_class.def, display_name: def.title }));
        const node = LiteGraph.createNode(type);
        if (!node) return [...problems, "the node cannot be created"];
        const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
        for (const list of ["inputs", "outputs"]) {
            if (!def[list]) continue;
            const declared = def[list].filter((slot) => !slot.optional);
            const actual = node[list] ?? [];
            if (declared.length !== actual.length) problems.push(`${list}: ${declared.length} declared, ${actual.length} built`);
            declared.slice(0, actual.length).forEach((slot, index) => {
                const built = actual[index];
                if (slot.name !== built.name) problems.push(`${list}[${index}]: declared "${slot.name}", built "${built.name}"`);
                if (slot.type !== (built.type ?? 0)) problems.push(`${list}[${index}] "${slot.name}": declared type ${slot.type}, built ${built.type}`);
                if (slot.property === undefined) return;
                if (node._inputWidgetProperty(built) !== slot.property) problems.push(`${list}[${index}] "${slot.name}": not bound to property "${slot.property}"`);
                const editor = NodeDefinitions.editorOf(LiteGraph, slot, def.properties?.[slot.property]);
                if (!!editor !== !!node.getWidgetFromSlot(built)) problems.push(`${list}[${index}] "${slot.name}": ${editor ? "declared control is missing" : "control is not declared"}`);
            });
        }
        if (def.properties) {
            for (const [name, info] of Object.entries(def.properties)) {
                if (!Object.hasOwn(node.properties, name)) problems.push(`property "${name}" is declared but not built`);
                else if (!same(info.default, node.properties[name])) problems.push(`property "${name}": declared default ${JSON.stringify(info.default)}, built ${JSON.stringify(node.properties[name])}`);
            }
            const stamp = LiteGraph.packs?.stampFor(type) ?? {}; // provenance, added by createNode
            for (const name of Object.keys(node.properties)) {
                if (!Object.hasOwn(def.properties, name) && !Object.hasOwn(stamp, name)) problems.push(`property "${name}" is built but not declared`);
            }
        }
        return problems;
    }
}
