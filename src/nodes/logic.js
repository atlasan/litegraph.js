import { LiteGraph } from "../litegraph.js";
import { LGraphNode } from "../lgraphnode.js";
import { defineDataNode } from "./datanodes.js";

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
    static def = {
        display_name: "Selector",
        description: "Choose one of several inputs by number.",
        usage: "sel 0 gives A, 1 gives B and so on. Numbers are rounded, and past the last input they start over. Add E to H for more. Use Select for a true or false choice.",
        search_aliases: ["multiplexer", "select input"],
        keywords: ["switch", "choose", "pick"],
        inputs: [
            { name: "sel", type: "number", tooltip: "The number of the input, from 0." },
            { name: "A", type: 0, tooltip: "Chosen by 0." },
            { name: "B", type: 0, tooltip: "Chosen by 1." },
            { name: "C", type: 0, tooltip: "Chosen by 2." },
            { name: "D", type: 0, tooltip: "Chosen by 3." },
            { name: "E", type: 0, optional: true, tooltip: "Chosen by 4." },
            { name: "F", type: 0, optional: true, tooltip: "Chosen by 5." },
            { name: "G", type: 0, optional: true, tooltip: "Chosen by 6." },
            { name: "H", type: 0, optional: true, tooltip: "Chosen by 7." },
        ],
        outputs: [{ name: "out", type: 0, tooltip: "The chosen value." }],
        examples: ["With sel = 1 the output is what is connected to B."],
    };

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

    static title = "Sequence"; // the catalog says Sequence Item; nodes saved without a title have room for this one
    static def = {
        display_name: "Sequence Item",
        description: "Get one item of a short list by number.",
        usage: "Write the items in sequence, separated by commas, or connect a list to seq. Past the last item it starts over. Array[i] reads a list without starting over.",
        search_aliases: ["sequence", "cycle values", "pick"],
        properties: {
            sequence: { default: "A,B,C", type: "string", description: "The items, separated by commas." },
        },
        inputs: [
            { name: "index", type: "number", tooltip: "The number of the item, from 0." },
            { name: "seq", type: 0, tooltip: "The list to use instead." },
        ],
        outputs: [{ name: "out", type: 0, tooltip: "The item." }],
        examples: [{ title: "Starts over after C", inputs: { index: 4 }, outputs: { out: "B" } }],
    };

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
    static def = {
        display_name: "AND",
        description: "Test whether all inputs are true.",
        usage: "Connect a and b, and add more inputs from the node menu. Any value counts as true or false, and an input without a wire is false.",
        search_aliases: ["both", "&&"],
        inputs: [
            { name: "a", type: "boolean", tooltip: "The first value." },
            { name: "b", type: "boolean", tooltip: "The second value." },
            { name: "and", type: "boolean", optional: true, tooltip: "One more value." },
        ],
        outputs: [{ name: "out", type: "boolean", tooltip: "True when all are true." }],
        examples: [{ title: "One is false", inputs: { a: true, b: false }, outputs: { out: false } }],
    };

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
    static def = {
        display_name: "OR",
        description: "Test whether at least one input is true.",
        usage: "Connect a and b, and add more inputs from the node menu. Any value counts as true or false, and an input without a wire is false.",
        search_aliases: ["either", "||"],
        inputs: [
            { name: "a", type: "boolean", tooltip: "The first value." },
            { name: "b", type: "boolean", tooltip: "The second value." },
            { name: "or", type: "boolean", optional: true, tooltip: "One more value." },
        ],
        outputs: [{ name: "out", type: "boolean", tooltip: "True when one or more are true." }],
        examples: [{ title: "One is true", inputs: { a: true, b: false }, outputs: { out: true } }],
    };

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


defineDataNode("logic/xor", {
    display_name: "XOR", search_aliases: ["exclusive or", "either", "not both"],
    description: "Test whether exactly one of two values is true.",
    usage: "Connect a and b. As in AND and OR, any value counts as true or false, and an input without a wire is false.",
    inputs: [{ name: "a", type: "boolean", nullable: true, tooltip: "The first value." }, { name: "b", type: "boolean", nullable: true, tooltip: "The second value." }],
    outputs: [{ name: "out", type: "boolean", tooltip: "True when one is true and the other is not." }],
    examples: [{ title: "One of two", inputs: { a: true, b: false }, outputs: { out: true } }],
}, (a, b) => Boolean(a) !== Boolean(b));

for (const [type, title, aliases, method, description, empty] of [
    ["all", "All", ["every", "all true"], "every", "Test whether every item of a list is true.", "true"],
    ["any", "Any", ["some", "any true"], "some", "Test whether at least one item of a list is true.", "false"],
]) {
    defineDataNode(`logic/${type}`, {
        display_name: title, search_aliases: aliases, description,
        usage: `Connect a list. 0, null and empty text count as false. An empty list gives ${empty}. Use ${type === "all" ? "AND" : "OR"} for separate wires.`,
        inputs: [{ name: "list", type: "array", tooltip: "The values to test." }],
        outputs: [{ name: "result", type: "boolean", tooltip: description }],
        examples: [{ title: "Mixed values", inputs: { list: [true, false] }, outputs: { result: type === "any" } }],
    }, (list) => list[method](Boolean));
}


class logicNot {
    static title = "NOT";
    static def = {
        display_name: "NOT",
        description: "Turn true into false and false into true.",
        usage: "Any value counts as true or false. An input without a wire gives true.",
        search_aliases: ["invert", "opposite", "!"],
        inputs: [{ name: "in", type: "boolean", tooltip: "The value." }],
        outputs: [{ name: "out", type: "boolean", tooltip: "The opposite." }],
        examples: [{ title: "True", inputs: { in: true }, outputs: { out: false } }],
    };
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

    static title = "bool == bool"; // the catalog says Compare Boolean; nodes saved without a title have room for this one
    static def = {
        display_name: "Compare Boolean",
        description: "Test whether all inputs are the same.",
        usage: "Connect a and b, and add more inputs from the node menu.",
        search_aliases: ["bool == bool", "same boolean", "xnor"],
        inputs: [
            { name: "a", type: "boolean", tooltip: "The first value." },
            { name: "b", type: "boolean", tooltip: "The second value." },
            { name: "bool", type: "boolean", optional: true, tooltip: "One more value." },
        ],
        outputs: [{ name: "out", type: "boolean", tooltip: "True when all are the same." }],
        examples: [{ title: "Both are false", inputs: { a: false, b: false }, outputs: { out: true } }],
    };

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

    static title = "If";
    // a trigger node; in ALWAYS mode it branches only when the condition changes (B14)
    static def = {
        display_name: "If",
        description: "Send an event one way or the other.",
        usage: "Send an event to onTrigger. true or false fires, depending on condition. To choose between two values, use Select.",
        search_aliases: ["branch", "if else"],
        keywords: ["if", "condition", "else"],
        inputs: [
            { name: "onTrigger", type: LiteGraph.ACTION, tooltip: "The event to pass on." },
            { name: "condition", type: "boolean", tooltip: "The condition." },
        ],
        outputs: [
            { name: "true", type: LiteGraph.EVENT, tooltip: "Fires when the condition is true." },
            { name: "false", type: LiteGraph.EVENT, tooltip: "Fires when the condition is false." },
        ],
        examples: ["Connect Greater Than to condition to handle large numbers on their own."],
        execution: { modes: [LiteGraph.ON_TRIGGER, LiteGraph.ALWAYS, LiteGraph.ON_EVENT, LiteGraph.NEVER] },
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

    static title = "For";
    static def = {
        display_name: "For",
        description: "Run a part of the graph a number of times.",
        usage: "Send an event to do. The do output fires nElements times, and index counts from start. Then completed fires. Send break to stop early. A range that is not a finite number runs nothing.",
        search_aliases: ["for loop", "count loop"],
        keywords: ["loop", "repeat"],
        inputs: [
            { name: "start", type: "number", tooltip: "The first index." },
            { name: "nElements", type: "number", tooltip: "How many times to run." },
            { name: "do", type: LiteGraph.ACTION, tooltip: "Starts the loop." },
            { name: "break", type: LiteGraph.ACTION, tooltip: "Stops the loop." },
        ],
        outputs: [
            { name: "do", type: LiteGraph.EVENT, tooltip: "Fires once per round." },
            { name: "index", type: "number", tooltip: "The number of the round, counted from start." },
            { name: "completed", type: LiteGraph.EVENT, tooltip: "Fires after the last round." },
        ],
        examples: ["With start 0 and nElements 3, do fires with index 0, 1 and 2."],
        execution: LOOP_EXECUTION,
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

    static title = "For Each";
    static def = {
        display_name: "For Each",
        description: "Run a part of the graph for every item of a list.",
        usage: "Connect a list and send an event to do. The do output fires once per item, with element and index set. Then completed fires; an empty list goes there directly. Send break to stop early. To change every item without events, look for a node that takes the whole list, such as Trim or Pluck Field.",
        search_aliases: ["foreach", "loop over list"],
        keywords: ["loop", "iterate", "each"],
        inputs: [
            { name: "array", type: "array", tooltip: "The list." },
            { name: "do", type: LiteGraph.ACTION, tooltip: "Starts the loop." },
            { name: "break", type: LiteGraph.ACTION, tooltip: "Stops the loop." },
        ],
        outputs: [
            { name: "do", type: LiteGraph.EVENT, tooltip: "Fires once per item." },
            { name: "index", type: "number", tooltip: "The position of the item, from 0." },
            { name: "element", type: 0, tooltip: "The item." },
            { name: "completed", type: LiteGraph.EVENT, tooltip: "Fires after the last item." },
        ],
        examples: ["With the list a, b, do fires twice: with element a, then with b."],
        execution: LOOP_EXECUTION,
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

    static title = "While";
    // re-evaluating the condition re-runs its nodes in the frame, which the "strict" model refuses
    static def = {
        display_name: "While",
        description: "Run a part of the graph as long as a condition holds.",
        usage: "Send an event to do. The do output fires while condition is true, then completed fires. cycleLimit in Details stops a loop that would never end. The strict execution model cannot read the condition again within a step.",
        search_aliases: ["while loop", "repeat until"],
        keywords: ["loop"],
        properties: {
            cycleLimit: { default: 999, type: "number", description: "The most rounds to run. 0 means 999." },
            checkOnStart: { default: true, type: "boolean", description: "Test the condition before the first round." },
        },
        inputs: [
            { name: "do", type: LiteGraph.ACTION, tooltip: "Starts the loop." },
            { name: "condition", type: "boolean", tooltip: "The condition, read again before each round." },
            { name: "break", type: LiteGraph.ACTION, tooltip: "Stops the loop." },
        ],
        outputs: [
            { name: "do", type: LiteGraph.EVENT, tooltip: "Fires once per round." },
            { name: "index", type: "number", tooltip: "The number of the round, from 0." },
            { name: "completed", type: LiteGraph.EVENT, tooltip: "Fires after the last round." },
        ],
        examples: ["Connect count < 5 to condition and raise the count in the loop: it runs until the count is 5."],
        execution: { ...LOOP_EXECUTION, models: { strict: false } },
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

// basic nodes come first in search (def.common)
LiteGraph.declareNodeSearch(["logic/IF", "logic/AND", "logic/OR", "logic/NOT"], { common: 0.25 });
