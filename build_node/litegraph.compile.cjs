// Compiled forms of the built-in node types (decision 0016): what a node's onExecute does, as a
// closure over resolved value indices. They live in the compile entry, so no other bundle pays for
// them; a node type of your own declares its form in `static def.compile`. Each form repeats its
// node's onExecute exactly, null handling included; tools/tests/compile-entry.test.mjs compares both.

/** the data inputs of a logic node, without its event and exec slots (as in src/nodes/logic.js) */
function compiledDataInputs(node, io, start = 0) {
    const {
        LiteGraph
    } = io;
    const found = [];
    for (let index = start; index < node.inputs.length; index++) {
        const input = node.inputs[index];
        if (input && input.type !== LiteGraph.ACTION && !LiteGraph.LGraphNode.isExecSlot(input)) found.push(io.in(index));
    }
    return found;
}

const compiledIsLinked = (output) => !!output.links?.length;

/** out = run(in) for any input */
const compiledMap = (run) => (node, io) => {
    const a = io.in(0),
        out = io.out(0);
    return (v) => {
        v[out] = run(v[a]);
    };
};
/** out = run(in); a missing input keeps the last output */
const compiledMapKept = (run) => (node, io) => {
    const a = io.in(0),
        out = io.keep(0);
    return (v) => {
        const x = v[a];
        if (x != null) v[out] = run(x);
    };
};
const compiledSplit = (count) => (node, io) => {
    const a = io.in(0),
        out = Array.from({
            length: count
        }, (_, index) => io.out(index));
    return (v) => {
        const vector = v[a];
        for (let i = 0; i < count; i++) v[out[i]] = vector == null ? vector : vector[i];
    };
};
const compiledJoin = (names) => (node, io) => {
    const from = names.map((name) => io.inOr(name)),
        out = io.out(0),
        data = node._data,
        count = names.length;
    return (v) => {
        for (let i = 0; i < count; i++) data[i] = v[from[i]];
        v[out] = data;
    };
};

const COMPILED_COMPARE = {
    "A==B": (a, b) => a == b,
    "A!=B": (a, b) => a != b,
    "A>B": (a, b) => a > b,
    "A<B": (a, b) => a < b,
    "A<=B": (a, b) => a <= b,
    "A>=B": (a, b) => a >= b,
};
const COMPILED_TRIGONOMETRY = ["sin", "cos", "tan", "asin", "acos", "atan"];

function compiledSameValue(a, b) {
    if (typeof a !== typeof b) return false;
    if (a === null || b === null || typeof a !== "object") return a === b;
    const keys = Object.getOwnPropertyNames(a);
    return keys.length === Object.getOwnPropertyNames(b).length && keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key]);
}

function compiledConvert(name, value) {
    if (name === "number") return typeof value === "string" || !value.length ? parseFloat(value) : Number(value[0]);
    const count = {
        vec2: 2,
        vec3: 3,
        vec4: 4
    } [name];
    if (!count) return null;
    const result = new Float32Array(count);
    if (typeof value !== "string" && value.length)
        for (let i = 0; i < value.length && i < count; i++) result[i] = value[i];
    else result[0] = parseFloat(value);
    return result;
}

/**
 * Nodes of numbers made with defineDataNode (src/nodes/datanodes.js): their `compute` runs directly
 * while every value is a number. Missing values, values of another type and problems `compute` throws
 * are rare, so the node's own onExecute handles them, with its policies and reports.
 */
const compiledNumbers = (compute) => (node, io) => {
    const {
        LiteGraph
    } = io, {
        links
    } = node.graph, run = compute ?? node.constructor.compute;
    if (typeof run !== "function") throw new Error("no compiled form"); // a core from before `compute`
    const names = node.constructor.def.inputs.map((slot) => slot.name),
        from = names.map((name) => io.inOr(name));
    const wires = [],
        out = io.out(0),
        results = [
            [0, out]
        ],
        validity = [];
    names.forEach((name, index) => {
        const slot = node.inputs.find((entry) => entry.name === name && links[entry.link]);
        if (slot) wires.push([links[slot.link], from[index]]);
    });
    node.outputs.forEach((slot, index) => {
        if (!index || !((slot.name === "valid" && slot.type === "boolean") || (slot.name === "error" && slot.type === "string"))) return;
        const at = io.out(index);
        results.push([index, at]);
        validity.push([at, slot.name === "valid" ? true : ""]);
    });
    const hasIssues = () => !!LiteGraph._invalid_data.issues.get(node)?.size;
    let reported = hasIssues(); // onExecute has to take a report back

    const ownCode = (v) => {
        const written = node.outputs.flatMap((slot) => (slot.links ?? []).map((id) => links[id]).filter(Boolean));
        const inputs = wires.map(([link]) => link.data),
            passed = written.map((link) => link.data),
            outputs = node.outputs.map((slot) => slot._data);
        for (const [link, at] of wires) link.data = v[at];
        LiteGraph._dispatch_depth++; // under the policy "stop" the error has to reach the caller
        try {
            node.onExecute();
        } finally {
            LiteGraph._dispatch_depth--;
            for (const [index, at] of results) v[at] = node.outputs[index]._data;
            // links and outputs are left alone until flush
            wires.forEach(([link], index) => {
                link.data = inputs[index];
            });
            written.forEach((link, index) => {
                link.data = passed[index];
            });
            node.outputs.forEach((slot, index) => {
                slot._data = outputs[index];
            });
            reported = hasIssues();
        }
    };
    const [a, b, c] = from;
    const direct = [
        () => run.call(node),
        (v) => run.call(node, v[a]),
        (v) => run.call(node, v[a], v[b]),
        (v) => run.call(node, v[a], v[b], v[c]),
    ][from.length];
    const numbers = [
        () => true,
        (v) => typeof v[a] === "number",
        (v) => typeof v[a] === "number" && typeof v[b] === "number",
        (v) => typeof v[a] === "number" && typeof v[b] === "number" && typeof v[c] === "number",
    ][from.length];
    return (v) => {
        if (reported || !numbers(v)) {
            ownCode(v);
            return;
        }
        let result;
        try {
            result = direct(v);
        } catch {
            ownCode(v);
            return;
        }
        v[out] = result;
        for (let i = 0; i < validity.length; i++) v[validity[i][0]] = validity[i][1];
    };
};
/** the math types that are nodes of numbers; Multiply has an onExecute of its own */
const COMPILED_NUMBER_TYPES = [
    "add", "subtract", "divide", "modulo", "power", "minimum", "maximum",
    "increment", "decrement", "negate", "sign", "ceiling", "square_root", "sine", "cosine", "tangent",
    "round", "normalize", "in_range", "logarithm", "exponential", "arctangent", "constant",
    "equal", "not_equal", "less_than", "less_than_or_equal", "greater_than", "greater_than_or_equal",
];

/** node type -> `{closure(node, io), state?}`; see CompiledForm in litegraph.compile.d.cts */
const BUILTIN_COMPILED_FORMS = Object.freeze({
    // --- basic ---
    "basic/time": {
        closure: (node, io) => {
            const ms = io.out(0),
                sec = io.out(1);
            return (v, time) => {
                v[ms] = time * 1000;
                v[sec] = time;
            };
        }
    },
    "basic/const": {
        closure: (node, io) => {
            const a = io.widget("value", parseFloat),
                out = io.out(0);
            return (v) => {
                v[out] = v[a];
            };
        }
    },
    "basic/boolean": {
        closure: (node, io) => {
            const a = io.widget("value"),
                out = io.out(0);
            return (v) => {
                v[out] = v[a];
            };
        }
    },
    "basic/string": {
        closure: (node, io) => {
            const a = io.widget("value"),
                out = io.out(0);
            return (v) => {
                v[out] = v[a];
            };
        }
    },
    "basic/not": {
        closure: compiledMap((x) => !x)
    },
    "basic/cast": {
        closure: compiledMap((x) => x)
    },
    "basic/CompareValues": {
        closure: (node, io) => {
            const a = io.inOr("A"),
                b = io.inOr("B"),
                yes = io.out(0),
                no = io.out(1),
                negate = node.properties.OP === "!=";
            return (v) => {
                const result = compiledSameValue(v[a], v[b]) !== negate;
                v[yes] = result;
                v[no] = !result;
            };
        }
    },

    "basic/length": {
        closure: compiledMap((x) => (x != null && x.length != null ? Number(x.length) : 0))
    },
    // display nodes work out what they show when the values are written back, not in every step
    "basic/watch": {
        closure: (node, io) => {
            const a = io.in(0);
            let ran = false,
                last;
            io.onFlush(() => {
                const link = node.graph.links[node.inputs?.[0]?.link],
                    now = link?.data;
                if (!ran) return;
                // what its own turn saw: in a mixed graph the engine can take over between its source's turn and its own
                if (link) link.data = last;
                try {
                    node.onExecute();
                } finally {
                    if (link) link.data = now;
                }
            });
            return (v) => {
                ran = true;
                last = v[a];
            };
        }
    },
    "widget/progress": {
        closure: (node, io) => {
            io.onFlush(() => node.setDirtyCanvas(true));
        }
    },
    "widget/text": {
        closure: (node, io) => {
            io.onFlush(() => node.setDirtyCanvas(true));
        }
    },
    "string/toFixed": {
        closure: (node, io) => {
            const a = io.in(0),
                precision = io.inOr("precision"),
                out = io.out(0);
            return (v) => {
                const x = v[a];
                v[out] = x != null && x.constructor === Number ? x.toFixed(Math.max(0, Math.min(100, Number(v[precision]) || 0))) : x;
            };
        }
    },

    // --- controls: a change in the editor is an edit, so their value is constant until then ---
    "widget/number": {
        closure: (node, io) => {
            const a = io.widget("Value"),
                out = io.out(0);
            return (v) => {
                v[out] = v[a];
            };
        }
    },
    "widget/combo": {
        closure: (node, io) => {
            const a = io.widget(""),
                out = io.out(0);
            return (v) => {
                v[out] = v[a];
            };
        }
    },
    "widget/toggle": {
        closure: (node, io) => {
            const a = io.inOr("", "value"),
                out = io.out(0);
            return (v) => {
                v[out] = v[a];
            };
        }
    },
    "widget/knob": {
        closure: (node, io) => {
            const {
                value
            } = node.properties, out = io.out(0);
            return (v) => {
                v[out] = value;
            };
        }
    },
    "widget/hslider": {
        closure: (node, io) => {
            const {
                value
            } = node.properties, out = io.out(0);
            return (v) => {
                v[out] = value;
            };
        }
    },

    // --- math ---
    "math/converter": {
        closure: (node, io) => {
            const a = io.in(0),
                parts = [];
            node.outputs.forEach((output, index) => {
                if (compiledIsLinked(output)) parts.push([output.name, io.keep(index)]);
            });
            return (v) => {
                const x = v[a];
                if (x != null)
                    for (const [name, out] of parts) v[out] = compiledConvert(name, x);
            };
        }
    },
    "math/bypass": {
        closure: compiledMap((x) => x)
    },
    "math/to_number": {
        closure: compiledMap(Number)
    },
    "math/range": {
        closure: (node, io) => {
            const [a, inMin, inMax, outMin, outMax] = ["in", "in_min", "in_max", "out_min", "out_max"].map((name) => io.inOr(name));
            const out = io.out(0),
                clamped = io.out(1),
                clamp = io.LiteGraph.clamp;
            return (v) => {
                const x = typeof v[a] === "number" ? v[a] : 0,
                    low = v[outMin],
                    high = v[outMax];
                const result = ((x - v[inMin]) / (v[inMax] - v[inMin])) * (high - low) + low;
                v[out] = result;
                v[clamped] = clamp(result, Math.min(low, high), Math.max(low, high));
            };
        }
    },
    "math/rand": {
        closure: (node, io) => {
            const min = io.inOr("min"),
                max = io.inOr("max"),
                out = io.out(0);
            return (v) => {
                v[out] = Math.random() * (v[max] - v[min]) + v[min];
            };
        }
    },
    "math/clamp": {
        closure: (node, io) => {
            const a = io.in(0),
                min = io.inOr("min"),
                max = io.inOr("max"),
                out = io.keep(0);
            return (v) => {
                const x = v[a],
                    low = v[min],
                    high = v[max];
                if (x != null && low != null && high != null) v[out] = Math.min(high, Math.max(low, x));
            };
        }
    },
    "math/lerp": {
        closure: (node, io) => {
            const a = io.in(0),
                b = io.in(1),
                f = io.inOr("f"),
                out = io.out(0);
            return (v) => {
                const x = v[a] ?? 0,
                    y = v[b] ?? 0;
                v[out] = x * (1 - v[f]) + y * v[f];
            };
        }
    },
    "math/abs": {
        closure: compiledMapKept(Math.abs)
    },
    "math/floor": {
        closure: compiledMapKept(Math.floor)
    },
    "math/frac": {
        closure: compiledMapKept((x) => x % 1)
    },
    "math/smoothstep": {
        closure: (node, io) => {
            const {
                A,
                B
            } = node.properties, a = io.in(0), out = io.keep(0), clamp = io.LiteGraph.clamp;
            return (v) => {
                if (v[a] === undefined) return;
                const x = clamp((v[a] - A) / (B - A), 0.0, 1.0);
                v[out] = x * x * (3 - 2 * x);
            };
        }
    },
    "math/scale": {
        closure: (node, io) => {
            const a = io.in(0),
                factor = io.inOr("factor"),
                out = io.keep(0);
            return (v) => {
                const x = v[a],
                    k = v[factor];
                if (x != null && k != null) v[out] = x * k;
            };
        }
    },
    "math/gate": {
        closure: (node, io) => {
            const c = io.in(0),
                a = io.in(1),
                b = io.in(2),
                out = io.out(0);
            return (v) => {
                v[out] = v[c] ? v[a] : v[b];
            };
        }
    },
    // the samples stay on the node, as in the engine
    "math/average": {
        closure: (node, io) => {
            const a = io.in(0),
                out = io.out(0);
            return (v) => {
                const samples = node._values;
                samples[node._current] = v[a] ?? 0;
                node._current = (node._current + 1) % samples.length;
                let sum = 0;
                for (let i = 0; i < samples.length; i++) sum += samples[i];
                v[out] = sum / samples.length;
            };
        }
    },
    "math/tendTo": {
        closure: (node, io) => {
            const f = node.properties.factor,
                a = io.in(0),
                out = io.out(0);
            return (v) => {
                const x = v[a] ?? 0;
                v[out] = node._value = node._value == null ? x : node._value * (1 - f) + x * f;
            };
        }
    },
    "math/operation": {
        closure: (node, io) => {
            const run = node.constructor.operators.find(node.properties.OP),
                a = io.inOr("A"),
                b = io.inOr("B"),
                out = io.out(0);
            return (v) => {
                const A = v[a],
                    B = v[b];
                if (typeof A === "number" && B != null) v[out] = run(A, B);
                else if (A == null || B == null) v[out] = A == null ? A : B;
                else if (Array.isArray(A)) {
                    const result = node._result;
                    result.length = A.length;
                    for (let i = 0; i < A.length; i++) result[i] = run(A[i], B);
                    v[out] = result;
                } else v[out] = Object.fromEntries(Object.entries(A).map(([key, value]) => [key, run(value, B)]));
            };
        }
    },
    "math/multiply": {
        closure: compiledNumbers((a, b) => a * b)
    },
    ...Object.fromEntries(COMPILED_NUMBER_TYPES.map((type) => [`math/${type}`, {
        closure: compiledNumbers()
    }])),
    "math/compare": {
        closure: (node, io) => {
            const a = io.inOr("A"),
                b = io.inOr("B"),
                parts = [];
            node.outputs.forEach((output, index) => {
                if (!compiledIsLinked(output)) return;
                if (!Object.hasOwn(COMPILED_COMPARE, output.name)) throw new Error(`output ${output.name}`);
                parts.push([COMPILED_COMPARE[output.name], io.out(index)]);
            });
            return (v) => {
                const A = Number(v[a]),
                    B = Number(v[b]);
                for (const [run, out] of parts) v[out] = run(A, B);
            };
        }
    },
    "math/condition": {
        closure: (node, io) => {
            const run = node.constructor.operators.find(node.properties.OP);
            const a = io.inOr("A"),
                b = io.inOr("B"),
                yes = io.out(0),
                no = io.out(1);
            return (v) => {
                const result = run(v[a], v[b]);
                v[yes] = result;
                v[no] = !result;
            };
        }
    },
    "math/branch": {
        closure: (node, io) => {
            const a = io.in(0),
                c = io.in(1),
                yes = io.out(0),
                no = io.out(1);
            return (v) => {
                const x = v[a],
                    on = !!v[c];
                v[yes] = on ? x : null;
                v[no] = on ? null : x;
            };
        }
    },
    // the total lives in the node's saved property, as in the engine
    "math/accumulate": {
        state: ["value"],
        closure: (node, io) => {
            const a = io.inOr("inc", "increment"),
                out = io.out(0),
                {
                    properties
                } = node;
            return (v) => {
                if (properties.value === null) properties.value = 0;
                if (v[a] !== undefined) properties.value += v[a];
                v[out] = properties.value;
            };
        }
    },
    "math/trigonometry": {
        closure: (node, io) => {
            const a = io.in(0),
                amplitude = io.inOr("amplitude"),
                offset = io.inOr("offset");
            const parts = node.outputs.map((slot, index) => {
                if (!COMPILED_TRIGONOMETRY.includes(slot.name)) throw new Error(`output ${slot.name}`);
                return [Math[slot.name], io.out(index)];
            });
            if (parts.length === 1) {
                const [
                    [run, out]
                ] = parts;
                return (v) => {
                    v[out] = v[amplitude] * run(v[a] ?? 0) + v[offset];
                };
            }
            return (v) => {
                for (const [run, out] of parts) v[out] = v[amplitude] * run(v[a] ?? 0) + v[offset];
            };
        }
    },

    // --- vectors: each node fills its own output buffer, as in the engine ---
    "math3d/vec2-to-xy": {
        closure: compiledSplit(2)
    },
    "math3d/vec3-to-xyz": {
        closure: compiledSplit(3)
    },
    "math3d/vec4-to-xyzw": {
        closure: compiledSplit(4)
    },
    "math3d/xy-to-vec2": {
        closure: compiledJoin(["x", "y"])
    },
    "math3d/xyz-to-vec3": {
        closure: compiledJoin(["x", "y", "z"])
    },
    "math3d/xyzw-to-vec4": {
        closure: compiledJoin(["x", "y", "z", "w"])
    },
    "math3d/vec3-scale": {
        closure: (node, io) => {
            const a = io.in(0),
                f = io.inOr("f"),
                out = io.keep(0),
                data = node._data;
            return (v) => {
                const x = v[a],
                    k = v[f];
                if (x == null) return;
                if (k == null) {
                    v[out] = k;
                    return;
                }
                data[0] = x[0] * k;
                data[1] = x[1] * k;
                data[2] = x[2] * k;
                v[out] = data;
            };
        }
    },
    "math3d/vec3-length": {
        closure: compiledMapKept((x) => Math.sqrt(x[0] * x[0] + x[1] * x[1] + x[2] * x[2]))
    },
    "math3d/vec3-normalize": {
        closure: (node, io) => {
            const data = node._data;
            return compiledMapKept((x) => {
                const length = Math.sqrt(x[0] * x[0] + x[1] * x[1] + x[2] * x[2]);
                if (length === 0) data.fill(0);
                else {
                    data[0] = x[0] / length;
                    data[1] = x[1] / length;
                    data[2] = x[2] / length;
                }
                return data;
            })(node, io);
        }
    },
    "math3d/vec3-lerp": {
        closure: (node, io) => {
            const a = io.in(0),
                b = io.in(1),
                f = io.inOr("f"),
                out = io.keep(0),
                data = node._data;
            return (v) => {
                const A = v[a],
                    B = v[b],
                    k = v[f];
                if (A == null || B == null) return;
                if (k == null) {
                    v[out] = k;
                    return;
                }
                for (let i = 0; i < 3; i++) data[i] = A[i] * (1 - k) + B[i] * k;
                v[out] = data;
            };
        }
    },
    "math3d/vec3-dot": {
        closure: (node, io) => {
            const a = io.in(0),
                b = io.in(1),
                out = io.keep(0);
            return (v) => {
                const A = v[a],
                    B = v[b];
                if (A != null && B != null) v[out] = A[0] * B[0] + A[1] * B[1] + A[2] * B[2];
            };
        }
    },

    // --- logic ---
    "logic/selector": {
        closure: (node, io) => {
            const sel = io.in(0),
                choices = compiledDataInputs(node, io, 1),
                count = choices.length;
            const keeps = io.watch(() => node.getCompatibilityProfile()) === "legacy",
                out = keeps ? io.keep(0) : io.out(0);
            return (v) => {
                const index = Number.isFinite(v[sel]) ? Math.round(v[sel]) : 0;
                const value = count ? v[choices[((index % count) + count) % count]] : undefined;
                if (value !== undefined || !keeps) v[out] = value;
            };
        }
    },
    "logic/AND": {
        closure: (node, io) => {
            const inputs = compiledDataInputs(node, io),
                out = io.out(0);
            return (v) => {
                let result = true;
                for (let i = 0; result && i < inputs.length; i++) result = Boolean(v[inputs[i]]);
                v[out] = result;
            };
        }
    },
    "logic/OR": {
        closure: (node, io) => {
            const inputs = compiledDataInputs(node, io),
                out = io.out(0);
            return (v) => {
                let result = false;
                for (let i = 0; !result && i < inputs.length; i++) result = Boolean(v[inputs[i]]);
                v[out] = result;
            };
        }
    },
    "logic/NOT": {
        closure: compiledMap((x) => !x)
    },
    "logic/CompareBool": {
        closure: (node, io) => {
            const [first, ...rest] = compiledDataInputs(node, io), out = io.out(0);
            return (v) => {
                let same = true;
                for (let i = 0; same && i < rest.length; i++) same = v[rest[i]] == v[first];
                v[out] = same;
            };
        }
    },

    // --- the interface of a graph: the host's values for the main graph, the outer node's for an inner one ---
    "graph/input": {
        closure: (node, io) => {
            const data = node.graph.inputs[node.properties.name],
                {
                    value
                } = node.properties,
                out = io.out(0);
            return (v) => {
                v[out] = data && Object.hasOwn(data, "value") ? data.value : value;
            };
        }
    },
    "graph/output": {
        closure: (node, io) => {
            const data = node.graph.outputs[node.properties.name],
                a = io.in(0);
            return (v) => {
                node._value = v[a];
                if (data) data.value = v[a];
            };
        }
    },
});

// Compiled execution of a graph (decision 0016): the nodes a step runs, in the order the engine runs
// them, as pre-resolved closures over one value array. No source text is made or evaluated, so it
// works under the script lockdown, a strict content policy and an ahead-of-time compiler. The engine
// is the reference: a graph this cannot reproduce exactly is refused as a whole, with every reason.

/** marks an output its node left alone in this step */
const NOT_SET = Symbol("not set");

/** the LiteGraph all bundles of the realm share; the entry brings none of its own */
function compiledHost() {
    const {
        LiteGraph
    } = globalThis;
    if (!LiteGraph?.ExecutionEngine) throw new Error("litegraph/compile: load a LiteGraph entry first");
    return LiteGraph;
}

const GRAPH_STEP_HOOKS = ["onBeforeStep", "onExecuteStep", "onAfterExecute", "onAfterStep"];

function compiledGraphHooked(graph) {
    for (const name of GRAPH_STEP_HOOKS)
        if (graph[name] || graph.hasCallbackHandlers?.(name)) return true;
    return !!graph._events?.has("execution-step");
}

function compiledNodeHooked(node, LiteGraph) {
    const lists = node._cb_handler?._lists; // read directly: this runs per node in every isCurrent()
    return (!!lists && (!!lists.onExecute?.size || !!lists.onAfterExecuteNode?.size)) ||
        node.onAfterExecuteNode !== LiteGraph.LGraphNode.prototype.onAfterExecuteNode;
}

/** `def.compile` of the class that also defines the node's onExecute, or null: an override drops the inherited form */
function declaredForm(node) {
    let overridden = false;
    for (let type = node.constructor; typeof type === "function" && type !== Function.prototype; type = Object.getPrototypeOf(type)) {
        const form = Object.hasOwn(type, "def") ? type.def?.compile : null;
        if (typeof form?.closure === "function") return overridden ? null : form;
        overridden ||= Object.hasOwn(type.prototype ?? {}, "onExecute");
    }
    return null;
}
/** true while a built-in type still runs the code it was registered with */
function isBuiltin(node, type, LiteGraph) {
    return !!node.onExecute && node.onExecute === LiteGraph._builtin_execute.get(type);
}
function formOf(node, LiteGraph) {
    if (Object.hasOwn(node, "onExecute")) return null;
    return declaredForm(node) ?? (Object.hasOwn(BUILTIN_COMPILED_FORMS, node.type) && isBuiltin(node, node.type, LiteGraph) ? BUILTIN_COMPILED_FORMS[node.type] : null);
}
const isSubgraphNode = (node, LiteGraph) => !!node.subgraph && isBuiltin(node, "graph/subgraph", LiteGraph);

const isEventSlot = (slot, LiteGraph) => slot.type === LiteGraph.ACTION || slot.type === LiteGraph.EVENT;

/**
 * The nodes one step runs, in the engine's order: each turn first pulls its ON_REQUEST and BYPASS
 * origins. With a stack of its own: a row of thousands of nodes would overflow the call stack.
 */
function stepOrder(graph, rules, LiteGraph) {
    const order = [],
        seen = new Set(),
        path = [];
    const enter = (node) => {
        if (seen.has(node)) return;
        seen.add(node);
        path.push({
            node,
            inputs: rules.frame_pull ? node.inputs ?? [] : [],
            next: 0
        });
    };
    for (const first of graph._nodes_in_order) {
        if (first.onExecute && (first.mode === LiteGraph.ALWAYS || first.mode === LiteGraph.BYPASS)) enter(first);
        while (path.length) {
            const frame = path[path.length - 1],
                {
                    node,
                    inputs
                } = frame;
            if (frame.next === inputs.length) {
                path.pop();
                if (node.onExecute || node.mode === LiteGraph.BYPASS) order.push(node);
                continue;
            }
            const input = inputs[frame.next++];
            if (input.link == null || isEventSlot(input, LiteGraph)) continue;
            const origin = graph.getNodeById(graph.links[input.link]?.origin_id);
            if (origin && (origin.mode === LiteGraph.ON_REQUEST || origin.mode === LiteGraph.BYPASS)) enter(origin);
        }
    }
    return order;
}

/** What was true while compiling, to compare later: everything an edit can change. */
class CompileGuard {
    constructor(LiteGraph) {
        this.LiteGraph = LiteGraph;
        this.graphs = [];
        this.nodes = [];
        /** values read once: `{read, value}` */
        this.watched = [];
        /** unwired inputs: `{slot, local, value}` */
        this.slots = [];
    }

    static merge(LiteGraph, guards) {
        const merged = new CompileGuard(LiteGraph);
        for (const guard of guards)
            for (const list of ["graphs", "nodes", "watched", "slots"]) merged[list].push(...guard[list]);
        return merged;
    }

    addGraph(graph) {
        this.graphs.push({
            graph,
            version: graph._version,
            hooked: compiledGraphHooked(graph)
        });
    }

    /**
     * `properties` false: only its mode, hooks and readiness count (a node that runs on the engine);
     * `compiled`: a run by the engine counts too (the engine marks it with exec_version)
     */
    addNode(node, properties = true, compiled = false) {
        const state = formOf(node, this.LiteGraph)?.state;
        const names = properties ? Object.keys(node.properties ?? {}).filter((name) => !state?.includes(name)) : [];
        this.nodes.push({
            node,
            compiled,
            exec: node.exec_version,
            mode: node.mode,
            properties,
            props: node._props_version ?? 0,
            run: node.onExecute,
            hooked: compiledNodeHooked(node, this.LiteGraph),
            fault: node._fault,
            loading: node.initialization_state,
            names,
            values: names.map((name) => node.properties[name])
        });
    }

    /** a graph with all its nodes, inner ones included; a type without a form cannot depend on its properties */
    addTree(graph, compiled = false) {
        this.addGraph(graph);
        for (const node of graph._nodes) {
            const subgraph = isSubgraphNode(node, this.LiteGraph);
            this.addNode(node, subgraph || !!formOf(node, this.LiteGraph), compiled);
            if (subgraph) this.addTree(node.subgraph, compiled);
        }
    }

    current() {
        for (const {
                graph,
                version,
                hooked
            }
            of this.graphs)
            if (graph._version !== version || compiledGraphHooked(graph) !== hooked) return false;
        for (const entry of this.nodes) {
            const {
                node,
                names,
                values
            } = entry;
            if (node.mode !== entry.mode || (entry.compiled && node.exec_version !== entry.exec) || (entry.properties && (node._props_version ?? 0) !== entry.props) || node.onExecute !== entry.run || node._fault !== entry.fault ||
                node.initialization_state !== entry.loading || compiledNodeHooked(node, this.LiteGraph) !== entry.hooked) return false;
            for (let index = 0; index < names.length; index++)
                if (!Object.is(node.properties[names[index]], values[index])) return false;
        }
        for (const {
                slot,
                local,
                value
            }
            of this.slots)
            if (Object.hasOwn(slot, "localValue") !== local || (local && !Object.is(slot.localValue, value))) return false;
        for (const {
                read,
                value
            }
            of this.watched)
            if (!Object.is(read(), value)) return false;
        return true;
    }
}

class GraphCompiler {
    constructor(LiteGraph, rules) {
        this.LiteGraph = LiteGraph;
        this.rules = rules;
        this.values = [];
        this.issues = [];
        /** node -> its output slots: `{at, kept, links, last, own, part}`; own: link id (null: the output) -> index, when they differ */
        this.outputs = new Map();
        /** the guard and the part that what is compiled now belongs to */
        this.guard = new CompileGuard(LiteGraph);
        this.part = {
            ran: false
        };
        /** mixed graphs only (mixed.js): the nodes left to the engine, and those of them nothing can run */
        this.engine = null;
        this.idle = null;
        this.loads = [];
        /** never set on a compiler: only a mixed graph's part can end a run (sequence) */
        this.stale = false;
        /** what display nodes do after a flush */
        this.shows = [];
        /** true inside a subgraph that a step may skip: there no output is sure to be set */
        this.optional = false;
    }

    refuse(node, reason) {
        this.issues.push({
            node: node?.id ?? null,
            type: node?.type ?? null,
            path: node?.getPath?.() ?? null,
            reason
        });
    }

    place(value) {
        return this.values.push(value) - 1;
    }

    watch(read) {
        const value = read();
        this.guard.watched.push({
            read,
            value
        });
        return value;
    }

    constant(read) {
        return this.place(this.watch(read));
    }

    /**
     * What an unwired input gives. Its property is in the snapshot and its wiring in the graph version,
     * so only a value typed into the slot itself, or a widget's, is left to watch.
     */
    unwired(slot, read) {
        if (slot?.widget?.fallback) return this.constant(read);
        if (slot) this.guard.slots.push({
            slot,
            local: Object.hasOwn(slot, "localValue"),
            value: slot.localValue
        });
        return this.place(read());
    }

    /** the accessors a form resolves its slots with; each returns an index into the value array */
    accessors(node, running) {
        const {
            LiteGraph
        } = this, {
            graph
        } = node;
        const slots = this.outputs.get(node) ?? this.outputs.set(node, Object.assign([], {
            exec: node.exec_version
        })).get(node);
        const input = (index) => {
            const slot = node.inputs?.[index];
            if (!slot || slot.type === LiteGraph.ACTION) return this.place(node.getInputData(index));
            const link = graph.links[slot.link];
            const origin = link && graph.getNodeById(link.origin_id);
            // unwired, or fed by a node this step does not run: one value until an edit
            if (!origin) return this.unwired(slot, () => node.getInputData(index));
            if (this.engine?.has(origin)) { // set by the engine: read in every step, when the node's turn comes
                const at = this.place(link.data);
                this.loads.push({
                    at,
                    link
                });
                return at;
            }
            if (!running.has(origin)) return this.constant(() => node.getInputData(index));
            const source = this.outputs.get(origin)?.[link.origin_slot],
                at = source?.own?.get(link.id) ?? source?.at;
            if (at === undefined) throw new Error(`input ${slot.name} is a feedback link, or its source never sets it`);
            return at;
        };
        const output = (index, kept) => {
            if (slots[index]) return slots[index].at;
            const slot = node.outputs?.[index];
            const links = (slot?.links ?? []).filter((id) => graph.links[id]);
            let value = slot?._data;
            if (links.length) {
                value = graph.links[links[0]].data;
            }
            slots[index] = {
                at: this.place(value),
                kept,
                links,
                last: value,
                part: this.part
            };
            // a node that may skip its output leaves each link its own last value (a new link has none yet)
            if (kept && (links.some((id) => !Object.is(graph.links[id].data, value)) || (this.optional && !Object.is(slot?._data, value)))) {
                slots[index].own = new Map([
                    [null, this.place(slot._data)], ...links.map((id) => [graph.links[id].id, this.place(graph.links[id].data)])
                ]);
            }
            return slots[index].at;
        };
        return {
            LiteGraph,
            in: input,
            inOr: (name, property = name) => {
                const inputs = node.inputs ?? [];
                let at;
                for (let index = 0; index < inputs.length; index++) {
                    const slot = inputs[index];
                    if (slot.name !== name) continue;
                    if (graph.links[slot.link]) return input(index);
                    at = this.unwired(slot, () => node.getInputOrProperty(name, property));
                    if (slot.widget?.fallback || Object.hasOwn(slot, "localValue")) return at;
                }
                return at ?? this.place(node.getInputOrProperty(name, property));
            },
            widget: (name, map) => {
                const widget = node.widgets?.find((entry) => entry?.name === name);
                const slot = widget && node._effectiveWidgetInput(widget);
                return slot?.link != null ? input(node.inputs.indexOf(slot)) : this.constant(() => node.getWidgetValue(name, map));
            },
            out: (index) => output(index, this.optional),
            keep: (index) => output(index, true),
            constant: (read) => this.constant(read),
            watch: (read) => this.watch(read),
            onFlush: (show) => {
                this.shows.push({
                    node,
                    show
                });
            },
        };
    }

    /** the reasons a running node cannot be compiled, whatever its form */
    checkNode(node) {
        const {
            LiteGraph
        } = this;
        if (compiledNodeHooked(node, LiteGraph)) this.refuse(node, "has execution hooks");
        if (node._fault || node.initialization_error || node.wrong_environment || node.initialization_state === "loading") this.refuse(node, "is not ready to run");
        if (node._waiting_actions?.length) this.refuse(node, "has queued actions");
        for (const slot of node.inputs ?? []) {
            if (slot.link == null) continue;
            if (isEventSlot(slot, LiteGraph)) this.refuse(node, `event input ${slot.name}`);
            else if (node.mode !== LiteGraph.BYPASS && (slot.property || slot.param_bind) && !node.getWidgetFromSlot(slot)?.options?.readsInput) this.refuse(node, `input ${slot.name} writes a property`);
        }
        for (const slot of node.outputs ?? []) {
            if (isEventSlot(slot, LiteGraph)) {
                if (slot.links?.length) this.refuse(node, `event output ${slot.name}`);
            } else if (node.mode !== LiteGraph.BYPASS && (slot.property || slot.param_bind || slot.widget?.fallback)) this.refuse(node, `output ${slot.name} reads a property or widget`);
        }
    }

    /** a bypassed node is a wire */
    bypass(node, io) {
        const {
            ExecutionEngine
        } = this.LiteGraph;
        const moves = [];
        (node.outputs ?? []).forEach((slot, index) => {
            if (ExecutionEngine.isEventType(slot.type)) return;
            const source = ExecutionEngine.bypassSource(node, index);
            moves.push([source < 0 ? this.place(undefined) : io.in(source), io.out(index)]);
        });
        return (v) => {
            for (const [from, to] of moves) v[to] = v[from];
        };
    }

    /** a subgraph node: its inputs, the inner nodes and its outputs, in the engine's order */
    subgraph(node, io) {
        if (node._promoted?.length) throw new Error("shows promoted widgets");
        const {
            LiteGraph
        } = this, inner = node.subgraph;
        const enabled = io.inOr("enabled"),
            inputs = [],
            outputs = [];
        // switched off, or switched by a wire: a step may leave the outputs alone
        const always = !!this.values[enabled] && !(node.inputs ?? []).some((slot) => slot.name === "enabled" && slot.link != null);
        (node.inputs ?? []).forEach((slot, index) => {
            const target = inner.inputs[slot.name];
            if (!isEventSlot(slot, LiteGraph) && target) inputs.push([io.in(index), target]);
        });
        const outer = this.optional;
        this.optional = outer || !always;
        const run = this.graph(inner);
        this.optional = outer;
        (node.outputs ?? []).forEach((slot, index) => outputs.push([inner.outputs[slot.name], always ? io.out(index) : io.keep(index)]));
        return (v, time) => {
            node.enabled = v[enabled];
            if (!node.enabled) return;
            for (const [from, target] of inputs) target.value = v[from];
            run(v, time);
            for (const [source, to] of outputs) v[to] = source ? source.value : null;
        };
    }

    /**
     * Finishes a node's step: loads what the engine set, passes an output on to links that hold values
     * of their own (in the steps that set it), and writes what nodes on the engine read.
     */
    finish(node, step) {
        const {
            ExecutionEngine
        } = this.LiteGraph, {
            graph
        } = node, {
            loads
        } = this;
        const after = [];
        let written = false;
        (this.outputs.get(node) ?? []).forEach((entry, index) => {
            const read = this.engine && !this.optional ?
                entry.links.filter((id) => {
                    const target = graph.getNodeById(graph.links[id].target_id);
                    return this.engine.has(target) && !this.idle.has(target);
                }) : [];
            if (!entry.own && !read.length) return;
            entry.links = entry.links.filter((id) => !read.includes(id)); // what a flush still has to write
            written ||= read.length > 0;
            after.push({
                at: entry.at,
                kept: entry.kept,
                own: entry.own ? [...entry.own.values()] : [],
                slot: node.outputs[index],
                read,
                links: read.map((id) => graph.links[id])
            });
        });
        if (!after.length && !loads.length) return step ?? (() => {});
        const before = after.map(() => undefined);
        // also after an error: what the node set before it stays
        const pass = (v) => {
            for (let i = 0; i < after.length; i++) {
                const {
                    at,
                    own,
                    slot,
                    read,
                    links
                } = after[i];
                if (v[at] === NOT_SET) {
                    v[at] = before[i];
                    continue;
                }
                for (const to of own) v[to] = v[at];
                if (!read.length) continue;
                slot._data = v[at];
                for (const link of links) link.data = v[at];
                ExecutionEngine.stamp(read, graph);
            }
        };
        return (v, time) => {
            for (const {
                    at,
                    link
                }
                of loads) v[at] = link.data;
            for (let i = 0; i < after.length; i++)
                if (after[i].kept) {
                    before[i] = v[after[i].at];
                    v[after[i].at] = NOT_SET;
                }
            try {
                step?.(v, time);
            } finally {
                pass(v);
            }
            // a node on the engine that pulls runs an origin that never ran: this one did
            if (written && !node._exec_memo) ExecutionEngine.remember(node);
        };
    }

    /** compiles one node; returns what a step does, or null after noting why not */
    node(node, running) {
        const {
            LiteGraph
        } = this, before = this.issues.length, outerLoads = this.loads;
        this.loads = [];
        this.checkNode(node);
        const io = this.accessors(node, running);
        const bypassed = node.mode === LiteGraph.BYPASS,
            form = bypassed ? null : formOf(node, LiteGraph);
        let step = null;
        try {
            if (bypassed) step = this.finish(node, this.bypass(node, io));
            else if (form) step = this.finish(node, form.closure(node, io));
            else if (isSubgraphNode(node, LiteGraph)) step = this.finish(node, this.subgraph(node, io));
            else this.refuse(node, "no compiled form");
        } catch (error) {
            this.refuse(node, error.message);
        }
        this.loads = outerLoads;
        if (this.issues.length === before) return step;
        // a refused node still has outputs: its consumers are checked for reasons of their own
        (node.outputs ?? []).forEach((_, index) => {
            this.outputs.get(node)[index] ??= {
                at: this.place(undefined),
                kept: true,
                links: [],
                last: undefined,
                part: this.part
            };
        });
        return null;
    }

    /** compiles one graph; returns (values, time) => void */
    graph(graph) {
        const {
            LiteGraph
        } = this;
        graph.updateExecutionOrder();
        if (compiledGraphHooked(graph)) this.refuse(graph._subgraph_node, "the graph has step hooks");
        for (const node of graph._nodes)
            if (node.mode === LiteGraph.ON_EVENT || node.mode === LiteGraph.ON_TRIGGER) this.refuse(node, `mode ${LiteGraph.NODE_MODES[node.mode] ?? node.mode}`);
        const owners = stepOrder(graph, this.rules, LiteGraph),
            running = new Set(owners);
        return this.sequence(graph, owners.map((node) => this.node(node, running)), owners);
    }

    /**
     * Runs steps in order; in a mixed graph an error follows the graph's error policy, as on the engine,
     * and `part` ends the run after the step in which it becomes stale.
     */
    sequence(graph, steps, owners, part = this) {
        const policy = !!this.engine;
        return (values, time) => {
            for (let index = 0;; index++) {
                try {
                    for (; index < steps.length; index++) {
                        steps[index](values, time);
                        if (part.stale) return;
                    }
                    return;
                } catch (error) {
                    const innermost = !(error && typeof error === "object" && error.node);
                    if (error && typeof error === "object" && !error.node) try {
                        error.node = owners[index];
                    } catch {
                        /* a frozen error keeps its fields */ }
                    if (!policy || !innermost || !graph._handleNodeError(error, owners[index], "execute")) throw error;
                    if (owners[index]._fault) this.clear(owners[index]);
                }
            }
        };
    }

    /** a faulted node gives nothing (the engine has cleared its outputs and links) */
    clear(node) {
        for (const {
                at,
                own
            }
            of this.outputs.get(node))
            for (const index of [at, ...own?.values() ?? []]) this.values[index] = undefined;
    }

    /** `{value}` of a compiled output, or null */
    read(node, slot) {
        const slots = this.outputs.get(node),
            entry = slots?.[slot];
        return entry && node.exec_version === slots.exec ? {
            value: this.values[entry.own?.get(null) ?? entry.at]
        } : null;
    }

    /** writes the values to outputs and links */
    flush() {
        const {
            values
        } = this, {
            ExecutionEngine
        } = this.LiteGraph;
        for (const [node, slots] of this.outputs) {
            if (!node.graph || node.exec_version !== slots.exec) continue; // removed, or run by the engine, since
            slots.forEach((entry, index) => {
                const {
                    own,
                    links
                } = entry, value = values[own?.get(null) ?? entry.at], output = node.outputs?.[index];
                if (!entry.part.ran || !output || (entry.kept && !own && Object.is(value, entry.last))) return;
                entry.last = value;
                output._data = value;
                for (const id of links)
                    if (node.graph.links[id]) node.graph.links[id].data = own ? values[own.get(node.graph.links[id].id)] : value;
                ExecutionEngine.stamp(links, node.graph); // ON_REQUEST consumers see newer data
            });
        }
        for (const {
                node,
                show
            }
            of this.shows)
            if (node.graph && node.exec_version === this.outputs.get(node).exec) show();
    }
}

/**
 * Compiles a graph. Returns `{ok: true, issues: [], step(time), value(node, slot), flush(), isCurrent()}`,
 * or `{ok: false, issues, isCurrent()}` with every blocking node and reason. The host calls
 * `step(time)` instead of `graph.step()`: hooks, events, execution state and link values are left alone
 * until `flush()` writes the values back. `isCurrent()` is false after any edit that could change the result.
 * @param {LGraph} graph a main graph
 */
function compileGraph(graph) {
    const LiteGraph = compiledHost(),
        {
            ExecutionEngine
        } = LiteGraph;
    const compiler = new GraphCompiler(LiteGraph, ExecutionEngine.rulesFor(graph));
    if (graph._subgraph_node) compiler.refuse(null, "an inner graph runs with its parent");
    const blocked = graph.getExecutionBlockReason();
    if (blocked) compiler.refuse(null, blocked);
    const run = compiler.issues.length ? null : compiler.graph(graph);
    const {
        issues,
        guard,
        part,
        values
    } = compiler;
    guard.addTree(graph, !issues.length);
    const model = ExecutionEngine.modelNameFor(graph);
    const isCurrent = () => ExecutionEngine.modelNameFor(graph) === model && guard.current();
    if (issues.length) return {
        ok: false,
        issues,
        isCurrent
    };
    return {
        ok: true,
        issues,
        /** how many nodes it runs */
        nodes: compiler.outputs.size,
        isCurrent,
        step(time) {
            part.ran = true;
            run(values, time);
        },
        value(node, slot = 0) {
            const owner = typeof node === "object" ? node : graph.getNodeById(node),
                found = compiler.read(owner, slot);
            return found ? found.value : owner?.getOutputValue(slot);
        },
        runs: (node) => compiler.outputs.has(node),
        flush() {
            if (part.ran) compiler.flush();
        },
    };
}

// Mixed graphs (native compilation plan, A6): the engine runs the step, so events, errors, timing and
// pulls stay its own, and runs of nodes that only compute take their turn as one compiled region.
// A region reads what engine nodes set when each of its nodes needs it, and writes only the outputs
// that engine nodes read. Only for execution models that pull ("ancestors"): under the others a
// forced read runs any origin again, compiled or not.

const DATA_ORIGIN_MODES = (LiteGraph) => [LiteGraph.ON_REQUEST, LiteGraph.BYPASS];

/**
 * What one reader on the engine needs is computed again for the next when engine nodes feed it. Beyond
 * this many steps and guards, for readers all along a row, the lists would outgrow the graph.
 */
const READ_LIMIT = 20000,
    READ_LIMIT_PER_NODE = 16;

const LEFT_OUT = "left out by include or exclude";
const RULE_KEYS = ["types", "packs", "nodes"];

/** what an `include` or `exclude` option matches, as a function of a node; null without one */
function nodeRule(LiteGraph, name, rule) {
    if (rule == null) return null;
    if (typeof rule === "function") return rule;
    if (typeof rule === "string" || Array.isArray(rule)) rule = {
        types: rule
    };
    const unknown = typeof rule === "object" ? Object.keys(rule).find((key) => !RULE_KEYS.includes(key)) : typeof rule;
    if (unknown) throw new TypeError(`createCompiledStepper: ${name} takes a function, node types or {${RULE_KEYS.join(", ")}}, not ${unknown}`);
    const [types, packs, nodes] = RULE_KEYS.map((key) => (rule[key] == null ? [] : Array.isArray(rule[key]) ? rule[key] : [rule[key]]));
    const paths = nodes.map((entry) => (typeof entry === "object" ? null : String(entry)));
    return (node) => types.some((type) => (type.endsWith("/") ? node.type?.startsWith(type) : node.type === type)) ||
        (packs.length > 0 && packs.includes(LiteGraph.packs?.packOf(node.type)?.id)) ||
        (nodes.length > 0 && (nodes.includes(node) || paths.includes(String(node.getPath?.() ?? node.id))));
}

/**
 * Which nodes may compile. A subgraph node stands for its contents: matched itself it takes them
 * along, otherwise it compiles as one when everything in it may. `within` is what the graph around
 * decided for all of its contents: true (included), false (excluded) or undefined (each on its own).
 */
class CompileScope {
    constructor(LiteGraph, {
        include,
        exclude
    }) {
        this.LiteGraph = LiteGraph;
        this.include = nodeRule(LiteGraph, "include", include);
        this.exclude = nodeRule(LiteGraph, "exclude", exclude);
    }

    inside(node, within) {
        if (within === false || this.exclude?.(node)) return false;
        return within === true || this.include?.(node) ? true : undefined;
    }

    allows(node, within) {
        const inside = this.inside(node, within);
        if (inside === false) return false;
        if (isSubgraphNode(node, this.LiteGraph)) return node.subgraph._nodes.every((inner) => this.allows(inner, inside));
        return inside === true || !this.include || node.type === "graph/input" || node.type === "graph/output" || !node.onExecute;
    }

    leftOut(graph, within) {
        return graph._nodes.filter((node) => !this.allows(node, within));
    }
}

/** consecutive compiled nodes of one graph; stands in the engine's step list as if it were a node */
class CompiledRegion {
    /** the engine reports no execution state for it */
    static reportsExecutionStatus = true;

    constructor(part) {
        this.part = part;
        this.graph = part.graph;
        this.mode = part.LiteGraph.ALWAYS;
        this.ran = false;
        /** its last run: the engine's call scope and data version, and its place in the plan's runs */
        this.order = 0;
        this.scope = null;
        this.version = 0;
        /** what to run in order, the node each step belongs to, and that node again when the step runs it (null: a pull) */
        this.steps = [];
        this.owners = [];
        this.runs = [];
        /** how many of the steps the last run finished; kept at the pulls, where the engine can take over */
        this.done = 0;
        /** the nodes whose turn it takes: `{node, end}`, the turn is over after step `end` */
        this.turns = [];
        /** nodes between them that run on request; one made ALWAYS takes a turn */
        this.requests = [];
        this.has = new Set();
        this.guards = new Set();
        /** those as one */
        this.guard = null;
        /** true when it pulls a node that runs once per call scope: a second run in the scope is the engine's */
        this.once = false;
        this.run = null;
        /** a node on the engine whose turn is next, and the on-request nodes it reads, which this computes for it */
        this.reader = null;
        this.reads = null;
    }

    /** the engine pulls for a node when its turn comes: not for one that will not run, or has to act first */
    readerRuns() {
        const {
            reader
        } = this;
        return !reader || (reader.graph === this.graph && reader.mode === this.part.LiteGraph.ALWAYS && !reader._fault && !reader._waiting_actions?.length);
    }

    executePendingActions() {}

    /** false after an edit, by the host or in this step, that changes what it does */
    current() {
        if (!this.guard.current()) return false;
        for (const node of this.requests)
            if (node.mode !== this.part.LiteGraph.ON_REQUEST) return false;
        return true;
    }

    /** step `at`: an engine node runs, if it has to, and may change what this region holds */
    pull(origin, at) {
        const {
            ExecutionEngine
        } = this.part.LiteGraph, memo = origin._exec_memo;
        this.done = at;
        const version = this.version = ExecutionEngine._version;
        ExecutionEngine.ensureFresh(origin);
        if ((origin._exec_memo !== memo || ExecutionEngine._version !== version) && !this.current()) this.part.handOver();
    }

    doExecute() {
        const {
            part
        } = this, {
            LiteGraph
        } = part, {
            ExecutionEngine
        } = LiteGraph;
        let passed = -1; // the steps already taken when the engine takes over
        if (!part.stale && this.graph._version === part.version && this.readerRuns() && this.current() &&
            !(this.once && this.ran && this.scope && this.scope === ExecutionEngine._scope)) {
            this.ran = true;
            this.order = ++part.runs;
            this.scope = ExecutionEngine._scope;
            this.done = 0;
            this.run(part.compiler.values, this.graph.globaltime);
            if (!part.stale) {
                this.done = this.steps.length;
                this.version = ExecutionEngine._version;
                if (this.reader) part.serving = this;
                return;
            }
            passed = this.done;
        } else { // an event changed one of these nodes in this step
            part.handOver();
        }
        // the engine takes the turns that are left, with all values in place
        for (const {
                node,
                end
            }
            of this.turns) {
            if (end <= passed || node.graph !== this.graph || node._fault) continue;
            node.executePendingActions();
            if (node.mode !== LiteGraph.ALWAYS && node.mode !== LiteGraph.BYPASS) continue;
            ExecutionEngine.pull(node);
            this.graph._step_node = node;
            try {
                node.doExecute();
            } finally {
                this.graph._step_node = null;
            }
        }
    }
}

/** one graph of a mixed plan: which nodes are compiled, its regions and its step list */
class MixedPart {
    /** @param {Map<object, string>} keep nodes to leave to the engine, with the reason */
    constructor(graph, rules, LiteGraph, keep) {
        this.graph = graph;
        this.rules = rules;
        this.LiteGraph = LiteGraph;
        this.stale = false;
        this.runs = 0;
        this.compiler = null;
        /** the region that last computed what an engine node reads; readable: whether engine nodes may read on-request nodes */
        this.serving = null;
        this.readable = true;
        /** why a node stays on the engine, and those whose form said so (their properties decide) */
        this.reasons = new Map(keep);
        this.formSaid = new Set();
        graph.updateExecutionOrder();
        this.version = graph._version;
        this.position = new Map(graph._nodes_in_order.map((node, index) => [node, index]));
        const running = compiledGraphHooked(graph) ? [] : stepOrder(graph, rules, LiteGraph);
        this.compiled = new Set(running.filter((node) => !this.reasons.has(node)));
        for (const node of graph._nodes)
            if (!this.compiled.has(node) && node.onExecute && this.takesTurn(node) && !this.reasons.has(node)) this.reasons.set(node, "the graph has step hooks");
        for (const node of graph._nodes)
            if (node.mode === LiteGraph.ON_EVENT || node.mode === LiteGraph.ON_TRIGGER) this.reasons.set(node, `mode ${LiteGraph.NODE_MODES[node.mode] ?? node.mode}`);
        this.build();
        graph._compiled = this;
        LiteGraph.ExecutionEngine._unsettle(); // the engine no longer sees every change
    }

    takesTurn(node) {
        return !!node.onExecute && (node.mode === this.LiteGraph.ALWAYS || node.mode === this.LiteGraph.BYPASS);
    }

    /** true for nodes only a pull runs */
    onRequest(node) {
        return DATA_ORIGIN_MODES(this.LiteGraph).includes(node.mode);
    }

    origins(node) {
        const {
            graph,
            LiteGraph
        } = this, found = new Set();
        for (const input of node.inputs ?? []) {
            if (input.link == null || isEventSlot(input, LiteGraph)) continue;
            const origin = graph.getNodeById(graph.links[input.link]?.origin_id);
            if (origin) found.add(origin);
        }
        return [...found];
    }

    consumers(node) {
        const {
            graph,
            LiteGraph
        } = this, found = new Set();
        for (const output of node.outputs ?? []) {
            if (isEventSlot(output, LiteGraph)) continue;
            for (const id of output.links ?? []) {
                const target = graph.getNodeById(graph.links[id]?.target_id);
                if (target) found.add(target);
            }
        }
        return [...found];
    }

    /**
     * Nodes that neither a step, an event nor a pull can run. Compiling does not change them: a node
     * a step runs or pulls is never one.
     */
    findIdle() {
        const {
            LiteGraph
        } = this, idle = new Set();
        const linked = (node) => [...node.inputs ?? [], ...node.outputs ?? []].some((slot) => isEventSlot(slot, LiteGraph) && (slot.link != null || slot.links?.length));
        const open = [...this.graph._nodes];
        while (open.length) {
            const node = open.pop();
            if (idle.has(node) || this.compiled.has(node)) continue;
            if (node.mode !== LiteGraph.NEVER && (node.mode !== LiteGraph.ON_REQUEST || linked(node) || !this.consumers(node).every((target) => idle.has(target)))) continue;
            idle.add(node);
            open.push(...this.origins(node)); // the last reader may have been this one
        }
        return idle;
    }

    /**
     * The compiled nodes that read, directly or through on-request nodes, one whose turn comes later,
     * or that a cycle of on-request nodes leads to.
     */
    findLateReaders() {
        /** node -> the last turn among those it reads; Infinity: a cycle, or being looked at */
        const last = new Map(),
            late = [];
        const path = [];
        const enter = (node) => {
            last.set(node, Infinity);
            path.push({
                node,
                origins: this.origins(node),
                next: 0,
                turn: -1
            });
        };
        for (const first of this.compiled) {
            if (!last.has(first)) enter(first);
            while (path.length) {
                const frame = path[path.length - 1];
                if (frame.next === frame.origins.length) {
                    last.set(frame.node, frame.turn);
                    path.pop();
                    continue;
                }
                const origin = frame.origins[frame.next];
                if (!this.takesTurn(origin) && this.onRequest(origin) && !last.has(origin)) {
                    enter(origin);
                    continue;
                } // and then again
                frame.next++;
                if (this.takesTurn(origin)) frame.turn = Math.max(frame.turn, this.position.get(origin));
                else if (this.onRequest(origin)) frame.turn = Math.max(frame.turn, last.get(origin));
            }
            if (last.get(first) >= this.position.get(first)) late.push(first);
        }
        return late;
    }

    /** true for a node on the engine that pulls its data only when its turn in the step comes */
    readsAtTurn(node) {
        return node.mode === this.LiteGraph.ALWAYS && !!node.onExecute && !node._fault && !node._waiting_actions?.length &&
            !(node.inputs ?? []).some((slot) => slot.link != null && isEventSlot(slot, this.LiteGraph));
    }

    /** the reason a compiled node cannot stay when one that reads it is on the engine, or null */
    readerConflict(node, target) {
        if (this.idle.has(target)) return null;
        const later = this.position.get(target) > this.position.get(node);
        if (this.onRequest(node)) {
            if (!this.readable) return "too many nodes on the engine read it on request";
            return later && this.readsAtTurn(target) ? null : "a node on the engine reads it on request, outside its own turn";
        }
        return !later ? "an output is a feedback link" : null;
    }

    /** the compiled ALWAYS nodes that an event refreshes before it reads them, directly or through others */
    findEventData() {
        const {
            ExecutionEngine
        } = this.LiteGraph, found = new Set();
        if (!ExecutionEngine.valuesAtOnce(this.graph)) return found;
        const open = this.graph._nodes.filter((node) => (node.inputs ?? []).some((input) => input.link != null && isEventSlot(input, this.LiteGraph)));
        const seen = new Set(open);
        while (open.length)
            for (const node of this.origins(open.pop())) {
                if (seen.has(node)) continue;
                const refreshed = ExecutionEngine.refreshedByEvents(node);
                if (!refreshed && !this.onRequest(node)) continue;
                seen.add(node);
                open.push(node);
                if (refreshed && this.compiled.has(node)) found.add(node);
            }
        return found;
    }

    leave(node, reason) {
        this.compiled.delete(node);
        this.reasons.set(node, reason);
    }

    /**
     * Takes along what cannot stay compiled next to nodes on the engine. Every node is passed on to
     * its neighbours once, so a long row costs no more than its length.
     * @param {object[]} open nodes on the engine whose neighbours were not looked at yet
     */
    spread(open) {
        const {
            LiteGraph
        } = this, feeds = [];
        while (open.length || feeds.length) {
            if (open.length) {
                const target = open.pop();
                for (const node of this.origins(target)) {
                    const reason = this.compiled.has(node) ? this.readerConflict(node, target) : null;
                    if (reason) {
                        this.leave(node, reason);
                        open.push(node);
                    }
                }
                feeds.push(target);
                continue;
            }
            // what it gives reaches its readers, and through on-request nodes theirs
            for (const node of this.consumers(feeds.pop())) {
                if (this.fed.has(node)) continue;
                this.fed.add(node);
                if (this.compiled.has(node) && node.mode === LiteGraph.ON_REQUEST && !LiteGraph.ExecutionEngine.isDeterministic(node)) {
                    this.leave(node, "runs on request, with state, on data from the engine");
                    open.push(node);
                } else if (!this.takesTurn(node)) feeds.push(node);
            }
        }
    }

    /** compiles with every node that can be; a refused node goes to the engine and the rest is tried again */
    build() {
        this.idle = this.findIdle();
        /** nodes that engine nodes can give other data within one step, directly or through on-request nodes */
        this.fed = new Set();
        for (const node of this.findLateReaders()) this.leave(node, "an input is a feedback link");
        for (const node of this.findEventData()) this.leave(node, "an event reads its current value");
        // the engine asks an On Event node that holds a value for its first one (ExecutionEngine.requestOrigins)
        const {
            ExecutionEngine,
            ON_EVENT
        } = this.LiteGraph;
        for (const node of [...this.compiled])
            if (this.origins(node).some((origin) => origin.mode === ON_EVENT && ExecutionEngine.showsHeld(origin))) this.leave(node, "reads a value kept On Event");
        this.spread(this.graph._nodes.filter((node) => !this.compiled.has(node)));
        for (;;) {
            const refused = this.tryRegions();
            if (!refused) { // those nodes go to the engine, as if they could not be read
                this.readable = false;
                this.spread(this.graph._nodes.filter((node) => !this.compiled.has(node)));
                continue;
            }
            if (!refused.size) break;
            for (const [node, reason] of refused) {
                this.leave(node, reason);
                this.formSaid.add(node);
            }
            this.spread([...refused.keys()]);
        }
    }

    /** @returns {Map<object, string>|null} the refused nodes with the reason; null: too much is computed again for engine nodes */
    tryRegions() {
        const {
            graph,
            LiteGraph
        } = this, {
            ExecutionEngine
        } = LiteGraph;
        const compiler = this.compiler = new GraphCompiler(LiteGraph, this.rules);
        compiler.engine = new Set(graph._nodes.filter((node) => !this.compiled.has(node)));
        compiler.idle = this.idle;
        const steps = new Map(),
            refused = new Map();
        this.guards = new Map();
        this.regions = [];
        this.nodes = []; // the step list
        let region = null;
        /** what an earlier region ran for this one must be unchanged too: the engine would pull it again */
        const rely = (first) => {
            const open = [first];
            while (open.length)
                for (const origin of this.origins(open.pop())) {
                    const guard = this.guards.get(origin);
                    if (!guard || region.guards.has(guard)) continue;
                    region.guards.add(guard);
                    if (this.onRequest(origin)) open.push(origin);
                }
        };
        /** the same for one node an engine node reads, itself included */
        const relyOn = (origin) => {
            const guard = this.guards.get(origin);
            if (!guard || region.guards.has(guard)) return;
            region.guards.add(guard);
            if (this.onRequest(origin)) rely(origin);
        };
        /** adds a node, after the on-request nodes it reads; with a stack of its own, for long rows */
        const emit = (first) => {
            const path = [];
            const enter = (node) => {
                region.has.add(node);
                region.once ||= node.mode === LiteGraph.ON_REQUEST && !ExecutionEngine.isDeterministic(node);
                path.push({
                    node,
                    origins: this.origins(node),
                    next: 0
                });
            };
            enter(first);
            while (path.length) {
                const frame = path[path.length - 1],
                    {
                        node,
                        origins
                    } = frame;
                if (frame.next === origins.length) {
                    path.pop();
                    place(node);
                    continue;
                }
                const origin = origins[frame.next++];
                if (!this.onRequest(origin)) continue;
                if (!this.compiled.has(origin)) { // the engine's own pull, at the place the engine makes it
                    const at = region.steps.length,
                        here = region;
                    region.steps.push(() => here.pull(origin, at));
                    region.owners.push(node);
                    region.runs.push(null);
                } else if (!region.has.has(origin) && (!steps.has(origin) || this.fed.has(origin))) enter(origin);
            }
        };
        const place = (node) => {
            rely(node);
            if (!steps.has(node)) {
                const before = compiler.issues.length;
                compiler.guard = new CompileGuard(LiteGraph);
                compiler.part = region;
                // whether an engine node is pulled here depends on its mode, which an event can change
                for (const origin of this.origins(node))
                    if (!this.compiled.has(origin)) compiler.watch(() => origin.mode);
                steps.set(node, compiler.node(node, this.compiled));
                this.guards.set(node, compiler.guard);
                if (compiler.issues.length > before) refused.set(node, compiler.issues[before].reason);
            }
            region.steps.push(steps.get(node));
            region.owners.push(node);
            region.runs.push(node);
            region.guards.add(this.guards.get(node));
        };
        const open = () => {
            region = new CompiledRegion(this);
            this.regions.push(region);
            this.nodes.push(region);
        };
        let room = READ_LIMIT + READ_LIMIT_PER_NODE * graph._nodes.length;
        for (const node of graph._nodes_executable) {
            if (!this.compiled.has(node)) {
                const reads = this.readsAtTurn(node) ? this.origins(node).filter((origin) => this.onRequest(origin) && this.compiled.has(origin)) : [];
                if (reads.length) {
                    open();
                    region.reader = node;
                    region.reads = new Set(reads);
                    for (const origin of reads) {
                        if (!region.has.has(origin) && (!steps.has(origin) || this.fed.has(origin))) emit(origin);
                        relyOn(origin);
                    }
                    room -= region.steps.length + region.guards.size;
                    if (room < 0) return null;
                }
                this.nodes.push(node);
                region = null;
            } else {
                if (!region) open();
                if (!this.takesTurn(node)) region.requests.push(node);
                else if (!region.has.has(node)) emit(node);
                region.turns.push({
                    node,
                    end: region.steps.length
                });
            }
        }
        if (refused.size) return refused;
        for (const entry of this.regions) entry.run = compiler.sequence(graph, entry.steps, entry.owners, this);
        // what an edit can change: the compiled nodes in full, each region's in every turn, and
        // the others, only where it could make them compile, before a step
        for (const [node, guard] of this.guards) {
            guard.addNode(node, true, true);
            if (node.mode !== LiteGraph.BYPASS && isSubgraphNode(node, LiteGraph)) guard.addTree(node.subgraph, true);
        }
        for (const entry of this.regions) entry.guard = CompileGuard.merge(LiteGraph, entry.guards);
        const rest = this.rest = new CompileGuard(LiteGraph);
        rest.addGraph(graph);
        for (const node of graph._nodes)
            if (!this.guards.has(node)) rest.addNode(node, this.formSaid.has(node) && !!(node.subgraph || formOf(node, LiteGraph)));
        return refused;
    }

    /** the regions look after their own nodes: one that is edited gives the step back to the engine */
    current() {
        return !this.stale && this.rest.current();
    }

    /** true for a compiled node that ran: the engine has no memo of that until handOver() */
    hasRun(node) {
        return !this.stale && this.compiled.has(node) && this.regions.some((region) => {
            const at = region.ran ? region.runs.indexOf(node) : -1;
            return at >= 0 && at < region.done;
        });
    }

    /**
     * True when a node the engine is about to pull was computed for that read: nothing to run. Asked
     * again after a change in the same turn (a forced read), it looks for newer data.
     */
    serves(node) {
        const {
            serving
        } = this, {
            ExecutionEngine
        } = this.LiteGraph;
        if (this.stale || !serving?.reads.has(node) || !serving.scope || serving.scope !== ExecutionEngine._scope || this.graph._version !== this.version) return false;
        // pulled right before the reader's turn; during it, the reader may have changed anything
        if (serving.version === ExecutionEngine._version && this.graph._step_node !== serving.reader) return true;
        if (!serving.current()) return false;
        const open = [node],
            seen = new Set(open);
        while (open.length)
            for (const input of open.pop().inputs ?? []) {
                if (input.link == null || isEventSlot(input, this.LiteGraph)) continue;
                const link = this.graph.links[input.link],
                    origin = link && this.graph.getNodeById(link.origin_id);
                if (!origin) continue;
                // an event and a forced read also refresh calculations in ALWAYS mode
                const pulled = this.onRequest(origin) || (ExecutionEngine._forEvent && ExecutionEngine.refreshedByEvents(origin));
                if (this.compiled.has(origin)) {
                    if (pulled && !seen.has(origin)) {
                        seen.add(origin);
                        open.push(origin);
                    }
                    continue;
                }
                if (pulled) ExecutionEngine.ensureFresh(origin);
                if (link._data_version > serving.version || this.stale) return false;
            }
        return true;
    }

    /**
     * Gives the graph back to the engine, which then knows what ran in this step already. The engine
     * calls it with a node it is about to run: one that is compiled, or that nothing could run, was changed.
     */
    handOver(node) {
        if (this.stale || (node && !this.compiled.has(node) && !this.idle.has(node))) return;
        this.flush();
        this.stale = true;
        const {
            ExecutionEngine,
            BYPASS
        } = this.LiteGraph;
        const lastRun = new Map();
        for (const region of this.regions) {
            if (region.ran)
                for (const node of region.runs.slice(0, region.done))
                    if (node && !(lastRun.get(node)?.order > region.order)) lastRun.set(node, region);
        }
        for (const [node, region] of lastRun) {
            if (node.graph !== this.graph) continue;
            const [ran] = this.guards.get(node).nodes;
            ExecutionEngine.remember(node);
            const memo = node._exec_memo;
            memo.scope = region.scope;
            // edited since: the engine runs it again
            memo.props = ran.props;
            memo.bypassed = ran.mode === BYPASS;
            // so it does when an input ran or was set later
            if (this.origins(node).some((origin) => !this.compiled.has(origin) || lastRun.get(origin)?.order > region.order)) memo.stamp = Math.min(memo.stamp, region.version);
        }
    }

    flush() {
        if (!this.stale && this.regions.some((region) => region.ran)) this.compiler.flush();
    }
}

/** a mixed plan of a graph the whole of which cannot be compiled: one part per graph the engine steps */
class MixedPlan {
    constructor(graph, scope = null) {
        const LiteGraph = this.LiteGraph = compiledHost(),
            {
                ExecutionEngine
            } = LiteGraph;
        this.graph = graph;
        this.scope = scope;
        this.model = ExecutionEngine.modelNameFor(graph);
        this.atOnce = ExecutionEngine.valuesAtOnce(graph);
        this.parts = [];
        this.issues = [];
        this.add(graph, ExecutionEngine.rulesFor(graph), new Map());
        /** how many nodes run compiled; a compiled subgraph counts with its inner nodes */
        this.nodes = this.parts.reduce((sum, part) => sum + part.compiler.outputs.size, 0);
    }

    /** false when a graph's model or state leaves no room for compiled regions */
    static supports(graph) {
        const {
            ExecutionEngine
        } = compiledHost(), rules = ExecutionEngine.rulesFor(graph);
        return !graph._subgraph_node && !graph.getExecutionBlockReason() && !rules.legacy && rules.frame_pull && rules.refresh === "ancestors" && !rules.once_per_frame;
    }

    add(graph, rules, keep, within) {
        const {
            LiteGraph,
            scope
        } = this;
        for (const node of scope?.leftOut(graph, within) ?? [])
            if (node.mode !== LiteGraph.NEVER && !keep.has(node)) keep.set(node, LEFT_OUT);
        const part = new MixedPart(graph, rules, LiteGraph, keep);
        this.parts.push(part);
        for (const [node, reason] of part.reasons) {
            const before = this.issues.length;
            if (this.steps(node)) this.add(node.subgraph, rules, this.keptInside(node), scope?.inside(node, within));
            if (this.issues.length === before) this.issues.push({
                node: node.id,
                type: node.type,
                path: node.getPath?.() ?? null,
                reason
            });
        }
    }

    /** a subgraph that only its own turn in the step runs: its inner graph gets regions of its own */
    steps(node) {
        const {
            LiteGraph
        } = this;
        return isSubgraphNode(node, LiteGraph) && node.mode === LiteGraph.ALWAYS &&
            !(node.inputs ?? []).some((slot) => slot.link != null && isEventSlot(slot, LiteGraph) && LiteGraph.LGraphNode.isExecSlot(slot));
    }

    /** inner nodes the engine also runs or writes outside their turn */
    keptInside(owner) {
        const keep = new Map(),
            {
                LiteGraph
            } = this;
        for (const {
                node
            }
            of owner._promoted ?? []) keep.set(node, "shows a promoted widget");
        if ((owner.inputs ?? []).some((slot) => slot.link != null && isEventSlot(slot, LiteGraph))) {
            for (const node of owner.subgraph._nodes)
                if (node.type === "graph/input") keep.set(node, "an event entering the subgraph sets it");
        }
        return keep;
    }

    isCurrent() {
        const {
            ExecutionEngine
        } = this.LiteGraph;
        return ExecutionEngine.modelNameFor(this.graph) === this.model && ExecutionEngine.valuesAtOnce(this.graph) === this.atOnce && this.parts.every((part) => part.current());
    }

    step(timing) {
        for (const {
                graph,
                nodes
            }
            of this.parts) graph._step_nodes = nodes;
        try {
            return this.graph.step(timing);
        } finally {
            for (const {
                    graph
                }
                of this.parts) graph._step_nodes = null;
        }
    }

    release() {
        for (const {
                graph
            }
            of this.parts) graph._compiled = null;
        this.LiteGraph.ExecutionEngine._unsettle();
    }

    runs(node) {
        return this.parts.some((part) => !part.stale && part.compiler.outputs.has(node));
    }

    value(node, slot = 0) {
        const owner = typeof node === "object" ? node : this.graph.getNodeById(node);
        for (const {
                compiler,
                stale
            }
            of this.parts) {
            const found = stale ? null : compiler.read(owner, slot);
            if (found) return found.value;
        }
        return owner?.getOutputValue(slot);
    }

    flush() {
        for (const part of this.parts) part.flush();
    }
}

/** the state of a graph that is not to be compiled in parts, while some of its nodes are left out */
function leftToEngine(graph, nodes) {
    const guard = new CompileGuard(compiledHost());
    guard.addTree(graph);
    return {
        ok: false,
        issues: nodes.map((node) => ({
            node: node.id,
            type: node.type,
            path: node.getPath?.() ?? null,
            reason: LEFT_OUT
        })),
        isCurrent: () => guard.current()
    };
}

/** steps on the engine before trying again, when a graph changes in every step: doubled each time */
const SETTLE_STEPS = 16,
    SETTLE_STEPS_MAX = 1024;

/**
 * Steps a graph compiled as far as it can be, and switches by itself after an edit: `mode` is
 * "compiled" (all of it), "mixed" (the engine steps, with compiled regions) or "engine".
 * `step(timing)` takes and does what `graph.step(timing)` does; `flush()` before reading links or
 * outputs. In a compiled graph an error a node throws reaches the caller with `error.node`; in the
 * other modes the graph's error policy applies.
 * `include` and `exclude` choose the nodes to compile: node types ("math/operation", or "math/" for all
 * that begin so), `{types, packs, nodes}` (nodes by id, path or object) or a function of the node.
 * The rest runs on the engine. They are asked when the graph is compiled, not in every step.
 * @param {LGraph} graph
 * @param {{mixed?: boolean, include?: *, exclude?: *, onChange?: (state: {mode: string, compiled: boolean, issues: object[], compiledNodes: number}) => void}} [options]
 *   mixed false: compile the whole graph or nothing
 */
function createCompiledStepper(graph, {
    mixed = true,
    include,
    exclude,
    onChange
} = {}) {
    const scope = include == null && exclude == null ? null : new CompileScope(compiledHost(), {
        include,
        exclude
    });
    let plan = null,
        mode = "engine",
        steps = 0,
        quick = 0,
        rest = 0;
    const state = () => ({
        mode,
        compiled: mode === "compiled",
        issues: plan?.issues ?? [],
        compiledNodes: mode === "engine" ? 0 : plan.nodes
    });
    const refresh = () => {
        if (rest > 0) {
            rest--;
            return;
        }
        if (plan?.isCurrent()) return;
        if (mode !== "engine") plan.flush();
        plan?.release?.();
        // something changes the graph in every step: compiling again each time costs more than it saves
        // (a mixed plan sees an edit within the step, so it is replaced one step later)
        const short = !!plan && !plan.resting && steps < (mode === "mixed" ? 3 : 2);
        if (short) quick++;
        else if (!plan?.resting) quick = 0;
        steps = 0;
        if (short && quick >= 4) {
            rest = Math.min(SETTLE_STEPS_MAX, SETTLE_STEPS * 2 ** (quick - 4)) - 1;
            plan = {
                resting: true,
                issues: [{
                    node: null,
                    type: null,
                    path: null,
                    reason: "the graph changes in every step"
                }],
                isCurrent: () => false
            };
            mode = "engine";
        } else {
            const leftOut = scope?.leftOut(graph) ?? [];
            plan = leftOut.length ? leftToEngine(graph, leftOut) : compileGraph(graph);
            mode = plan.ok ? "compiled" : "engine";
            if (!plan.ok && mixed && MixedPlan.supports(graph)) {
                plan = new MixedPlan(graph, scope);
                if (plan.nodes) mode = "mixed";
                else plan.release();
            }
        }
        onChange?.(state());
    };
    return {
        get mode() {
            return mode;
        },
        get compiled() {
            return mode === "compiled";
        },
        get compiledNodes() {
            return state().compiledNodes;
        },
        get issues() {
            return plan?.issues ?? [];
        },
        step(timing) {
            if (graph.paused) return true;
            refresh();
            steps++;
            if (mode === "mixed") return plan.step(timing);
            if (mode === "engine") return graph.step(timing);
            const {
                time
            } = graph._beginStep(timing);
            plan.step(time);
            return graph.status === graph.constructor.STATUS_RUNNING;
        },
        value(node, slot = 0) {
            if (mode !== "engine") return plan.value(node, slot);
            return (typeof node === "object" ? node : graph.getNodeById(node))?.getOutputValue(slot);
        },
        /** true while a node runs compiled; the engine sets the links of all others */
        runs(node) {
            return mode !== "engine" && plan.runs(typeof node === "object" ? node : graph.getNodeById(node));
        },
        flush() {
            if (mode !== "engine") plan.flush();
        },
    };
}
exports.compileGraph = compileGraph;
exports.createCompiledStepper = createCompiledStepper;
exports.BUILTIN_COMPILED_FORMS = BUILTIN_COMPILED_FORMS;