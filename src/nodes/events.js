import { LiteGraph } from "../litegraph.js";
import { LGraphNode } from "../lgraphnode.js";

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
    static tags = ["debug"];
    static keywords = ["print"];
    static desc = "Write an event payload to the host console.";
    static usage = "Connect an event to event. The info log shows the payload and the debug log includes the action and delivery context.";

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

    static title = "TriggerEvent";
    static desc = "Emit true or false events from a condition and signal changes.";
    static usage = "Connect if. With only_on_change enabled, the first sample establishes the baseline. Turn it off to emit the current branch on every execution.";
    // an event emitter cannot be ON_REQUEST: triggers are dropped while data is pulled (A4)
    static def = { execution: { modes: [LiteGraph.ALWAYS, LiteGraph.ON_EVENT, LiteGraph.ON_TRIGGER, LiteGraph.NEVER] } };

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

    static title = "WaitAll";
    static desc = "Wait for an event on every action input.";
    static usage = "Connect an event to each barrier input. The output forwards the payload of the final arrival and starts a fresh round. Use + to add another input.";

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
    static desc = "Advance through numbered event outputs.";
    static usage = "Send step to fire the selected event and advance, or reset to return to zero. A wired index selects the active output without overwriting the saved fallback.";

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
}
LiteGraph.registerNodeType("events/stepper", Stepper);

// Filter events
class FilterEvent {

    static title = "Filter Event";
    static desc = "Forward event payloads that pass the configured filters.";
    static usage = "Set equal_to, has_property or property_equal_to to filter incoming payloads. Blank fields disable their check. Null and undefined payloads are ignored.";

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

    static title = "Branch";
    static desc = "Route an event using a boolean condition.";
    static usage = "Send an event to in. The node reads cond at delivery time and forwards the original payload through true or false.";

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
    static keywords = ["count"];
    static desc = "Count increment and decrement events and publish the current count.";
    static usage = "Send inc, dec or reset to update num. change carries the new count. Enable Count Exec. to increment on execution as well.";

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


// Show value inside the debug console
class DelayEvent {
    static inputProperties = { time_in_ms: "time_in_ms" };

    static title = "Delay";
    static keywords = ["wait"];
    static desc = "Deliver an event after a delay measured in graph time.";
    // counts time in the step loop: ALWAYS only (B7)
    static def = {
        execution: { ticks: true, modes: [LiteGraph.ALWAYS, LiteGraph.NEVER] },
        usage: "Send an event to the input; on_time fires time_in_ms later, while the graph is running.",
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
    static keywords = ["interval", "clock", "tick"];
    static desc = "Emit a tick at a configurable graph-time interval.";
    static def = {
        execution: { ticks: true, modes: [LiteGraph.ALWAYS, LiteGraph.NEVER] },
        usage: "Start the graph; on_tick fires every interval milliseconds. A start point for event flows.",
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

    static title = "Semaphore Event";
    static desc = "Route events through an open or closed gate.";
    static usage = "Send green to open and red to close. go forwards its payload through continue or blocked. is_green reports the current gate state.";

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
    static desc = "Forward one event per reset.";
    static usage = "Send an event to in. Further events are ignored until reset or the Reset button unlocks the node.";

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
    static desc = "Capture a data value when an assign event arrives.";
    static usage = "Connect data and trigger assign or use Store. The data output holds the captured value. Turn off serialize to keep the value out of saved workflows.";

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
    static desc = "Emit an event when the selection changes.";
    static usage = "Connect in or set the fallback property. Add and name outputs for cases. A selection without a matching output fires default.";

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

// declaration pass (flows track): nodes that only react to events (no onExecute)
LiteGraph.declareNodeExecution(["events/once", "events/waitAll", "events/filter", "events/log"], { default_mode: LiteGraph.ON_EVENT });
// Kept ALWAYS: counter, semaphore, stepper, switch and branch read data or count steps in onExecute,
// and basic/data_store mirrors its value there; ON_EVENT would stop that.

LiteGraph.packs.close("litegraph/events");
