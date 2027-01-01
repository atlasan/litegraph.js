// Always mode (decision 0018): a value that an event changes shows within the step, in every mode,
// and each built-in node type starts in the mode that suits it.
import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/events.js';
import '../src/nodes/logic.js';
import '../src/nodes/math.js';
import '../src/nodes/math3d.js';
import '../src/nodes/strings.js';
import '../src/nodes/lists.js';
import '../src/nodes/objects.js';
import '../src/nodes/interface.js';
import '../src/nodes/html.js';
import '../src/nodes/geometry.js';
import '../src/nodes/graphics.js';
import '../src/nodes/midi.js';
import '../src/nodes/datanodes.js';
import '../src/subgraph.js';

const { ALWAYS, ON_EVENT, ON_TRIGGER, ON_REQUEST } = LiteGraph;
const SETTING = 'LiteGraph.Execution.AlwaysValues';

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Sees { constructor() { this.addInput('go', LiteGraph.ACTION); this.addInput('value', 0); this.seen = []; } onAction() { this.seen.push(this.getInputData(1)); } }
    Sees.title = 'Sees';
    LiteGraph.registerNodeType('alw/sees', Sees);
    class Reads { constructor() { this.addInput('value', 0); } onExecute() { this.getInputData(0); } }
    Reads.title = 'Reads';
    LiteGraph.registerNodeType('alw/reads', Reads);
    class More { static def = { execution: { pure: true } }; constructor() { this.addInput('in', 'number'); this.addOutput('out', 'number'); this.properties = { by: 1 }; } onExecute() { this.setOutputData(0, (this.getInputData(0) ?? 0) + this.properties.by); } }
    More.title = 'More';
    LiteGraph.registerNodeType('alw/more', More);
});
beforeEach(() => { for (const level of ['info', 'debug', 'log', 'warn', 'error']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => { LiteGraph.actionHistory_enabled = false; LiteGraph.settings.set(SETTING, 'document'); jest.restoreAllMocks(); });

const graph = (values, execution = 'ancestors') => { const g = new LGraph(); g.catch_errors = false; g.config.execution = execution; if (values) g.config.always_values = values; return g; };
const add = (g, type, props = {}, mode) => { const n = LiteGraph.createNode(type); Object.assign(n.properties ??= {}, props); g.add(n); if (mode !== undefined) n.mode = mode; return n; };
const reopen = (data) => { const g = new LGraph(); g.configure(JSON.parse(JSON.stringify(data))); return g; };

describe('held values', () => {
    /** one event changes the node, then another reads it, both before its next turn */
    const changeAndRead = (g, type, props, input, output) => {
        const node = add(g, type, props), reader = add(g, 'alw/sees');
        node.connect(output, reader, 1);
        g.runStep();
        node.actionDo(input, null, {}, node.findInputSlot(input));
        reader.actionDo('go');
        return reader.seen[0];
    };

    test('Stepper and Semaphore show the change at once; with the earlier timing they do not', () => {
        expect(changeAndRead(graph('at-once'), 'events/stepper', { index: 0 }, 'step', 0)).toBe(1);
        expect(changeAndRead(graph('next-step'), 'events/stepper', { index: 0 }, 'step', 0)).toBe(0);
        expect(changeAndRead(graph('at-once'), 'events/semaphore', {}, 'green', 2)).toBe(true);
        expect(changeAndRead(graph('next-step'), 'events/semaphore', {}, 'green', 2)).toBe(false);
    });

    test('an event that the Stepper sends still reads the position that fired', () => {
        const g = graph('at-once'), stepper = add(g, 'events/stepper'), reader = add(g, 'alw/sees');
        stepper.connect(1, reader, 0);
        stepper.connect(0, reader, 1);
        g.runStep();
        stepper.actionDo('step');
        expect(reader.seen).toEqual([0]);
        expect(stepper.getOutputData(0)).toBe(1);
    });

    test('a Data Store On Event gives its saved value before the first change', () => {
        const g = graph('at-once'), store = add(g, 'basic/data_store', { data: 7 }, ON_EVENT), reader = add(g, 'alw/sees');
        store.connect(0, reader, 1);
        g.runStep();
        reader.actionDo('go');
        expect(reader.seen).toEqual([7]);
    });
});

describe('calculations in Always mode', () => {
    /** store -> double -> plus one -> reader; the two in the middle in Always mode */
    const chain = (values) => {
        const g = graph(values), source = add(g, 'basic/const', { value: 5 }), store = add(g, 'basic/data_store', { data: 1 });
        const double = add(g, 'math/operation', { OP: '*', B: 2 }, ALWAYS), more = add(g, 'math/operation', { OP: '+', B: 1 }, ALWAYS), reader = add(g, 'alw/sees');
        source.connect(0, store, 0);
        store.connect(0, double, 0);
        double.connect(0, more, 0);
        more.connect(0, reader, 1);
        g.runStep();
        return { g, store, more, reader };
    };

    test('an event reads the result of the new value, through a chain', () => {
        const { store, reader } = chain('at-once');
        reader.actionDo('go');
        store.actionDo('assign');
        reader.actionDo('go');
        expect(reader.seen).toEqual([3, 11]);
    });

    test('also when unchanged nodes are skipped (LiteGraph.Execution.SkipUnchanged), also after a switch of the timing', () => {
        LiteGraph.ExecutionEngine.skipUnchanged = true;
        try {
            for (const values of ['at-once', 'next-step']) {
                const { g, store, more, reader } = chain(values);
                more.mode = ON_REQUEST; // behind a calculation that stays in Always mode
                const turn = add(g, 'alw/reads'); // reads it in every step
                more.connect(0, turn, 0);
                g.setAlwaysValues('at-once');
                g.runStep();
                reader.actionDo('go');
                store.actionDo('assign');
                reader.actionDo('go');
                expect([values, reader.seen]).toEqual([values, [3, 11]]);
            }
        } finally { LiteGraph.ExecutionEngine.skipUnchanged = false; }
    });

    test('with the earlier timing the event reads the result of the last step, and checkExecution says so', () => {
        const { g, store, reader } = chain('next-step');
        store.actionDo('assign');
        reader.actionDo('go');
        expect(reader.seen).toEqual([3]);
        const codes = (graph) => graph.checkExecution().issues.map((issue) => issue.code);
        expect(codes(g)).toContain('pure-always');
        expect(codes(chain('at-once').g)).not.toContain('pure-always');
    });

    test('nodes in a feedback ring count once per step, however many events read them', () => {
        const g = graph('at-once'), count = add(g, 'alw/more', {}, ALWAYS), same = add(g, 'alw/more', { by: 0 }, ALWAYS), reader = add(g, 'alw/sees');
        count.connect(0, same, 0);
        same.connect(0, count, 0);
        same.connect(0, reader, 1);
        const counts = [];
        for (let step = 0; step < 4; step++) {
            g.runStep();
            for (let event = 0; event < 3; event++) reader.actionDo('go');
            counts.push(count.getOutputData(0));
        }
        expect(counts.slice(1).map((value, index) => value - counts[index])).toEqual([1, 1, 1]);
        expect(new Set(reader.seen).size).toBe(4);
    });
});

describe('which timing a graph has', () => {
    const atOnce = (g) => LiteGraph.ExecutionEngine.valuesAtOnce(g);

    test('new graphs save theirs; a graph saved without one keeps the earlier timing', () => {
        const g = new LGraph();
        expect(atOnce(g)).toBe(true);
        const data = g.serialize();
        expect(data.config).toMatchObject({ execution: 'ancestors', always_values: 'at-once' });
        expect(atOnce(reopen(data))).toBe(true);

        delete data.config.always_values;
        const old = reopen(data);
        expect(atOnce(old)).toBe(false);
        expect(old.serialize().config).not.toHaveProperty('always_values'); // opening and saving changes nothing
        expect(atOnce(graph('at-once', 'legacy'))).toBe(false);
    });

    test('setAlwaysValues is one undo step', () => {
        LiteGraph.actionHistory_enabled = true;
        const g = graph();
        add(g, 'basic/const'); // the first change is the first history entry
        expect(g.setAlwaysValues('at-once')).toBe(false);
        expect(g.setAlwaysValues('next-step')).toBe(true);
        expect(atOnce(g)).toBe(false);
        g.actionHistoryBack();
        expect(atOnce(g)).toBe(true);
        expect(() => g.setAlwaysValues('later')).toThrow(/at-once, next-step/);
    });

    test('the setting overrules the graph, and a subgraph follows its root', () => {
        const g = graph('next-step'), inner = add(g, 'graph/subgraph').subgraph;
        expect(atOnce(inner)).toBe(false);
        LiteGraph.settings.set(SETTING, 'at-once');
        expect([atOnce(g), atOnce(inner)]).toEqual([true, true]);
        LiteGraph.settings.set(SETTING, 'next-step');
        expect(atOnce(new LGraph())).toBe(false);
    });
});

describe('the default mode of every built-in node', () => {
    // why a node with data outputs and no event slots runs in every step
    const KEPT_ALWAYS = {
        'writes': ['basic/variable', 'basic/set_array', 'basic/array_append', 'objects/set_property', 'objects/merge_objects', 'html/element_value_set'],
        'runs code': ['basic/script', 'objects/evaluate', 'geometry/eval'],
        'follows the clock or its own past': ['math/average', 'math/tendTo', 'math/spikes', 'math/accumulate', 'events/previous_value'],
        'a control, or shows its value on the node': ['widget/number', 'widget/knob', 'widget/hslider', 'widget/internal_slider', 'objects/property_widget', 'html/node_html'],
        'loads, draws or plays': ['basic/file', 'graphics/image', 'graphics/imagefade', 'graphics/cropImage', 'graphics/canvas', 'graphics/video', 'graphics/webcam', 'midi/cc', 'midi/input'],
        'carries a wire': ['Reroute'],
        'a graph boundary': ['graph/input', 'graph/output', 'graph/subgraph'],
    };
    const isEvent = (slot) => slot.type === LiteGraph.EVENT || slot.type === LiteGraph.ACTION;
    const nodes = () => {
        const found = [];
        for (const type of Object.keys(LiteGraph.registered_node_types)) {
            if (/^(alw|shader::|texture|fx)\b/.test(type)) continue;
            let node;
            try { node = LiteGraph.createNode(type); if (!node) continue; graph().add(node); } catch { continue; } // needs a browser or a library
            found.push({ type, node, mode: node.mode, inputs: node.inputs ?? [], outputs: node.outputs ?? [] });
        }
        return found;
    };

    test('only reacts to events: On Event', () => {
        const wrong = nodes().filter(({ node, mode, inputs }) => !node.onExecute && node.onAction && inputs.some(isEvent) && mode !== ON_EVENT);
        expect(wrong.map(({ type }) => type)).toEqual([]);
    });

    test('only gives data: On Request, unless there is a reason to run in every step', () => {
        const kept = new Set(Object.values(KEPT_ALWAYS).flat());
        const always = nodes().filter(({ node, mode, inputs, outputs }) => node.onExecute && outputs.length && ![...inputs, ...outputs].some(isEvent) && mode === ALWAYS);
        expect(always.map(({ type }) => type).filter((type) => !kept.has(type))).toEqual([]);
    });

    test('a node that sends events is never On Request, and every default is a valid mode', () => {
        for (const { type, node, mode, outputs } of nodes()) {
            if (outputs.some(isEvent)) expect([type, mode]).not.toEqual([type, ON_REQUEST]);
            expect([type, LiteGraph.ExecutionEngine.validModes(node, 'ancestors').includes(mode)]).toEqual([type, true]);
        }
        expect(LiteGraph.createNode('logic/IF').mode).toBe(ON_TRIGGER);
    });

    test('replacing a node keeps the mode it had, also Always', () => {
        const g = graph();
        const old = g.add(Object.assign(new LiteGraph.LGraphNode('Old'), { type: 'test/old' }));
        expect(old.mode).toBe(ALWAYS);
        const { node } = g.replaceNode(old, { new_type: 'html/dom_selector' });
        expect([node.type, node.mode]).toEqual(['html/dom_selector', ALWAYS]);
        expect(add(g, 'html/dom_selector').mode).toBe(ON_REQUEST); // a new one
    });
});
