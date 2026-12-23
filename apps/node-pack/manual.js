// The manual style: a class builds its own parts in the constructor and publishes the same
// definition in `static def`. Use it for custom construction or drawing.
import { definitions, OPERATIONS } from "./definitions.js";
import { manifest } from "./manifest.js";

/** Registers the pack. Call the function it returns to take the pack out again. */
export function register(LiteGraph) {
    const { multiply, calculate, any_event } = definitions(LiteGraph);

    /** Adds an input with a control that edits the property of the same name. */
    const addBoundInput = (node, name, type, widget, options = {}) => {
        node.addInput(name, type);
        const control = node.addWidget(widget, name, node.properties[name], null, { ...options, property: name, readsInput: true });
        node.attachSlotWidget(true, node.inputs.length - 1, { widget: control });
    };

    class Multiply {
        static title = "Multiply";
        static def = multiply;
        static inputProperties = { A: "A", B: "B" }; // property: the input it feeds

        constructor() {
            this.addProperty("A", 1, "number");
            this.addProperty("B", 1, "number");
            this.addOutput("Product", "number");
            addBoundInput(this, "A", "number", "number");
            addBoundInput(this, "B", "number", "number");
        }

        onExecute() {
            // the wire when there is one, else the value on the node; undefined when it is no number
            const a = this.getValidInput("A", { expected: "number" });
            const b = this.getValidInput("B", { expected: "number" });
            this.setOutputData(0, a === undefined || b === undefined ? undefined : a * b);
        }
    }

    class Calculate {
        static title = "Calculate";
        static def = calculate;
        static inputProperties = { operation: "operation" };

        constructor() {
            const values = Object.keys(OPERATIONS);
            this.addProperty("operation", "add", "enum", { values });
            this.addOutput("Result", "number");
            this.addInput("A", "number");
            this.addInput("B", "number");
            addBoundInput(this, "operation", "string", "combo", { values });
        }

        onExecute() {
            const a = this.getValidInput("A", { expected: "number" });
            const b = this.getValidInput("B", { expected: "number" });
            const name = this.getValidInput("operation", { expected: "the name of an operation", accept: (value) => Object.hasOwn(OPERATIONS, value) });
            let result;
            if (a !== undefined && b !== undefined && name !== undefined) {
                if (name === "divide" && b === 0) this.reportInvalidData({ slot: "B", expected: "a number other than 0", reason: "Dividing by 0 has no result." });
                else result = OPERATIONS[name](a, b);
            }
            this.setOutputData(0, result); // always publish, so an old result does not stay behind
        }
    }

    class AnyEvent {
        static title = "Any Event";
        static def = any_event;

        constructor() {
            this.addProperty("quiet_ms", 0, "number", { min: 0, step: 100 });
            this.addInput("in_1", LiteGraph.ACTION);
            this.addInput("in_2", LiteGraph.ACTION);
            this.addOutput("event", LiteGraph.EVENT);
            this.addOutput("source", "string");
        }

        onAction(action, param, options) {
            const quiet = Number(this.properties.quiet_ms) || 0;
            if (quiet > 0) this._waiting = { action, param, left: quiet };
            else this._pass(action, param, options);
        }

        onExecute(_param, options) {
            if (!this._waiting) return;
            this._waiting.left -= this.graph.elapsed_time * 1000;
            if (this._waiting.left > 0) return;
            const { action, param } = this._waiting;
            this._waiting = null; // before the event, which may send a new one here
            this._pass(action, param, options);
        }

        _pass(action, param, options) {
            this.setOutputData(1, action); // data first: whoever the event reaches can read it
            this.triggerSlot(0, param, null, options);
        }

        onConnectionsChange(side) {
            // while a graph loads, its saved inputs are restored for you
            if (side !== LiteGraph.INPUT || !this.graph || this.graph.isConfiguring) return;
            const wanted = Math.max(2, this.inputs.findLastIndex((slot) => slot.link != null) + 2);
            while (this.inputs.length < wanted) this.addInput(`in_${this.inputs.length + 1}`, LiteGraph.ACTION);
            while (this.inputs.length > wanted) this.removeInput(this.inputs.length - 1);
        }

        // let go of what the node holds: here a waiting event, elsewhere a timer, socket or listener
        onStop() { this._waiting = null; }
        onRemoved() { this._waiting = null; }
    }

    return LiteGraph.packs.register(manifest, () => {
        LiteGraph.registerNodeType("acme/multiply", Multiply);
        LiteGraph.registerNodeType("acme/calculate", Calculate);
        LiteGraph.registerNodeType("acme/any_event", AnyEvent);
    });
}
