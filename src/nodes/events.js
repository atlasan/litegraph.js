import { LiteGraph } from "../litegraph.js";
import { LGraphNode } from "../lgraphnode.js";
import { ExecutionEngine } from "../execution.js";
import { NamedEvents } from "../namedevents.js";

// built-in pack: node types registered below belong to "litegraph/events" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/events", version: LiteGraph.VERSION, title: "Events", description: "Execution flow: triggers, sequences, timers, delays, counters, gates and filters that pass events between nodes.", tags: ["event", "flow"], tier: "essential", builtin: true });

function editEventPorts(node, label, edit) {
    if (!node.graph) return edit();
    node.graph.transact(label, () => {
        edit();
        node.graph.onGraphChanged({ action: label, doSave: true });
    });
}

// Show value inside the debug console
class LogEvent {

    static title = "Log Event";
    static def = {
        display_name: "Log Event",
        description: "Write what an event carries to the console.",
        usage: "Connect an event. The payload is written as information; the details of the delivery are written at debug level.",
        keywords: ["print"],
        tags: ["debug"],
        inputs: [{ name: "event", type: LiteGraph.ACTION, tooltip: "The event to write." }],
        outputs: [],
        examples: ["Connect the change output of a Counter to see each new count."],
    };

    constructor() {
        this.size = [60, 30];
        this.addInput("event", LiteGraph.ACTION);
    }
    onAction(action, param, options, slot_index) {
        console.info("[LogNode]", param);
        console.debug("[LogNode]", action, param, options, slot_index);
    }
}
LiteGraph.registerNodeType("events/log", LogEvent);


// convert to Event if the value is true
class TriggerEvent {

    static title = "Trigger";
    // an event emitter cannot be ON_REQUEST: triggers are dropped while data is pulled (A4)
    static def = {
        display_name: "Trigger",
        description: "Fire events from a condition.",
        usage: "Connect if. With only_on_change on, it fires when the condition changes, and the first value only sets the starting point. Turn it off to fire on every run.",
        search_aliases: ["triggerevent", "condition to event"],
        properties: {
            only_on_change: { default: true, type: "boolean", description: "Fire only when the condition changes." },
            tooltip: { default: "Triggers event if input evaluates to true", type: "string", description: "A note, kept for older graphs." },
        },
        inputs: [{ name: "if", type: "boolean", tooltip: "The condition." }],
        outputs: [
            { name: "true", type: LiteGraph.EVENT, tooltip: "Fires when the condition is true." },
            { name: "change", type: LiteGraph.EVENT, tooltip: "Fires when the condition changed." },
            { name: "false", type: LiteGraph.EVENT, tooltip: "Fires when the condition is false." },
        ],
        examples: ["Connect a comparison to if and a Log to true: it logs when the comparison becomes true."],
        execution: { modes: [LiteGraph.ALWAYS, LiteGraph.ON_EVENT, LiteGraph.ON_TRIGGER, LiteGraph.NEVER] },
    };

    constructor() {
        this.size = [60, 30];
        this.addInput("if", "boolean");
        this.addOutput("true", LiteGraph.EVENT);
        this.addOutput("change", LiteGraph.EVENT);
        this.addOutput("false", LiteGraph.EVENT);
        this.properties = {
            only_on_change: true,
            tooltip: "Triggers event if input evaluates to true",
        };
        this.prev = 0;
    }

    onExecute(param, options) {
        const value = this.getInputData(0);
        const changed = this._hasSample && value != this.prev;
        if (changed || !this.properties.only_on_change) {
            this.triggerSlot(value ? 0 : 2, param, null, options);
        }
        if (changed) this.triggerSlot(1, param, null, options);
        this.prev = value;
        this._hasSample = true;
    }
}


LiteGraph.registerNodeType("events/trigger", TriggerEvent);

// Sequence of events
class EvSequence {

    static title = "Sequence";
    // its outputs fire now, in slot order, in every model (B4); each output is a branch with its own
    // call scope outside legacy, so pulled values are fresh per output (flows step 4)
    static def = {
        display_name: "Sequence",
        description: "Dispatch an incoming event through the sequence outputs in order.",
        execution: { emit: "immediate", branches: true },
        usage: "Connect an event to an input; the outputs fire one after the other, top to bottom, before the next node runs. A new port appears when the last one is used. Turn auto_slots off to add ports from the node menu only.",
        keywords: ["order", "steps", "then"],
        properties: {
            layout: { default: "left-right", type: "enum", values: { "Left to right": "left-right", "Top to bottom": "top-bottom" }, description: "Where the ports are." },
            auto_slots: { default: true, type: "boolean", description: "Add a free port when the last one is used, and remove spare ones." },
        },
        inputs: [{ name: "", type: LiteGraph.ACTION, tooltip: "Starts the sequence." }, { name: "", type: LiteGraph.ACTION, tooltip: "Starts the sequence." }],
        outputs: [{ name: "", type: LiteGraph.EVENT, tooltip: "Fires first." }, { name: "", type: LiteGraph.EVENT, tooltip: "Fires after the one above." }],
        // unnamed ports, told apart by position; the first two always stay
        dynamic: { inputs: { type: LiteGraph.ACTION, pattern: "", min: 2 }, outputs: { type: LiteGraph.EVENT, pattern: "", min: 2 } },
        examples: ["Connect a button to an input, a Counter to the first output and a Log to the second: the count is up to date when the Log runs."],
    };
    static preserveSlotIndices = true;

    constructor() {
        this.flags = { render_box: false, sequenceCompact: true };
        this.properties = { layout: "left-right", auto_slots: true };
        this.horizontal = false;
        for (let i = 0; i < 2; i++) {
            this.addSequenceSlot(true);
            this.addSequenceSlot(false);
        }
    }

    addSequenceSlot(input, automatic = true) {
        const slot = { sequenceAuto: automatic, locked: automatic, removable: !automatic, nameLocked: true };
        if (input) this.addInput("", LiteGraph.ACTION, slot);
        else this.addOutput("", LiteGraph.EVENT, slot);
    }

    static widgets_info = {
        layout: { type: "enum", values: { "Left to right": "left-right", "Top to bottom": "top-bottom" } },
        auto_slots: { type: "boolean" },
    };

    onConfigure(info) {
        // Keep the orientation of workflows saved before the layout property existed.
        if (!Object.hasOwn(info.properties ?? {}, "layout")) delete this.properties.layout;
        if (!Object.hasOwn(info.properties ?? {}, "auto_slots")) delete this.properties.auto_slots;
        this._legacySequenceLayout = !info.flags?.sequenceCompact;
        if (this._legacySequenceLayout) delete this.flags.sequenceCompact;
        this.horizontal = this.properties.layout === "top-bottom" || (!this.properties.layout && !!info.flags?.sequenceHorizontal);
    }

    onPropertyChanged(name, value) {
        if (name === "layout") {
            if (value !== "left-right" && value !== "top-bottom") return false;
            this.horizontal = value === "top-bottom";
            if (!this.graph?.isConfiguring) {
                this.flags.sequenceCompact = true;
                this._legacySequenceLayout = false;
                this.autoSize();
            }
        }
        if (name === "auto_slots" && value && this.graph && !this.graph.isConfiguring) {
            this.updateSequenceSlots(true);
            this.updateSequenceSlots(false);
        }
        this.setDirtyCanvas(true, true);
    }

    getExtraMenuOptions() {
        const edit = (name, value) => () => this.graph?.transact("sequenceOptions", () => this.setProperty(name, value));
        const add = (input) => () => this.graph?.transact("sequenceSlots", () => {
            this.addSequenceSlot(input, false);
            this.graph.onGraphChanged({ action: "sequenceSlots" });
        });
        return [{
            content: "Sequence options",
            submenu: { options: [
                { content: "Left to right", disabled: !this.horizontal && !this._legacySequenceLayout, callback: edit("layout", "left-right") },
                { content: "Top to bottom", disabled: this.horizontal && !this._legacySequenceLayout, callback: edit("layout", "top-bottom") },
                { content: this.properties.auto_slots !== false ? "Disable automatic slots" : "Enable automatic slots", callback: edit("auto_slots", this.properties.auto_slots === false) },
                { content: "Add input", callback: add(true) },
                { content: "Add output", callback: add(false) },
            ] },
        }];
    }

    computeSize(out) {
        const count = (slots) => slots?.filter((slot) => !LGraphNode.isExecSlot(slot)).length ?? 0;
        const size = out ?? new Float32Array(2);
        if (this._legacySequenceLayout) {
            if (!this.horizontal) return LiteGraph.LGraphNode.prototype.computeSize.call(this, out);
            size[0] = Math.max(2, count(this.inputs), count(this.outputs)) * 24 + 12;
            size[1] = LiteGraph.NODE_SLOT_HEIGHT + 10;
            return size;
        }
        const span = Math.max(2, count(this.inputs), count(this.outputs)) * (this.horizontal ? 20 : 14);
        size[0] = this.horizontal ? span : 28;
        size[1] = this.horizontal ? 12 : span;
        return size;
    }

    getConnectionPos(input, index, out = new Float32Array(2)) {
        const slots = input ? this.inputs : this.outputs;
        const slot = slots?.[index];
        if (this.flags.collapsed || !slot || LGraphNode.isExecSlot(slot) || (this._legacySequenceLayout && !this.horizontal)) {
            return LiteGraph.LGraphNode.prototype.getConnectionPos.call(this, input, index, out);
        }
        const column = slots.slice(0, index).filter((entry) => !LGraphNode.isExecSlot(entry)).length;
        if (this.horizontal) {
            out[0] = this.pos[0] + (this._legacySequenceLayout ? 24 * (column + 1) : 10 + 20 * column);
            out[1] = this.pos[1] + (input ? (this._legacySequenceLayout ? -LiteGraph.NODE_TITLE_HEIGHT : 0) : this.size[1]);
        } else {
            out[0] = this.pos[0] + (input ? 0 : this.size[0]);
            out[1] = this.pos[1] + 7 + 14 * column;
        }
        return out;
    }

    onConnectionsChange(side, _index, connected, link, slot) {
        if (this.properties.auto_slots === false || !link || this.graph?.isConfiguring || this.graph?._removingNodes?.has(this) || !slot || LGraphNode.isExecSlot(slot)) return;
        if (!connected && slot === this._preservedConnectionSlot) return;
        this.updateSequenceSlots(side === LiteGraph.INPUT);
    }

    updateSequenceSlots(input) {
        const slots = input ? this.inputs : this.outputs;
        const occupied = (entry) => input ? entry.link != null : !!entry.links?.length;
        const sequenceSlots = slots.filter((entry) => !LGraphNode.isExecSlot(entry));
        if (!sequenceSlots.length || occupied(sequenceSlots.at(-1))) {
            this.addSequenceSlot(input);
        } else {
            const spareAfter = slots.findLastIndex((entry) => !LGraphNode.isExecSlot(entry) && occupied(entry)) + 2;
            const min = Math.max(2, spareAfter);
            if (slots.length <= min || !slots.at(-1)?.sequenceAuto) return;
            while (slots.length > min && slots.at(-1)?.sequenceAuto) slots.pop();
            this.autoSize();
        }
        this.setDirtyCanvas(true, true);
    }

    getTitle() {
        return "";
    }

    get title_mode() {
        return this._legacySequenceLayout ? LiteGraph.NORMAL_TITLE : LiteGraph.NO_TITLE;
    }

    onAction(action, param, options) {
        if (this.outputs && this.graph && !LiteGraph.ExecutionEngine.rulesFor(this.graph).legacy) {
            // the engine gives each output its child scope, whose id is the call id
            for (let i = 0; i < this.outputs.length; ++i) {
                if (!LGraphNode.isExecSlot(this.outputs[i])) this.triggerSlot(i, param, null, { ...options });
            }
            return;
        }
        if (this.outputs) {
            // legacy: each output gets its own call id on a copy: the caller's options are not changed (B4)
            const base = options?.action_call ?? this.id + "_" + (action ? action : "action");
            for (var i = 0; i < this.outputs.length; ++i) {
                if (LGraphNode.isExecSlot(this.outputs[i])) continue;
                const call = { ...options, action_call: base + "_seq_" + i + "_" + Math.floor(Math.random() * 9999) };
                this.triggerSlot(i, param, null, call);
            }
        }
    }
}
LiteGraph.registerNodeType("events/sequence", EvSequence);


// Sequence of events
class WaitAll {

    static title = "Wait All";
    static def = {
        display_name: "Wait All",
        description: "Wait until an event arrived on every input.",
        usage: "Connect an event to each input. When the last one arrives, the output fires with its payload and a new round starts. Use + for more inputs.",
        search_aliases: ["waitall", "barrier", "join events", "all done"],
        inputs: [
            { name: "", type: LiteGraph.ACTION, tooltip: "One of the events to wait for." },
            { name: "", type: LiteGraph.ACTION, tooltip: "One of the events to wait for." },
        ],
        outputs: [{ name: "", type: LiteGraph.EVENT, tooltip: "Fires when every input had an event." }],
        dynamic: { inputs: { type: LiteGraph.ACTION, pattern: "", min: 2 } },
        examples: ["Connect two loads to the inputs: the output fires once, when both are done."],
    };

    constructor() {
        this.addInput("", LiteGraph.ACTION);
        this.addInput("", LiteGraph.ACTION);
        this.addOutput("", LiteGraph.EVENT);
        this.addWidget("button", "+", null, () => editEventPorts(this, "Add WaitAll input", () => {
            this.addInput("", LiteGraph.ACTION);
            this.size[0] = 90;
        }));
        this.size = [90, 70];
        this._arrived = new WeakSet();
    }

    getTitle() {
        return "";
    }

    onDrawBackground(ctx) {
        if (this.flags?.collapsed) {
            return;
        }
        for (var i = 0; i < this.inputs.length; ++i) {
            var y = i * LiteGraph.NODE_SLOT_HEIGHT + 10;
            ctx.fillStyle = this._arrived.has(this.inputs[i]) ? "#AFB" : "#000";
            ctx.fillRect(20, y, 10, 10);
        }
    }

    onAction(action, param, options, slot_index) {
        const input = this.inputs[slot_index];
        if (!this.isBarrierInput(input)) return;

        this._arrived.add(input);
        if (this.inputs.some((slot) => this.isBarrierInput(slot) && !this._arrived.has(slot))) return;
        // Pass the payload of the completing event (B15).
        this.reset();
        this.triggerSlot(0, param, null, options);
    }

    isBarrierInput(slot) {
        return slot?.type === LiteGraph.ACTION && !LGraphNode.isExecSlot(slot);
    }

    onConnectionsChange(side, index, connected, link, slot) {
        if (side === LiteGraph.INPUT && !connected && slot) this._arrived.delete(slot);
    }

    onConfigure() {
        this.reset();
    }

    reset() {
        this._arrived = new WeakSet();
    }
}
LiteGraph.registerNodeType("events/waitAll", WaitAll);


// Sequencer for events
class Stepper {
    static inputProperties = { index: "index" };

    static title = "Stepper";
    static def = {
        display_name: "Stepper",
        description: "Fire a different output on each step.",
        usage: "Send step to fire the current output and move to the next; after the last it starts over. Send reset to go back to the first. A wire on index chooses the output. Use + for more outputs.",
        search_aliases: ["cycle", "round robin", "next output"],
        properties: {
            index: { default: 0, type: "number", description: "The current position, from 0." },
        },
        inputs: [
            { name: "index", type: "number", property: "index", widget: false, tooltip: "The position to go to." },
            { name: "step", type: LiteGraph.ACTION, tooltip: "Fires the current output and moves on." },
            { name: "reset", type: LiteGraph.ACTION, tooltip: "Goes back to the first." },
        ],
        outputs: [
            { name: "index", type: "number", tooltip: "The current position, from 0." },
            { name: "", type: LiteGraph.EVENT, tooltip: "Fires at its position." },
            { name: "", type: LiteGraph.EVENT, tooltip: "Fires at its position." },
            { name: "", type: LiteGraph.EVENT, tooltip: "Fires at its position." },
        ],
        dynamic: { outputs: { type: LiteGraph.EVENT, pattern: "", min: 2 } },
        examples: ["Connect a button to step: three presses fire the three outputs in order."],
        execution: { holds: true },
    };

    constructor() {
        this.properties = { index: 0 };
        this.addInput("index", "number");
        this.addInput("step", LiteGraph.ACTION);
        this.addInput("reset", LiteGraph.ACTION);
        this.addOutput("index", "number");
        this.addOutput("", LiteGraph.EVENT);
        this.addOutput("", LiteGraph.EVENT);
        this.addOutput("", LiteGraph.EVENT, { removable: true });
        this.addWidget("button", "+", null, () => editEventPorts(this, "Add Stepper output", () => {
            this.addOutput("", LiteGraph.EVENT, { removable: true });
        }));
        this.size = [120, 120];
        this.flags = { render_box: false };
    }

    onDrawBackground(ctx) {
        if (this.flags?.collapsed) {
            return;
        }
        var index = this.isInputConnected(0) ? this._wiredIndex : this.properties.index;
        if (index == null) return;
        ctx.fillStyle = "#AFB";
        var w = this.size[0];
        var y = (index + 1) * LiteGraph.NODE_SLOT_HEIGHT + 4;
        ctx.beginPath();
        ctx.moveTo(w - 30, y);
        ctx.lineTo(w - 30, y + LiteGraph.NODE_SLOT_HEIGHT);
        ctx.lineTo(w - 15, y + LiteGraph.NODE_SLOT_HEIGHT * 0.5);
        ctx.fill();
    }

    onExecute() {
        if (!this.isInputConnected(0)) {
            delete this._wiredIndex;
            this.setOutputData(0, this.properties.index);
            return;
        }
        var index = this.getInputData(0);
        if (index != null) {
            index = Math.floor(index);
            index = LiteGraph.clamp(
                index,
                0,
                this.outputs ? this.outputs.length - 2 : 0,
            );
            if (index !== (Object.hasOwn(this, "_wiredIndex") ? this._wiredIndex : this.properties.index)) {
                this.triggerSlot(index + 1);
            }
        }

        this._wiredIndex = index;
        this.setOutputData(0, index);
    }

    onAction(action, param, options) {
        const wired = this.isInputConnected(0);
        let index = wired ? this.getInputOrProperty("index") : this.properties.index;
        if (action === "reset") index = 0;
        else if (action === "step" && index != null) {
            this.triggerSlot(index + 1, param, null, options);
            index = (index + 1) % (this.outputs.length - 1);
        }
        if (wired) this._wiredIndex = index;
        else this.properties.index = index;
    }

    publishHeld() {
        this.setOutputData(0, this.isInputConnected(0) ? this._wiredIndex : this.properties.index);
    }
}
LiteGraph.registerNodeType("events/stepper", Stepper);

// Filter events
class FilterEvent {

    static title = "Filter Event";
    static def = {
        display_name: "Filter Event",
        description: "Pass on only the events whose payload matches.",
        usage: "Fill in the tests in Details; empty ones are not used. equal_to compares the payload itself, has_property asks for a field, and property_equal_to compares that field. Events without a payload are dropped.",
        search_aliases: ["only if", "match event"],
        properties: {
            equal_to: { default: "", type: "string", description: "Pass only a payload equal to this." },
            has_property: { default: "", type: "string", description: "Pass only an object with this field." },
            property_equal_to: { default: "", type: "string", description: "Pass only when that field equals this." },
        },
        inputs: [{ name: "event", type: LiteGraph.ACTION, tooltip: "The events to filter." }],
        outputs: [{ name: "event", type: LiteGraph.EVENT, tooltip: "The events that match." }],
        examples: ["Set equal_to to done to pass on only events that carry done."],
    };

    constructor() {
        this.size = [60, 30];
        this.addInput("event", LiteGraph.ACTION);
        this.addOutput("event", LiteGraph.EVENT);
        this.properties = {
            equal_to: "",
            has_property: "",
            property_equal_to: "",
        };
    }

    onAction(action, param, options) {
        if (param == null) {
            return;
        }

        if (this.properties.equal_to && this.properties.equal_to != param) {
            return;
        }

        if (this.properties.has_property) {
            var prop = param[this.properties.has_property];
            if (prop == null) {
                return;
            }

            if (
                this.properties.property_equal_to &&
                this.properties.property_equal_to != prop
            ) {
                return;
            }
        }

        this.triggerSlot(0, param, null, options);
    }
}
LiteGraph.registerNodeType("events/filter", FilterEvent);

class EventBranch {

    static title = "Branch Event";
    static def = {
        display_name: "Branch Event",
        description: "Send an event one way or the other.",
        usage: "Send an event to in. It goes out through true or false, depending on cond at that moment, with its payload. If does the same in the Logic pack. To choose between values, use Select.",
        search_aliases: ["if event", "route event", "condition"],
        inputs: [
            { name: "in", type: LiteGraph.ACTION, tooltip: "The event to pass on." },
            { name: "cond", type: "boolean", tooltip: "The condition." },
        ],
        outputs: [
            { name: "true", type: LiteGraph.EVENT, tooltip: "Fires when the condition is true." },
            { name: "false", type: LiteGraph.EVENT, tooltip: "Fires when the condition is false." },
        ],
        examples: ["Connect count >= 10 to cond to do something else from the tenth event on."],
    };

    constructor() {
        this.addInput("in", LiteGraph.ACTION);
        this.addInput("cond", "boolean");
        this.addOutput("true", LiteGraph.EVENT);
        this.addOutput("false", LiteGraph.EVENT);
        this.size = [120, 60];
        this._value = false;
    }

    onExecute() {
        this._value = this.getInputData(1);
    }

    onAction(action, param, options) {
        this._value = this.getInputData(1);
        this.triggerSlot(this._value ? 0 : 1, param, null, options);
    }
}
LiteGraph.registerNodeType("events/branch", EventBranch);


// Show value inside the debug console
class EventCounter {

    static title = "Counter";
    static def = {
        display_name: "Counter",
        description: "Count events.",
        usage: "Send inc to add 1, dec to subtract 1 and reset to go back to 0. num has the count before change fires. Turn on Count Exec. to count every run as well.",
        search_aliases: ["tally", "number of events"],
        keywords: ["count"],
        properties: {
            doCountExecution: { default: false, type: "boolean", description: "Also add 1 on every run." },
        },
        inputs: [
            { name: "inc", type: LiteGraph.ACTION, tooltip: "Adds 1." },
            { name: "dec", type: LiteGraph.ACTION, tooltip: "Subtracts 1." },
            { name: "reset", type: LiteGraph.ACTION, tooltip: "Goes back to 0." },
        ],
        outputs: [
            { name: "change", type: LiteGraph.EVENT, tooltip: "Fires when the count changed. It carries the count." },
            { name: "num", type: "number", tooltip: "The current count." },
        ],
        examples: ["Connect a button to inc: num shows how often it was pressed."],
    };

    constructor() {
        this.addInput("inc", LiteGraph.ACTION);
        this.addInput("dec", LiteGraph.ACTION);
        this.addInput("reset", LiteGraph.ACTION);
        this.addOutput("change", LiteGraph.EVENT);
        this.addOutput("num", "number");
        this.addProperty(
            "doCountExecution",
            false,
            "boolean",
            { name: "Count Executions" },
        );
        this.addWidget(
            "toggle",
            "Count Exec.",
            this.properties.doCountExecution,
            "doCountExecution",
        );
        this.num = 0;
    }

    getTitle() {
        if (this.flags?.collapsed) {
            return String(this.num);
        }
        return this.title;
    }

    onAction(action) {
        var v = this.num;
        if (action == "inc") {
            this.num += 1;
        } else if (action == "dec") {
            this.num -= 1;
        } else if (action == "reset") {
            this.num = 0;
        }
        this.setOutputData(1, this.num);
        if (this.num != v) {
            this.changed();
        }
    }

    changed(){
        this.trigger("change", this.num);
    }

    onDrawBackground(ctx) {
        if (this.flags?.collapsed) {
            return;
        }
        ctx.fillStyle = "#AAA";
        ctx.font = "20px Arial";
        ctx.textAlign = "center";
        ctx.fillText(this.num, this.size[0] * 0.5, this.size[1] * 0.5);
    }

    onExecute() {
        const countExecution = this.properties.doCountExecution;
        if (countExecution) this.num += 1;
        this.setOutputData(1, this.num);
        if (countExecution) this.changed();
    }
}
LiteGraph.registerNodeType("events/counter", EventCounter);


/**
 * The steps per second a node that waits needs, so that no two waits end in one step. A wait that comes
 * from a wire can be anything: only the highest rate is sure to do.
 */
function stepsForWait(node, name) {
    if (node.inputs?.some((slot) => slot.name === name && slot.link != null)) return Infinity;
    const wait = Number(node.properties[name]);
    return wait > 0 ? 1000 / wait : 0;
}

// Show value inside the debug console
class DelayEvent {
    static inputProperties = { time_in_ms: "time_in_ms" };

    static title = "Delay";
    // counts time in the step loop: ALWAYS only (B7)
    static def = {
        display_name: "Delay",
        description: "Pass an event on after a while.",
        usage: "Set time_in_ms. Each event waits on its own, in graph time, so the graph has to run. Use Debounce to pass on only the last of several events.",
        search_aliases: ["sleep", "later", "timeout"],
        keywords: ["wait"],
        properties: {
            time_in_ms: { default: 1000, type: "number", description: "How long to wait, in milliseconds." },
        },
        inputs: [
            { name: "event", type: LiteGraph.ACTION, tooltip: "The event to delay." },
            { name: "time_in_ms", type: "number", property: "time_in_ms", widget: false, optional: true, tooltip: "How long to wait, in milliseconds." },
        ],
        outputs: [{ name: "on_time", type: LiteGraph.EVENT, tooltip: "Fires after the wait, with the payload of the event." }],
        examples: ["With 1000, an event comes out one second after it went in."],
        execution: { ticks: true, modes: [LiteGraph.ALWAYS, LiteGraph.NEVER], rate: (node) => stepsForWait(node, "time_in_ms") },
    };

    constructor() {
        this.size = [60, 30];
        this.addProperty("time_in_ms", 1000);
        this.addInput("event", LiteGraph.ACTION);
        this.addOutput("on_time", LiteGraph.EVENT);
        this._pending = [];
    }

    onAction(action, param, options) {
        const duration = this.getInputOrProperty("time_in_ms");
        if (duration == null) return;
        const time = Number(duration);
        if (!Number.isFinite(time)) return;
        if (time <= 0) {
            this.trigger(null, param, options);
        } else {
            this._pending.push([time, param]);
        }
    }

    onExecute(param, options) {
        var dt = this.graph.elapsed_time * 1000; // in ms

        // Events enqueued during delivery start aging on the next step.
        let remaining = this._pending.length;
        for (let i = 0; i < remaining; ++i) {
            const actionPass = this._pending[i];
            actionPass[0] -= dt;
            if (actionPass[0] > 0) {
                continue;
            }

            // remove
            this._pending.splice(i, 1);
            --i;
            --remaining;

            // trigger
            this.trigger(null, actionPass[1], options);
        }
    }

    onGetInputs() {
        return [
            ["event", LiteGraph.ACTION],
            ["time_in_ms", "number"],
        ];
    }
}
LiteGraph.registerNodeType("events/delay", DelayEvent);


// Show value inside the debug console
class TimerEvent {
    static inputProperties = { interval: "interval" };

    static title = "Timer";
    static def = {
        display_name: "Timer",
        description: "Fire an event again and again.",
        usage: "Start the graph: on_tick fires at once and then every interval milliseconds. It is a good start for a flow that runs by itself.",
        search_aliases: ["every", "repeat", "heartbeat"],
        keywords: ["interval", "clock", "tick"],
        properties: {
            interval: { default: 1000, type: "number", description: "The time between two ticks, in milliseconds." },
            event: { default: "tick", type: "string", description: "What each tick carries." },
        },
        inputs: [{ name: "interval", type: "number", property: "interval", widget: false, optional: true, tooltip: "The time between two ticks, in milliseconds." }],
        outputs: [
            { name: "on_tick", type: LiteGraph.EVENT, tooltip: "Fires on each tick. It carries the event setting." },
            { name: "tick", type: "boolean", optional: true, tooltip: "True in the steps with a tick." },
        ],
        examples: ["With 1000, it fires once per second."],
        execution: { ticks: true, modes: [LiteGraph.ALWAYS, LiteGraph.NEVER], rate: (node) => stepsForWait(node, "interval") },
    };

    constructor() {
        this.addProperty("interval", 1000);
        this.addProperty("event", "tick");
        this.addOutput("on_tick", LiteGraph.EVENT);
        this.time = 0;
        this.last_interval = 1000;
        this.triggered = false;
    }

    onStart() {
        this.time = 0;
    }

    getTitle() {
        return "Timer: " + this.last_interval.toString() + "ms";
    }

    onDrawBackground() {
        this.boxcolor = this.triggered ? TimerEvent.on_color : TimerEvent.off_color;
        this.triggered = false;
    }

    onExecute() {
        const firstTick = this.time === 0;
        this.time += this.graph.elapsed_time * 1000;
        const slot = this.findOutputSlot("tick");
        const interval = this.getInputOrProperty("interval");
        if (interval == null) {
            if (slot !== -1) this.setOutputData(slot, false);
            return;
        }
        this.last_interval = Math.max(1, interval | 0);
        const tick = firstTick || this.time >= this.last_interval;
        if (slot !== -1) this.setOutputData(slot, tick);
        if (tick) {
            this.triggered = true;
            this.time %= this.last_interval;
            this.trigger("on_tick", this.properties.event);
        }
    }

    onGetInputs() {
        return [["interval", "number"]];
    }

    onGetOutputs() {
        return [["tick", "boolean"]];
    }
}
TimerEvent.on_color = "#AAA";
TimerEvent.off_color = "#222";
LiteGraph.registerNodeType("events/timer", TimerEvent);


class SemaphoreEvent {

    static title = "Semaphore";
    static def = {
        display_name: "Semaphore",
        description: "Let events through or stop them.",
        usage: "Send green to open and red to close. While open, go comes out of continue, and otherwise out of blocked. It starts closed.",
        search_aliases: ["gate", "open close", "traffic light", "enable"],
        inputs: [
            { name: "go", type: LiteGraph.ACTION, tooltip: "The event to let through." },
            { name: "green", type: LiteGraph.ACTION, tooltip: "Opens it." },
            { name: "red", type: LiteGraph.ACTION, tooltip: "Closes it." },
        ],
        outputs: [
            { name: "continue", type: LiteGraph.EVENT, tooltip: "Fires when it is open." },
            { name: "blocked", type: LiteGraph.EVENT, tooltip: "Fires when it is closed." },
            { name: "is_green", type: "boolean", tooltip: "True while it is open." },
        ],
        examples: ["Connect a Start button to green and a Stop button to red to turn a flow on and off."],
        execution: { holds: ["green", "red"] },
    };

    constructor() {
        this.addInput("go", LiteGraph.ACTION);
        this.addInput("green", LiteGraph.ACTION);
        this.addInput("red", LiteGraph.ACTION);
        this.addOutput("continue", LiteGraph.EVENT);
        this.addOutput("blocked", LiteGraph.EVENT);
        this.addOutput("is_green", "boolean");
        this._ready = false;
        this.properties = {};
        var that = this;
        this.addWidget("button", "reset", "", function () {
            that._ready = false;
        });
    }

    onExecute() {
        this.publishHeld();
    }

    publishHeld() {
        this.setOutputData(2, this._ready);
        this.boxcolor = this._ready ? "#9F9" : "#FA5";
    }

    onAction(action, param, options) {
        if (action == "go") this.triggerSlot(this._ready ? 0 : 1, param, null, options);
        else if (action == "green") this._ready = true;
        else if (action == "red") this._ready = false;
    }
}
LiteGraph.registerNodeType("events/semaphore", SemaphoreEvent);


class OnceEvent {

    static title = "Once";
    static def = {
        display_name: "Once",
        description: "Let only the first event through.",
        usage: "Send an event to in. The next ones are dropped until reset, or the reset button, opens it again.",
        search_aliases: ["first only", "one shot", "single"],
        inputs: [
            { name: "in", type: LiteGraph.ACTION, tooltip: "The event to let through." },
            { name: "reset", type: LiteGraph.ACTION, tooltip: "Lets the next event through." },
        ],
        outputs: [{ name: "out", type: LiteGraph.EVENT, tooltip: "Fires for the first event." }],
        examples: ["Connect it after a comparison to show a message only the first time."],
    };

    constructor() {
        this.addInput("in", LiteGraph.ACTION);
        this.addInput("reset", LiteGraph.ACTION);
        this.addOutput("out", LiteGraph.EVENT);
        this._once = false;
        this.properties = {};
        var that = this;
        this.addWidget("button", "reset", "", function () {
            that._once = false;
        });
    }

    onAction(action, param, options) {
        if (action == "in" && !this._once) {
            this._once = true;
            this.triggerSlot(0, param, null, options);
        } else if (action == "reset") this._once = false;
    }
}
LiteGraph.registerNodeType("events/once", OnceEvent);


class DataStore {

    static title = "Data Store";
    static def = {
        display_name: "Data Store",
        description: "Keep a value until an event replaces it.",
        usage: "Connect data and send assign to keep its current value. The store button does the same. The output has the new value at once, also within a loop. The value is saved with the graph; turn serialize off to leave it out.",
        search_aliases: ["memory", "capture", "hold", "latch value"],
        properties: {
            data: { default: null, type: "object", description: "The kept value." },
            serialize: { default: true, type: "boolean", description: "Save the value with the graph." },
        },
        inputs: [
            { name: "data", type: 0, tooltip: "The value to keep." },
            { name: "assign", type: LiteGraph.ACTION, tooltip: "Keeps the current value." },
        ],
        outputs: [{ name: "data", type: 0, tooltip: "The kept value." }],
        examples: ["Connect a changing number to data and a button to assign: the output stays at the number of the last press."],
        execution: { holds: true },
    };

    constructor() {
        this.addInput("data", 0);
        this.addInput("assign", LiteGraph.ACTION);
        this.addOutput("data", 0);
        this._last_value = null;
        this.properties = { data: null, serialize: true };
        var that = this;
        this.addWidget("button", "store", "", function () {
            that.properties.data = that._last_value;
        });
    }

    onExecute() {
        this._last_value = this.getInputData(0);
        this.publishHeld();
    }

    publishHeld() {
        this.setOutputData(0, this.properties.data);
    }

    onAction() {
        // the value on the input when the event arrives, not the one of the previous step (B15)
        this.properties.data = this.isInputConnected(0) ? this.getInputData(0) : this._last_value;
    }

    _propertiesForSerialization() {
        return this.properties.serialize ? this.properties : { ...this.properties, data: null };
    }

    onSerialize(document) {
        if (!this.properties.serialize) document.properties.data = null;
    }
}
LiteGraph.registerNodeType("basic/data_store", DataStore);

class EventSwitch {

    static title = "Switch";
    static def = {
        display_name: "Switch",
        description: "Fire the output that has the name of a value.",
        usage: "Connect in or set it in Details. Add outputs from the node menu and give them the names of the cases. When the value changes, the matching output fires, or default when there is none.",
        search_aliases: ["case", "select event", "match"],
        properties: {
            in: { default: null, type: "object", description: "The value while in is not wired." },
        },
        inputs: [{ name: "in", type: "string,number,boolean", tooltip: "The value to match." }],
        outputs: [
            { name: "default", type: LiteGraph.EVENT, tooltip: "Fires when no output matches." },
            { name: "val", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the value equals the name of this output." },
        ],
        examples: ["Add outputs named red and blue: the text red fires the first one."],
    };

    constructor() {
        this.addInput("in", "string,number,boolean", {param_bind: true});
        this.addProperty("in");
        this.addOutput("default", LiteGraph.EVENT);
        this.selected = 0;
        // this.clip_area = true;
    }

    // onDrawBackground(ctx) {
    //     if (this.flags.collapsed) {
    //         return;
    //     }
    //     ctx.fillStyle = "#AFB";
    //     const y = (this.selected) * LiteGraph.NODE_SLOT_HEIGHT + 6;
    //     const x = this.size[0];
    //     ctx.beginPath();
    //     ctx.moveTo(x - 50, y);
    //     ctx.lineTo(x - 50, y + LiteGraph.NODE_SLOT_HEIGHT);
    //     ctx.lineTo(x - 34, y + LiteGraph.NODE_SLOT_HEIGHT * 0.5);
    //     ctx.fill();
    // }

    onExecute() {
        // var sel = this.getInputData("in");
        const sel = String(this.getInputOrProperty("in"));
        // fires when the selection changes, not on every step (B14)
        if (sel === this._last_selection) return;
        this._last_selection = sel;
        let found = false;
        for(let iS in this.outputs){
            let outSlot = this.outputs[iS];
            if(outSlot.type == LiteGraph.EVENT && (outSlot.name == sel || outSlot.label == sel)){
                this.selected = outSlot.name; //iS;
                found = true;
                this.triggerSlot(outSlot.name); //iS);
                break;
            }
        }
        if(!found){
            this.selected = 0;
            this.triggerSlot("default");
        }
    }

    onGetOutputs() {
        return [
            ["val", LiteGraph.EVENT, {removable: true, nameLocked: false}]
        ];
    }
}
LiteGraph.registerNodeType("events/switch", EventSwitch);

// ---- changes, edges and pacing ----------------------------------------------------------------
// Each of these starts fresh when the graph starts or the document is reopened: what it has seen is
// runtime state of the instance, and is never saved. Data outputs are set before an event fires.

// an event emitter cannot be ON_REQUEST: triggers are dropped while data is pulled
const EMITTER_MODES = [LiteGraph.ALWAYS, LiteGraph.ON_EVENT, LiteGraph.ON_TRIGGER, LiteGraph.NEVER];

LiteGraph.defineNodeType("events/change", {
    display_name: "On Change",
    description: "Fire an event when a value changes.",
    usage: "The first value is remembered without an event; turn emit_first on to fire for it too. A wire without a value is ignored. An object counts as changed when it is another object, not when its content changes. Send reset to forget the last value.",
    search_aliases: ["changed", "detect change", "value changed"],
    properties: { emit_first: { default: false, type: "boolean", description: "Fire for the first value too." } },
    inputs: [{ name: "value", type: 0, tooltip: "The value to follow." }, { name: "reset", type: LiteGraph.ACTION, tooltip: "Forgets the last value." }],
    outputs: [
        { name: "changed", type: LiteGraph.EVENT, tooltip: "Fires when the value changed. It carries the new value." },
        { name: "value", type: 0, tooltip: "The current value." },
        { name: "previous", type: 0, tooltip: "The value before the last change." },
    ],
    examples: ["Connect a slider to value and a Counter to changed: it counts how often the slider moved."],
    execution: { modes: EMITTER_MODES },
}, {
    onExecute(_param, options) {
        const value = this.getInputData(0);
        if (value === undefined) return;
        const first = !this._seen;
        if (!first && Object.is(value, this._value)) return;
        this.setOutputData(1, value);
        this.setOutputData(2, this._value);
        this._seen = true;
        this._value = value;
        if (!first || this.properties.emit_first) this.triggerSlot(0, value, null, options);
    },
    onAction(action) { if (action === "reset") this.forget(); },
    onStart() { this.forget(); },
    forget() {
        this._seen = false;
        this._value = undefined;
    },
});

for (const [type, title, edge, from, aliases] of [
    ["rising_edge", "Rising Edge", true, "false to true", ["became true", "on press"]],
    ["falling_edge", "Falling Edge", false, "true to false", ["became false", "on release"]],
]) {
    LiteGraph.defineNodeType(`events/${type}`, {
        display_name: title, search_aliases: aliases,
        description: `Fire an event when a condition goes from ${from}.`,
        usage: "Any value counts as true or false. The first value only sets the starting point, so a condition that is already there does not fire. Send reset to start again.",
        inputs: [{ name: "condition", type: "boolean", tooltip: "The condition to follow." }, { name: "reset", type: LiteGraph.ACTION, tooltip: "Forgets the last condition." }],
        outputs: [{ name: "edge", type: LiteGraph.EVENT, tooltip: `Fires when the condition goes from ${from}.` }],
        examples: [`Compare a number with a limit and connect the result: the event fires once, when the limit is ${edge ? "reached" : "no longer reached"}.`],
        execution: { modes: EMITTER_MODES },
    }, {
        onExecute(_param, options) {
            const condition = Boolean(this.getInputData(0));
            const fires = this._condition === !edge && condition === edge;
            this._condition = condition;
            if (fires) this.triggerSlot(0, condition, null, options);
        },
        onAction(action) { if (action === "reset") this._condition = undefined; },
        onStart() { this._condition = undefined; },
    });
}

LiteGraph.defineNodeType("events/toggle_state", {
    display_name: "Toggle State",
    description: "Keep a state that events turn on and off.",
    usage: "Send toggle to switch it, or on and off to set it. changed fires only when the state is different, after the state output has it. The state starts at initial each time the graph starts.",
    search_aliases: ["flip", "switch on and off", "latch", "flip flop"],
    properties: { initial: { default: false, type: "boolean", description: "The state when the graph starts." } },
    inputs: [
        { name: "toggle", type: LiteGraph.ACTION, tooltip: "Switches the state." },
        { name: "on", type: LiteGraph.ACTION, tooltip: "Turns it on." },
        { name: "off", type: LiteGraph.ACTION, tooltip: "Turns it off." },
    ],
    outputs: [{ name: "changed", type: LiteGraph.EVENT, tooltip: "Fires when the state changed. It carries the new state." }, { name: "state", type: "boolean", tooltip: "The current state." }],
    examples: ["Connect a button to toggle: the first press turns the state on, the next one off."],
    execution: { modes: EMITTER_MODES },
}, {
    getState() { return this._state ?? Boolean(this.properties.initial); },
    onExecute() { this.setOutputData(1, this.getState()); },
    onAction(action, _param, options) {
        const before = this.getState();
        const state = action === "toggle" ? !before : action === "on" ? true : action === "off" ? false : before;
        this._state = state;
        this.setOutputData(1, state);
        if (state !== before) this.triggerSlot(0, state, null, options);
    },
    onStart() { this._state = undefined; },
});

LiteGraph.defineNodeType("events/previous_value", {
    display_name: "Previous Value",
    description: "Get the value from the step before.",
    usage: "The output is what the input had one step earlier. In the first step it has no value. Subtract it from the current value to see how fast something changes.",
    search_aliases: ["last value", "one step delay", "history"],
    inputs: [{ name: "value", type: 0, tooltip: "The value to follow." }],
    outputs: [{ name: "previous", type: 0, tooltip: "The value of the step before." }],
    examples: ["Feed 1, 2 and 3 in three steps: the output is empty, then 1, then 2."],
    execution: { ticks: true, modes: [LiteGraph.ALWAYS, LiteGraph.NEVER] },
}, {
    onExecute() {
        this.setOutputData(0, this._previous);
        this._previous = this.getInputData(0);
    },
    onStart() { this._previous = undefined; },
});

LiteGraph.defineNodeType("events/on_start", {
    display_name: "On Start",
    description: "Fire an event once when the graph starts.",
    usage: "started fires in the first step, before the nodes that follow it. It fires again after the graph is stopped and started.",
    search_aliases: ["begin", "on load", "init", "on play", "setup"],
    inputs: [],
    outputs: [{ name: "started", type: LiteGraph.EVENT, tooltip: "Fires once, in the first step." }],
    examples: ["Connect started to a Variable or to a request node to prepare the graph."],
    execution: { modes: [LiteGraph.ALWAYS, LiteGraph.NEVER] },
}, {
    onExecute(_param, options) {
        if (this._started) return;
        this._started = true; // before the event, which may run this node again
        this.triggerSlot(0, null, null, options);
    },
    onStart() { this._started = false; },
});

// ---- lifecycle ---------------------------------------------------------------------------------

LiteGraph.defineNodeType("events/on_tick", {
    display_name: "On Tick",
    description: "Fire an event in every step.",
    usage: "tick fires once per step, after dt, time and frame are up to date. It fires under every execution model. Multiply a speed by dt to move at the same pace on every computer. Most nodes run in every step by themselves: use this to start a chain of events.",
    search_aliases: ["every frame", "update", "loop", "each step"],
    inputs: [],
    outputs: [
        { name: "tick", type: LiteGraph.EVENT, tooltip: "Fires in every step. It carries dt." },
        { name: "dt", type: "number", tooltip: "The time since the last step, in seconds." },
        { name: "time", type: "number", tooltip: "The time since the start, in seconds." },
        { name: "frame", type: "number", tooltip: "The number of this step, from 1." },
    ],
    examples: ["Connect tick to a Counter: it counts the steps since the start."],
    execution: { ticks: true, emit: "immediate", modes: [LiteGraph.ALWAYS, LiteGraph.NEVER] },
}, {
    onExecute(_param, options) {
        const { elapsed_time, globaltime } = this.graph;
        this._frame = (this._frame ?? 0) + 1;
        this.setOutputData(1, elapsed_time);
        this.setOutputData(2, globaltime);
        this.setOutputData(3, this._frame);
        this.triggerSlot(0, elapsed_time, null, options);
    },
    onStart() { this._frame = 0; },
});

for (const [type, title, event, method, description, usage, aliases] of [
    ["on_stop", "On Stop", "stopped", "onBeforeStop", "Fire an event when the graph stops.",
        "stopped fires before the nodes let go of what they hold, so the nodes that follow it still work. What waits for a later step, such as a Delay, does not run any more. It carries the reason: stop, or error after a failure.", ["end", "on exit", "cleanup", "on end"]],
    ["on_pause", "On Pause", "paused", "onPause", "Fire an event when the graph is paused.",
        "Pausing holds the steps and the clock. Events still pass, so the nodes that follow it run at once.", ["hold", "on suspend"]],
    ["on_resume", "On Resume", "resumed", "onUnpause", "Fire an event when a paused graph goes on.",
        "resumed fires before the next step. The clock goes on from where it stood.", ["continue", "unpause"]],
]) {
    LiteGraph.defineNodeType(`events/${type}`, {
        display_name: title, description, usage, search_aliases: aliases,
        inputs: [],
        outputs: [{ name: event, type: LiteGraph.EVENT, tooltip: description }],
        examples: [`Connect ${event} to Log Event to see when it happens.`],
        execution: { emit: "immediate", modes: EMITTER_MODES },
    }, {
        [method](reason) { this.triggerSlot(0, reason ?? null); },
    });
}

// ---- events called by name -----------------------------------------------------------------------

const PARAMETERS = { default: "", type: "string", description: "The values the event brings, as name:type with commas between them. Example: amount:number, target:string" };

/** "amount:number, target" as [{name: "amount", type: "number"}, {name: "target", type: 0}] */
function eventParameters(text) {
    const parameters = new Map();
    for (const part of String(text ?? "").split(",")) {
        const [name, type = ""] = part.split(":").map((word) => word.trim());
        if (name && !parameters.has(name)) parameters.set(name, { name, type: type || 0 });
    }
    return [...parameters.values()];
}

/** Matches the slots after the first `fixed` ones to the parameters; a slot that stays keeps its wires. */
function syncParameterSlots(node, side, fixed) {
    const wanted = eventParameters(node.properties.parameters).filter(({ name }) => !node[side].slice(0, fixed).some((slot) => slot.name === name));
    const input = side === "inputs";
    for (let index = node[side].length - 1; index >= fixed; index--) {
        if (wanted.some(({ name }) => name === node[side][index].name)) continue;
        if (!node.graph) node[side].splice(index, 1); // no graph, no wires
        else if (input) node.removeInput(index);
        else node.removeOutput(index);
    }
    for (const { name, type } of wanted) {
        const slot = node[side].slice(fixed).find((entry) => entry.name === name);
        if (slot) slot.type = type;
        else if (input) node.addInput(name, type);
        else node.addOutput(name, type);
    }
}

/** the values on the parameter inputs, by name */
function parameterValues(node, fixed) {
    const values = {};
    for (let index = fixed; index < node.inputs.length; index++) values[node.inputs[index].name] = node.getInputData(index);
    return values;
}

/** a restored document has its slots already */
const isRestoring = (node) => !!node.graph?.isConfiguring;

/** gives the Call Event nodes that reach a receiver its parameters */
function updateCallers(receiver) {
    const visit = (graph) => {
        for (const node of [...graph._nodes]) {
            if (node.type === "events/call_event" && NamedEvents.find(graph, node.properties.name).includes(receiver)) node.setProperty("parameters", receiver.properties.parameters);
            if (node.subgraph && node.subgraph !== graph) visit(node.subgraph);
        }
    };
    visit(receiver.graph);
}

/** what nodes that receive events by name share; their parameters are slots after the first ones */
const receiverMethods = (side, fixed) => ({
    setup() { this.addWidget("text", "name", this.properties.name, "name"); },
    onAdded(graph) { NamedEvents.add(graph, this); },
    onRemoved(graph) { NamedEvents.remove(graph ?? this.graph, this); },
    onPropertyChanged(name) {
        if (name !== "parameters" || isRestoring(this)) return;
        syncParameterSlots(this, side, fixed);
        if (this.graph) updateCallers(this);
    },
    getTitle() { return this.title && this.title !== this.constructor.title ? this.title : `${this.constructor.title}: ${this.properties.name}`; },
});

/** a list of the names in use, and the title that shows the one picked */
const callerMethods = (property, accepts) => ({
    setup() { this.addWidget("combo", property, this.properties[property], property, { values: (_widget, node) => NamedEvents.names((node ?? this).graph, accepts) }); },
    getTitle() { return this.title && this.title !== this.constructor.title ? this.title : `${this.constructor.title}: ${this.properties[property]}`; },
});
const isDispatcher = (node) => node.type === "events/dispatcher";

LiteGraph.defineNodeType("events/custom_event", {
    display_name: "Custom Event",
    description: "Start a chain of events by name.",
    usage: "Give it a name, and call it with Call Event from this graph or from any subgraph in it. List the values it brings in parameters: each one becomes an output, set before called fires. Two with the same name in one graph both run, in the order they were added. In code: graph.callEvent(name, values).",
    search_aliases: ["receive", "function", "handler", "listener", "named event"],
    properties: { name: { default: "my_event", type: "string", description: "The name to call it by." }, parameters: PARAMETERS },
    inputs: [],
    outputs: [{ name: "called", type: LiteGraph.EVENT, tooltip: "Fires when the event is called." }],
    dynamic: { outputs: { type: 0, pattern: "the parameters", min: 0 } },
    examples: ["Name it hit with the parameter amount:number, and subtract amount from a Variable named health."],
    execution: { emit: "immediate", modes: EMITTER_MODES },
}, {
    ...receiverMethods("outputs", 1),
    onAction(action, param, options) {
        if (action !== "receive") return;
        const values = options?.event_values ?? {};
        for (let index = 1; index < this.outputs.length; index++) this.setOutputData(index, values[this.outputs[index].name]);
        this.triggerSlot(0, param);
    },
});

LiteGraph.defineNodeType("events/call_event", {
    display_name: "Call Event",
    description: "Call a Custom Event or a Dispatcher by name.",
    usage: "Pick the name of an event in this graph or in a graph around it; the nearest one with the name answers. The inputs follow the parameters of the event. done fires when everything the event started has returned. A name that nothing has is reported on the node.",
    search_aliases: ["send", "run event", "trigger event", "invoke"],
    properties: { name: { default: "my_event", type: "string", description: "The name of the event." }, parameters: PARAMETERS },
    inputs: [{ name: "call", type: LiteGraph.ACTION, tooltip: "Calls the event." }],
    outputs: [{ name: "done", type: LiteGraph.EVENT, tooltip: "Fires after the event, with what call carried." }],
    dynamic: { inputs: { type: 0, pattern: "the parameters", min: 0 } },
    examples: ["Connect a button to call and pick hit: every press runs the Custom Event named hit."],
    execution: { emit: "immediate", modes: EMITTER_MODES },
}, {
    ...callerMethods("name"),
    onPropertyChanged(name) {
        if (isRestoring(this)) return;
        if (name === "parameters") syncParameterSlots(this, "inputs", 1);
        if (name !== "name" || !this.graph) return;
        const [event] = NamedEvents.find(this.graph, this.properties.name);
        if (event) this.setProperty("parameters", event.properties.parameters);
    },
    onAction(action, param, options) {
        if (action !== "call") return;
        const { name } = this.properties;
        if (!NamedEvents.call(this.graph, name, parameterValues(this, 1), param)) {
            ExecutionEngine.drop(this, "no-event", { message: `${this.type} ${this.id}: nothing receives the event "${name}" here` });
        }
        this.triggerSlot(0, param, null, options);
    },
});

const DISPATCHER_INPUTS = 4;
LiteGraph.defineNodeType("events/dispatcher", {
    display_name: "Event Dispatcher",
    description: "Call every event that is bound to it.",
    usage: "Bind Custom Events to it with Bind Event while the graph runs; call then runs them in the order they were bound. Call Event reaches it by name too. Bindings are not saved: bind again from On Start. Add handler in the node menu makes a Bind Event and its Custom Event.",
    search_aliases: ["multicast", "delegate", "signal", "publish", "observer"],
    properties: { name: { default: "my_dispatcher", type: "string", description: "The name to bind to and to call it by." }, parameters: PARAMETERS },
    inputs: [
        { name: "call", type: LiteGraph.ACTION, tooltip: "Calls the bound events." },
        { name: "bind", type: LiteGraph.ACTION, tooltip: "Binds the event whose name it carries." },
        { name: "unbind", type: LiteGraph.ACTION, tooltip: "Takes out the event whose name it carries." },
        { name: "unbind_all", type: LiteGraph.ACTION, tooltip: "Takes out every event." },
    ],
    outputs: [{ name: "done", type: LiteGraph.EVENT, tooltip: "Fires after the bound events." }, { name: "bound", type: "number", tooltip: "How many events are bound." }],
    dynamic: { inputs: { type: 0, pattern: "the parameters", min: 0 } },
    examples: ["Bind a sound and a score event to a dispatcher named goal: one call runs both."],
    execution: { emit: "immediate", modes: EMITTER_MODES },
}, {
    ...receiverMethods("inputs", DISPATCHER_INPUTS),
    onStart() { this.unbindAll(); },
    onStop() { this.unbindAll(); },
    /** Binds the event `name` as `graph` finds it, once. */
    bind(graph, name) {
        if (!name || this.isBound(graph, name)) return false;
        this._bindings = [...(this._bindings ?? []), { graph, name }];
        this.setOutputData(1, this._bindings.length);
        return true;
    },
    isBound(graph, name) { return !!this._bindings?.some((binding) => binding.graph === graph && binding.name === name); },
    unbind(graph, name) {
        if (!this.isBound(graph, name)) return false;
        this._bindings = this._bindings.filter((binding) => binding.graph !== graph || binding.name !== name);
        this.setOutputData(1, this._bindings.length);
        return true;
    },
    unbindAll() {
        this._bindings = [];
        this.setOutputData(1, 0);
    },
    onAction(action, param, options) {
        if (action === "bind") this.bind(this.graph, String(param ?? ""));
        else if (action === "unbind") this.unbind(this.graph, String(param ?? ""));
        else if (action === "unbind_all") this.unbindAll();
        else if (action === "call" || action === "receive") {
            const values = action === "call" ? parameterValues(this, DISPATCHER_INPUTS) : options?.event_values;
            const root = this.graph.rootGraph;
            // a new list per change, so a handler may bind and unbind while the events run
            const bindings = (this._bindings ?? []).filter((binding) => binding.graph.rootGraph === root);
            if (!bindings.length) ExecutionEngine.drop(this, "unbound", { message: `${this.type} ${this.id}: "${this.properties.name}" is called and no event is bound to it` });
            for (const { graph, name } of bindings) {
                if (!NamedEvents.call(graph, name, values, param)) ExecutionEngine.drop(this, "no-event", { message: `${this.type} ${this.id}: nothing receives the bound event "${name}"` });
            }
            this.triggerSlot(0, param);
        }
    },
    /** Adds a Bind Event and a Custom Event for this dispatcher, as one undo step. */
    addHandler() {
        const { graph } = this;
        const names = NamedEvents.names(graph);
        let event = `on_${this.properties.name}`;
        for (let number = 2; names.includes(event); number++) event = `on_${this.properties.name}_${number}`;
        const create = (type, x, properties) => {
            const node = LiteGraph.createNode(type);
            node.pos = [this.pos[0] + x, this.pos[1] + this.size[1] + 60];
            graph.add(node);
            for (const [name, value] of Object.entries(properties)) node.setProperty(name, value);
            return node;
        };
        let added;
        graph.transact("Add event handler", () => {
            const handler = create("events/custom_event", 240, { name: event, parameters: this.properties.parameters });
            added = [create("events/bind_event", 0, { dispatcher: this.properties.name, event }), handler];
        });
        return added;
    },
    getExtraMenuOptions(canvas) {
        return [{ id: "node.dispatcher-handler", content: "Add handler", callback: () => { this.addHandler(); canvas?.setDirty(true, true); } }];
    },
});

LiteGraph.defineNodeType("events/bind_event", {
    display_name: "Bind Event",
    description: "Make a Dispatcher call a Custom Event.",
    usage: "Pick the dispatcher and the event. bind adds the event to it, once; unbind takes it out. Both names are found in this graph first, then in the graphs around it.",
    search_aliases: ["subscribe", "assign event", "add listener", "connect event"],
    properties: { dispatcher: { default: "my_dispatcher", type: "string", description: "The name of the dispatcher." }, event: { default: "my_event", type: "string", description: "The name of the event to bind." } },
    inputs: [{ name: "bind", type: LiteGraph.ACTION, tooltip: "Binds the event." }, { name: "unbind", type: LiteGraph.ACTION, tooltip: "Takes the event out." }],
    outputs: [{ name: "done", type: LiteGraph.EVENT, tooltip: "Fires after bind and unbind." }],
    examples: ["Connect On Start to bind, so the event is bound each time the graph starts."],
    execution: { emit: "immediate", modes: EMITTER_MODES },
}, {
    setup() {
        const names = (accepts) => (_widget, node) => NamedEvents.names((node ?? this).graph, accepts);
        this.addWidget("combo", "dispatcher", this.properties.dispatcher, "dispatcher", { values: names(isDispatcher) });
        this.addWidget("combo", "event", this.properties.event, "event", { values: names((node) => !isDispatcher(node)) });
    },
    onAction(action, param, options) {
        const { dispatcher, event } = this.properties;
        const found = NamedEvents.find(this.graph, dispatcher, isDispatcher);
        if (!found.length) ExecutionEngine.drop(this, "no-event", { message: `${this.type} ${this.id}: there is no dispatcher "${dispatcher}" here` });
        for (const node of found) {
            if (action === "unbind") node.unbind(this.graph, event);
            else node.bind(this.graph, event);
        }
        this.triggerSlot(0, param, null, options);
    },
});

LiteGraph.defineNodeType("events/sample_and_hold", {
    display_name: "Sample and Hold",
    description: "Take a value when an event arrives, and keep it.",
    usage: "The output stays at the value of the last sample event. Before the first one it has no value; turn first on to take the first value by itself. The value is not saved with the graph; use Data Store for that.",
    search_aliases: ["latch", "freeze value", "snapshot", "hold"],
    properties: { first: { default: false, type: "boolean", description: "Take the first value without an event." } },
    inputs: [{ name: "value", type: 0, tooltip: "The value to follow." }, { name: "sample", type: LiteGraph.ACTION, tooltip: "Takes the current value." }],
    outputs: [{ name: "held", type: 0, tooltip: "The value of the last sample." }, { name: "sampled", type: LiteGraph.EVENT, tooltip: "Fires after a sample. It carries the value." }],
    examples: ["Connect Random to value and a button to sample: each press keeps one random number."],
    execution: { modes: EMITTER_MODES },
}, {
    onExecute() {
        if (!this._taken && this.properties.first) {
            const value = this.getInputData(0);
            if (value !== undefined) { this._taken = true; this._held = value; }
        }
        this.setOutputData(0, this._held);
    },
    onAction(_action, _param, options) {
        this._taken = true;
        this._held = this.getInputData(0);
        this.setOutputData(0, this._held);
        this.triggerSlot(1, this._held, null, options);
    },
    onStart() { this._taken = false; this._held = undefined; },
});

const PACED = (name) => ({ ticks: true, modes: [LiteGraph.ALWAYS, LiteGraph.NEVER], rate: (node) => stepsForWait(node, name) });
/** a time in milliseconds from an input or its property; 0 when it is not usable */
const milliseconds = (node, name) => Math.max(0, Number(node.getInputOrProperty(name)) || 0);

LiteGraph.defineNodeType("events/debounce", {
    display_name: "Debounce",
    description: "Wait until events stop, then pass the last one on.",
    usage: "Each event restarts the wait. When delay_ms milliseconds of graph time pass without another, the last event goes out. Send cancel to drop it. Stopping the graph drops it too.",
    search_aliases: ["settle", "after typing", "wait for quiet"],
    properties: { delay_ms: { default: 300, type: "number", min: 0, step: 100, precision: 0, unit: "ms", description: "The quiet time, in milliseconds." } },
    inputs: [
        { name: "event", type: LiteGraph.ACTION, tooltip: "The events to settle." },
        { name: "delay_ms", type: "number", property: "delay_ms", tooltip: "The quiet time, in milliseconds." },
        { name: "cancel", type: LiteGraph.ACTION, tooltip: "Drops the waiting event." },
    ],
    outputs: [{ name: "settled", type: LiteGraph.EVENT, tooltip: "Fires once after the last event, with its payload." }],
    examples: ["With a delay of 300, five quick events give one, 300 ms after the fifth."],
    execution: PACED("delay_ms"),
}, {
    onAction(action, param) {
        this._waiting = action === "event" ? { left: milliseconds(this, "delay_ms"), param } : null;
    },
    onExecute(_param, options) {
        const waiting = this._waiting;
        if (!waiting) return;
        waiting.left -= this.graph.elapsed_time * 1000;
        if (waiting.left > 0) return;
        this._waiting = null; // before the event, which may send a new one here
        this.triggerSlot(0, waiting.param, null, options);
    },
    onStop() { this._waiting = null; },
});

LiteGraph.defineNodeType("events/throttle", {
    display_name: "Throttle",
    description: "Pass on at most one event per interval.",
    usage: "The first event goes out at once. Events in the next interval_ms milliseconds of graph time are dropped; turn trailing on to pass on the last of them when the interval ends. Send reset to accept the next event at once.",
    search_aliases: ["rate limit", "limit events", "cooldown"],
    properties: {
        interval_ms: { default: 300, type: "number", min: 0, step: 100, precision: 0, unit: "ms", description: "The shortest time between two events, in milliseconds." },
        trailing: { default: false, type: "boolean", description: "Pass on the last dropped event when the interval ends." },
    },
    inputs: [
        { name: "event", type: LiteGraph.ACTION, tooltip: "The events to limit." },
        { name: "interval_ms", type: "number", property: "interval_ms", tooltip: "The shortest time between two events, in milliseconds." },
        { name: "reset", type: LiteGraph.ACTION, tooltip: "Accepts the next event at once." },
    ],
    outputs: [{ name: "event", type: LiteGraph.EVENT, tooltip: "At most one event per interval, with its payload." }],
    examples: ["With an interval of 1000, a Timer of 100 ms gives about one event per second."],
    execution: PACED("interval_ms"),
}, {
    onAction(action, param, options) {
        if (action === "reset") this.release();
        else if (this._left > 0) this._held = { param };
        else this.pass(param, options);
    },
    onExecute(_param, options) {
        if (!(this._left > 0)) return;
        this._left -= this.graph.elapsed_time * 1000;
        if (this._left > 0) return;
        const held = this._held;
        this.release();
        if (held && this.properties.trailing) this.pass(held.param, options);
    },
    pass(param, options) {
        this._left = milliseconds(this, "interval_ms");
        this.triggerSlot(0, param, null, options);
    },
    release() {
        this._left = 0;
        this._held = null;
    },
    onStop() { this.release(); },
});

// nodes that only react to events (no onExecute): nothing to do in a step
LiteGraph.declareNodeExecution([
    "events/once", "events/waitAll", "events/filter", "events/log", "events/sequence", "events/dispatcher",
    "events/custom_event", "events/call_event", "events/bind_event", "events/on_stop", "events/on_pause", "events/on_resume",
], { default_mode: LiteGraph.ON_EVENT });
// Kept ALWAYS: nodes that follow a value or the clock in each step (switch, branch, change, the edges, timer,
// delay, ...), and nodes that keep one (counter, semaphore, stepper, data_store, ...): their outputs are also
// there for a host and for the next step.

LiteGraph.packs.close("litegraph/events");

// basic nodes come first in search (def.common)
LiteGraph.declareNodeSearch(["events/timer", "events/delay", "events/branch", "events/on_start", "events/custom_event", "events/call_event"], { common: 0.25 });
