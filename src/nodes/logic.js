import { LiteGraph } from "../litegraph.js";
import { LGraphNode } from "../lgraphnode.js";

// built-in pack: node types registered below belong to "litegraph/logic" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/logic", version: LiteGraph.VERSION, title: "Logic", description: "Boolean logic, branching (IF, selector, sequence) and loops (FOR, WHILE).", tags: ["logic", "flow"], tier: "essential", builtin: true });

// Keep original indices after removing control ports from data processing.
function dataInputIndices(node, start = 0) {
    const indices = [];
    for (let index = start; index < node.inputs.length; index++) {
        const input = node.inputs[index];
        if (input && input.type !== LiteGraph.ACTION && !LGraphNode.isExecSlot(input)) indices.push(index);
    }
    return indices;
}

class Selector {

    static title = "Selector";
    static keywords = ["switch", "choose", "pick"];
    static desc = "Route one of several inputs to a single output.";
    static usage = "Connect sel and values A through D. The rounded selector wraps around the available choices. Add E through H for more choices.";

    constructor() {
        this.addInput("sel", "number");
        this.addInput("A");
        this.addInput("B");
        this.addInput("C");
        this.addInput("D");
        this.addOutput("out");

        this.selected = 0;
    }

    onDrawBackground(ctx) {
        if (this.flags.collapsed) {
            return;
        }
        ctx.fillStyle = "#AFB";
        const y = (this._selectedSlot ?? this.selected + 1) * LiteGraph.NODE_SLOT_HEIGHT + 6;
        ctx.beginPath();
        ctx.moveTo(50, y);
        ctx.lineTo(50, y + LiteGraph.NODE_SLOT_HEIGHT);
        ctx.lineTo(34, y + LiteGraph.NODE_SLOT_HEIGHT * 0.5);
        ctx.fill();
    }

    onExecute() {
        const choices = dataInputIndices(this, 1);
        const selector = this.getInputData(0);
        const index = Number.isFinite(selector) ? Math.round(selector) : 0;
        this.selected = choices.length ? ((index % choices.length) + choices.length) % choices.length : 0;
        this._selectedSlot = choices[this.selected];
        const value = this._selectedSlot === undefined ? undefined : this.getInputData(this._selectedSlot);
        if (value !== undefined || this.getCompatibilityProfile() !== "legacy") this.setOutputData(0, value);
    }

    onGetInputs() {
        return [
            ["E", 0],
            ["F", 0],
            ["G", 0],
            ["H", 0],
        ];
    }
}
LiteGraph.registerNodeType("logic/selector", Selector);


class Sequence {

    static title = "Sequence";
    static desc = "Select an item from an array or comma-separated text.";
    static usage = "Set sequence or feed a list into seq. The rounded index wraps around the list. An empty array outputs undefined. The node retains the last valid list until a new list or property edit is received.";

    constructor() {
        this.properties = {sequence: "A,B,C"};
        this.addInput("index", "number");
        this.addInput("seq");
        this.addOutput("out");

        this.index = 0;
        this.values = this.properties.sequence.split(",");
    }

    onPropertyChanged(name, value) {
        if (name == "sequence" && typeof value === "string") {
            this.values = value.split(",");
            this.current_sequence = undefined;
        }
    }

    onExecute() {
        var seq = this.getInputData(1);
        if (seq && seq != this.current_sequence) {
            if (typeof seq === "string") this.values = seq.split(",");
            else if (Array.isArray(seq)) this.values = seq;
            this.current_sequence = seq;
        }
        var index = this.getInputData(0);
        if (typeof index === "string" && index.trim() !== "") {
            index = Number(index); // "2" still selects the third value
        }
        if (typeof index !== "number" || !Number.isFinite(index)) {
            index = 0;
        }
        var count = this.values.length || 1;
        this.index = index = ((Math.round(index) % count) + count) % count;

        this.setOutputData(0, this.values[index]);
    }
}
LiteGraph.registerNodeType("logic/sequence", Sequence);


class logicAnd {

    static title = "AND";
    static desc = "Test whether all data inputs are truthy.";
    static usage = "Connect a and b. Add more and inputs as needed. A disconnected data input counts as false.";

    constructor() {
        this.properties = {};
        this.addInput("a", "boolean");
        this.addInput("b", "boolean");
        this.addOutput("out", "boolean");
    }

    onExecute() {
        const indices = dataInputIndices(this);
        this.setOutputData(0, indices.every((index) => Boolean(this.getInputData(index))));
    }

    onGetInputs() {
        return [["and", "boolean"]];
    }
}
LiteGraph.registerNodeType("logic/AND", logicAnd);


class logicOr {

    static title = "OR";
    static desc = "Test whether any data input is truthy.";
    static usage = "Connect a and b. Add more or inputs as needed. A disconnected data input counts as false.";

    constructor() {
        this.properties = {};
        this.addInput("a", "boolean");
        this.addInput("b", "boolean");
        this.addOutput("out", "boolean");
    }

    onExecute() {
        const indices = dataInputIndices(this);
        this.setOutputData(0, indices.some((index) => Boolean(this.getInputData(index))));
    }

    onGetInputs() {
        return [["or", "boolean"]];
    }
}
LiteGraph.registerNodeType("logic/OR", logicOr);


class logicNot {
    static title = "NOT";
    static desc = "Invert the truthiness of a value.";
    static usage = "Connect in. A disconnected input or a falsy value produces true.";
    constructor() {
        this.properties = {};
        this.addInput("in", "boolean");
        this.addOutput("out", "boolean");
    }

    onExecute() {
        var ret = !this.getInputData(0);
        this.setOutputData(0, ret);
    }
}
LiteGraph.registerNodeType("logic/NOT", logicNot);


class logicCompare {

    static title = "bool == bool";
    static desc = "Check whether all data inputs compare equal.";
    static usage = "Connect a and b. Add more bool inputs as needed. The comparison uses JavaScript loose equality.";

    constructor() {
        this.properties = {};
        this.addInput("a", "boolean");
        this.addInput("b", "boolean");
        this.addOutput("out", "boolean");
    }

    onExecute() {
        const indices = dataInputIndices(this);
        const first = this.getInputData(indices[0]);
        this.setOutputData(0, indices.slice(1).every((index) => this.getInputData(index) == first));
    }

    onGetInputs() {
        return [["bool", "boolean"]];
    }
}
LiteGraph.registerNodeType("logic/CompareBool", logicCompare);


class logicBranch {

    static title = "Branch";
    static keywords = ["if", "condition", "else"];
    static desc = "Route execution to the true or false branch.";
    // a trigger node; in ALWAYS mode it branches only when the condition changes (B14)
    static def = {
        execution: { modes: [LiteGraph.ON_TRIGGER, LiteGraph.ALWAYS, LiteGraph.ON_EVENT, LiteGraph.NEVER] },
        usage: "Send an event to onTrigger; true or false fires depending on condition.",
    };

    constructor() {
        this.properties = {};
        this.addInput("onTrigger", LiteGraph.ACTION);
        this.addInput("condition", "boolean");
        this.addOutput("true", LiteGraph.EVENT);
        this.addOutput("false", LiteGraph.EVENT);
        this.mode = LiteGraph.ON_TRIGGER;
    }

    onExecute(_param, _options) {
        const condition = this.getInputData(1);
        // run by the step loop (ALWAYS mode, not triggered): only a changed condition branches (B14);
        // outside legacy the call id is the scope id, so the step's own turn tells it
        const legacy = !this.graph || LiteGraph.ExecutionEngine.rulesFor(this.graph).legacy;
        const stepped = this.mode === LiteGraph.ALWAYS && (legacy
            ? (!_options?.action_call || String(_options.action_call).startsWith(`${this.id}_exec_`))
            : this.graph._step_node === this);
        if (stepped) {
            if (condition === this._last_condition) return;
            this._last_condition = condition;
        }
        if (condition) {
            this.triggerSlot(0, _param, null, _options);
        } else {
            this.triggerSlot(1, _param, null, _options);
        }
    }
}
LiteGraph.registerNodeType("logic/IF", logicBranch);


/** loops deliver their body now in every model (emit: "immediate"), and "break" reaches them during the loop */
const LOOP_EXECUTION = Object.freeze({
    emit: "immediate", loop: true, immediate_inputs: ["break"], default_mode: LiteGraph.ON_EVENT,
    modes: [LiteGraph.ALWAYS, LiteGraph.ON_EVENT, LiteGraph.ON_TRIGGER, LiteGraph.NEVER],
});
/** fires a loop's "completed" output (nodes saved before Wave 6 do not have it) */
function loopCompleted(node, param) {
    const slot = node.findOutputSlot("completed");
    if (slot >= 0) node.triggerSlot(slot, param);
}

function loopNumber(value, fallback) {
    if (value == null) return fallback;
    return ["number", "string", "boolean"].includes(typeof value) ? Number(value) : NaN;
}

class logicFor {
    constructor() {
        this.properties = { };
        this.addInput("start", "number");
        this.addInput("nElements", "number");
        this.addInput("do", LiteGraph.ACTION);
        this.addInput("break", LiteGraph.ACTION);
        this.addOutput("do", LiteGraph.EVENT);
        this.addOutput("index", "number");
        this.addOutput("completed", LiteGraph.EVENT);
        this.started = false;
        this.stopped = false;
    }

    static title = "FOR";
    static keywords = ["loop", "repeat"];
    static desc = "Run the loop body for a count of indices.";
    static def = {
        execution: LOOP_EXECUTION,
        usage: "Send an event to do; the do output fires nElements times with index counting from start, then completed fires. Non-finite ranges complete without running the body. Nodes pulled from index see each value.",
    };

    onExecute(param) {
        if (!this.started) return;
        const start = loopNumber(this.getInputData(0), 0);
        const count = loopNumber(this.getInputData(1), 0);
        const end = start + count;
        // A non-finite range or an index that can no longer advance cannot run a loop.
        for (let k = start; Number.isFinite(end) && k < end && k + 1 > k; k++) {
            LiteGraph.ExecutionEngine.iterate(this, k - start, () => {
                this.setOutputData(1, k);
                this.triggerSlot(0, param);
            });
            if (this.stopped) break;
        }
        this.started = false;
        this.stopped = true;
        loopCompleted(this, param);
    }

    onAction(action) {
        switch(action) {
            case "break":
                this.stopped = true;
                break;
            case "do":
                this.started = true;
                this.stopped = false;
                this.doExecute();
                break;
        }
    }
}
LiteGraph.registerNodeType("logic/CycleFOR", logicFor);

class logicForEach {
    constructor() {
        this.properties = { };
        this.addInput("array", "array");
        this.addInput("do", LiteGraph.ACTION);
        this.addInput("break", LiteGraph.ACTION);
        this.addOutput("do", LiteGraph.EVENT);
        this.addOutput("index", "number");
        this.addOutput("element", 0);
        this.addOutput("completed", LiteGraph.EVENT);
        this.started = false;
        this.stopped = false;
    }

    static title = "ForEach";
    static keywords = ["loop", "iterate", "each"];
    static desc = "Run the loop body for each element in an array.";
    static def = {
        execution: LOOP_EXECUTION,
        usage: "Connect an array and send an event to do; the do output fires once per element with index and element set, then completed fires. Invalid input cancels this invocation.",
    };

    onExecute(param) {
        if (!this.started) return;
        const array = this.getInputData(0);
        if (!array || typeof array.forEach !== "function") {
            this.started = false;
            this.stopped = true;
            return;
        }
        // Take a snapshot before dispatch so mutations in the loop body do not change the sequence.
        const elements = Array.from(array);
        for (let k = 0; k < elements.length; k++) {
            LiteGraph.ExecutionEngine.iterate(this, k, () => {
                this.setOutputData(1, k);
                this.setOutputData(2, elements[k]);
                this.triggerSlot(0, param);
            });
            if (this.stopped) break;
        }
        this.started = false;
        this.stopped = true;
        loopCompleted(this, param);
    }

    onAction(action) {
        switch(action) {
            case "break":
                this.stopped = true;
                break;
            case "do":
                this.started = true;
                this.stopped = false;
                this.doExecute();
                break;
        }
    }
}
LiteGraph.registerNodeType("logic/CycleForEach", logicForEach);


class logicWhile {
    constructor() {
        this.properties = { cycleLimit: 999, checkOnStart: true };
        this.addInput("do", LiteGraph.ACTION);
        this.addInput("condition", "boolean");
        this.addInput("break", LiteGraph.ACTION);
        this.addOutput("do", LiteGraph.EVENT);
        this.addOutput("index", "number");
        this.addOutput("completed", LiteGraph.EVENT);
        this.started = false;
        this.stopped = false;
        this.k = 0;
        this.cond = false;
        this.addWidget("toggle","checkOnStart",this.properties.checkOnStart,"checkOnStart");
    }

    static title = "WHILE";
    static keywords = ["loop"];
    static desc = "Repeat the loop body while a condition holds.";
    // re-evaluating the condition re-runs its nodes in the frame, which the "strict" model refuses
    static def = {
        execution: { ...LOOP_EXECUTION, models: { strict: false } },
        usage: "Send an event to do; the do output fires while condition is true (at most cycleLimit times), then completed fires. Zero and non-finite limits use the default of 999. Use a model that supports repeated pulls within a step.",
    };

    onExecute() {
        this.setOutputData(1, this.k);
        this.cond = this.getInputData(1);
    }
    onAction(action, param) {
        switch(action) {
            case "break":
                this.stopped = true;
                break;
            case "do": {
                this.started = true;
                this.stopped = false;
                var checkOnStart = this.getInputOrProperty("checkOnStart");
                this.cond = !checkOnStart || this.getInputData(1);
                this.k = 0;
                const configuredLimit = loopNumber(this.properties.cycleLimit, 999);
                const cycleLimit = Number.isFinite(configuredLimit) && configuredLimit !== 0 ? configuredLimit : 999;
                // outside legacy each iteration (its condition, then its body) has its own call scope
                var Engine = LiteGraph.ExecutionEngine;
                var scope = Engine.scopeFor(this, `i${this.k}`);
                while (this.cond && this.k<cycleLimit) {
                    Engine.inScope(scope, () => {
                        this.setOutputData(1, this.k);
                        this.triggerSlot(0, param);
                    });
                    // done
                    if (this.stopped) break;
                    this.k++;
                    scope = Engine.scopeFor(this, `i${this.k}`);
                    // a pull: the condition's ON_REQUEST ancestors run again when the body changed their inputs
                    this.cond = Engine.inScope(scope, () => this.getInputData(1,true,true));
                }
                if (this.cond && !this.stopped && this.k >= cycleLimit) {
                    // stopped by the limit, not by the condition: say so, and what lifts it
                    LiteGraph.ExecutionEngine?.drop(this, "max-passes", { setting: "properties.cycleLimit", message: `WHILE ${this.id}: stopped after ${cycleLimit} iterations with the condition still true; raise properties.cycleLimit to allow more` });
                }
                this.k = 0;
                this.setOutputData(1, this.k);
                this.cond = this.getInputData(1);
                this.started = false;
                this.stopped = true;
                loopCompleted(this, param);
                break;
            }
        }
    }
}
LiteGraph.registerNodeType("logic/CycleWHILE", logicWhile);

// execution needs (Wave 6): pure nodes run on request in the ancestors model
LiteGraph.declareNodeExecution(["logic/selector", "logic/AND", "logic/OR", "logic/NOT", "logic/CompareBool", "logic/sequence"], { pure: true });

LiteGraph.packs.close("litegraph/logic");
