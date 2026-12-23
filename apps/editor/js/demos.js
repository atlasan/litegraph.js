// Demo nodes for the editor's examples (apps/editor/examples): the "features/*" types the Node
// features gallery, the copy-and-paste and autoconnect lessons and the benchmark use. They show
// what a node can do (every widget type, custom drawing, flat slots, property editors, many and
// large slot lists) and are registered as a hidden pack, so saved examples load without listing
// them as general-purpose nodes. Keep their type names and slot order: saved workflows use both.
import { LiteGraph } from "../../../src/litegraph.js";

const noop = () => {};

/** Every built-in widget type on one node, including a disabled one. */
function TestWidgetsNode() {
    this.addOutput("", "number");
    this.properties = {};
    this.slider = this.addWidget("slider", "Slider", 0.5, noop, { min: 0, max: 1 });
    this.number = this.addWidget("number", "Number", 0.5, noop, { min: 0, max: 100 });
    this.combo = this.addWidget("combo", "Combo", "red", noop, { values: ["red", "green", "blue"] });
    this.text = this.addWidget("text", "Text", "edit me", noop, {});
    this.text2 = this.addWidget("text", "Text", "multiline", noop, { multiline: true });
    this.toggle = this.addWidget("toggle", "Toggle", true, noop, { on: "enabled", off: "disabled" });
    this.button = this.addWidget("button", "Button", null, noop, {});
    this.toggle2 = this.addWidget("toggle", "Disabled", true, noop, { on: "enabled", off: "disabled" });
    this.toggle2.disabled = true;
    this.size = this.computeSize();
    this.serialize_widgets = true;
}
TestWidgetsNode.title = "Widgets";
TestWidgetsNode.desc = "Every built-in widget type on one node.";

/** A transparent-title node that draws its own header with two clickable switches and a hover hint. */
function TestSpecialNode() {
    this.addInput("", "number");
    this.addOutput("", "number");
    this.properties = {};
    this.size = this.computeSize();
    this.enabled = false;
    this.visible = false;
}
TestSpecialNode.title = "Custom Shapes";
TestSpecialNode.desc = "Draws its own header; click the two tabs at the top right to switch them.";
TestSpecialNode.title_mode = LiteGraph.TRANSPARENT_TITLE;
TestSpecialNode.slot_start_y = 20;

const HEADER = 20;
/** Fills one tab of the custom header. */
function fillPolygon(ctx, color, points) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.fill();
}

TestSpecialNode.prototype.onDrawBackground = function (ctx) {
    if (this.flags.collapsed) return;
    const [width, height] = this.size;
    ctx.fillStyle = "#555";
    ctx.fillRect(0, 0, width, HEADER);
    if (this.enabled) fillPolygon(ctx, "#AFB", [[width - 20, 0], [width - 25, HEADER], [width, HEADER], [width, 0]]);
    if (this.visible) fillPolygon(ctx, "#ABF", [[width - 40, 0], [width - 45, HEADER], [width - 25, HEADER], [width - 20, 0]]);

    ctx.strokeStyle = "#333";
    ctx.beginPath();
    ctx.moveTo(0, HEADER);
    ctx.lineTo(width + 1, HEADER);
    for (const right of [20, 40]) {
        ctx.moveTo(width - right, 0);
        ctx.lineTo(width - right - 5, HEADER);
    }
    ctx.stroke();

    if (this.mouseOver) {
        ctx.fillStyle = "#AAA";
        ctx.fillText("Example of helper", 0, height + 14);
    }
};

TestSpecialNode.prototype.onMouseDown = function (e, pos) {
    if (pos[1] > HEADER) return;
    if (pos[0] > this.size[0] - 20) this.enabled = !this.enabled;
    else if (pos[0] > this.size[0] - 40) this.visible = !this.visible;
};

/** Leaves room under the node for the hover hint. */
TestSpecialNode.prototype.onBounding = function (rect) {
    if (!this.flags.collapsed && this.mouseOver) rect[3] = this.size[1] + 20;
};

/** Horizontal (flat) slots: inputs along the top, outputs along the bottom. */
function TestSlotsNode() {
    for (const name of ["A", "C", "D"]) this.addInput(name, "number");
    for (const name of ["A", "B"]) this.addOutput(name, "number");
    this.horizontal = true;
    this.size = [100, 40];
}
TestSlotsNode.title = "Flat Slots";
TestSlotsNode.desc = "Slots along the top and bottom edges instead of the sides.";

/** Properties of every editable kind (text, number, boolean, list, object) and a button that logs them. */
function TestPropertyEditorsNode() {
    this.properties = {
        name: "foo",
        age: 10,
        alive: true,
        children: ["John", "Emily", "Charles"],
        skills: {
            speed: 10,
            dexterity: 100,
        },
    };
    this.addWidget("button", "Log", null, () => console.log?.(this.properties));
}
TestPropertyEditorsNode.title = "Properties";
TestPropertyEditorsNode.desc = "Open Details to edit text, number, boolean, list and object properties.";

const numbered = (prefix, count) => Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`);

/** Twenty inputs: for scrolling, copying and pasting a tall node. */
function LargeInputNode() {
    for (const name of numbered("in", 20)) this.addInput(name, "number");
    this.size = [200, 410];
}
LargeInputNode.title = "Large Input Node";
LargeInputNode.desc = "Twenty inputs, to test scrolling, copying and pasting.";

/** Twenty outputs. */
function LargeOutputNode() {
    for (const name of numbered("out", 20)) this.addOutput(name, "number");
    this.size = [200, 410];
}
LargeOutputNode.title = "Large Output Node";
LargeOutputNode.desc = "Twenty outputs, to test scrolling, copying and pasting.";

// slot types in the order saved workflows expect; the name of each slot is its type
const MANY_INPUTS = ["_event_", "array", "boolean", "number", "object", "string", "vec2", "vec3", "vec4", "audio", "canvas", "geometry", "image", "mat4", "quat", "table"];
const MANY_OUTPUTS = ["array", "object", "number", "vec4", "string", "_event_", "canvas", "vec2", "vec3", "mat4", "boolean", "image", "table", "audio", "geometry", "quat"];
const typedSlots = (node, inputs, outputs, inputsFirst = true) => {
    const addInputs = () => {
        for (const type of inputs) node.addInput(type, type);
    };
    const addOutputs = () => {
        for (const type of outputs) node.addOutput(type, type);
    };
    if (inputsFirst) {
        addInputs(); addOutputs();
    } else {
        addOutputs(); addInputs();
    }
};

/** One slot of every common type, to see their colors and which links they accept. */
function ManySlotsNode() {
    typedSlots(this, MANY_INPUTS, MANY_OUTPUTS);
}
ManySlotsNode.title = "ManySlots Node";
ManySlotsNode.desc = "One slot of every common type, to test which links they accept.";

/** The first half of ManySlots. */
function ManyHalfASlotsNode() {
    typedSlots(this, MANY_INPUTS.slice(0, 8), MANY_OUTPUTS.slice(0, 8));
}
ManyHalfASlotsNode.title = "ManyHalfASlots Node";
ManyHalfASlotsNode.desc = "The first half of ManySlots.";

/** The second half of ManySlots (outputs added first, as saved workflows expect). */
function ManyHalfBSlotsNode() {
    typedSlots(this, MANY_INPUTS.slice(8), MANY_OUTPUTS.slice(8), false);
}
ManyHalfBSlotsNode.title = "ManyHalfBSlots Node";
ManyHalfBSlotsNode.desc = "The second half of ManySlots.";

LiteGraph.packs.register({
    id: "litegraph/editor-demos", version: LiteGraph.VERSION, title: "Editor demos",
    builtin: true, hidden: true,
}, ({ registerNodeType }) => {
    registerNodeType("features/widgets", TestWidgetsNode);
    registerNodeType("features/shape", TestSpecialNode);
    registerNodeType("features/slots", TestSlotsNode);
    registerNodeType("features/properties_editor", TestPropertyEditorsNode);
    registerNodeType("features/largeinput_editor", LargeInputNode);
    registerNodeType("features/largeoutput_editor", LargeOutputNode);
    registerNodeType("features/many_slots", ManySlotsNode);
    registerNodeType("features/many_halfA_slots", ManyHalfASlotsNode);
    registerNodeType("features/many_halfB_slots", ManyHalfBSlotsNode);
});
