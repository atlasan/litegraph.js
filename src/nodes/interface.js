import { LiteGraph } from "../litegraph.js";
import { LGraphNode } from "../lgraphnode.js";

// built-in pack: node types registered below belong to "litegraph/interface" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/interface", version: LiteGraph.VERSION, title: "Interface widgets", description: "Widgets drawn inside the node: buttons, toggles, sliders, knobs, combos, text and progress displays.", tags: ["ui", "widget", "control"], tier: "extended", builtin: true });

function widgetNumber(value) {
    return typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
}

function widgetPosition(value, min, max) {
    const start = widgetNumber(min);
    const position = (widgetNumber(value) - start) / (widgetNumber(max) - start);
    return Number.isFinite(position) ? LiteGraph.clamp(position, 0, 1) : 0;
}

function widgetDecimals(value) {
    const decimals = widgetNumber(value);
    return Number.isFinite(decimals) ? LiteGraph.clamp(Math.trunc(decimals), 0, 100) : 0;
}

function startWidgetDrag(node, canvas, click) {
    node._widgetDrag = { graph: node.graph, transaction: false };
    const pointer = canvas?.pointer;
    if (pointer?.isDown) {
        pointer.onDrag = event => node.onMouseMove(event);
        if (click) pointer.onClick = click;
        pointer.finally = () => node.onMouseUp();
    } else {
        node.captureInput(true);
    }
}

function setDraggedWidgetValue(node, value) {
    if (!Number.isFinite(value) || Object.is(node.properties.value, value)) return;
    const drag = node._widgetDrag;
    if (drag?.graph && !drag.transaction) {
        drag.graph.beginTransaction("Edit " + node.title);
        drag.transaction = true;
    }
    node.setProperty("value", value);
    drag?.graph?.onGraphChanged({ action: "Edit " + node.title });
    node.setDirtyCanvas(true);
}

function finishWidgetDrag(node) {
    const drag = node._widgetDrag;
    node._widgetDrag = null;
    if (!drag) return;
    node.captureInput(false);
    if (drag.transaction && drag.graph.isInTransaction) drag.graph.commitTransaction();
}

/** where a control starts: below the widgets shown for its properties (0 without any) */
function controlTop(node) {
    const rows = node.widgets?.filter((widget) => widget && !widget.options?.collapsedOnly).length ?? 0;
    return rows ? node.getSlotsHeight() + rows * (LiteGraph.NODE_WIDGET_HEIGHT + 4) : 0;
}

/**
 * For nodes that are one big control: draws it (`_drawControl(ctx, width, height)`) in the space
 * its widgets leave, and keeps that space in the computed size.
 */
function reserveControl(type, minHeight) {
    type.prototype.onDrawForeground = function(ctx) {
        if (this.flags.collapsed) return;
        const top = controlTop(this);
        const height = this.size[1] - top;
        if (top && height < 12) return; // no room left
        if (top) ctx.translate(0, top);
        this._drawControl(ctx, this.size[0], height);
        if (top) ctx.translate(0, -top);
    };
    type.prototype.computeSize = function(out) {
        const top = controlTop(this);
        if (!top) return LGraphNode.prototype.computeSize.call(this, out);
        const size = out ?? new Float32Array(2);
        size[0] = LiteGraph.NODE_WIDTH;
        size[1] = top + minHeight;
        return size;
    };
}

class WidgetButton {

    static title = "Button";
    static def = {
        display_name: "Button",
        description: "Emit an event when pressed.",
        usage: "Click the node or Activate when collapsed. The event carries message, and the boolean output tracks the press.",
        search_aliases: ["push button", "click", "trigger"],
        properties: {
            text: { default: "DO", description: "The label." },
            font_size: { default: 30, description: "The size of the label." },
            message: { default: "", description: "The value the event carries." },
        },
        inputs: [],
        outputs: [
            { name: "", type: LiteGraph.EVENT, tooltip: "Fires when the button is pressed. It carries message." },
            { name: "", type: "boolean", tooltip: "True while the button is held down." },
        ],
        examples: ["Connect the event to a Console node: each press prints the message."],
    };

    constructor() {
        this.addOutput("", LiteGraph.EVENT);
        this.addOutput("", "boolean");
        this.addProperty("text", "DO");
        this.addProperty("font_size", 30);
        this.addProperty("message", "");
        this.size = [84, 84];
        this.clicked = false;
        const size = this.size;
        this.compactWidget = this.addWidget("button", "Activate", null, () => {
            try { this.press(); } finally { this.onMouseUp(); }
        }, { collapsedOnly: true });
        this.compactWidget.label = String(this.properties.text);
        this.size = size;
    }

    onPropertyChanged(name, value) {
        if (name === "text" && this.compactWidget) this.compactWidget.label = String(value);
    }

    _drawControl(ctx, width, height) {
        var margin = 10;
        ctx.fillStyle = "black";
        ctx.fillRect(
            margin + 1,
            margin + 1,
            width - margin * 2,
            height - margin * 2,
        );
        ctx.fillStyle = "#AAF";
        ctx.fillRect(
            margin - 1,
            margin - 1,
            width - margin * 2,
            height - margin * 2,
        );
        ctx.fillStyle = this.clicked ? "white" : this.mouseOver ? "#668" : "#334";
        ctx.fillRect(
            margin,
            margin,
            width - margin * 2,
            height - margin * 2,
        );

        if (this.properties.text || this.properties.text === 0) {
            var font_size = this.properties.font_size || 30;
            ctx.textAlign = "center";
            ctx.fillStyle = this.clicked ? "black" : "white";
            ctx.font = font_size + "px " + WidgetButton.font;
            ctx.fillText(
                this.properties.text,
                width * 0.5,
                height * 0.5 + font_size * 0.3,
            );
            ctx.textAlign = "left";
        }
    }

    press() {
        this.clicked = true;
        this.setDirtyCanvas(true);
        this.doExecute();
        this.triggerSlot(0, this.properties.message);
    }

    onMouseDown(_event, pos, canvas) {
        if (pos[0] <= 1 || pos[1] <= controlTop(this) + 1 || pos[0] >= this.size[0] - 2 || pos[1] >= this.size[1] - 2) return;
        // Apply cancellation and release to the same press, even outside the node.
        if (canvas?.pointer?.isDown) canvas.pointer.finally = () => this.onMouseUp();
        else this.captureInput(true);
        this.press();
        return true;
    }

    onExecute() {
        this.setOutputData(1, this.clicked);
    }

    onMouseUp() {
        if (!this.clicked) return;
        this.clicked = false;
        this.captureInput(false);
        this.setOutputData(1, false);
        this.setDirtyCanvas(true);
    }

    onRemoved() {
        this.onMouseUp();
    }

    static font = "Arial";
}
reserveControl(WidgetButton, 50);
LiteGraph.registerNodeType("widget/button", WidgetButton);


class WidgetToggle {
    static outputProperties = { value: "v" };
    static inputProperties = { value: "" };

    static title = "Toggle";
    static def = {
        display_name: "Toggle",
        description: "Toggle a saved boolean or display a wired boolean.",
        usage: "Click or trigger e to toggle the saved value. A wired value controls the output, including when it carries undefined.",
        search_aliases: ["switch", "checkbox", "on off"],
        properties: {
            font: { default: "", description: "The font of the label." },
            value: { default: false, description: "The saved value." },
        },
        inputs: [
            { name: "", type: "boolean", property: "value", widget: false, tooltip: "Sets the value while connected." },
            { name: "e", type: LiteGraph.ACTION, tooltip: "Switches the saved value." },
        ],
        outputs: [
            { name: "v", type: "boolean", tooltip: "The current value." },
            { name: "e", type: LiteGraph.EVENT, tooltip: "Fires when the value changes." },
        ],
        examples: ["Click the box to switch v between true and false."],
    };

    constructor() {
        this.addInput("", "boolean");
        this.addInput("e", LiteGraph.ACTION);
        this.addOutput("v", "boolean");
        this.addOutput("e", LiteGraph.EVENT);
        this.properties = { font: "", value: false };
        this.compactWidget = this.addWidget("toggle", "Value", false, (value) => {
            this.setProperty("value", value);
            this.publishValue();
        }, { property: "value", readsInput: true, collapsedOnly: true });
        this.size = [160, 44];
    }

    _drawControl(ctx, width, height) {
        var size = height * 0.5;
        var margin = 0.25;
        var h = height * 0.8;
        ctx.font = this.properties.font || (size * 0.8).toFixed(0) + "px Arial";
        var w = ctx.measureText(this.title).width;
        var x = (width - (w + size)) * 0.5;

        const Toggle = LiteGraph.widget_types?.toggle;
        if (Toggle?.asSwitch) {
            const on = !!this.getInputOrProperty("", "value");
            const side = 26; // the sockets and their names
            const space = width - side * 2;
            const track = Math.max(6, Math.min(size, 20, space / 1.875));
            const gap = track * 0.5;
            const room = space - track * 1.875 - gap;
            if (!this.properties.font) ctx.font = (track * 0.8).toFixed(0) + "px Arial";
            const text = Math.max(0, Math.min(ctx.measureText(this.title).width, room));
            const left = (width - (track * 1.875 + (text > 8 ? gap + text : 0))) * 0.5;
            Toggle.drawSwitch(ctx, left, (height - track) * 0.5, track, on);
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillStyle = on ? "#EEE" : "#AAA";
            if (text > 8) ctx.fillText(LiteGraph.LGraphCanvas?.fitText ? LiteGraph.LGraphCanvas.fitText(ctx, this.title, room) : this.title, left + track * 1.875 + gap, height * 0.5);
            ctx.textBaseline = "alphabetic";
            return;
        }

        ctx.fillStyle = "#AAA";
        ctx.fillRect(x, h - size, size, size);

        ctx.fillStyle = this.getInputOrProperty("", "value") ? "#AEF" : "#000";
        ctx.fillRect(
            x + size * margin,
            h - size + size * margin,
            size * (1 - margin * 2),
            size * (1 - margin * 2),
        );

        ctx.textAlign = "left";
        ctx.fillStyle = "#AAA";
        ctx.fillText(this.title, size * 1.2 + x, h * 0.85);
        ctx.textAlign = "left";
    }

    onAction(_action) {
        this.setProperty("value", !this.properties.value);
        this.publishValue();
    }

    publishValue() {
        this.onExecute(); // The event model does not refresh data links before delivery.
        this.trigger("e", this.getOutputData(0));
    }

    onExecute() {
        this.setOutputData(0, this.getInputOrProperty("", "value"));
    }

    onMouseDown(e, local_pos) {
        if (
            local_pos[0] > 1 &&
            local_pos[1] > controlTop(this) + 1 &&
            local_pos[0] < this.size[0] - 2 &&
            local_pos[1] < this.size[1] - 2
        ) {
            const toggle = () => {
                const previous = this.properties.value;
                this.onAction("e");
                if (previous !== this.properties.value) this.graph?.onGraphChanged({ action: "Toggle value" });
                this.setDirtyCanvas(true);
            };
            if (this.graph) this.graph.transact("Toggle value", toggle);
            else toggle();
            return true;
        }
    }
}
reserveControl(WidgetToggle, 40);
LiteGraph.registerNodeType("widget/toggle", WidgetToggle);


class WidgetNumber {
    static outputProperties = { value: "" };

    static title = "Number";
    static def = {
        display_name: "Number",
        description: "Edit a number by clicking, dragging or typing.",
        usage: "Click the upper or lower half to change by step. Drag vertically, or double-click to type. The collapsed editor supports the same saved value.",
        search_aliases: ["number field", "spinner", "stepper"],
        properties: {
            min: { default: -1000, description: "The lowest value." },
            max: { default: 1000, description: "The highest value." },
            value: { default: 1, description: "The current value." },
            step: { default: 1, description: "How much one click changes the value." },
        },
        inputs: [],
        outputs: [{ name: "", type: "number", tooltip: "The current value." }],
        examples: ["With step 5, a click on the upper half changes 10 to 15."],
    };

    constructor() {
        this.addOutput("", "number");
        this.size = [80, 60];
        this.properties = { min: -1000, max: 1000, value: 1, step: 1 };
        this.old_y = -1;
        this._remainder = 0;
        const size = this.size;
        this.compactWidget = this.addWidget("number", "Value", this.properties.value, null, {
            property: "value", readsInput: true, collapsedOnly: true, min: this.properties.min, max: this.properties.max, step: this.properties.step,
        });
        this.size = size;
    }

    _drawControl(ctx, width, height) {
        var x = width * 0.5;
        var h = height;
        if (h > 30) {
            ctx.fillStyle = WidgetNumber.markers_color;
            ctx.beginPath();
            ctx.moveTo(x, h * 0.1);
            ctx.lineTo(x + h * 0.1, h * 0.2);
            ctx.lineTo(x + h * -0.1, h * 0.2);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(x, h * 0.9);
            ctx.lineTo(x + h * 0.1, h * 0.8);
            ctx.lineTo(x + h * -0.1, h * 0.8);
            ctx.fill();
            ctx.font = (h * 0.7).toFixed(1) + "px Arial";
        } else {
            ctx.font = (h * 0.8).toFixed(1) + "px Arial";
        }

        ctx.textAlign = "center";
        ctx.font = (h * 0.7).toFixed(1) + "px Arial";
        ctx.fillStyle = "#EEE";
        ctx.fillText(widgetNumber(this.getWidgetValue("Value")).toFixed(WidgetNumber.precisionOf(this.properties.step)), x, h * 0.75);
    }

    onExecute() {
        this.setOutputData(0, this.getWidgetValue("Value"));
    }

    /** Count decimal places in ordinary or exponent notation, up to the display limit. */
    static precisionOf(step) {
        const [mantissa, exponent = "0"] = String(step).toLowerCase().split("e");
        const fraction = mantissa.split(".")[1]?.length ?? 0;
        const precision = fraction - Number(exponent || 0);
        return Number.isFinite(precision) ? LiteGraph.clamp(Math.trunc(precision), 0, 10) : 0;
    }

    onGetPropertyInfo(name) {
        if (name === "value") {
            const { min, max, step } = this.properties;
            return { type: "number", min, max, step };
        }
    }

    onPropertyChanged(name, value) {
        if (this.compactWidget && ["min", "max", "step"].includes(name)) this.compactWidget.options[name] = value;
    }

    onMouseDown(event, pos, canvas) {
        if (pos[1] < controlTop(this) || this.isWidgetLinked(this.compactWidget)) return;
        if (this.prevent_up) {
            if (canvas?.pointer?.isDown) canvas.pointer.finally = () => { this.prevent_up = false; };
            return true;
        }
        this.old_y = event.canvasY;
        this._remainder = 0;
        this._numberDragged = false;
        startWidgetDrag(this, canvas, up => {
            if (up.click_time < 200) this.stepValue(this._stepAt(up.canvasY - this.pos[1]));
        });
        return true;
    }

    onDblClick(event, _pos, canvas) {
        canvas.showEditPropertyValue(this, "value", { event });
        this.prevent_up = true;
        event.preventDefault();
        event.stopPropagation();
        return true;
    }

    /** which way a click at height y steps: the upper half of the control up, the lower half down */
    _stepAt(y) {
        return y > (controlTop(this) + this.size[1]) * 0.5 ? -1 : 1;
    }

    stepValue(steps) {
        if (!steps) return;
        const { value, step, min, max } = this.properties;
        setDraggedWidgetValue(this, LiteGraph.clamp(Number(value) + steps * step, min, max));
    }

    onMouseMove(event) {
        if (!this._widgetDrag) return;
        let delta = this.old_y - event.canvasY;
        if (delta) this._numberDragged = true;
        if (event.shiftKey) delta *= 10;
        if (event.metaKey || event.altKey) delta *= 0.1;
        this.old_y = event.canvasY;
        const steps = this._remainder + delta / WidgetNumber.pixels_threshold;
        this._remainder = steps % 1;
        this.stepValue(Math.trunc(steps));
    }

    onMouseUp(event, pos) {
        if (event && pos && this._widgetDrag && !this.prevent_up && !this._numberDragged && event.click_time < 200) {
            this.stepValue(this._stepAt(pos[1]));
        }
        this.prevent_up = false;
        finishWidgetDrag(this);
    }

    onRemoved() {
        this.onMouseUp();
    }
    static pixels_threshold = 10;
    static markers_color = "#666";
}
reserveControl(WidgetNumber, 60);
LiteGraph.registerNodeType("widget/number", WidgetNumber);

/* Combo ****************/

class WidgetCombo {
    static outputProperties = { value: "" };

    static title = "Combo";
    static live = true; // a control: its widget is all it shows
    static def = {
        display_name: "Combo",
        description: "Choose a value from a list.",
        usage: "Enter semicolon-separated values. Selecting a value publishes it before firing change.",
        search_aliases: ["dropdown", "select", "list of choices"],
        properties: {
            value: { default: "A", description: "The chosen text." },
            values: { default: "A;B;C", description: "The choices, separated by semicolons." },
        },
        inputs: [],
        outputs: [
            { name: "", type: "string", tooltip: "The chosen text." },
            { name: "change", type: LiteGraph.EVENT, tooltip: "Fires after a new choice." },
        ],
        examples: ["Set values to low;high and choose high: the output gives high."],
    };

    constructor() {
        this.addOutput("", "string");
        this.addOutput("change", LiteGraph.EVENT);
        this.size = [80, 60];
        this.properties = { value: "A", values: "A;B;C" };
        this._values = this.properties.values.split(";");
        this.widgets_up = true;
        this.widget = this.addWidget(
            "combo",
            "",
            this.properties.value,
            value => {
                this.setProperty("value", value);
                this.onExecute();
                this.triggerSlot(1, this.getOutputData(0));
            },
            { property: "value", readsInput: true, values: this._values },
        );
    }

    onExecute() {
        this.setOutputData(0, this.getWidgetValue(""));
    }

    onPropertyChanged(name, value) {
        if (name === "values") {
            this._values = typeof value === "string" ? value.split(";") : Array.isArray(value) ? value.slice() : [];
            this.widget.options.values = this._values;
        }
    }

}
LiteGraph.registerNodeType("widget/combo", WidgetCombo);

/* Color ****************/

class WidgetColor {
    static outputProperties = { value: "" };

    static title = "Color";
    static live = true; // a control: its widget is all it shows
    static def = {
        display_name: "Color",
        description: "Pick a colour and publish it as a colour value.",
        usage: "Click the swatch for the colour picker, or the label to type any CSS colour. A wired colour controls the output. Picking a colour publishes it before firing change.",
        search_aliases: ["colour picker", "swatch"],
        properties: {
            value: { default: "#3388ff", description: "The saved colour, as CSS text." },
        },
        inputs: [{ name: "", type: "color", tooltip: "A colour to use while connected." }],
        outputs: [
            { name: "", type: "color", tooltip: "The current colour." },
            { name: "change", type: LiteGraph.EVENT, tooltip: "Fires after a new colour is picked." },
        ],
        examples: ["Pick red in the colour picker: the output gives #ff0000."],
    };

    constructor() {
        this.addInput("", "color");
        this.addOutput("", "color");
        this.addOutput("change", LiteGraph.EVENT);
        this.properties = { value: "#3388ff" };
        this.size = [140, 50];
        this.widgets_up = true;
        this.addWidget("color", "", this.properties.value, (value) => {
            this.setProperty("value", value);
            this.onExecute();
            this.triggerSlot(1, this.getOutputData(0));
        }, { property: "value", readsInput: true });
    }

    onExecute() {
        this.setOutputData(0, this.getInputOrProperty("", "value"));
    }
}
LiteGraph.registerNodeType("widget/color", WidgetColor);


class WidgetKnob {
    static outputProperties = { value: "" };

    static title = "Knob";
    static def = {
        display_name: "Knob",
        description: "Adjust a number with a rotary control.",
        usage: "Drag vertically to change the value between min and max. Precision controls the displayed decimals.",
        search_aliases: ["dial", "rotary"],
        properties: {
            min: { default: 0, description: "The lowest value." },
            max: { default: 1, description: "The highest value." },
            value: { default: 0.5, description: "The current value." },
            color: { default: "#7AF", description: "The colour of the marker." },
            precision: { default: 2, description: "How many decimals to show." },
        },
        inputs: [],
        outputs: [{ name: "", type: "number", tooltip: "The current value." }],
        examples: ["With min 0 and max 10, drag upward to raise the value toward 10."],
    };
    static size = [80, 100];

    constructor() {
        this.addOutput("", "number");
        this.size = [64, 84];
        this.properties = {
            min: 0,
            max: 1,
            value: 0.5,
            color: "#7AF",
            precision: 2,
        };
    }

    _drawControl(ctx, width, height) {
        const value = widgetPosition(this.properties.value, this.properties.min, this.properties.max);
        const center_x = width * 0.5;
        const center_y = height * 0.5;
        const radius = Math.max(0, Math.min(width, height) * 0.5 - 5);

        ctx.globalAlpha = 1;
        ctx.save();
        ctx.translate(center_x, center_y);
        ctx.rotate(Math.PI * 0.75);

        // bg
        ctx.fillStyle = "rgba(0,0,0,0.5)";
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius, 0, Math.PI * 1.5);
        ctx.fill();

        // value
        ctx.strokeStyle = "black";
        ctx.fillStyle = this.properties.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, Math.max(0, radius - 4), 0, Math.PI * 1.5 * Math.max(0.01, value));
        ctx.closePath();
        ctx.fill();
        // ctx.stroke();
        ctx.lineWidth = 1;
        ctx.globalAlpha = 1;
        ctx.restore();

        // inner
        ctx.fillStyle = "black";
        ctx.beginPath();
        ctx.arc(center_x, center_y, radius * 0.75, 0, Math.PI * 2, true);
        ctx.fill();

        // miniball
        ctx.fillStyle = this.mouseOver ? "white" : this.properties.color;
        ctx.beginPath();
        var angle = value * Math.PI * 1.5 + Math.PI * 0.75;
        ctx.arc(
            center_x + Math.cos(angle) * radius * 0.65,
            center_y + Math.sin(angle) * radius * 0.65,
            radius * 0.05,
            0,
            Math.PI * 2,
            true,
        );
        ctx.fill();

        // text
        ctx.fillStyle = this.mouseOver ? "white" : "#AAA";
        ctx.font = Math.floor(radius * 0.5) + "px Arial";
        ctx.textAlign = "center";
        ctx.fillText(
            widgetNumber(this.properties.value).toFixed(widgetDecimals(this.properties.precision)),
            center_x,
            center_y + radius * 0.15,
        );
    }

    onExecute() {
        this.setOutputData(0, this.properties.value);
        const position = widgetPosition(this.properties.value, this.properties.min, this.properties.max);
        this.boxcolor = LiteGraph.colorToString([position, position, position]);
    }

    onMouseDown(event, _pos, canvas) {
        const top = controlTop(this);
        const center = [this.pos[0] + this.size[0] * 0.5, this.pos[1] + (top + this.size[1]) * 0.5 + 20];
        if (event.canvasY - this.pos[1] < top + 20 ||
            LiteGraph.distance([event.canvasX, event.canvasY], center) > this.size[0] * 0.5) return false;
        this._dragY = event.canvasY;
        startWidgetDrag(this, canvas);
        return true;
    }

    onMouseMove(event) {
        if (!this._widgetDrag) return;
        const { min, max, value } = this.properties;
        const offset = (this._dragY - event.canvasY) * 0.01;
        this._dragY = event.canvasY;
        if (!offset) return;
        const position = LiteGraph.clamp(widgetPosition(value, min, max) + offset, 0, 1);
        setDraggedWidgetValue(this, Number(min) + (max - min) * position);
    }

    onMouseUp() {
        finishWidgetDrag(this);
    }

    onRemoved() {
        this.onMouseUp();
    }

    onPropertyChanged(name, value) {
        if (name == "min" || name == "max" || name == "value") {
            this.properties[name] = parseFloat(value);
            return true; // block
        }
    }
}
reserveControl(WidgetKnob, 80);
LiteGraph.registerNodeType("widget/knob", WidgetKnob);


class WidgetSliderGUI {
    static outputProperties = { value: "" };

    static title = "Inner Slider";
    static live = true; // a control: its widget is all it shows
    static def = {
        display_name: "Inner Slider",
        description: "Edit a number with a built-in slider.",
        usage: "Drag the slider to change value between min and max.",
        search_aliases: ["slider", "range control"],
        properties: {
            value: { default: 0.5, description: "The current value." },
            min: { default: 0, description: "The lowest value." },
            max: { default: 1, description: "The highest value." },
            text: { default: "V", description: "The label of the slider." },
        },
        inputs: [],
        outputs: [{ name: "", type: "number", tooltip: "The current value." }],
        examples: ["With min 0 and max 100, dragging to the middle gives 50."],
    };

    constructor() {
        this.addOutput("", "number");
        this.properties = {
            value: 0.5,
            min: 0,
            max: 1,
            text: "V",
        };
        this.size = [140, 40];
        this.slider = this.addWidget(
            "slider", "V", this.properties.value, value => this.setProperty("value", value),
            { property: "value", readsInput: true, min: this.properties.min, max: this.properties.max },
        );
        this.widgets_up = true;
    }

    onPropertyChanged(name, value) {
        if (["min", "max", "step", "precision", "slider_color", "marker_color", "read_only"].includes(name)) {
            this.slider.options[name] = name === "min" || name === "max" ? Number(value) : value;
        }
    }

    onExecute() {
        this.setOutputData(0, this.getWidgetValue("V"));
    }

}
LiteGraph.registerNodeType("widget/internal_slider", WidgetSliderGUI);


// Widget H SLIDER
class WidgetHSlider {

    static title = "H.Slider";
    static def = {
        display_name: "Horizontal Slider",
        description: "Adjust a number by dragging horizontally.",
        usage: "Drag across the node to edit value between min and max. The number output uses the saved value.",
        search_aliases: ["slider", "fader"],
        properties: {
            color: { default: "#7AF", description: "The colour of the bar." },
            min: { default: 0, description: "The lowest value." },
            max: { default: 1, description: "The highest value." },
            value: { default: 0.5, type: "number", description: "The current value." },
        },
        inputs: [],
        outputs: [{ name: "", type: "number", tooltip: "The current value." }],
        examples: ["With min 0 and max 1, dragging to the right edge gives 1."],
    };

    constructor() {
        this.size = [160, 26];
        this.addOutput("", "number");
        this.properties = { color: "#7AF", min: 0, max: 1}; //, value: 0.5 };
        this.addProperty("value", 0.5, "number", {prevent_input_bind: true}); // readonly: false, 
    }

    _drawControl(ctx, width, height) {
        const { min, max, value, color } = this.properties;
        const position = widgetPosition(value, min, max);
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1;
        ctx.fillStyle = "#000";
        ctx.fillRect(2, 2, width - 4, height - 4);

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.rect(4, 4, Math.max(0, width - 8) * position, height - 8);
        ctx.fill();
    }

    onExecute() {
        const { min, max, value } = this.properties;
        this.setOutputData(0, value);
        const position = widgetPosition(value, min, max);
        this.boxcolor = LiteGraph.colorToString([position, position, position]);
    }

    onMouseDown(event, _pos, canvas) {
        if (event.canvasY - this.pos[1] < controlTop(this) || !this.size[0]) return false;
        this._dragX = event.canvasX;
        startWidgetDrag(this, canvas);
        return true;
    }

    onMouseMove(event) {
        if (!this._widgetDrag) return;
        const { min, max, value } = this.properties;
        const offset = (event.canvasX - this._dragX) / this.size[0];
        this._dragX = event.canvasX;
        if (!offset) return;
        const position = LiteGraph.clamp(widgetPosition(value, min, max) + offset, 0, 1);
        setDraggedWidgetValue(this, Number(min) + (max - min) * position);
    }

    onMouseUp() {
        finishWidgetDrag(this);
    }

    onRemoved() {
        this.onMouseUp();
    }

}
reserveControl(WidgetHSlider, 26);
LiteGraph.registerNodeType("widget/hslider", WidgetHSlider);


class WidgetProgress {
    static inputProperties = { value: "" };

    static title = "Progress";
    static def = {
        display_name: "Progress Bar",
        description: "Display progress on a linear scale.",
        usage: "Connect a number or set value. The bar is limited to the configured min and max.",
        search_aliases: ["progress", "meter", "loading"],
        properties: {
            min: { default: 0, description: "The value of an empty bar." },
            max: { default: 1, description: "The value of a full bar." },
            value: { default: 0, description: "The value shown while the input is not connected." },
            color: { default: "#AAF", description: "The colour of the bar." },
        },
        inputs: [{ name: "", type: "number", property: "value", widget: false, tooltip: "The value to show." }],
        outputs: [],
        examples: ["With max 100, a value of 25 fills a quarter of the bar."],
    };

    constructor() {
        this.size = [160, 26];
        this.addInput("", "number");
        this.properties = { min: 0, max: 1, value: 0, color: "#AAF" };
    }

    // A scheduled display pulls its upstream ON_REQUEST nodes before it redraws.
    onExecute() {
        this.setDirtyCanvas(true);
    }

    _drawControl(ctx, width, height) {
        // border
        ctx.lineWidth = 1;
        ctx.fillStyle = this.properties.color;
        const value = this.getInputOrProperty("", "value");
        const position = value == null ? 0 : widgetPosition(value, this.properties.min, this.properties.max);
        ctx.fillRect(2, 2, Math.max(0, width - 4) * position, height - 4);
    }
}
reserveControl(WidgetProgress, 26);
LiteGraph.registerNodeType("widget/progress", WidgetProgress);


// Keep grapheme clusters together when an identifier or a word is wider than the node.
const textSegments = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter() : null;
const textPadding = 20;

function* textCharacters(text) {
    if (!textSegments) yield* text;
    else for (const part of textSegments.segment(text)) yield part.segment;
}

function layoutWidgetText(ctx, text, width, maxLines, wrap) {
    const lines = [];
    const clip = Number.isFinite(maxLines);
    const fits = line => ctx.measureText(line).width <= width;
    const ellipsis = line => {
        let prefix = "";
        for (const char of textCharacters(line)) {
            if (!fits(prefix + char + "…")) break;
            prefix += char;
        }
        return prefix.trimEnd() + "…";
    };
    // Stop at the first hidden row. A live input may contain a very long document.
    for (const paragraph of text.split("\n", clip ? maxLines + 1 : undefined)) {
        if (lines.length === maxLines) {
            lines[maxLines - 1] = ellipsis(lines[maxLines - 1]);
            break;
        }
        if (!wrap || fits(paragraph)) {
            lines.push(clip && !wrap && !fits(paragraph) ? ellipsis(paragraph) : paragraph);
            continue;
        }
        let line = "";
        for (const char of textCharacters(paragraph)) {
            if (line && !fits(line + char)) {
                if (lines.length + 1 === maxLines) {
                    lines.push(ellipsis(line));
                    return lines;
                }
                const split = /\s/.test(char) ? line.length : line.lastIndexOf(" ");
                lines.push(split > 0 ? line.slice(0, split).trimEnd() : line);
                line = split > 0 ? line.slice(split).trimStart() : "";
                if (/\s/.test(char)) continue;
            }
            line += char;
        }
        lines.push(line);
    }
    return lines;
}

class WidgetText {
    static inputProperties = { value: "" };
    static title = "Text";
    static def = {
        display_name: "Text Display",
        description: "Display a text or numeric value.",
        usage: "Double-click to edit multiline text or connect a value. Resize to reflow the text. Turn off clip to let it extend outside the node. Use decimals to format numbers.",
        search_aliases: ["label", "show text"],
        properties: {
            value: { default: "...", description: "The text shown." },
            wrap: { default: true, description: "Whether long lines wrap to the width of the node." },
            clip: { default: true, description: "Whether text and glow are cut at the edge of the node." },
            collapsedText: { default: "preview", description: "What the collapsed node shows: preview, first line, title, or title + value." },
            font: { default: "Arial", description: "The name of the font." },
            fontsize: { default: 18, description: "The size of the text." },
            color: { default: "#AAA", description: "The colour of the text." },
            align: { default: "left", description: "Where the text starts: left, center or right." },
            glowSize: { default: 0, description: "The size of the glow around the text. 0 turns it off." },
            decimals: { default: 1, description: "How many decimals to show for numbers." },
        },
        inputs: [{ name: "", type: 0, property: "value", widget: false, tooltip: "The value to show." }],
        outputs: [],
        examples: ["Connect the number 3.14159 with decimals 2: the node shows 3.14."],
    };

    constructor() {
        this.addInput("", 0, { autoInputWidget: false, showValue: false });
        this.size = [240, 92];
        this.addProperty("value", "...", "text", { label: "Text", multiline: true });
        this.addProperty("wrap", true, "boolean", { section: "Layout", label: "Wrap lines", tooltip: "Wrap long lines to the node width" });
        this.addProperty("clip", true, "boolean", { section: "Layout", label: "Clip to node", tooltip: "Keep text and glow inside the node" });
        this.addProperty("align", "left", "enum", { section: "Layout", label: "Alignment", values: ["left", "center", "right"] });
        this.addProperty("collapsedText", "preview", "enum", {
            section: "Layout", label: "Collapsed text", values: ["preview", "first line", "title", "title + value"],
        });
        this.addProperty("font", "Arial", "string", { section: "Appearance", label: "Font", multiline: false });
        this.addProperty("fontsize", 18, "number", { section: "Appearance", label: "Font size", min: 1, step: 1 });
        this.addProperty("color", "#AAA", "string", { section: "Appearance", label: "Color", editor: "color", multiline: false });
        this.addProperty("glowSize", 0, "number", { section: "Appearance", label: "Glow", min: 0 });
        this.addProperty("decimals", 1, "int", { section: "Numbers", label: "Decimal places", min: 0, max: 100 });
    }

    onConfigure(data) {
        // Text saved before wrapping existed keeps its look: whole lines, not cut at the node.
        const saved = data?.properties;
        if (saved && !Object.hasOwn(saved, "wrap") && !Object.hasOwn(saved, "clip")) {
            this.properties.wrap = this.properties.clip = false;
        }
        // Old documents can replace the input. The body already displays its value.
        const input = this.inputs.find(slot => slot.name === "");
        if (input) {
            input.autoInputWidget = false;
            input.showValue = false;
        }
    }

    displayText() {
        const value = this.getInputOrProperty("", "value");
        if (typeof value === "number") return value.toFixed(Math.max(0, Math.min(100, Number(this.properties.decimals) || 0)));
        if (typeof value === "string") return value.replace(/\r\n?|\\n/g, "\n");
        return typeof value === "boolean" ? String(value) : "";
    }

    getCollapsedText() {
        const mode = this.properties.collapsedText;
        if (mode === "title") return this.title;
        const text = this.displayText();
        const value = mode === "first line" ? text.split("\n", 1)[0] : text;
        const preview = value.trim().replace(/\s+/g, " ") || "(empty)";
        const summary = mode === "title + value" ? this.title + " · " + preview : preview;
        return summary.length > 80 ? summary.slice(0, 79) + "…" : summary;
    }

    onExecute() {
        this.setDirtyCanvas(true);
    }

    onDblClick(event, _pos, canvas) {
        if (this.inputs.some(slot => slot.name === "" && slot.link != null)) return;
        canvas.showEditPropertyValue(this, "value", { event });
        return true;
    }

    // Leave room for controls and extra sockets explicitly exposed in Details.
    displayTop() {
        const rows = this.widgets?.length || this.inputs.some(slot => slot.name && this._takesSlotRow(true, slot)) ||
            this.outputs?.some(slot => this._takesSlotRow(false, slot));
        return rows ? this.computeSize()[1] : 0;
    }

    onDrawForeground(ctx) {
        if (this.flags?.collapsed) return;
        const { font, fontsize, color, align, glowSize, wrap, clip } = this.properties;
        const size = Math.max(1, Number(fontsize) || 16);
        const lineHeight = Math.ceil(size * 1.25);
        const [width, height] = this.size;
        const available = Math.max(1, width - 2 * textPadding);
        ctx.save();
        const top = this.displayTop();
        if (clip && top >= height) { ctx.restore(); return; }
        const maxLines = clip ? Math.max(1, Math.floor((height - top - 8) / lineHeight)) : Infinity;
        const text = this.displayText();
        if (clip) {
            ctx.beginPath();
            ctx.rect(0, top, width, height - top);
            ctx.clip();
        }
        ctx.font = size + "px " + font;
        ctx.fillStyle = color;
        ctx.textAlign = align === "right" || align === "center" ? align : "left";
        ctx.textBaseline = "middle";
        ctx.shadowColor = glowSize > 0 ? color : "transparent";
        ctx.shadowOffsetX = ctx.shadowOffsetY = 0;
        ctx.shadowBlur = Math.max(0, Number(glowSize) || 0);

        const last = this._layout;
        if (!last || last.text !== text || last.font !== ctx.font || last.available !== available ||
            last.wrap !== wrap || last.maxLines !== maxLines) {
            this._layout = { text, font: ctx.font, available, wrap, maxLines,
                lines: layoutWidgetText(ctx, text, available, maxLines, wrap) };
        }
        const x = align === "center" ? width / 2 : align === "right" ? width - textPadding : textPadding;
        const y = top + Math.min(Math.max(0, height - top) / 2, 6 + lineHeight / 2);
        this._layout.lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
        ctx.restore();
    }

    resize() {
        const ctx = this.getDefaultCanvas()?.ctx;
        if (!ctx) return;
        const size = Math.max(1, Number(this.properties.fontsize) || 16);
        const lines = this.displayText().split("\n");
        ctx.save();
        const top = this.displayTop();
        ctx.font = size + "px " + this.properties.font;
        const width = lines.reduce((max, line) => Math.max(max, ctx.measureText(line).width), 0);
        ctx.restore();
        this.setSize([Math.max(LiteGraph.NODE_MIN_WIDTH, Math.ceil(width) + 2 * textPadding), top + 12 + lines.length * Math.ceil(size * 1.25)]);
        this.setDirtyCanvas(true, true);
    }
}
LiteGraph.registerNodeType("widget/text", WidgetText);

/** Text Display without its input: a card for remarks about the graph. */
class WidgetNote extends WidgetText {
    static inputProperties = {};
    static title = "Note";
    static color = "#5c4d1f";
    static bgcolor = "#3d3415";
    static def = {
        display_name: "Note",
        description: "Write a remark on the canvas.",
        usage: "Double-click to edit the text, and resize the card to reflow it. A note has no wires and does nothing when the graph runs. To name a set of nodes, use a group.",
        search_aliases: ["comment", "sticky note", "remark", "annotation", "text card"],
        properties: {
            value: { default: "Double-click to write", description: "The text of the note." },
            wrap: { default: true, description: "Whether long lines wrap to the width of the note." },
            clip: { default: true, description: "Whether text is cut at the edge of the note." },
            collapsedText: { default: "first line", description: "What the collapsed note shows: preview, first line, title, or title + value." },
            font: { default: "Arial", description: "The name of the font." },
            fontsize: { default: 14, description: "The size of the text." },
            color: { default: "#EDE3C0", description: "The colour of the text." },
            align: { default: "left", description: "Where the text starts: left, center or right." },
            glowSize: { default: 0, description: "The size of the glow around the text. 0 turns it off." },
            decimals: { default: 1, description: "How many decimals to show for numbers." },
        },
        inputs: [],
        outputs: [],
        examples: ["Place a note beside a part of the graph and write what it does."],
    };

    constructor() {
        super();
        this.inputs = [];
        this.size = [220, 110];
        Object.assign(this.properties, { value: "Double-click to write", collapsedText: "first line", fontsize: 14, color: "#EDE3C0" });
    }

    onConfigure() {}

    onExecute() {}

    displayText() {
        return String(this.properties.value ?? "").replace(/\r\n?/g, "\n");
    }
}
LiteGraph.registerNodeType("widget/note", WidgetNote);


class WidgetPanel {

    static title = "Panel";
    static def = {
        display_name: "Panel",
        description: "Draw a decorative gradient panel.",
        usage: "Set the background colors, border, corner radius and shadow. The panel has no data ports.",
        search_aliases: ["background", "decoration", "box"],
        properties: {
            borderColor: { default: "#ffffff", description: "The colour of the border." },
            bgcolorTop: { default: "#f0f0f0", description: "The colour at the top." },
            bgcolorBottom: { default: "#e0e0e0", description: "The colour at the bottom." },
            shadowSize: { default: 2, description: "The size of the shadow." },
            borderRadius: { default: 3, description: "How round the corners are." },
        },
        inputs: [],
        outputs: [],
        examples: ["Place it behind other nodes to give a group of controls its own background."],
    };

    constructor() {
        this.size = [200, 100];
        this.properties = {
            borderColor: "#ffffff",
            bgcolorTop: "#f0f0f0",
            bgcolorBottom: "#e0e0e0",
            shadowSize: 2,
            borderRadius: 3,
        };
    }

    createGradient(ctx) {
        const { bgcolorTop, bgcolorBottom } = this.properties;
        if (!bgcolorTop || !bgcolorBottom) return null;
        try {
            const gradient = ctx.createLinearGradient(0, 0, 0, this.size[1]);
            gradient.addColorStop(0, bgcolorTop);
            gradient.addColorStop(1, bgcolorBottom);
            return gradient;
        } catch {
            return null;
        }
    }

    onDrawForeground(ctx) {
        if (this.flags.collapsed) return;
        const gradient = this.createGradient(ctx);
        if (!gradient) return;

        const { borderColor, shadowSize, borderRadius } = this.properties;
        ctx.lineWidth = 1;
        ctx.strokeStyle = borderColor;
        ctx.fillStyle = gradient;
        ctx.shadowColor = shadowSize ? "#000" : "transparent";
        ctx.shadowOffsetX = ctx.shadowOffsetY = 0;
        ctx.shadowBlur = Number(shadowSize) || 0;
        ctx.beginPath();
        const radius = widgetNumber(borderRadius);
        ctx.roundRect(0, 0, this.size[0] - 1, this.size[1] - 1, Number.isFinite(radius) ? Math.max(0, radius) : 0);
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.stroke();
    }
    widgets = [{ name: "update", text: "Update", type: "button" }];
}
LiteGraph.registerNodeType("widget/panel", WidgetPanel);

// Volatile (FLW-02): they read time, randomness, outside state or the UI; kept undeclared and ALWAYS until
// checked in a browser (declare them with { pure: "volatile" }, flows step 4):
// every widget/* node (its value comes from the UI). widget/progress, widget/text and widget/panel only display.

LiteGraph.packs.close("litegraph/interface");

// basic nodes come first in search (def.common)
LiteGraph.declareNodeSearch(["widget/number", "widget/toggle"], { common: 1 });
LiteGraph.declareNodeSearch(["widget/button", "widget/text", "widget/combo", "widget/hslider", "widget/color"], { common: 0.25 });
