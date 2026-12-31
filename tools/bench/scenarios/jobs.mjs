// The same jobs as plain code and as graphs. A job is a file of `jobs/`; this file runs its versions
// on the same inputs, another one in every run, and compares each with the plain code.
import list from '../jobs/list.mjs';
import listSum from '../jobs/list-sum.mjs';
import loop from '../jobs/loop.mjs';
import sensor from '../jobs/sensor.mjs';
import text from '../jobs/text.mjs';

export const JOBS = [sensor, text, list, loop, listSum];
const TITLES = { plain: 'plain code', steps: 'minimal interpreter', 'one-node': 'plain code in one node', graph: 'base nodes', compiled: 'base nodes, compiled stepper' };

/** where results go, so that no work can be optimized away */
let kept;

/** the least a graph interpreter does: a list of functions, and one array for their values */
class Program {
    input = 0;
    values = [undefined];
    list = [];
    constant(value) { return this.values.push(value) - 1; }
    step(run, a = 0, b = 0) {
        const out = this.constant(undefined);
        this.list.push({ run, a, b, out });
        return out;
    }
    runSteps = () => {
        const { values, list } = this;
        for (let index = 0; index < list.length; index++) { const step = list[index]; values[step.out] = step.run(values[step.a], values[step.b]); }
    };
}

/** each version gives `{run(input), read()}`, and the graphs `counters` */
const VERSIONS = {
    plain(job, size) {
        const compute = job.plain(size);
        return { run: (input) => { kept = compute(input); }, read: () => kept };
    },
    steps(job, size) {
        const program = new Program(), { runSteps, values } = program, { run, read } = job.steps(program, size);
        return { run: run ? (input) => run(values, runSteps, input) : (input) => { values[0] = input; runSteps(); }, read: () => read(values) };
    },
    'one-node': (job, size, ctx) => stepped(ctx, ({ add, input }) => {
        const node = add('bench/apply');
        node.compute = job.plain(size);
        input.connect(0, node, 0);
        return { read: () => node.getOutputValue(0) };
    }),
    graph: (job, size, ctx) => stepped(ctx, (tools) => job.graph(tools, size)),
    compiled: (job, size, ctx) => stepped(ctx, (tools) => job.graph(tools, size), true),
};

/** a graph with an input node, stepped by the engine or by the compiled stepper */
function stepped({ graphs, LiteGraph, compile }, wire, compiled = false) {
    const graph = graphs.empty();
    /** nodes run in every step; `mode` null keeps the mode a new node has */
    const add = (type, properties, mode = LiteGraph.ALWAYS) => graphs.add(graph, type, { properties, mode: mode ?? undefined });
    const input = add('bench/value'), { before, read } = wire({ add, input, LiteGraph });
    graphs.ready(graph);
    const target = compiled ? compile.createCompiledStepper(graph) : graph, timing = { dt: 0.016 };
    return {
        run: (value) => { before?.(); input.value = value; target.step(timing); },
        read: () => { target.flush?.(); return read(); },
        counters: () => ({ nodes: graph._nodes.length, ...(compiled ? { compiled: target.compiledNodes } : {}) }),
    };
}

/** results as text; the last digits may differ when an operation is written another way */
const written = (value) => JSON.stringify(value, (_, entry) => (typeof entry === 'number' ? Number(entry.toPrecision(12)) : entry));
/** long results by their length and a sum of all characters */
const digest = (text) => (text.length < 60 ? text : `${text.length} characters, ${[...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 1000003, 7)}`);

export default JOBS.flatMap((job) => job.versions.map((version) => ({
    id: `jobs/${job.id}-${version}`,
    title: `${job.title} (${TITLES[version]})`,
    unit: 'job', sizes: job.sizes,
    // `base`: the case the report gives as "times plain"
    ...(version === 'plain' ? {} : { base: `jobs/${job.id}-plain` }),
    needs: version === 'compiled' ? ['compile'] : [],
    timeOnly: true,
    setup(ctx, size) {
        const inputs = job.inputs(size), { run, read, counters } = VERSIONS[version](job, size, ctx);
        let turn = 0;
        const next = () => run(inputs[turn++ % inputs.length]);
        // three runs, so that a result left over from the run before shows
        return { run: next, check: () => digest([0, 1, 2].map(() => { next(); return written(read()); }).join(' ')), counters };
    },
})));
