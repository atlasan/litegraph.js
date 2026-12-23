// A minimal graph compiler: a serialized graph -> straight-line source, one variable per output.
// Link variables outlive a step, as link data does in the engine, so a feedback link reads the
// previous step's value. A type without an emitter refuses the whole graph, by node path.
const number = (value) => {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`not a finite number: ${value}`);
    return Object.is(value, -0) ? "-0.0" : /[.e]/.test(String(value)) ? String(value) : `${value}.0`;
};
const OPERATORS = { "+": "+", "-": "-", "*": "*", "/": "/" };
const EMITTERS = {
    "basic/time": (node, io) => [`${io.out(0)} = time * 1000.0;`, `${io.out(1)} = time;`],
    "math/trigonometry": (node, io) => node.outputs.map((slot, index) => {
        if (!["sin", "cos", "tan", "asin", "acos", "atan"].includes(slot.name)) throw new Error(`output ${slot.name}`);
        return `${io.out(index)} = ${number(node.properties.amplitude)} * ${io.math(slot.name)}(${io.in(0, 0)}) + ${number(node.properties.offset)};`;
    }),
    "math/operation": (node, io) => {
        const operator = OPERATORS[node.properties.OP];
        if (!operator) throw new Error(`operator ${node.properties.OP}`);
        return [`${io.out(0)} = ${io.in(0, node.properties.A)} ${operator} ${io.in(1, node.properties.B)};`];
    },
    "math/clamp": (node, io) => [`${io.out(0)} = ${io.math("min")}(${number(node.properties.max)}, ${io.math("max")}(${number(node.properties.min)}, ${io.in(0)}));`],
    "math/accumulate": (node, io) => [`${io.state("value", node.properties.value)} += ${io.in(0, node.properties.increment)};`, `${io.out(0)} = ${io.state("value")};`],
};

export function compileGraph(data, target, resultNodeId) {
    if (data.definitions?.subgraphs?.length) throw new Error("subgraphs are not supported by this experiment");
    const variables = new Map();
    const links = new Map(data.links.map((link) => [link[0], link]));
    const declare = (name, value = 0) => { if (!variables.has(name)) variables.set(name, number(value)); return name; };
    const body = [];
    for (const node of [...data.nodes].sort((left, right) => left.order - right.order)) {
        const emitter = EMITTERS[node.type];
        if (!emitter) throw new Error(`node ${node.id} (${node.type}): no emitter`);
        if (node.mode !== 0) throw new Error(`node ${node.id} (${node.type}): mode ${node.mode}`);
        const io = {
            out: (slot) => declare(`n${node.id}_${slot}`),
            state: (name, value) => declare(`s${node.id}_${name}`, value),
            in: (slot, fallback) => {
                const link = links.get(node.inputs[slot]?.link);
                if (link) return declare(`n${link[1]}_${link[2]}`);
                return number(fallback);
            },
            math: (name) => target === "c" ? ({ min: "fmin", max: "fmax" }[name] ?? name) : `Math.${name}`,
        };
        body.push(...emitter(node, io));
    }
    const result = `n${resultNodeId}_0`;
    const declarations = [...variables];
    if (target === "c") {
        return [
            "#include <math.h>",
            ...declarations.map(([name, value]) => `static double ${name} = ${value};`),
            "double graph_step(double time) {", ...body.map((line) => `    ${line}`), `    return ${result};`, "}", "",
        ].join("\n");
    }
    const type = target === "ts" ? ": number" : "";
    return [
        ...declarations.map(([name, value]) => `let ${name}${type} = ${value};`),
        `export function graphStep(time${type})${type} {`, ...body.map((line) => `    ${line}`), `    return ${result};`, "}", "",
    ].join("\n");
}
