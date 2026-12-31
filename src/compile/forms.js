// Compiled forms of the built-in node types (decision 0016): what a node's onExecute does, as a
// closure over resolved value indices. They live in the compile entry, so no other bundle pays for
// them; a node type of your own declares its form in `static def.compile`. Each form repeats its
// node's onExecute exactly, null handling included; tools/tests/compile-entry.test.mjs compares both.

/** the data inputs of a logic node, without its event and exec slots (as in src/nodes/logic.js) */
function compiledDataInputs(node, io, start = 0) {
    const { LiteGraph } = io;
    const found = [];
    for (let index = start; index < node.inputs.length; index++) {
        const input = node.inputs[index];
        if (input && input.type !== LiteGraph.ACTION && !LiteGraph.LGraphNode.isExecSlot(input)) found.push(io.in(index));
    }
    return found;
}

const compiledIsLinked = (output) => !!output.links?.length;

/** out = run(in) for any input */
const compiledMap = (run) => (node, io) => { const a = io.in(0), out = io.out(0); return (v) => { v[out] = run(v[a]); }; };
/** out = run(in); a missing input keeps the last output */
const compiledMapKept = (run) => (node, io) => { const a = io.in(0), out = io.keep(0); return (v) => { const x = v[a]; if (x != null) v[out] = run(x); }; };
const compiledSplit = (count) => (node, io) => {
    const a = io.in(0), out = Array.from({ length: count }, (_, index) => io.out(index));
    return (v) => { const vector = v[a]; for (let i = 0; i < count; i++) v[out[i]] = vector == null ? vector : vector[i]; };
};
const compiledJoin = (names) => (node, io) => {
    const from = names.map((name) => io.inOr(name)), out = io.out(0), data = node._data, count = names.length;
    return (v) => { for (let i = 0; i < count; i++) data[i] = v[from[i]]; v[out] = data; };
};

const COMPILED_COMPARE = {
    "A==B": (a, b) => a == b, "A!=B": (a, b) => a != b, "A>B": (a, b) => a > b,
    "A<B": (a, b) => a < b, "A<=B": (a, b) => a <= b, "A>=B": (a, b) => a >= b,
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
    const count = { vec2: 2, vec3: 3, vec4: 4 }[name];
    if (!count) return null;
    const result = new Float32Array(count);
    if (typeof value !== "string" && value.length) for (let i = 0; i < value.length && i < count; i++) result[i] = value[i];
    else result[0] = parseFloat(value);
    return result;
}

/**
 * Nodes of numbers made with defineDataNode (src/nodes/datanodes.js): their `compute` runs directly
 * while every value is a number. Missing values, values of another type and problems `compute` throws
 * are rare, so the node's own onExecute handles them, with its policies and reports.
 */
const compiledNumbers = (compute) => (node, io) => {
    const { LiteGraph } = io, { links } = node.graph, run = compute ?? node.constructor.compute;
    if (typeof run !== "function") throw new Error("no compiled form"); // a core from before `compute`
    const names = node.constructor.def.inputs.map((slot) => slot.name), from = names.map((name) => io.inOr(name));
    const wires = [], out = io.out(0), results = [[0, out]], validity = [];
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
        const inputs = wires.map(([link]) => link.data), passed = written.map((link) => link.data), outputs = node.outputs.map((slot) => slot._data);
        for (const [link, at] of wires) link.data = v[at];
        LiteGraph._dispatch_depth++; // under the policy "stop" the error has to reach the caller
        try {
            node.onExecute();
        } finally {
            LiteGraph._dispatch_depth--;
            for (const [index, at] of results) v[at] = node.outputs[index]._data;
            // links and outputs are left alone until flush
            wires.forEach(([link], index) => { link.data = inputs[index]; });
            written.forEach((link, index) => { link.data = passed[index]; });
            node.outputs.forEach((slot, index) => { slot._data = outputs[index]; });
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
        if (reported || !numbers(v)) { ownCode(v); return; }
        let result;
        try { result = direct(v); } catch { ownCode(v); return; }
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
export const BUILTIN_COMPILED_FORMS = Object.freeze({
    // --- basic ---
    "basic/time": { closure: (node, io) => { const ms = io.out(0), sec = io.out(1); return (v, time) => { v[ms] = time * 1000; v[sec] = time; }; } },
    "basic/const": { closure: (node, io) => { const a = io.widget("value", parseFloat), out = io.out(0); return (v) => { v[out] = v[a]; }; } },
    "basic/boolean": { closure: (node, io) => { const a = io.widget("value"), out = io.out(0); return (v) => { v[out] = v[a]; }; } },
    "basic/string": { closure: (node, io) => { const a = io.widget("value"), out = io.out(0); return (v) => { v[out] = v[a]; }; } },
    "basic/not": { closure: compiledMap((x) => !x) },
    "basic/cast": { closure: compiledMap((x) => x) },
    "basic/CompareValues": { closure: (node, io) => {
        const a = io.inOr("A"), b = io.inOr("B"), yes = io.out(0), no = io.out(1), negate = node.properties.OP === "!=";
        return (v) => { const result = compiledSameValue(v[a], v[b]) !== negate; v[yes] = result; v[no] = !result; };
    } },

    "basic/length": { closure: compiledMap((x) => (x != null && x.length != null ? Number(x.length) : 0)) },
    // display nodes work out what they show when the values are written back, not in every step
    "basic/watch": { closure: (node, io) => {
        const a = io.in(0);
        let ran = false, last;
        io.onFlush(() => {
            const link = node.graph.links[node.inputs?.[0]?.link], now = link?.data;
            if (!ran) return;
            // what its own turn saw: in a mixed graph the engine can take over between its source's turn and its own
            if (link) link.data = last;
            try { node.onExecute(); } finally { if (link) link.data = now; }
        });
        return (v) => { ran = true; last = v[a]; };
    } },
    "widget/progress": { closure: (node, io) => { io.onFlush(() => node.setDirtyCanvas(true)); } },
    "widget/text": { closure: (node, io) => { io.onFlush(() => node.setDirtyCanvas(true)); } },
    "string/toFixed": { closure: (node, io) => {
        const a = io.in(0), precision = io.inOr("precision"), out = io.out(0);
        return (v) => { const x = v[a]; v[out] = x != null && x.constructor === Number ? x.toFixed(Math.max(0, Math.min(100, Number(v[precision]) || 0))) : x; };
    } },

    // --- controls: a change in the editor is an edit, so their value is constant until then ---
    "widget/number": { closure: (node, io) => { const a = io.widget("Value"), out = io.out(0); return (v) => { v[out] = v[a]; }; } },
    "widget/combo": { closure: (node, io) => { const a = io.widget(""), out = io.out(0); return (v) => { v[out] = v[a]; }; } },
    "widget/toggle": { closure: (node, io) => { const a = io.inOr("", "value"), out = io.out(0); return (v) => { v[out] = v[a]; }; } },
    "widget/knob": { closure: (node, io) => { const { value } = node.properties, out = io.out(0); return (v) => { v[out] = value; }; } },
    "widget/hslider": { closure: (node, io) => { const { value } = node.properties, out = io.out(0); return (v) => { v[out] = value; }; } },

    // --- math ---
    "math/converter": { closure: (node, io) => {
        const a = io.in(0), parts = [];
        node.outputs.forEach((output, index) => { if (compiledIsLinked(output)) parts.push([output.name, io.keep(index)]); });
        return (v) => { const x = v[a]; if (x != null) for (const [name, out] of parts) v[out] = compiledConvert(name, x); };
    } },
    "math/bypass": { closure: compiledMap((x) => x) },
    "math/to_number": { closure: compiledMap(Number) },
    "math/range": { closure: (node, io) => {
        const [a, inMin, inMax, outMin, outMax] = ["in", "in_min", "in_max", "out_min", "out_max"].map((name) => io.inOr(name));
        const out = io.out(0), clamped = io.out(1), clamp = io.LiteGraph.clamp;
        return (v) => {
            const x = typeof v[a] === "number" ? v[a] : 0, low = v[outMin], high = v[outMax];
            const result = ((x - v[inMin]) / (v[inMax] - v[inMin])) * (high - low) + low;
            v[out] = result;
            v[clamped] = clamp(result, Math.min(low, high), Math.max(low, high));
        };
    } },
    "math/rand": { closure: (node, io) => { const min = io.inOr("min"), max = io.inOr("max"), out = io.out(0); return (v) => { v[out] = Math.random() * (v[max] - v[min]) + v[min]; }; } },
    "math/clamp": { closure: (node, io) => {
        const a = io.in(0), min = io.inOr("min"), max = io.inOr("max"), out = io.keep(0);
        return (v) => { const x = v[a], low = v[min], high = v[max]; if (x != null && low != null && high != null) v[out] = Math.min(high, Math.max(low, x)); };
    } },
    "math/lerp": { closure: (node, io) => {
        const a = io.in(0), b = io.in(1), f = io.inOr("f"), out = io.out(0);
        return (v) => { const x = v[a] ?? 0, y = v[b] ?? 0; v[out] = x * (1 - v[f]) + y * v[f]; };
    } },
    "math/abs": { closure: compiledMapKept(Math.abs) },
    "math/floor": { closure: compiledMapKept(Math.floor) },
    "math/frac": { closure: compiledMapKept((x) => x % 1) },
    "math/smoothstep": { closure: (node, io) => {
        const { A, B } = node.properties, a = io.in(0), out = io.keep(0), clamp = io.LiteGraph.clamp;
        return (v) => { if (v[a] === undefined) return; const x = clamp((v[a] - A) / (B - A), 0.0, 1.0); v[out] = x * x * (3 - 2 * x); };
    } },
    "math/scale": { closure: (node, io) => {
        const a = io.in(0), factor = io.inOr("factor"), out = io.keep(0);
        return (v) => { const x = v[a], k = v[factor]; if (x != null && k != null) v[out] = x * k; };
    } },
    "math/gate": { closure: (node, io) => { const c = io.in(0), a = io.in(1), b = io.in(2), out = io.out(0); return (v) => { v[out] = v[c] ? v[a] : v[b]; }; } },
    // the samples stay on the node, as in the engine
    "math/average": { closure: (node, io) => {
        const a = io.in(0), out = io.out(0);
        return (v) => {
            const samples = node._values;
            samples[node._current] = v[a] ?? 0;
            node._current = (node._current + 1) % samples.length;
            let sum = 0;
            for (let i = 0; i < samples.length; i++) sum += samples[i];
            v[out] = sum / samples.length;
        };
    } },
    "math/tendTo": { closure: (node, io) => {
        const f = node.properties.factor, a = io.in(0), out = io.out(0);
        return (v) => { const x = v[a] ?? 0; v[out] = node._value = node._value == null ? x : node._value * (1 - f) + x * f; };
    } },
    "math/operation": { closure: (node, io) => {
        const run = node.constructor.operators.find(node.properties.OP), a = io.inOr("A"), b = io.inOr("B"), out = io.out(0);
        return (v) => {
            const A = v[a], B = v[b];
            if (typeof A === "number" && B != null) v[out] = run(A, B);
            else if (A == null || B == null) v[out] = A == null ? A : B;
            else if (Array.isArray(A)) {
                const result = node._result;
                result.length = A.length;
                for (let i = 0; i < A.length; i++) result[i] = run(A[i], B);
                v[out] = result;
            } else v[out] = Object.fromEntries(Object.entries(A).map(([key, value]) => [key, run(value, B)]));
        };
    } },
    "math/multiply": { closure: compiledNumbers((a, b) => a * b) },
    ...Object.fromEntries(COMPILED_NUMBER_TYPES.map((type) => [`math/${type}`, { closure: compiledNumbers() }])),
    "math/compare": { closure: (node, io) => {
        const a = io.inOr("A"), b = io.inOr("B"), parts = [];
        node.outputs.forEach((output, index) => {
            if (!compiledIsLinked(output)) return;
            if (!Object.hasOwn(COMPILED_COMPARE, output.name)) throw new Error(`output ${output.name}`);
            parts.push([COMPILED_COMPARE[output.name], io.out(index)]);
        });
        return (v) => { const A = Number(v[a]), B = Number(v[b]); for (const [run, out] of parts) v[out] = run(A, B); };
    } },
    "math/condition": { closure: (node, io) => {
        const run = node.constructor.operators.find(node.properties.OP);
        const a = io.inOr("A"), b = io.inOr("B"), yes = io.out(0), no = io.out(1);
        return (v) => { const result = run(v[a], v[b]); v[yes] = result; v[no] = !result; };
    } },
    "math/branch": { closure: (node, io) => {
        const a = io.in(0), c = io.in(1), yes = io.out(0), no = io.out(1);
        return (v) => { const x = v[a], on = !!v[c]; v[yes] = on ? x : null; v[no] = on ? null : x; };
    } },
    // the total lives in the node's saved property, as in the engine
    "math/accumulate": { state: ["value"], closure: (node, io) => {
        const a = io.inOr("inc", "increment"), out = io.out(0), { properties } = node;
        return (v) => {
            if (properties.value === null) properties.value = 0;
            if (v[a] !== undefined) properties.value += v[a];
            v[out] = properties.value;
        };
    } },
    "math/trigonometry": { closure: (node, io) => {
        const a = io.in(0), amplitude = io.inOr("amplitude"), offset = io.inOr("offset");
        const parts = node.outputs.map((slot, index) => {
            if (!COMPILED_TRIGONOMETRY.includes(slot.name)) throw new Error(`output ${slot.name}`);
            return [Math[slot.name], io.out(index)];
        });
        if (parts.length === 1) { const [[run, out]] = parts; return (v) => { v[out] = v[amplitude] * run(v[a] ?? 0) + v[offset]; }; }
        return (v) => { for (const [run, out] of parts) v[out] = v[amplitude] * run(v[a] ?? 0) + v[offset]; };
    } },

    // --- vectors: each node fills its own output buffer, as in the engine ---
    "math3d/vec2-to-xy": { closure: compiledSplit(2) },
    "math3d/vec3-to-xyz": { closure: compiledSplit(3) },
    "math3d/vec4-to-xyzw": { closure: compiledSplit(4) },
    "math3d/xy-to-vec2": { closure: compiledJoin(["x", "y"]) },
    "math3d/xyz-to-vec3": { closure: compiledJoin(["x", "y", "z"]) },
    "math3d/xyzw-to-vec4": { closure: compiledJoin(["x", "y", "z", "w"]) },
    "math3d/vec3-scale": { closure: (node, io) => {
        const a = io.in(0), f = io.inOr("f"), out = io.keep(0), data = node._data;
        return (v) => {
            const x = v[a], k = v[f];
            if (x == null) return;
            if (k == null) { v[out] = k; return; }
            data[0] = x[0] * k; data[1] = x[1] * k; data[2] = x[2] * k;
            v[out] = data;
        };
    } },
    "math3d/vec3-length": { closure: compiledMapKept((x) => Math.sqrt(x[0] * x[0] + x[1] * x[1] + x[2] * x[2])) },
    "math3d/vec3-normalize": { closure: (node, io) => {
        const data = node._data;
        return compiledMapKept((x) => {
            const length = Math.sqrt(x[0] * x[0] + x[1] * x[1] + x[2] * x[2]);
            if (length === 0) data.fill(0);
            else { data[0] = x[0] / length; data[1] = x[1] / length; data[2] = x[2] / length; }
            return data;
        })(node, io);
    } },
    "math3d/vec3-lerp": { closure: (node, io) => {
        const a = io.in(0), b = io.in(1), f = io.inOr("f"), out = io.keep(0), data = node._data;
        return (v) => {
            const A = v[a], B = v[b], k = v[f];
            if (A == null || B == null) return;
            if (k == null) { v[out] = k; return; }
            for (let i = 0; i < 3; i++) data[i] = A[i] * (1 - k) + B[i] * k;
            v[out] = data;
        };
    } },
    "math3d/vec3-dot": { closure: (node, io) => {
        const a = io.in(0), b = io.in(1), out = io.keep(0);
        return (v) => { const A = v[a], B = v[b]; if (A != null && B != null) v[out] = A[0] * B[0] + A[1] * B[1] + A[2] * B[2]; };
    } },

    // --- logic ---
    "logic/selector": { closure: (node, io) => {
        const sel = io.in(0), choices = compiledDataInputs(node, io, 1), count = choices.length;
        const keeps = io.watch(() => node.getCompatibilityProfile()) === "legacy", out = keeps ? io.keep(0) : io.out(0);
        return (v) => {
            const index = Number.isFinite(v[sel]) ? Math.round(v[sel]) : 0;
            const value = count ? v[choices[((index % count) + count) % count]] : undefined;
            if (value !== undefined || !keeps) v[out] = value;
        };
    } },
    "logic/AND": { closure: (node, io) => {
        const inputs = compiledDataInputs(node, io), out = io.out(0);
        return (v) => { let result = true; for (let i = 0; result && i < inputs.length; i++) result = Boolean(v[inputs[i]]); v[out] = result; };
    } },
    "logic/OR": { closure: (node, io) => {
        const inputs = compiledDataInputs(node, io), out = io.out(0);
        return (v) => { let result = false; for (let i = 0; !result && i < inputs.length; i++) result = Boolean(v[inputs[i]]); v[out] = result; };
    } },
    "logic/NOT": { closure: compiledMap((x) => !x) },
    "logic/CompareBool": { closure: (node, io) => {
        const [first, ...rest] = compiledDataInputs(node, io), out = io.out(0);
        return (v) => { let same = true; for (let i = 0; same && i < rest.length; i++) same = v[rest[i]] == v[first]; v[out] = same; };
    } },

    // --- the interface of a graph: the host's values for the main graph, the outer node's for an inner one ---
    "graph/input": { closure: (node, io) => {
        const data = node.graph.inputs[node.properties.name], { value } = node.properties, out = io.out(0);
        return (v) => { v[out] = data && Object.hasOwn(data, "value") ? data.value : value; };
    } },
    "graph/output": { closure: (node, io) => {
        const data = node.graph.outputs[node.properties.name], a = io.in(0);
        return (v) => { node._value = v[a]; if (data) data.value = v[a]; };
    } },
});
