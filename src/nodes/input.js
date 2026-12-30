import { LiteGraph } from "../litegraph.js";

// built-in pack: node types registered below belong to "litegraph/input" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/input", version: LiteGraph.VERSION, title: "Input devices", description: "Input devices read every step (the gamepad).", tags: ["input", "device"], tier: "specialist", builtin: true });

// Standard Gamepad button order. Hat outputs keep their historical bit values.
const buttonNames = [
    "a", "b", "x", "y", "lb", "rb", "lt", "rt",
    "back", "start", "ls", "rs", "up", "down", "left", "right", "home",
];
const hatBits = { hat_left: 1, hat_right: 2, hat_up: 4, hat_down: 8 };

function applyDeadZone(value, threshold) {
    return Number.isFinite(value) && Math.abs(value) > threshold ? value : 0;
}

class GamepadInput {

    static title = "Gamepad";
    static def = {
        display_name: "Gamepad",
        description: "Read controller sticks, triggers and buttons each graph step.",
        usage: "Press a controller button so the browser can detect it. Set gamepad_index to the first slot to check and threshold for the stick and trigger dead zone. Add optional outputs for buttons and the directional pad.",
        search_aliases: ["controller", "joystick", "game controller"],
        properties: {
            gamepad_index: { default: 0, type: "number", description: "The first controller to look for, counted from 0." },
            threshold: { default: 0.1, type: "number", description: "Stick and trigger movement below this value counts as 0." },
        },
        inputs: [],
        outputs: [
            { name: "left_x_axis", type: "number", tooltip: "Horizontal position of the left stick, from -1 to 1." },
            { name: "left_y_axis", type: "number", tooltip: "Vertical position of the left stick, from -1 to 1." },
            { name: "button_pressed", type: LiteGraph.EVENT, tooltip: "Fires when any button is pressed." },
            { name: "left_axis", type: "vec2", optional: true, tooltip: "The left stick as [x, y], each from -1 to 1." },
            { name: "right_axis", type: "vec2", optional: true, tooltip: "The right stick as [x, y], each from -1 to 1." },
            { name: "right_x_axis", type: "number", optional: true, tooltip: "Horizontal position of the right stick, from -1 to 1." },
            { name: "right_y_axis", type: "number", optional: true, tooltip: "Vertical position of the right stick, from -1 to 1." },
            { name: "trigger_left", type: "number", optional: true, tooltip: "How far the left trigger is pressed." },
            { name: "trigger_right", type: "number", optional: true, tooltip: "How far the right trigger is pressed." },
            { name: "a_button", type: "number", optional: true, tooltip: "1 while the A button is held, otherwise 0." },
            { name: "b_button", type: "number", optional: true, tooltip: "1 while the B button is held, otherwise 0." },
            { name: "x_button", type: "number", optional: true, tooltip: "1 while the X button is held, otherwise 0." },
            { name: "y_button", type: "number", optional: true, tooltip: "1 while the Y button is held, otherwise 0." },
            { name: "lb_button", type: "number", optional: true, tooltip: "1 while the left shoulder button is held, otherwise 0." },
            { name: "rb_button", type: "number", optional: true, tooltip: "1 while the right shoulder button is held, otherwise 0." },
            { name: "ls_button", type: "number", optional: true, tooltip: "1 while the left stick button is held, otherwise 0." },
            { name: "rs_button", type: "number", optional: true, tooltip: "1 while the right stick button is held, otherwise 0." },
            { name: "start_button", type: "number", optional: true, tooltip: "1 while the Start button is held, otherwise 0." },
            { name: "back_button", type: "number", optional: true, tooltip: "1 while the Back button is held, otherwise 0." },
            { name: "a_button_event", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the A button is pressed." },
            { name: "b_button_event", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the B button is pressed." },
            { name: "x_button_event", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the X button is pressed." },
            { name: "y_button_event", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the Y button is pressed." },
            { name: "lb_button_event", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the left shoulder button is pressed." },
            { name: "rb_button_event", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the right shoulder button is pressed." },
            { name: "ls_button_event", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the left stick button is pressed." },
            { name: "rs_button_event", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the right stick button is pressed." },
            { name: "start_button_event", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the Start button is pressed." },
            { name: "back_button_event", type: LiteGraph.EVENT, optional: true, tooltip: "Fires when the Back button is pressed." },
            { name: "hat_left", type: "number", optional: true, tooltip: "1 while left is pressed on the directional pad, otherwise 0." },
            { name: "hat_right", type: "number", optional: true, tooltip: "2 while right is pressed on the directional pad, otherwise 0." },
            { name: "hat_up", type: "number", optional: true, tooltip: "4 while up is pressed on the directional pad, otherwise 0." },
            { name: "hat_down", type: "number", optional: true, tooltip: "8 while down is pressed on the directional pad, otherwise 0." },
            { name: "hat", type: "number", optional: true, tooltip: "The pressed directions of the pad added together: left 1, right 2, up 4, down 8." },
        ],
        examples: ["Connect left_x_axis to the position of an object to move it with the left stick."],
    };

    // Historical host metadata. These describe the old host tables, not native
    // button indices (notably buttons[12] is home, while native 12 is up).
    // Keep them independent so host metadata edits cannot remap live sampling.
    static zero = new Float32Array(2);
    static buttons = ["a", "b", "x", "y", "lb", "rb", "lt", "rt", "back", "start", "ls", "rs", "home"];
    static mapping = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, ls: 10, rs: 11 };
    static mapping_array = ["a", "b", "x", "y", "lb", "rb", "lt", "rt", "back", "start", "ls", "rs"];
    static CENTER = 0;
    static LEFT = hatBits.hat_left;
    static RIGHT = hatBits.hat_right;
    static UP = hatBits.hat_up;
    static DOWN = hatBits.hat_down;

    constructor() {
        this.addOutput("left_x_axis", "number");
        this.addOutput("left_y_axis", "number");
        this.addOutput("button_pressed", LiteGraph.EVENT);
        this.addProperty("gamepad_index", 0, "number");
        this.addProperty("threshold", 0.1, "number");

        this._left_axis = new Float32Array(2);
        this._right_axis = new Float32Array(2);
        this._triggers = new Float32Array(2);
        this._previous_buttons = new Uint8Array(buttonNames.length);
        this._current_buttons = new Uint8Array(buttonNames.length);
    }

    onExecute() {
        const gamepad = this.getGamepad();
        const threshold = this.properties.threshold || 0;
        const axes = gamepad?.axes;
        const buttons = gamepad?.buttons;
        this._left_axis[0] = applyDeadZone(axes?.[0], threshold);
        this._left_axis[1] = applyDeadZone(axes?.[1], threshold);
        this._right_axis[0] = applyDeadZone(axes?.[2], threshold);
        this._right_axis[1] = applyDeadZone(axes?.[3], threshold);
        this._triggers[0] = applyDeadZone(buttons?.[6]?.value, threshold);
        this._triggers[1] = applyDeadZone(buttons?.[7]?.value, threshold);

        const hadGamepad = this._hasGamepad;
        if (hadGamepad && gamepad && this._gamepadIndex === gamepad.index && this._gamepadId === gamepad.id) {
            this._previous_buttons.set(this._current_buttons);
        } else {
            this._previous_buttons.fill(0);
        }
        this._hasGamepad = !!gamepad;
        this._gamepadIndex = gamepad?.index;
        this._gamepadId = gamepad?.id;

        for (let index = 0; index < buttonNames.length; index++) {
            this._current_buttons[index] = buttons?.[index]?.pressed ? 1 : 0;
        }
        const pressed = this._current_buttons;
        const hat = pressed[12] * hatBits.hat_up | pressed[13] * hatBits.hat_down |
            pressed[14] * hatBits.hat_left | pressed[15] * hatBits.hat_right;

        for (let slot = 0; slot < this.outputs.length; slot++) {
            const output = this.outputs[slot];
            if (!output?.links?.length) continue;
            const name = output.name;
            if (output.type === LiteGraph.EVENT) {
                this.setOutputData(slot, gamepad || name === "button_pressed" ? null : 0);
                continue;
            }
            let value;
            switch (name) {
                case "left_axis": value = this._left_axis; break;
                case "right_axis": value = this._right_axis; break;
                case "left_x_axis": value = this._left_axis[0]; break;
                case "left_y_axis": value = this._left_axis[1]; break;
                case "right_x_axis": value = this._right_axis[0]; break;
                case "right_y_axis": value = this._right_axis[1]; break;
                case "trigger_left": value = this._triggers[0]; break;
                case "trigger_right": value = this._triggers[1]; break;
                case "hat": value = hat; break;
                default: {
                    if (Object.hasOwn(hatBits, name)) {
                        value = hat & hatBits[name];
                    } else {
                        const button = typeof name === "string" && name.endsWith("_button")
                            ? buttonNames.indexOf(name.slice(0, -7)) : -1;
                        value = pressed[button] ?? (gamepad ? null : 0);
                    }
                }
            }
            this.setOutputData(slot, value);
        }

        if (gamepad || hadGamepad) this.setDirtyCanvas(true);
        // Keep explicit host edge hints for the named events, and derive edges for native gamepads.
        if (!gamepad) return;
        for (let index = 0; index < 12; index++) {
            if (this.isButtonEdge(index) || buttons?.[index]?.was_pressed) {
                this.trigger(buttonNames[index] + "_button_event");
            }
        }
        for (let slot = 0; slot < this.outputs.length; slot++) {
            if (this.outputs[slot]?.name !== "button_pressed" || !this.outputs[slot].links?.length) continue;
            for (let index = 0; index < buttonNames.length; index++) {
                if (this.isButtonEdge(index)) this.triggerSlot(slot, buttonNames[index]);
            }
        }
    }

    isButtonEdge(index) {
        return this._current_buttons[index] && !this._previous_buttons[index];
    }

    getGamepad() {
        const host = globalThis.navigator;
        const getGamepads = host?.getGamepads || host?.webkitGetGamepads || host?.mozGetGamepads;
        if (typeof getGamepads !== "function") return null;
        const indexValue = this.properties.gamepad_index;
        const start = typeof indexValue === "string" ? Number(indexValue) : indexValue;
        if (!Number.isInteger(start)) return null;

        let gamepads;
        try {
            gamepads = getGamepads.call(host);
        } catch (error) {
            if (error?.name === "SecurityError") return null;
            throw error;
        }

        for (let index = Math.max(0, start); index < (gamepads?.length ?? 0); index++) {
            const gamepad = gamepads[index];
            if (gamepad && gamepad.connected !== false) return gamepad;
        }
        return null;
    }

    onDrawBackground(ctx) {
        if (this.flags.collapsed) {
            return;
        }

        // render gamepad state?
        var la = this._left_axis;
        var ra = this._right_axis;
        ctx.strokeStyle = "#88A";
        ctx.strokeRect(
            (la[0] + 1) * 0.5 * this.size[0] - 4,
            (la[1] + 1) * 0.5 * this.size[1] - 4,
            8,
            8,
        );
        ctx.strokeStyle = "#8A8";
        ctx.strokeRect(
            (ra[0] + 1) * 0.5 * this.size[0] - 4,
            (ra[1] + 1) * 0.5 * this.size[1] - 4,
            8,
            8,
        );
        var h = this.size[1] / this._current_buttons.length;
        ctx.fillStyle = "#AEB";
        for (var i = 0; i < this._current_buttons.length; ++i) {
            if (this._current_buttons[i]) {
                ctx.fillRect(0, h * i, 6, h);
            }
        }
    }

    onGetOutputs() {
        return [
            ["left_axis", "vec2"],
            ["right_axis", "vec2"],
            ["left_x_axis", "number"],
            ["left_y_axis", "number"],
            ["right_x_axis", "number"],
            ["right_y_axis", "number"],
            ["trigger_left", "number"],
            ["trigger_right", "number"],
            ["a_button", "number"],
            ["b_button", "number"],
            ["x_button", "number"],
            ["y_button", "number"],
            ["lb_button", "number"],
            ["rb_button", "number"],
            ["ls_button", "number"],
            ["rs_button", "number"],
            ["start_button", "number"],
            ["back_button", "number"],
            ["a_button_event", LiteGraph.EVENT],
            ["b_button_event", LiteGraph.EVENT],
            ["x_button_event", LiteGraph.EVENT],
            ["y_button_event", LiteGraph.EVENT],
            ["lb_button_event", LiteGraph.EVENT],
            ["rb_button_event", LiteGraph.EVENT],
            ["ls_button_event", LiteGraph.EVENT],
            ["rs_button_event", LiteGraph.EVENT],
            ["start_button_event", LiteGraph.EVENT],
            ["back_button_event", LiteGraph.EVENT],
            ["hat_left", "number"],
            ["hat_right", "number"],
            ["hat_up", "number"],
            ["hat_down", "number"],
            ["hat", "number"],
            ["button_pressed", LiteGraph.EVENT],
        ];
    }

}

LiteGraph.registerNodeType("input/gamepad", GamepadInput);

// Volatile (FLW-02): they read time, randomness, outside state or the UI; kept undeclared and ALWAYS until
// checked in a browser (declare them with { pure: "volatile" }, flows step 4):
// input/gamepad.

// what these node types need from the runtime (see LiteGraph.declareCapabilities)
LiteGraph.declareCapabilities("input/", ["browser"]);

LiteGraph.packs.close("litegraph/input");
