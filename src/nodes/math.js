import { LiteGraph } from "../litegraph.js";
import { InvalidData } from "../invaliddata.js";
import { NodeDefinitions } from "../nodedefs.js";
import { DataProblem, addBoundInput, dataInput, defineDataNode, missingInputs } from "./datanodes.js";

// built-in pack: node types registered below belong to "litegraph/math" (see LiteGraph.packs)
LiteGraph.setupPlatform();
LiteGraph.packs.open({ id: "litegraph/math", version: LiteGraph.VERSION, title: "Math", description: "Number operations, comparisons, ranges, random and noise, formulas, interpolation and vector helpers.", tags: ["math", "number"], tier: "essential", builtin: true });

// Converter
class Converter {

    static title = "Converter";
    static def = {
        display_name: "Converter",
        description: "Convert a value to a number or a vector.",
        usage: "Add the outputs you need. A number or numeric text becomes the first component. A list gives its first item as a number, or its items as the components of a vector.",
        search_aliases: ["to vector"],
        inputs: [{ name: "in", type: 0, tooltip: "The value to convert." }],
        outputs: [
            { name: "out", type: 0, tooltip: "Not used. Add an output below." },
            { name: "number", type: "number", optional: true, tooltip: "The value as a number." },
            { name: "vec2", type: "vec2", optional: true, tooltip: "The value as two numbers." },
            { name: "vec3", type: "vec3", optional: true, tooltip: "The value as three numbers." },
            { name: "vec4", type: "vec4", optional: true, tooltip: "The value as four numbers." },
        ],
        examples: ["Add the output number: the text 12 gives 12."],
    };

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
    static def = {
        description: "Pass a value through generic ports.",
        usage: "Connect in to out through this node to bridge type declarations. The value is not converted or copied.",
        search_aliases: ["pass through"],
        inputs: [{ name: "in", type: 0, tooltip: "Any value." }],
        outputs: [{ name: "out", type: 0, tooltip: "The same value." }],
        examples: [{ title: "The value is unchanged", inputs: { in: 5 }, outputs: { out: 5 } }],
    };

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

    static title = "To Number";
    static def = {
        display_name: "To Number",
        description: "Convert a value to a number.",
        usage: "Numeric text becomes a number, true becomes 1, and false, null and empty text become 0. Any other text gives NaN, which means not a number; Is Valid or Fallback catches it.",
        search_aliases: ["text to number", "string to number"],
        keywords: ["parse", "cast", "convert"],
        inputs: [{ name: "in", type: 0, tooltip: "The value to convert." }],
        outputs: [{ name: "out", type: "number", tooltip: "The number, or NaN." }],
        examples: [{ title: "A numeric text", inputs: { in: "-2.5" }, outputs: { out: -2.5 } }],
    };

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
    static def = {
        display_name: "Range",
        description: "Map a number from one range to another.",
        usage: "Set the range the number comes from and the one it goes to. out continues outside the range, and clamped stays within it. The output range can go down.",
        search_aliases: ["remap", "map range", "rescale", "convert range"],
        keywords: ["remap", "map"],
        properties: {
            in: { default: 0, type: "number", description: "The number while in is not wired." },
            in_min: { default: 0, type: "number", description: "Where the input range starts." },
            in_max: { default: 1, type: "number", description: "Where the input range ends." },
            out_min: { default: 0, type: "number", description: "What in_min becomes." },
            out_max: { default: 1, type: "number", description: "What in_max becomes." },
        },
        inputs: [
            { name: "in", type: "number", property: "in", widget: false, tooltip: "The number to map." },
            { name: "in_min", type: "number", property: "in_min", tooltip: "Where the input range starts." },
            { name: "in_max", type: "number", property: "in_max", tooltip: "Where the input range ends." },
            { name: "out_min", type: "number", property: "out_min", tooltip: "What in_min becomes." },
            { name: "out_max", type: "number", property: "out_max", tooltip: "What in_max becomes." },
        ],
        outputs: [
            { name: "out", type: "number", tooltip: "The mapped number." },
            { name: "clamped", type: "number", tooltip: "The mapped number, kept within the output range." },
        ],
        examples: [{ title: "0 to 10 becomes 0 to 100", inputs: { in: 5, in_min: 0, in_max: 10, out_min: 0, out_max: 100 }, outputs: { out: 50, clamped: 50 } }],
    };

    constructor() {
        this.addInput("in", "number", { locked: true });
        this.addOutput("out", "number", { locked: true });
        this.addOutput("clamped", "number", { locked: true });

        this.addProperty("in", 0);
        this.addProperty("in_min", 0);
        this.addProperty("in_max", 1);
        this.addProperty("out_min", 0);
        this.addProperty("out_max", 1);
        for (const name of ["in_min", "in_max", "out_min", "out_max"]) addBoundInput(this, name);
    }

    onConfigure() {
        // graphs saved before these settings had controls keep their layout
        NodeDefinitions.dropLooseControls(this);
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
        return missingInputs(this, [
            ["in_min", "number"],
            ["in_max", "number"],
            ["out_min", "number"],
            ["out_max", "number"],
        ]);
    }
}
LiteGraph.registerNodeType("math/range", MathRange);


class MathRand {
    static inputProperties = { min: "min", max: "max" };

    static title = "Random";
    static def = {
        display_name: "Random",
        description: "Get a random number between two limits.",
        usage: "Set min and max on the node, or wire them. There is a new number on every step in which it runs. Use Round for whole numbers.",
        search_aliases: ["rand", "random number", "dice"],
        keywords: ["random"],
        properties: {
            min: { default: 0, type: "number", description: "The lowest number." },
            max: { default: 1, type: "number", description: "The highest number, which is never reached." },
        },
        inputs: [
            { name: "min", type: "number", property: "min", tooltip: "The lowest number." },
            { name: "max", type: "number", property: "max", tooltip: "The highest number." },
        ],
        outputs: [{ name: "value", type: "number", tooltip: "A random number." }],
        examples: ["With min 1 and max 7, followed by Floor, it throws a die."],
    };

    constructor() {
        this.addOutput("value", "number");
        this.addProperty("min", 0);
        this.addProperty("max", 1);
        for (const name of ["min", "max"]) addBoundInput(this, name);
    }

    onConfigure() {
        // graphs saved before these settings had controls keep their layout
        NodeDefinitions.dropLooseControls(this);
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
        return missingInputs(this, [
            ["min", "number"],
            ["max", "number"],
        ]);
    }
}
LiteGraph.registerNodeType("math/rand", MathRand);


// basic continuous noise
class MathNoise {

    static title = "Noise";
    static def = {
        display_name: "Noise",
        description: "Sample a continuous one-dimensional noise field.",
        usage: "Drive in with a changing coordinate. Seed shifts the sample location. Octaves, persistence and speed control detail. The same settings and coordinate reuse the session's noise table.",
        search_aliases: ["random curve", "wobble", "perlin 1d"],
        keywords: ["perlin", "random"],
        properties: {
            min: { default: 0, description: "The lowest result." },
            max: { default: 1, description: "The highest result." },
            smooth: { default: true, description: "Ease between the random points instead of joining them with straight lines." },
            seed: { default: 0, description: "Moves the sample position, for a different curve." },
            octaves: { default: 1, description: "How many layers of finer noise to add." },
            persistence: { default: 0.8, description: "How strong each finer layer is compared with the one before." },
            speed: { default: 1, description: "Multiplies the input position." },
        },
        inputs: [{ name: "in", type: "number", tooltip: "The position to sample, such as the time." }],
        outputs: [{ name: "out", type: "number", tooltip: "The noise at that position, between min and max." }],
        examples: ["Connect Time in seconds to in: out wanders smoothly between min and max."],
    };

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


// generates spikes every random time
class MathSpikes {
    static title = "Spikes";
    static def = {
        display_name: "Random Pulses",
        description: "Generate smooth pulses at random time intervals.",
        usage: "Set min_time and max_time for the gap and duration for the pulse length, in seconds. The node advances with graph time.",
        search_aliases: ["random pulse", "blink", "heartbeat"],
        properties: {
            min_time: { default: 1, description: "The shortest time between pulses, in seconds." },
            max_time: { default: 2, description: "The longest time between pulses, in seconds." },
            duration: { default: 0.2, description: "The length of a pulse, in seconds." },
        },
        inputs: [],
        outputs: [{ name: "out", type: "number", tooltip: "0 between pulses, and up to 1 in the middle of a pulse." }],
        examples: ["With min_time 1 and max_time 2, a short pulse starts every one to two seconds."],
    };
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
    static def = {
        display_name: "Lerp",
        description: "Get a number between two numbers.",
        usage: "f is how far to go: 0 gives A, 1 gives B and 0.5 is halfway. Values outside 0 and 1 continue in the same direction.",
        search_aliases: ["linear interpolation", "between", "tween"],
        keywords: ["mix", "interpolate", "blend"],
        properties: {
            f: { default: 0.5, type: "number", description: "How far from A to B, usually 0 to 1." },
        },
        inputs: [
            { name: "A", type: "number", tooltip: "The number at f = 0." },
            { name: "B", type: "number", tooltip: "The number at f = 1." },
            { name: "f", type: "number", property: "f", tooltip: "How far from A to B." },
        ],
        outputs: [{ name: "out", type: "number", tooltip: "The number in between." }],
        examples: [{ title: "Halfway", inputs: { A: 10, B: 20, f: 0.5 }, outputs: { out: 15 } }],
    };

    constructor() {
        this.properties = { f: 0.5 };
        this.addInput("A", "number");
        this.addInput("B", "number");

        this.addOutput("out", "number");
        addBoundInput(this, "f", { step: 0.1 });
    }

    onConfigure() {
        // graphs saved before these settings had controls keep their layout
        NodeDefinitions.dropLooseControls(this);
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
        return missingInputs(this, [["f", "number"]]);
    }
}
LiteGraph.registerNodeType("math/lerp", MathLerp);


class MathAbs {

    static title = "Abs"; // the catalog says Absolute; nodes saved without a title have room for this one
    static def = {
        display_name: "Absolute",
        description: "Remove the sign of a number.",
        usage: "Connect in. -5 and 5 both give 5. Without a value the last output stays.",
        search_aliases: ["abs", "magnitude", "distance from zero"],
        keywords: ["absolute"],
        inputs: [{ name: "in", type: "number", tooltip: "The number." }],
        outputs: [{ name: "out", type: "number", tooltip: "The number without its sign." }],
        examples: [{ title: "A negative number", inputs: { in: -5 }, outputs: { out: 5 } }],
    };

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
    static def = {
        display_name: "Floor",
        description: "Round a number down to the next integer.",
        usage: "2.9 becomes 2 and -2.1 becomes -3. Use Round for the nearest integer. Without a value the last output stays.",
        search_aliases: ["round down", "integer part"],
        inputs: [{ name: "in", type: "number", tooltip: "The number." }],
        outputs: [{ name: "out", type: "number", tooltip: "The integer below it." }],
        examples: [{ title: "A negative number", inputs: { in: -2.1 }, outputs: { out: -3 } }],
    };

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

    static title = "Frac"; // the catalog says Fraction; nodes saved without a title have room for this one
    static def = {
        display_name: "Fraction",
        description: "Get the part of a number after the decimal point.",
        usage: "2.25 gives 0.25. A negative number gives a negative fraction. Without a value the last output stays.",
        search_aliases: ["frac", "decimals", "fractional part"],
        inputs: [{ name: "in", type: "number", tooltip: "The number." }],
        outputs: [{ name: "out", type: "number", tooltip: "The part after the decimal point." }],
        examples: [{ title: "2.25", inputs: { in: 2.25 }, outputs: { out: 0.25 } }],
    };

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
    static def = {
        display_name: "Smoothstep",
        description: "Ease a number between two edges with a cubic curve.",
        usage: "Connect in. Set A and B as the edges. For ascending edges, values below A produce 0 and values above B produce 1.",
        search_aliases: ["ease", "s curve", "fade between"],
        properties: {
            A: { default: 0, description: "The edge where the result is 0." },
            B: { default: 1, description: "The edge where the result is 1." },
        },
        inputs: [{ name: "in", type: "number", tooltip: "The number to ease." }],
        outputs: [{ name: "out", type: "number", tooltip: "0 at A, 1 at B and a smooth curve between them." }],
        examples: [{ title: "A quarter of the way", inputs: { in: 0.25 }, outputs: { out: 0.15625 } }],
    };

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


class MathScale {
    static inputProperties = { factor: "factor" };

    static title = "Scale";
    static def = {
        display_name: "Scale",
        description: "Multiply a number by a factor.",
        usage: "Set factor on the node or wire it. Multiply does the same with two equal inputs. Without a value the last output stays.",
        search_aliases: ["times factor", "gain"],
        keywords: ["multiply"],
        properties: {
            factor: { default: 1, type: "number", description: "What to multiply by." },
        },
        inputs: [
            { name: "in", type: "number", tooltip: "The number." },
            { name: "factor", type: "number", property: "factor", tooltip: "What to multiply it by." },
        ],
        outputs: [{ name: "out", type: "number", tooltip: "The scaled number." }],
        examples: [{ title: "Double", inputs: { in: 3, factor: 2 }, outputs: { out: 6 } }],
    };

    constructor() {
        this.addInput("in", "number", { label: "" });
        this.addOutput("out", "number", { label: "" });
        this.addProperty("factor", 1);
        addBoundInput(this, "factor");
    }

    onConfigure() {
        // graphs saved before these settings had controls keep their layout
        NodeDefinitions.dropLooseControls(this);
    }

    onExecute() {
        var value = this.getInputData(0);
        const factor = this.getInputOrProperty("factor");
        if (value != null && factor != null) this.setOutputData(0, value * factor);
    }
}
LiteGraph.registerNodeType("math/scale", MathScale);


class Gate {

    static title = "Select";
    static def = {
        display_name: "Select",
        description: "Choose between two values with a condition.",
        usage: "While v is true the output is A, and otherwise B. The value passes unchanged. Use Selector for more than two values, and If to choose which event fires.",
        search_aliases: ["gate", "ternary", "if else value", "choose value", "condition ? a : b"],
        inputs: [
            { name: "v", type: "boolean", tooltip: "The condition." },
            { name: "A", type: 0, tooltip: "The value while it is true." },
            { name: "B", type: 0, tooltip: "The value while it is false." },
        ],
        outputs: [{ name: "out", type: 0, tooltip: "A or B." }],
        examples: [{ title: "Yes or no", inputs: { v: true, A: "yes", B: "no" }, outputs: { out: "yes" } }],
    };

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
    static def = {
        display_name: "Rolling Average",
        description: "Average the latest samples in a rolling window.",
        usage: "Set samples to the window length. Unfilled positions count as zero. Resizing keeps the newest samples. The window is runtime state.",
        search_aliases: ["moving average", "running mean", "mean over time"],
        keywords: ["mean", "filter"],
        properties: {
            samples: { default: 10, description: "How many samples to average." },
        },
        inputs: [{ name: "in", type: "number", tooltip: "One sample per step." }],
        outputs: [{ name: "out", type: "number", tooltip: "The mean of the latest samples." }],
        examples: ["With samples at 4 and a steady input of 8, out gives 2, 4, 6 and then stays at 8."],
    };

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


class MathTendTo {

    static title = "TendTo";
    static def = {
        display_name: "Follow Value",
        description: "Move the output toward the current input on each execution.",
        usage: "Set factor to the fraction of the remaining difference to cover per execution. The first execution starts at the input value.",
        search_aliases: ["ease to", "damp", "chase", "lag behind"],
        properties: {
            factor: { default: 0.1, description: "The part of the remaining difference to cover on each step, from 0 to 1." },
        },
        inputs: [{ name: "in", type: "number", tooltip: "The value to move toward." }],
        outputs: [{ name: "out", type: "number", tooltip: "The current value on its way to the input." }],
        examples: ["With factor 0.5 and an input that jumps from 0 to 8, out gives 4, 6, 7 and gets closer on every step."],
    };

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


// The other dedicated operations of Operation. Multiply above is the worked example of the pattern;
// these differ only in the operator, the defaults and the words.
for (const [type, title, OP, description, usage, [a, b], [tipA, tipB], output, aliases, result] of [
    ["add", "Add", "+", "Add two numbers.", "Set a number on the node, or wire both. With A = 6 and B = 7 the sum is 13.",
        [0, 0], ["The first number.", "The number to add."], "Sum", ["plus", "sum", "+"], 13],
    ["subtract", "Subtract", "-", "Subtract one number from another.", "The result is A minus B. With A = 6 and B = 7 it is -1.",
        [0, 0], ["The number to subtract from.", "The number to subtract."], "Difference", ["minus", "difference", "-"], -1],
    ["divide", "Divide", "/", "Divide one number by another.", "The result is A divided by B. Dividing by 0 gives Infinity, or NaN for 0 / 0; Is Valid catches both.",
        [1, 1], ["The number to divide.", "The divisor."], "Quotient", ["quotient", "ratio", "/", "÷"], 6 / 7],
    ["modulo", "Modulo", "%", "Get the remainder of a division.", "The result is what is left of A after dividing by B, with the sign of A. A divisor of 0 gives NaN.",
        [0, 1], ["The number to divide.", "The divisor."], "Remainder", ["remainder", "mod", "rest", "%"], 6],
    ["power", "Power", "^", "Raise a number to a power.", "The result is A to the power of B. With B = 2 it is the square of A.",
        [1, 1], ["The base.", "The exponent."], "Power", ["exponent", "pow", "square", "^", "**"], 279936],
    ["minimum", "Minimum", "min", "Get the smaller of two numbers.", "Set a limit on the node, or wire both. The result is never above B, so B works as an upper limit for A.",
        [0, 0], ["The first number.", "The second number."], "Minimum", ["min", "smallest", "lowest", "min()"], 6],
    ["maximum", "Maximum", "max", "Get the larger of two numbers.", "Set a limit on the node, or wire both. The result is never below B, so B works as a lower limit for A.",
        [0, 0], ["The first number.", "The second number."], "Maximum", ["max", "largest", "highest", "max()"], 7],
]) {
    defineDataNode(`math/${type}`, {
        display_name: title, description, usage, category: "math/arithmetic", family: "math/operation", search_aliases: aliases,
        inputs: [dataInput("A", "number", a, tipA), dataInput("B", "number", b, tipB)],
        outputs: [{ name: output, type: "number", tooltip: description }],
        examples: [{ title: `${title} 6 and 7`, inputs: { A: 6, B: 7 }, outputs: { [output]: result } }],
    }, MathOperation.funcs[OP]);
}

// One number in, one number out.
for (const [type, title, category, description, usage, aliases, compute, [input, result], extra] of [
    ["increment", "Increment", "arithmetic", "Add 1 to a number.", "The result is the value plus 1. It does not count by itself: use Counter to count events.", ["++", "+1", "next"], (value) => value + 1, [6, 7]],
    ["decrement", "Decrement", "arithmetic", "Subtract 1 from a number.", "The result is the value minus 1.", ["--", "-1", "previous number"], (value) => value - 1, [6, 5]],
    ["negate", "Negate", "arithmetic", "Change the sign of a number.", "A positive number becomes negative and the other way around.", ["opposite", "invert sign", "-x"], (value) => -value, [6, -6]],
    ["sign", "Sign", "arithmetic", "Tell whether a number is negative, zero or positive.", "The result is -1, 0 or 1.", ["direction", "signum"], Math.sign, [-6, -1]],
    ["ceiling", "Ceiling", "rounding", "Round a number up to the next integer.", "2.1 becomes 3 and -2.9 becomes -2. Use Floor to round down.", ["ceil", "round up"], Math.ceil, [2.1, 3]],
    ["square_root", "Square Root", "arithmetic", "Get the square root of a number.", "A negative number has no square root: it is invalid data, and the result is cleared.", ["sqrt", "root", "√"],
        (value) => { if (value < 0) throw new DataProblem("a negative number has no square root"); return Math.sqrt(value); }, [9, 3], { validates: true }],
    ["sine", "Sine", "trigonometry", "Get the sine of an angle in radians.", "Half a turn is π, about 3.1416. Multiply degrees by 0.0174533 to get radians.", ["sin", "sin()"], Math.sin, [0, 0], { family: "math/trigonometry" }],
    ["cosine", "Cosine", "trigonometry", "Get the cosine of an angle in radians.", "Half a turn is π, about 3.1416. Multiply degrees by 0.0174533 to get radians.", ["cos", "cos()"], Math.cos, [0, 1], { family: "math/trigonometry" }],
    ["tangent", "Tangent", "trigonometry", "Get the tangent of an angle in radians.", "Half a turn is π, about 3.1416. The result grows without limit near a quarter turn.", ["tan", "tan()"], Math.tan, [0, 0], { family: "math/trigonometry" }],
]) {
    defineDataNode(`math/${type}`, {
        display_name: title, description, usage, category: `math/${category}`, search_aliases: aliases, ...extra,
        inputs: [dataInput("value", "number", 0, category === "trigonometry" ? "The angle, in radians." : "The number.")],
        outputs: [{ name: "result", type: "number", tooltip: description }],
        examples: [{ title: `${title} of ${input}`, inputs: { value: input }, outputs: { result } }],
    }, compute);
}

defineDataNode("math/round", {
    display_name: "Round", category: "math/rounding", search_aliases: ["nearest", "decimals"],
    description: "Round a number to the nearest integer or decimal place.",
    usage: "Set decimals to 2 to turn 3.14159 into 3.14. A number exactly halfway rounds up, so 2.5 becomes 3 and -2.5 becomes -2. Use To Fixed to get text with a fixed number of decimals.",
    inputs: [dataInput("value", "number", 0, "The number to round."), dataInput("decimals", "number", 0, "How many decimal places to keep, from 0 to 15.", { min: 0, max: 15, step: 10, precision: 0 })],
    outputs: [{ name: "result", type: "number", tooltip: "The rounded number." }],
    examples: [{ title: "Two decimals", inputs: { value: 3.14159, decimals: 2 }, outputs: { result: 3.14 } }],
}, (value, decimals) => {
    const factor = 10 ** Math.min(15, Math.max(0, Math.round(decimals) || 0));
    const scaled = value * factor;
    return Number.isFinite(scaled) ? Math.round(scaled) / factor : value;
});

defineDataNode("math/normalize", {
    display_name: "Normalize", category: "math/range", search_aliases: ["percentage", "0 to 1", "inverse lerp"], family: "math/range",
    validates: true,
    description: "Express a number as its position between two limits, from 0 to 1.",
    usage: "The result is 0 at min and 1 at max, and continues outside them; add Clamp to stay within 0 and 1. Equal limits are invalid data. Use Range to map to other limits.",
    inputs: [dataInput("value", "number", 0, "The number to place."), dataInput("min", "number", 0, "The number that becomes 0."), dataInput("max", "number", 1, "The number that becomes 1.")],
    outputs: [{ name: "result", type: "number", tooltip: "0 at min, 1 at max." }],
    examples: [{ title: "Halfway", inputs: { value: 15, min: 10, max: 20 }, outputs: { result: 0.5 } }],
}, (value, min, max) => {
    if (min === max) throw new DataProblem("min and max are equal");
    return (value - min) / (max - min);
});

defineDataNode("math/in_range", {
    display_name: "In Range", category: "math/comparison", search_aliases: ["between", "within"],
    description: "Test whether a number is between two limits.",
    usage: "The limits count as inside. They can be in either order.",
    inputs: [dataInput("value", "number", 0, "The number to test."), dataInput("min", "number", 0, "One limit."), dataInput("max", "number", 1, "The other limit.")],
    outputs: [{ name: "result", type: "boolean", tooltip: "True from one limit to the other, both included." }],
    examples: [{ title: "5 is within 0 and 10", inputs: { value: 5, min: 0, max: 10 }, outputs: { result: true } }],
}, (value, min, max) => value >= Math.min(min, max) && value <= Math.max(min, max));


defineDataNode("math/logarithm", {
    display_name: "Logarithm", category: "math/arithmetic", search_aliases: ["log", "ln", "log10", "log2"], validates: true,
    description: "Get the power a base needs to give a number.",
    usage: "With base 10, 1000 gives 3. Turn natural on for the natural logarithm, with base e. Numbers of 0 and below have no logarithm, and neither has a base of 1.",
    properties: { natural: { default: false, type: "boolean", description: "Use base e instead of base." } },
    inputs: [dataInput("value", "number", 1, "The number."), dataInput("base", "number", 10, "The base.")],
    outputs: [{ name: "result", type: "number", tooltip: "The logarithm." }],
    examples: [{ title: "Base 2 of 8", inputs: { value: 8, base: 2 }, outputs: { result: 3 } }],
}, function (value, base) {
    if (!(value > 0)) throw new DataProblem("a number of 0 or below has no logarithm");
    if (this.properties.natural) return Math.log(value);
    if (!(base > 0) || base === 1) throw new DataProblem("the base must be above 0 and not 1");
    return base === 10 ? Math.log10(value) : base === 2 ? Math.log2(value) : Math.log(value) / Math.log(base);
});

defineDataNode("math/exponential", {
    display_name: "Exponential", category: "math/arithmetic", search_aliases: ["exp", "e^x", "natural exponential"],
    description: "Raise the number e to a power.",
    usage: "e is about 2.71828. It undoes the natural Logarithm. Use Power for any other base.",
    inputs: [dataInput("value", "number", 0, "The power.")],
    outputs: [{ name: "result", type: "number", tooltip: "e to the power of the value." }],
    examples: [{ title: "Power 0", inputs: { value: 0 }, outputs: { result: 1 } }],
}, Math.exp);

defineDataNode("math/arctangent", {
    display_name: "Arctangent", category: "math/trigonometry", family: "math/trigonometry", search_aliases: ["atan2", "angle of", "direction angle"],
    description: "Get the angle of a direction, from its y and x.",
    usage: "The result is in radians, from -π to π: 0 points along x, and a quarter turn, about 1.5708, along y. With x at 1 it is the plain inverse tangent of y.",
    inputs: [dataInput("y", "number", 0, "How far along y."), dataInput("x", "number", 1, "How far along x.")],
    outputs: [{ name: "angle", type: "number", tooltip: "The angle, in radians." }],
    examples: [{ title: "Along x", inputs: { y: 0, x: 5 }, outputs: { angle: 0 } }],
}, Math.atan2);

const CONSTANTS = { pi: Math.PI, tau: 2 * Math.PI, e: Math.E, sqrt2: Math.SQRT2, golden: (1 + Math.sqrt(5)) / 2, degree: Math.PI / 180 };
defineDataNode("math/constant", {
    display_name: "Math Constant", category: "math/arithmetic", search_aliases: ["pi", "tau", "euler", "golden ratio", "degrees to radians"],
    description: "Get a well-known number, such as π.",
    usage: "Pick the number on the node. Multiply degrees by One degree to get radians.",
    properties: { constant: { default: "pi", type: "enum", values: { "Pi (π)": "pi", "Full turn (2π)": "tau", "e": "e", "Square root of 2": "sqrt2", "Golden ratio": "golden", "One degree in radians": "degree" }, description: "Which number." } },
    inputs: [], outputs: [{ name: "value", type: "number", tooltip: "The number." }],
    examples: [{ title: "Pi", outputs: { value: Math.PI } }],
}, function () {
    return CONSTANTS[this.properties.constant];
}, {
    setup() {
        this.addWidget("combo", "constant", this.properties.constant, "constant", { values: Object.keys(CONSTANTS) });
    },
});


class MathCompare {
    static inputProperties = { A: "A", B: "B" };

    static title = "Compare";
    static def = {
        display_name: "Compare",
        description: "Compare two numbers in several ways at once.",
        usage: "Set A and B in Details or wire them. Add an output for each test you need. For a single test, a node such as Greater Than is simpler.",
        search_aliases: ["comparison"],
        keywords: ["equal", "greater", "less"],
        properties: {
            A: { default: 0, type: "number", description: "The first number while A is not wired." },
            B: { default: 0, type: "number", description: "The second number while B is not wired." },
        },
        inputs: [
            { name: "A", type: "number", property: "A", widget: false, tooltip: "The first number." },
            { name: "B", type: "number", property: "B", widget: false, tooltip: "The second number." },
        ],
        outputs: [
            { name: "A==B", type: "boolean", tooltip: "True when they are equal." },
            { name: "A!=B", type: "boolean", tooltip: "True when they are different." },
            { name: "A>B", type: "boolean", optional: true, tooltip: "True when A is greater." },
            { name: "A<B", type: "boolean", optional: true, tooltip: "True when A is less." },
            { name: "A>=B", type: "boolean", optional: true, tooltip: "True when A is greater or equal." },
            { name: "A<=B", type: "boolean", optional: true, tooltip: "True when A is less or equal." },
        ],
        examples: ["With A = 2 and B = 3, A==B gives false and A!=B gives true."],
    };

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


class MathCondition {
    static inputProperties = { A: "A", B: "B" };

    static title = "Condition";
    static def = {
        display_name: "Condition",
        description: "Compare two numbers with a test that you choose.",
        usage: "Choose the test in Cond. and set A and B in Details or wire them. true has the result and false the opposite. For a fixed test, a node such as Greater Than is simpler.",
        search_aliases: ["test numbers"],
        properties: {
            A: { default: 1, type: "number", description: "The first number while A is not wired." },
            B: { default: 1, type: "number", description: "The second number while B is not wired." },
            OP: { default: ">", type: "enum", values: [">", "<", "==", "!=", "<=", ">=", "||", "&&"], description: "The test." },
        },
        inputs: [
            { name: "A", type: "number", property: "A", widget: false, tooltip: "The first number." },
            { name: "B", type: "number", property: "B", widget: false, tooltip: "The second number." },
        ],
        outputs: [
            { name: "true", type: "boolean", tooltip: "The result of the test." },
            { name: "false", type: "boolean", tooltip: "The opposite." },
        ],
        examples: [{ title: "5 > 3", inputs: { A: 5, B: 3 }, outputs: { true: true, false: false } }],
    };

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

        const { OP } = this.properties;
        const result = Object.hasOwn(MathCondition.funcs, OP) ? MathCondition.funcs[OP](A, B) : true;
        this.setOutputData(0, result);
        this.setOutputData(1, !result);
    }

    static values = [">", "<", "==", "!=", "<=", ">=", "||", "&&"];

    static funcs = {
        ">": (A, B) => A > B,
        "<": (A, B) => A < B,
        "==": (A, B) => A == B,
        "!=": (A, B) => A != B,
        "<=": (A, B) => A <= B,
        ">=": (A, B) => A >= B,
        "||": (A, B) => Boolean(A || B),
        "&&": (A, B) => Boolean(A && B),
    };

    static "@OP" = {
        type: "enum",
        title: "operation",
        values: MathCondition.values,
    };
}
LiteGraph.registerNodeType("math/condition", MathCondition);

// The dedicated comparisons of Condition.
for (const [type, title, OP, words, aliases, [a, b]] of [
    ["equal", "Equal", "==", "equal to", ["equals", "same", "eq", "==", "="], [7, 7]],
    ["not_equal", "Not Equal", "!=", "not equal to", ["different", "neq", "!=", "≠"], [6, 7]],
    ["less_than", "Less Than", "<", "less than", ["less", "smaller", "below", "lt", "<"], [6, 7]],
    ["less_than_or_equal", "Less Than or Equal", "<=", "less than or equal to", ["at most", "lte", "<=", "≤"], [7, 7]],
    ["greater_than", "Greater Than", ">", "greater than", ["greater", "bigger", "above", "gt", ">"], [7, 6]],
    ["greater_than_or_equal", "Greater Than or Equal", ">=", "greater than or equal to", ["at least", "gte", ">=", "≥"], [7, 7]],
]) {
    defineDataNode(`math/${type}`, {
        display_name: title, category: "math/comparison", family: "math/condition", search_aliases: aliases,
        description: `Test whether one number is ${words} another.`,
        usage: `The result is true when A is ${words} B. ${OP.length === 2 && "=!".includes(OP[0]) ? "This compares numbers; use Compare * for texts and other values." : "Set B on the node to use it as a threshold."}`,
        inputs: [dataInput("A", "number", 0, "The number to test."), dataInput("B", "number", 0, "The number to compare with.")],
        outputs: [{ name: "result", type: "boolean", tooltip: `True when A is ${words} B.` }],
        examples: [{ title: `${a} ${OP} ${b}`, inputs: { A: a, B: b }, outputs: { result: true } }],
    }, MathCondition.funcs[OP]);
}


class MathBranch {
    static title = "Route";
    static def = {
        display_name: "Route",
        description: "Send a value to one of two outputs.",
        usage: "While cond is true the value goes to true, and otherwise to false. The other output gives null. To send an event one way or the other, use If. To choose between two values, use Select.",
        search_aliases: ["branch", "split by condition", "route"],
        inputs: [
            { name: "in", type: 0, tooltip: "The value to send." },
            { name: "cond", type: "boolean", tooltip: "The condition." },
        ],
        outputs: [
            { name: "true", type: 0, tooltip: "The value while the condition is true." },
            { name: "false", type: 0, tooltip: "The value while the condition is false." },
        ],
        examples: [{ title: "Condition is true", inputs: { in: 5, cond: true }, outputs: { true: 5, false: null } }],
    };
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
    static def = {
        display_name: "Accumulate",
        description: "Add a number to a total on every step.",
        usage: "Connect inc or set increment in Details. The total is saved with the graph; set value to 0 to start again. A wire without a value adds nothing.",
        search_aliases: ["running total", "total", "counter"],
        keywords: ["sum", "integrate"],
        properties: {
            increment: { default: 1, type: "number", description: "What to add while inc is not wired." },
            value: { default: 0, type: "number", description: "The total so far." },
        },
        inputs: [{ name: "inc", type: "number", property: "increment", widget: false, tooltip: "What to add." }],
        outputs: [{ name: "total", type: "number", tooltip: "The total so far." }],
        examples: ["With increment 1, the total is the number of steps."],
    };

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
    static def = {
        display_name: "Trigonometry",
        description: "Calculate sine, cosine, tangent and their inverses.",
        usage: "Connect an angle in radians to v and add the outputs you need. Every result is multiplied by amplitude and offset is added. For one function, Sine, Cosine or Tangent is simpler.",
        search_aliases: ["asin", "acos", "atan", "arc"],
        keywords: ["trig", "sin", "cos", "tan"],
        properties: {
            amplitude: { default: 1, type: "number", description: "What to multiply the results by." },
            offset: { default: 0, type: "number", description: "What to add to the results." },
        },
        inputs: [
            { name: "v", type: "number", tooltip: "The angle in radians, or the value for an inverse." },
            { name: "amplitude", type: "number", property: "amplitude", widget: false, optional: true, tooltip: "What to multiply the results by." },
            { name: "offset", type: "number", property: "offset", widget: false, optional: true, tooltip: "What to add to the results." },
        ],
        outputs: [
            { name: "sin", type: "number", tooltip: "The sine." },
            { name: "cos", type: "number", optional: true, tooltip: "The cosine." },
            { name: "tan", type: "number", optional: true, tooltip: "The tangent." },
            { name: "asin", type: "number", optional: true, tooltip: "The inverse sine, in radians." },
            { name: "acos", type: "number", optional: true, tooltip: "The inverse cosine, in radians." },
            { name: "atan", type: "number", optional: true, tooltip: "The inverse tangent, in radians." },
        ],
        examples: [{ title: "The sine of 0", inputs: { v: 0 }, outputs: { sin: 0 } }],
    };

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


// Trusted expression evaluation under the host script permission.
class MathFormula {
    static inputProperties = { x: "x", y: "y" };

    static title = "Formula";
    static def = {
        display_name: "Formula",
        description: "Evaluate a trusted JavaScript expression using x, y and graph time.",
        usage: "Enter an expression using x, y or TIME. The node evaluates only when LiteGraph.allow_scripts is enabled.",
        search_aliases: ["expression", "equation", "calculate"],
        keywords: ["expression", "equation"],
        properties: {
            x: { default: 1, description: "The value of x while its input is not connected." },
            y: { default: 1, description: "The value of y while its input is not connected." },
            formula: { default: "x+y", description: "A JavaScript expression with x, y and TIME." },
        },
        inputs: [
            { name: "x", type: "number", property: "x", widget: false, tooltip: "The value of x in the formula." },
            { name: "y", type: "number", property: "y", widget: false, tooltip: "The value of y in the formula." },
        ],
        outputs: [{ name: "", type: "number", tooltip: "The result of the formula." }],
        examples: ["With LiteGraph.allow_scripts on, the formula x * y with x 3 and y 4 gives 12."],
    };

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

// execution needs (Wave 6): pure nodes run on request in the ancestors model; rand and
// accumulate keep ALWAYS (randomness or state)
LiteGraph.declareNodeExecution([
    "math/converter", "math/bypass", "math/to_number", "math/range", "math/clamp", "math/lerp", "math/abs", "math/floor",
    "math/frac", "math/scale", "math/gate", "math/operation", "math/compare", "math/condition",
    "math/branch", "math/trigonometry",
], { pure: true });
// declaration pass (flows track): time- or history-based nodes advance once per step, never by a pull
LiteGraph.declareNodeExecution(["math/accumulate"], { ticks: true });
// volatile (FLW-02, flows step 4): randomness; ON_REQUEST runs them once per call
// scope (a step, an event, a loop iteration, a Sequence output)
LiteGraph.declareNodeExecution(["math/rand"], { pure: "volatile" });

LiteGraph.packs.close("litegraph/math");

// signals, easing and formulas: useful, but not where a first graph starts
LiteGraph.packs.open({ id: "litegraph/math-tools", version: LiteGraph.VERSION, title: "Math tools", description: "Noise, pulses, smoothing, rolling averages and formulas.", tags: ["math", "signal", "noise"], tier: "extended", builtin: true });
LiteGraph.registerNodeType("math/average", MathAverageFilter);
LiteGraph.registerNodeType("math/tendTo", MathTendTo);
LiteGraph.registerNodeType("math/noise", MathNoise);
LiteGraph.registerNodeType("math/spikes", MathSpikes);
LiteGraph.registerNodeType("math/smoothstep", MathSmoothStep);
LiteGraph.registerNodeType("math/formula", MathFormula);
LiteGraph.declareNodeExecution([
    "math/smoothstep",
    "math/noise", // a noise table filled once: the same input gives the same output
], { pure: true });
LiteGraph.declareNodeExecution(["math/average", "math/tendTo", "math/spikes"], { ticks: true }); // history or time
LiteGraph.declareNodeExecution(["math/formula"], { pure: "volatile" }); // may read TIME
LiteGraph.packs.close("litegraph/math-tools");

// basic nodes come first in search (def.common)
LiteGraph.declareNodeSearch(["math/add", "math/subtract", "math/multiply", "math/divide", "math/equal", "math/greater_than", "math/less_than", "math/compare", "math/rand", "math/round", "math/to_number"], { common: 0.25 });
