import { LiteGraph } from "../litegraph.js";
import { InvalidData } from "../invaliddata.js";
import { NodeDefinitions } from "../nodedefs.js";

// built-in pack: node types registered below belong to "litegraph/math" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/math", version: LiteGraph.VERSION, title: "Math", description: "Number operations, comparisons, ranges, random and noise, formulas, interpolation and vector helpers.", tags: ["math", "number"], tier: "essential", builtin: true });

// Converter
class Converter {

    static title = "Converter";
    static desc = "Convert a value into a number or vector.";
    static usage = "Add a number, vec2, vec3 or vec4 output. Numeric text is parsed as a scalar. A collection supplies its first item to number or its components to a vector.";

    constructor() {
        this.addInput("in", 0);
        this.addOutput("out", 0);
        this.size = [80, 30];
    }

    onExecute() {
        var v = this.getInputData(0);
        if (v == null) {
            return;
        }

        if (this.outputs) {
            for (var i = 0; i < this.outputs.length; i++) {
                var output = this.outputs[i];
                if (!output.links || !output.links.length) {
                    continue;
                }

                var result = null;
                switch (output.name) {
                    case "number":
                        result = typeof v === "string" || !v.length ? parseFloat(v) : Number(v[0]);
                        break;
                    case "vec2":
                    case "vec3":
                    case "vec4":
                        result = null;
                        var count = 1;
                        switch (output.name) {
                            case "vec2":
                                count = 2;
                                break;
                            case "vec3":
                                count = 3;
                                break;
                            case "vec4":
                                count = 4;
                                break;
                        }

                        result = new Float32Array(count);
                        if (typeof v !== "string" && v.length) {
                            for (
                                var j = 0;
                                j < v.length && j < result.length;
                                j++
                            ) {
                                result[j] = v[j];
                            }
                        } else {
                            result[0] = parseFloat(v);
                        }
                        break;
                }
                this.setOutputData(i, result);
            }
        }
    }

    onGetOutputs() {
        return [
            ["number", "number"],
            ["vec2", "vec2"],
            ["vec3", "vec3"],
            ["vec4", "vec4"],
        ];
    }
}
LiteGraph.registerNodeType("math/converter", Converter);


// Bypass
class Bypass {

    static title = "Bypass";
    static desc = "Pass a value through generic ports.";
    static usage = "Connect in to out through this node to bridge type declarations. The value is not converted or copied.";

    constructor() {
        this.addInput("in");
        this.addOutput("out");
        this.size = [80, 30];
    }

    onExecute() {
        var v = this.getInputData(0);
        this.setOutputData(0, v);
    }
}
LiteGraph.registerNodeType("math/bypass", Bypass);


class ToNumber {

    static title = "to Number";
    static keywords = ["parse", "cast", "convert"];
    static desc = "Convert a value with JavaScript Number.";
    static usage = "Connect in. Numeric text becomes a number. Non-numeric text yields NaN.";

    constructor() {
        this.addInput("in");
        this.addOutput("out", "number");
    }

    onExecute() {
        var v = this.getInputData(0);
        this.setOutputData(0, Number(v));
    }
}
LiteGraph.registerNodeType("math/to_number", ToNumber);


class MathRange {
    static inputProperties = { in: "in", in_min: "in_min", in_max: "in_max", out_min: "out_min", out_max: "out_max" };

    static title = "Range";
    static keywords = ["remap", "map"];
    static desc = "Map a number from one interval into another.";
    static usage = "Connect in or use its saved value. Set the input and output bounds. out extrapolates and clamped stays between the output bounds, including descending ranges.";

    constructor() {
        this.addInput("in", "number", { locked: true });
        this.addOutput("out", "number", { locked: true });
        this.addOutput("clamped", "number", { locked: true });

        this.addProperty("in", 0);
        this.addProperty("in_min", 0);
        this.addProperty("in_max", 1);
        this.addProperty("out_min", 0);
        this.addProperty("out_max", 1);

        this.size = [120, 50];
    }

    getTitle() {
        if (this.flags?.collapsed) {
            return (this._last_v || 0).toFixed(2);
        }
        return this.title;
    }

    onExecute() {
        const operand = this.getInputOrProperty("in");
        const v = typeof operand === "number" ? operand : 0;
        const in_min = this.getInputOrProperty("in_min");
        const in_max = this.getInputOrProperty("in_max");
        const out_min = this.getInputOrProperty("out_min");
        const out_max = this.getInputOrProperty("out_max");
        this._last_v =
            ((v - in_min) / (in_max - in_min)) * (out_max - out_min) + out_min;
        this.setOutputData(0, this._last_v);
        this.setOutputData(1, LiteGraph.clamp(this._last_v, Math.min(out_min, out_max), Math.max(out_min, out_max)));
    }

    onDrawBackground(_ctx) {
        // show the current value
        if (typeof this._last_v === "number" && !Number.isNaN(this._last_v)) {
            this.outputs[0].label = this._last_v.toFixed(3);
        } else {
            this.outputs[0].label = "?";
        }
    }

    onGetInputs() {
        return [
            ["in_min", "number"],
            ["in_max", "number"],
            ["out_min", "number"],
            ["out_max", "number"],
        ];
    }
}
LiteGraph.registerNodeType("math/range", MathRange);


class MathRand {
    static inputProperties = { min: "min", max: "max" };

    static title = "Rand";
    static keywords = ["random"];
    static desc = "Draw a random number between two bounds.";
    static usage = "Set min and max or expose their inputs. The execution model determines when a new number is sampled.";

    constructor() {
        this.addOutput("value", "number");
        this.addProperty("min", 0);
        this.addProperty("max", 1);
        this.size = [80, 30];
    }

    onExecute() {
        
        const min = this.getInputOrProperty("min");
        const max = this.getInputOrProperty("max");
        this._last_v = Math.random() * (max - min) + min;
        this.setOutputData(0, this._last_v);
    }

    onDrawBackground(_ctx) {
        // show the current value
        this.outputs[0].label = (this._last_v || 0).toFixed(3);
    }

    onGetInputs() {
        return [
            ["min", "number"],
            ["max", "number"],
        ];
    }
}
LiteGraph.registerNodeType("math/rand", MathRand);


// basic continuous noise
class MathNoise {

    static title = "Noise";
    static keywords = ["perlin", "random"];
    static desc = "Sample a continuous one-dimensional noise field.";
    static usage = "Drive in with a changing coordinate. Seed shifts the sample location. Octaves, persistence and speed control detail. The same settings and coordinate reuse the session's noise table.";

    constructor() {
        this.addInput("in", "number");
        this.addOutput("out", "number");
        this.addProperty("min", 0);
        this.addProperty("max", 1);
        this.addProperty("smooth", true);
        this.addProperty("seed", 0);
        this.addProperty("octaves", 1);
        this.addProperty("persistence", 0.8);
        this.addProperty("speed", 1);
        this.size = [90, 30];
    }

    static getValue(f, smooth) {
        if (!MathNoise.data) {
            MathNoise.data = new Float32Array(1024);
            for (var i = 0; i < MathNoise.data.length; ++i) {
                MathNoise.data[i] = Math.random();
            }
        }
        f = f % 1024;
        if (f < 0) {
            f += 1024;
        }
        var f_min = Math.floor(f);
        f -= f_min;
        var r1 = MathNoise.data[f_min];
        var r2 = MathNoise.data[f_min == 1023 ? 0 : f_min + 1];
        if (smooth) {
            f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        }
        return r1 * (1 - f) + r2 * f;
    }

    onExecute() {
        var f = this.getInputData(0) || 0;
        const octaves = Number(this.properties.octaves);
        const iterations = Number.isFinite(octaves) && octaves !== 0 ? octaves : 1;
        var r = 0;
        var amp = 1;
        var seed = this.properties.seed || 0;
        f += seed;
        var speed = this.properties.speed || 1;
        var total_amp = 0;
        for (var i = 0; i < iterations; ++i) {
            r +=
                MathNoise.getValue(f * (1 + i) * speed, this.properties.smooth) *
                amp;
            total_amp += amp;
            amp *= this.properties.persistence;
            if (amp < 0.001) break;
        }
        r /= total_amp;
        var min = this.properties.min;
        var max = this.properties.max;
        this._last_v = r * (max - min) + min;
        this.setOutputData(0, this._last_v);
    }

    onDrawBackground(_ctx) {
        // show the current value
        this.outputs[0].label = (this._last_v || 0).toFixed(3);
    }

    static data = null;
}
LiteGraph.registerNodeType("math/noise", MathNoise);


// generates spikes every random time
class MathSpikes {
    static title = "Spikes";
    static desc = "Generate smooth pulses at random time intervals.";
    static usage = "Set min_time and max_time for the gap and duration for the pulse length, in seconds. The node advances with graph time.";
    constructor() {
        this.addOutput("out", "number");
        this.addProperty("min_time", 1);
        this.addProperty("max_time", 2);
        this.addProperty("duration", 0.2);
        this.size = [90, 30];
        this._remaining_time = 0;
        this._blink_time = 0;
    }

    onExecute() {
        var dt = this.graph.elapsed_time; // in secs

        this._remaining_time -= dt;
        this._blink_time -= dt;

        var v = 0;
        if (this._blink_time > 0) {
            var f = this._blink_time / this.properties.duration;
            v = 1 / (Math.pow(f * 8 - 4, 4) + 1);
        }

        if (this._remaining_time < 0) {
            this._remaining_time =
                Math.random() *
                    (this.properties.max_time - this.properties.min_time) +
                this.properties.min_time;
            this._blink_time = this.properties.duration;
            this.boxcolor = "#FFF";
        } else {
            this.boxcolor = "#000";
        }
        this.setOutputData(0, v);
    }
}
LiteGraph.registerNodeType("math/spikes", MathSpikes);


// Math clamp
class MathClamp {

    static inputProperties = { min: "min", max: "max" };

    static title = "Clamp";
    static def = {
        display_name: "Clamp",
        description: "Limit a number to a minimum and a maximum.",
        usage: "Connect in. Set min and max on the node, or wire them. While in or a wired limit has no value, the last output stays. When min is above max, the result is max.",
        keywords: ["limit", "constrain", "bound"],
        properties: {
            min: { default: 0, type: "number", description: "The lowest result." },
            max: { default: 1, type: "number", description: "The highest result." },
        },
        inputs: [
            { name: "in", type: "number", tooltip: "The number to limit." },
            { name: "min", type: "number", property: "min", tooltip: "The lowest result." },
            { name: "max", type: "number", property: "max", tooltip: "The highest result." },
        ],
        outputs: [{ name: "out", type: "number", tooltip: "The number, between min and max." }],
        examples: [{ title: "Keep a value within 0 and 10", inputs: { in: 12, min: 0, max: 10 }, outputs: { out: 10 } }],
    };

    constructor() {
        this.addInput("in", "number");
        this.addOutput("out", "number");
        for (const [index, name] of ["min", "max"].entries()) {
            const { default: value, type, description } = MathClamp.def.properties[name];
            this.addProperty(name, value, type, { tooltip: description });
            this.addInput(name, type);
            this.attachSlotWidget(true, index + 1, { widget: this.addWidget("number", name, value, null, { property: name, readsInput: true }) });
        }
    }

    onConfigure() {
        // graphs saved before the limits had inputs keep their one-row node
        NodeDefinitions.dropLooseControls(this);
    }

    // MathClamp.filter = "shader";

    onExecute() {
        const value = this.getInputData(0);
        const min = this.getInputOrProperty("min");
        const max = this.getInputOrProperty("max");
        if (value == null || min == null || max == null) return;
        this.setOutputData(0, Math.min(max, Math.max(min, value)));
    }

    getCode() {
        var code = "";
        if (this.isInputConnected(0)) {
            code +=
                "clamp({{0}}," +
                this.properties.min +
                "," +
                this.properties.max +
                ")";
        }
        return code;
    }
}
LiteGraph.registerNodeType("math/clamp", MathClamp);


class MathLerp {
    static inputProperties = { f: "f" };

    static title = "Lerp";
    static keywords = ["mix", "interpolate", "blend"];
    static desc = "Interpolate linearly between two numbers.";
    static usage = "Connect A and B. Use f of 0 for A and 1 for B. Values outside that range extrapolate.";

    constructor() {
        this.properties = { f: 0.5 };
        this.addInput("A", "number");
        this.addInput("B", "number");

        this.addOutput("out", "number");
    }

    onExecute() {
        var v1 = this.getInputData(0);
        if (v1 == null) {
            v1 = 0;
        }
        var v2 = this.getInputData(1);
        if (v2 == null) {
            v2 = 0;
        }

        const f = this.getInputOrProperty("f");

        this.setOutputData(0, v1 * (1 - f) + v2 * f);
    }

    onGetInputs() {
        return [["f", "number"]];
    }
}
LiteGraph.registerNodeType("math/lerp", MathLerp);


class MathAbs {

    static title = "Abs";
    static keywords = ["absolute"];
    static desc = "Output the absolute value of a number.";
    static usage = "Connect in. An absent input retains the last output.";

    constructor() {
        this.addInput("in", "number");
        this.addOutput("out", "number");
        this.size = [80, 30];
    }

    onExecute() {
        var v = this.getInputData(0);
        if (v == null) {
            return;
        }
        this.setOutputData(0, Math.abs(v));
    }
}
LiteGraph.registerNodeType("math/abs", MathAbs);


class MathFloor {

    static title = "Floor";
    static desc = "Round a number down to the next integer.";
    static usage = "Connect in. Negative fractions round toward negative infinity. An absent input retains the last output.";

    constructor() {
        this.addInput("in", "number");
        this.addOutput("out", "number");
        this.size = [80, 30];
    }

    onExecute() {
        var v = this.getInputData(0);
        if (v == null) {
            return;
        }
        this.setOutputData(0, Math.floor(v));
    }
}
LiteGraph.registerNodeType("math/floor", MathFloor);


// Math frac
class MathFrac {

    static title = "Frac";
    static desc = "Output the signed remainder after division by one.";
    static usage = "Connect in. A negative fraction keeps its sign. An absent input retains the last output.";

    constructor() {
        this.addInput("in", "number");
        this.addOutput("out", "number");
        this.size = [80, 30];
    }

    onExecute() {
        var v = this.getInputData(0);
        if (v == null) {
            return;
        }
        this.setOutputData(0, v % 1);
    }
}
LiteGraph.registerNodeType("math/frac", MathFrac);


class MathSmoothStep {

    static title = "Smoothstep";
    static desc = "Ease a number between two edges with a cubic curve.";
    static usage = "Connect in. Set A and B as the edges. For ascending edges, values below A produce 0 and values above B produce 1.";

    constructor() {
        this.addInput("in", "number");
        this.addOutput("out", "number");
        this.size = [80, 30];
        this.properties = { A: 0, B: 1 };
    }

    onExecute() {
        var v = this.getInputData(0);
        if (v === undefined) {
            return;
        }

        var edge0 = this.properties.A;
        var edge1 = this.properties.B;

        // Scale, bias and saturate x to 0..1 range
        v = LiteGraph.clamp((v - edge0) / (edge1 - edge0), 0.0, 1.0);
        // Evaluate polynomial
        v = v * v * (3 - 2 * v);

        this.setOutputData(0, v);
    }
}
LiteGraph.registerNodeType("math/smoothstep", MathSmoothStep);


class MathScale {

    static title = "Scale";
    static keywords = ["multiply"];
    static desc = "Multiply a number by a saved factor.";
    static usage = "Connect in and set factor. An absent input retains the last output.";

    constructor() {
        this.addInput("in", "number", { label: "" });
        this.addOutput("out", "number", { label: "" });
        this.size = [80, 30];
        this.addProperty("factor", 1);
    }

    onExecute() {
        var value = this.getInputData(0);
        if (value != null) {
            this.setOutputData(0, value * this.properties.factor);
        }
    }
}
LiteGraph.registerNodeType("math/scale", MathScale);


class Gate {

    static title = "Gate";
    static desc = "Select one of two values using a condition.";
    static usage = "Connect v to select A when truthy or B otherwise. The selected value passes through unchanged.";

    constructor() {
        this.addInput("v", "boolean");
        this.addInput("A");
        this.addInput("B");
        this.addOutput("out");
    }

    onExecute() {
        var v = this.getInputData(0);
        this.setOutputData(0, this.getInputData(v ? 1 : 2));
    }
}
LiteGraph.registerNodeType("math/gate", Gate);


class MathAverageFilter {

    static title = "Average";
    static keywords = ["mean", "filter"];
    static desc = "Average the latest samples in a rolling window.";
    static usage = "Set samples to the window length. Unfilled positions count as zero. Resizing keeps the newest samples. The window is runtime state.";

    constructor() {
        this.addInput("in", "number");
        this.addOutput("out", "number");
        this.size = [80, 30];
        this.addProperty("samples", 10);
        this._values = new Float32Array(10);
        this._current = 0;
    }

    onExecute() {
        const samples = this._values;
        samples[this._current] = this.getInputData(0) ?? 0;
        this._current = (this._current + 1) % samples.length;
        let sum = 0;
        for (const sample of samples) sum += sample;
        this.setOutputData(0, sum / samples.length);
    }

    onPropertyChanged(name, value) {
        if (name !== "samples") return;
        const count = Math.max(1, Math.round(Number(value)));
        if (!Number.isSafeInteger(count)) return false;
        if (count === this._values.length) {
            this.properties.samples = count;
            return;
        }

        let resized;
        try {
            resized = new Float32Array(count);
        } catch {
            return false;
        }
        const previous = this._values;
        const retained = Math.min(count, previous.length);
        for (let i = 0; i < retained; i++) {
            resized[count - retained + i] = previous[(this._current + previous.length - retained + i) % previous.length];
        }
        this._values = resized;
        this._current = 0;
        this.properties.samples = count;
    }

    onConfigure() {
        // Configure invokes property hooks but does not apply their veto.
        this.properties.samples = this._values.length;
    }
}
LiteGraph.registerNodeType("math/average", MathAverageFilter);


class MathTendTo {

    static title = "TendTo";
    static desc = "Move the output toward the current input on each execution.";
    static usage = "Set factor to the fraction of the remaining difference to cover per execution. The first execution starts at the input value.";

    constructor() {
        this.addInput("in", "number");
        this.addOutput("out", "number");
        this.addProperty("factor", 0.1);
        this.size = [80, 30];
        this._value = null;
    }

    onExecute() {
        var v = this.getInputData(0);
        if (v == null) {
            v = 0;
        }
        var f = this.properties.factor;
        if (this._value == null) {
            this._value = v;
        } else {
            this._value = this._value * (1 - f) + v * f;
        }
        this.setOutputData(0, this._value);
    }
}
LiteGraph.registerNodeType("math/tendTo", MathTendTo);


class MathOperation {
    static inputProperties = { A: "A", B: "B" };

    static resultType = "number,array,object";
    static title = "Operation";
    static def = {
        display_name: "Operation",
        description: "Apply an arithmetic operator to a scalar or collection.",
        usage: "Set OP and supply A and B. For arrays or objects in A, apply the operator to each value using B. An array result reuses the same output buffer. For two numbers, a dedicated node such as Multiply is simpler.",
        keywords: ["add", "subtract", "multiply", "divide", "plus", "minus", "sum", "power", "modulo"],
        properties: {
            A: { default: 1, description: "The first operand while A is not wired." },
            B: { default: 1, description: "The second operand while B is not wired." },
            OP: { default: "+", type: "enum", values: ["+", "-", "*", "/", "%", "^", "max", "min"], description: "The operator." },
        },
        // widget: false: the node draws its operator, so the operands stay in Details
        inputs: [
            { name: "A", type: "number,array,object", property: "A", widget: false, tooltip: "A number, or a list or object of numbers." },
            { name: "B", type: "number", property: "B", widget: false, tooltip: "The second operand." },
        ],
        outputs: [{ name: "=", type: "number,array,object", tooltip: "The result, in the shape of A." }],
        examples: [{ title: "Double each item", inputs: { A: [1, 2, 3], B: 2 }, properties: { OP: "*" }, outputs: { "=": [2, 4, 6] } }],
    };

    constructor() {
        this.addInput("A", "number,array,object");
        this.addInput("B", "number");
        this.addOutput("=", MathOperation.resultType);
        this.addProperty("A", 1);
        this.addProperty("B", 1);
        this.addProperty("OP", "+", "enum", { values: MathOperation.values });
        this._func = MathOperation.funcs[this.properties.OP];
        this._result = []; // only used for arrays
    }

    onConfigure() {
        const output = this.outputs?.[0];
        if (output?.name === "=" && output.type === "number") output.type = MathOperation.resultType;
    }

    getTitle() {
        // a renamed node keeps its own title; the default title shows the operator
        if (this.title && this.title !== this.constructor.title) return this.title;
        if (this.properties.OP == "max" || this.properties.OP == "min")
            return this.properties.OP + "(A,B)";
        return "A " + this.properties.OP + " B";
    }

    setValue(v) {
        if (typeof v == "string") {
            v = parseFloat(v);
        }
        this.properties["value"] = v;
    }

    onPropertyChanged(name, _value) {
        if (name != "OP") return;
        this._func = Object.hasOwn(MathOperation.funcs, this.properties.OP) ? MathOperation.funcs[this.properties.OP] : null;
        if (!this._func) {
            LiteGraph.logDiagnostic("warn", "math/operation", "Unknown operator", { operator: this.properties.OP, nodeId: this.id });
            this._func = function (A) {
                return A;
            };
        }
    }

    onExecute() {
        const A = this.getInputOrProperty("A");
        const B = this.getInputOrProperty("B");
        if (A == null || B == null) {
            this.setOutputData(0, A == null ? A : B);
            return;
        }

        const func = Object.hasOwn(MathOperation.funcs, this.properties.OP) ? MathOperation.funcs[this.properties.OP] : this._func;
        let result;
        if (typeof A === "number") {
            result = func(A, B);
        } else if (Array.isArray(A)) {
            result = this._result;
            result.length = A.length;
            for (let i = 0; i < A.length; ++i) result[i] = func(A[i], B);
        } else {
            result = Object.fromEntries(Object.entries(A).map(([key, value]) => [key, func(value, B)]));
        }
        this.setOutputData(0, result);
    }

    onDrawBackground(ctx) {
        if (this.flags?.collapsed) {
            return;
        }

        ctx.font = "36px Arial";
        ctx.fillStyle = "#666";
        ctx.textAlign = "center";
        ctx.fillText(
            this.properties.OP,
            this.size[0] * 0.5,
            (this.size[1] + LiteGraph.NODE_TITLE_HEIGHT) * 0.5,
        );
        ctx.textAlign = "left";
    }

    static values = ["+", "-", "*", "/", "%", "^", "max", "min"];

    static funcs = {
        "+": function (A, B) {
            return A + B;
        },
        "-": function (A, B) {
            return A - B;
        },
        x: function (A, B) {
            return A * B;
        },
        X: function (A, B) {
            return A * B;
        },
        "*": function (A, B) {
            return A * B;
        },
        "/": function (A, B) {
            return A / B;
        },
        "%": function (A, B) {
            return A % B;
        },
        "^": function (A, B) {
            return Math.pow(A, B);
        },
        max: function (A, B) {
            return Math.max(A, B);
        },
        min: function (A, B) {
            return Math.min(A, B);
        },
    };

    static "@OP" = {
        type: "enum",
        title: "operation",
        values: MathOperation.values,
    };

    // static size = [100, 60];
}
LiteGraph.registerNodeType("math/operation", MathOperation);

// The dedicated operations: two numbers, one fixed operator, taken from Operation.
LiteGraph.defineNodeType("math/multiply", {
    display_name: "Multiply",
    description: "Multiply two numbers.",
    usage: "Set a factor on the node, or wire both. With A = 6 and B = 7 the product is 42. While a wired factor has no value, neither has the product.",
    category: "math/arithmetic",
    family: "math/operation",
    search_aliases: ["product", "times", "*", "×"],
    properties: {
        A: { default: 1, type: "number", description: "The first factor while A is not wired." },
        B: { default: 1, type: "number", description: "The second factor while B is not wired." },
        on_invalid: { ...InvalidData.PROPERTY, description: "What to do when a factor is not a number. The fallback is the factor saved on the node." },
    },
    inputs: [
        { name: "A", type: "number", property: "A", tooltip: "The first factor." },
        { name: "B", type: "number", property: "B", tooltip: "The second factor." },
    ],
    outputs: [
        { name: "Product", type: "number", tooltip: "A times B." },
        { name: "valid", type: "boolean", optional: true, tooltip: "False while a factor is not a number." },
        { name: "error", type: "string", optional: true, tooltip: "What is wrong, or an empty text." },
    ],
    examples: [{ title: "6 times 7", inputs: { A: 6, B: 7 }, outputs: { Product: 42 } }],
    execution: { pure: true },
}, {
    onExecute() {
        const a = this.getValidInput("A", { expected: "number" });
        const b = this.getValidInput("B", { expected: "number" });
        this.setOutputData(0, a === undefined || b === undefined ? undefined : MathOperation.funcs["*"](a, b));
    },
});

LiteGraph.registerSearchboxExtra("math/operation", "MAX", {
    properties: { OP: "max" },
    title: "MAX()",
});
LiteGraph.registerSearchboxExtra("math/operation", "MIN", {
    properties: { OP: "min" },
    title: "MIN()",
});


class MathCompare {
    static inputProperties = { A: "A", B: "B" };

    static title = "Compare";
    static keywords = ["equal", "greater", "less"];
    static desc = "Compare two numeric operands.";
    static usage = "Connect A and B or set their saved values. Add optional comparison outputs as needed.";

    constructor() {
        this.addInput("A", "number");
        this.addInput("B", "number");
        this.addOutput("A==B", "boolean");
        this.addOutput("A!=B", "boolean");
        this.addProperty("A", 0);
        this.addProperty("B", 0);
    }

    onExecute() {
        const A = Number(this.getInputOrProperty("A"));
        const B = Number(this.getInputOrProperty("B"));

        for (var i = 0, l = this.outputs.length; i < l; ++i) {
            var output = this.outputs[i];
            if (!output.links || !output.links.length) {
                continue;
            }
            var value;
            switch (output.name) {
                case "A==B":
                    value = A == B;
                    break;
                case "A!=B":
                    value = A != B;
                    break;
                case "A>B":
                    value = A > B;
                    break;
                case "A<B":
                    value = A < B;
                    break;
                case "A<=B":
                    value = A <= B;
                    break;
                case "A>=B":
                    value = A >= B;
                    break;
            }
            this.setOutputData(i, value);
        }
    }

    onGetOutputs() {
        return [
            ["A==B", "boolean"],
            ["A!=B", "boolean"],
            ["A>B", "boolean"],
            ["A<B", "boolean"],
            ["A>=B", "boolean"],
            ["A<=B", "boolean"],
        ];
    }
}
LiteGraph.registerNodeType("math/compare", MathCompare);
LiteGraph.registerSearchboxExtra("math/compare", "==", {
    outputs: [["A==B", "boolean"]],
    title: "A==B",
});
LiteGraph.registerSearchboxExtra("math/compare", "!=", {
    outputs: [["A!=B", "boolean"]],
    title: "A!=B",
});
LiteGraph.registerSearchboxExtra("math/compare", ">", {
    outputs: [["A>B", "boolean"]],
    title: "A>B",
});
LiteGraph.registerSearchboxExtra("math/compare", "<", {
    outputs: [["A<B", "boolean"]],
    title: "A<B",
});
LiteGraph.registerSearchboxExtra("math/compare", ">=", {
    outputs: [["A>=B", "boolean"]],
    title: "A>=B",
});
LiteGraph.registerSearchboxExtra("math/compare", "<=", {
    outputs: [["A<=B", "boolean"]],
    title: "A<=B",
});


class MathCondition {
    static inputProperties = { A: "A", B: "B" };

    static title = "Condition";
    static desc = "Test a comparison or logical condition.";
    static usage = "Connect A and B or set their saved values. Choose OP. The true and false outputs always carry complementary booleans.";

    constructor() {
        this.addInput("A", "number");
        this.addInput("B", "number");
        this.addOutput("true", "boolean");
        this.addOutput("false", "boolean");
        this.addProperty("A", 1);
        this.addProperty("B", 1);
        this.addProperty("OP", ">", "enum", { values: MathCondition.values });
        this.addWidget("combo", "Cond.", this.properties.OP, {
            property: "OP",
            values: MathCondition.values,
        });

        this.size = [80, 60];
    }

    getTitle() {
        if (this.title && this.title !== this.constructor.title) return this.title;
        return "A " + this.properties.OP + " B";
    }

    onExecute() {
        const A = this.getInputOrProperty("A");
        const B = this.getInputOrProperty("B");

        var result = true;
        switch (this.properties.OP) {
            case ">":
                result = A > B;
                break;
            case "<":
                result = A < B;
                break;
            case "==":
                result = A == B;
                break;
            case "!=":
                result = A != B;
                break;
            case "<=":
                result = A <= B;
                break;
            case ">=":
                result = A >= B;
                break;
            case "||":
                result = Boolean(A || B);
                break;
            case "&&":
                result = Boolean(A && B);
                break;
        }

        this.setOutputData(0, result);
        this.setOutputData(1, !result);
    }

    static values = [">", "<", "==", "!=", "<=", ">=", "||", "&&"];

    static "@OP" = {
        type: "enum",
        title: "operation",
        values: MathCondition.values,
    };
}
LiteGraph.registerNodeType("math/condition", MathCondition);


class MathBranch {
    static title = "Branch";
    static desc = "Route a value to one of two data outputs.";
    static usage = "Connect in and cond. The selected output receives the value and the other output receives null.";
    constructor() {
        this.addInput("in", 0);
        this.addInput("cond", "boolean");
        this.addOutput("true", 0);
        this.addOutput("false", 0);
        this.size = [80, 60];
    }

    onExecute() {
        var V = this.getInputData(0);
        var cond = this.getInputData(1);

        if (cond) {
            this.setOutputData(0, V);
            this.setOutputData(1, null);
        } else {
            this.setOutputData(0, null);
            this.setOutputData(1, V);
        }
    }
}
LiteGraph.registerNodeType("math/branch", MathBranch);


class MathAccumulate {
    static inputProperties = { increment: "inc" };

    static title = "Accumulate";
    static keywords = ["sum", "integrate"];
    static desc = "Add an increment to a stored total on each execution.";
    static usage = "Connect inc or use increment. The saved value carries the running total. An undefined increment skips the update.";

    constructor() {
        this.addInput("inc", "number");
        this.addOutput("total", "number");
        this.addProperty("increment", 1);
        this.addProperty("value", 0);
    }

    onExecute() {
        if (this.properties.value === null) {
            this.properties.value = 0;
        }

        const increment = this.getInputOrProperty("inc", "increment");
        if (increment !== undefined) this.properties.value += increment;
        this.setOutputData(0, this.properties.value);
    }
}
LiteGraph.registerNodeType("math/accumulate", MathAccumulate);


class MathTrigonometry {
    static inputProperties = { amplitude: "amplitude", offset: "offset" };

    static title = "Trigonometry";
    static keywords = ["trig", "sin", "cos", "tan"];
    static desc = "Calculate trigonometric and inverse trigonometric functions.";
    static usage = "Connect v and add outputs as needed. Angles are in radians. Amplitude and offset scale and shift every result.";

    constructor() {
        this.addInput("v", "number");
        this.addOutput("sin", "number");

        this.addProperty("amplitude", 1);
        this.addProperty("offset", 0);
        this.bgImageUrl = "nodes/imgs/icon-sin.png";
    }

    // MathTrigonometry.filter = "shader";

    onExecute() {
        var v = this.getInputData(0);
        if (v == null) {
            v = 0;
        }
        const amplitude = this.getInputOrProperty("amplitude");
        const offset = this.getInputOrProperty("offset");

        for (var i = 0, l = this.outputs.length; i < l; ++i) {
            var output = this.outputs[i];
            var value;
            switch (output.name) {
                case "sin":
                    value = Math.sin(v);
                    break;
                case "cos":
                    value = Math.cos(v);
                    break;
                case "tan":
                    value = Math.tan(v);
                    break;
                case "asin":
                    value = Math.asin(v);
                    break;
                case "acos":
                    value = Math.acos(v);
                    break;
                case "atan":
                    value = Math.atan(v);
                    break;
            }
            this.setOutputData(i, amplitude * value + offset);
        }
    }

    onGetInputs() {
        return [
            ["v", "number"],
            ["amplitude", "number"],
            ["offset", "number"],
        ];
    }

    onGetOutputs() {
        return [
            ["sin", "number"],
            ["cos", "number"],
            ["tan", "number"],
            ["asin", "number"],
            ["acos", "number"],
            ["atan", "number"],
        ];
    }
}
LiteGraph.registerNodeType("math/trigonometry", MathTrigonometry);
LiteGraph.registerSearchboxExtra("math/trigonometry", "SIN()", {
    outputs: [["sin", "number"]],
    title: "SIN()",
});
LiteGraph.registerSearchboxExtra("math/trigonometry", "COS()", {
    outputs: [["cos", "number"]],
    title: "COS()",
});
LiteGraph.registerSearchboxExtra("math/trigonometry", "TAN()", {
    outputs: [["tan", "number"]],
    title: "TAN()",
});


// Trusted expression evaluation under the host script permission.
class MathFormula {
    static inputProperties = { x: "x", y: "y" };

    static title = "Formula";
    static keywords = ["expression", "equation"];
    static desc = "Evaluate a trusted JavaScript expression using x, y and graph time.";
    static usage = "Enter an expression using x, y or TIME. The node evaluates only when LiteGraph.allow_scripts is enabled.";

    constructor() {
        this.addInput("x", "number", {nameLocked: true});
        this.addInput("y", "number", {nameLocked: true});
        this.addOutput("", "number");
        this.properties = { x: 1.0, y: 1.0, formula: "x+y" };
        this.code_widget = this.addWidget(
            "text",
            "F(x,y)",
            this.properties.formula,
            "formula",
        );
        this.addWidget("toggle", "allow", LiteGraph.allow_scripts, function (v) {
            LiteGraph.allow_scripts = v;
        });
        this._func = null;
    }

    onPropertyChanged(name, value) {
        if (name == "formula") {
            this.code_widget.value = value;
        }
    }

    onExecute() {
        if (!LiteGraph.allow_scripts) {
            return;
        }

        const x = this.getInputOrProperty("x");
        const y = this.getInputOrProperty("y");

        var value;
        try {
            if (!this._func || this._func_code != this.properties.formula) {
                this._func = new Function(
                    "x",
                    "y",
                    "TIME",
                    "return " + this.properties.formula,
                );
                this._func_code = this.properties.formula;
            }
            value = this._func(x, y, this.graph.globaltime);
            this.boxcolor = null;
        } catch (err) {
            this.boxcolor = "red";
        }
        this.setOutputData(0, value);
    }

    getTitle() {
        return this._func_code || "Formula";
    }

    onDrawBackground() {
        var f = this.properties["formula"];
        if (this.outputs && this.outputs.length) {
            this.outputs[0].label = f;
        }
    }

    static size = [160, 100];
}
LiteGraph.registerNodeType("math/formula", MathFormula);


class Math3DVec2ToXY {

    static title = "Vec2->XY";
    static desc = "Split a vec2 into numeric components.";
    static usage = "Connect a vec2 to publish x, y in order. Missing input clears the component outputs.";

    constructor() {
        this.addInput("vec2", "vec2");
        this.addOutput("x", "number");
        this.addOutput("y", "number");
    }

    onExecute() {
        const vector = this.getInputData(0);
        for (let i = 0; i < 2; i++) this.setOutputData(i, vector == null ? vector : vector[i]);
    }
}
LiteGraph.registerNodeType("math3d/vec2-to-xy", Math3DVec2ToXY);


class Math3DXYToVec2 {
    static inputProperties = { x: "x", y: "y" };

    static title = "XY->Vec2";
    static desc = "Build a vec2 from numeric components.";
    static usage = "Connect x, y or use their saved values. The output reuses a Float32Array, so copy it before retaining a snapshot.";

    constructor() {
        this.addInputs([
            ["x", "number"],
            ["y", "number"],
        ]);
        this.addOutput("vec2", "vec2");
        this.properties = { x: 0, y: 0 };
        this._data = new Float32Array(2);
    }

    onExecute() {
        const x = this.getInputOrProperty("x");
        const y = this.getInputOrProperty("y");

        var data = this._data;
        data[0] = x;
        data[1] = y;

        this.setOutputData(0, data);
    }
}
LiteGraph.registerNodeType("math3d/xy-to-vec2", Math3DXYToVec2);


class Math3DVec3ToXYZ {

    static title = "Vec3->XYZ";
    static desc = "Split a vec3 into numeric components.";
    static usage = "Connect a vec3 to publish x, y, z in order. Missing input clears the component outputs.";

    constructor() {
        this.addInput("vec3", "vec3");
        this.addOutput("x", "number");
        this.addOutput("y", "number");
        this.addOutput("z", "number");
    }

    onExecute() {
        const vector = this.getInputData(0);
        for (let i = 0; i < 3; i++) this.setOutputData(i, vector == null ? vector : vector[i]);
    }
}
LiteGraph.registerNodeType("math3d/vec3-to-xyz", Math3DVec3ToXYZ);


class Math3DXYZToVec3 {
    static inputProperties = { x: "x", y: "y", z: "z" };

    static title = "XYZ->Vec3";
    static desc = "Build a vec3 from numeric components.";
    static usage = "Connect x, y, z or use their saved values. The output reuses a Float32Array, so copy it before retaining a snapshot.";

    constructor() {
        this.addInputs([
            ["x", "number"],
            ["y", "number"],
            ["z", "number"],
        ]);
        this.addOutput("vec3", "vec3");
        this.properties = { x: 0, y: 0, z: 0 };
        this._data = new Float32Array(3);
    }

    onExecute() {
        const x = this.getInputOrProperty("x");
        const y = this.getInputOrProperty("y");
        const z = this.getInputOrProperty("z");

        var data = this._data;
        data[0] = x;
        data[1] = y;
        data[2] = z;

        this.setOutputData(0, data);
    }
}
LiteGraph.registerNodeType("math3d/xyz-to-vec3", Math3DXYZToVec3);


class Math3DVec4ToXYZW {

    static title = "Vec4->XYZW";
    static desc = "Split a vec4 into numeric components.";
    static usage = "Connect a vec4 to publish x, y, z, w in order. Missing input clears the component outputs.";

    constructor() {
        this.addInput("vec4", "vec4");
        this.addOutput("x", "number");
        this.addOutput("y", "number");
        this.addOutput("z", "number");
        this.addOutput("w", "number");
    }

    onExecute() {
        const vector = this.getInputData(0);
        for (let i = 0; i < 4; i++) this.setOutputData(i, vector == null ? vector : vector[i]);
    }
}
LiteGraph.registerNodeType("math3d/vec4-to-xyzw", Math3DVec4ToXYZW);


class Math3DXYZWToVec4 {
    static inputProperties = { x: "x", y: "y", z: "z", w: "w" };

    static title = "XYZW->Vec4";
    static desc = "Build a vec4 from numeric components.";
    static usage = "Connect x, y, z, w or use their saved values. The output reuses a Float32Array, so copy it before retaining a snapshot.";

    constructor() {
        this.addInputs([
            ["x", "number"],
            ["y", "number"],
            ["z", "number"],
            ["w", "number"],
        ]);
        this.addOutput("vec4", "vec4");
        this.properties = { x: 0, y: 0, z: 0, w: 0 };
        this._data = new Float32Array(4);
    }

    onExecute() {
        const x = this.getInputOrProperty("x");
        const y = this.getInputOrProperty("y");
        const z = this.getInputOrProperty("z");
        const w = this.getInputOrProperty("w");

        var data = this._data;
        data[0] = x;
        data[1] = y;
        data[2] = z;
        data[3] = w;

        this.setOutputData(0, data);
    }
}
LiteGraph.registerNodeType("math3d/xyzw-to-vec4", Math3DXYZWToVec4);

// execution needs (Wave 6): pure nodes run on request in the ancestors model; rand, noise, spikes,
// average, tendTo, accumulate and formula keep ALWAYS (state, time or scripts)
LiteGraph.declareNodeExecution([
    "math/converter", "math/bypass", "math/to_number", "math/range", "math/clamp", "math/lerp", "math/abs", "math/floor",
    "math/frac", "math/smoothstep", "math/scale", "math/gate", "math/operation", "math/compare", "math/condition",
    "math/branch", "math/trigonometry", "math3d/vec2-to-xy", "math3d/xy-to-vec2", "math3d/vec3-to-xyz",
    "math3d/xyz-to-vec3", "math3d/vec4-to-xyzw", "math3d/xyzw-to-vec4",
    "math/noise", // a noise table filled once: the same input gives the same output
], { pure: true });
// declaration pass (flows track): time- or history-based nodes advance once per step, never by a pull
LiteGraph.declareNodeExecution(["math/average", "math/tendTo", "math/spikes", "math/accumulate"], { ticks: true });
// volatile (FLW-02, flows step 4): randomness and time (formula's TIME); ON_REQUEST runs them once per call
// scope (a step, an event, a loop iteration, a Sequence output)
LiteGraph.declareNodeExecution(["math/rand", "math/formula"], { pure: "volatile" });

LiteGraph.packs.close("litegraph/math");
