import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/events.js';
import '../src/nodes/interface.js';
import '../src/nodes/math.js';
import '../src/nodes/strings.js';
import '../src/nodes/lists.js';

/** The everyday nodes added on 2026-12-24. Worked examples run in essential-nodes.test.js; here are the edges. */
beforeAll(async () => { LiteGraph.initialize(); await LiteGraph.LibraryManager.ready; });
beforeEach(() => { for (const level of ['log', 'info', 'debug', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

const make = (graph, type, properties = {}) => {
    const node = graph.add(LiteGraph.createNode(type));
    for (const [name, value] of Object.entries(properties)) node.setProperty(name, value);
    return node;
};
const run = (type, inputs = {}, properties = {}) => {
    const graph = new LGraph(), node = make(graph, type, properties);
    for (const [name, value] of Object.entries(inputs)) {
        const source = make(graph, 'basic/data'), index = node.findInputSlot(name);
        source.outputs[0].type = node.inputs[index].type;
        source.connect(0, node, index);
        source.setOutputData(0, value);
    }
    node.doExecute();
    const count = LiteGraph.getNodeDefinition(type).outputs.filter((slot) => !slot.optional).length;
    const out = node.outputs.slice(0, count).map((_, index) => node.getOutputData(index));
    return { out: count === 1 ? out[0] : out, problem: node.getInvalidData().map((issue) => issue.reason).join() };
};
const out = (...args) => run(...args).out;

test('lists', () => {
    const a = { id: 1 }, b = { id: 1 }, c = { id: 2 };
    expect(out('list/unique', { list: [a, b, c], field: 'id' })).toEqual([a, c]);
    expect(out('list/unique', { list: [1, '1', NaN, NaN] })).toEqual([1, '1', NaN]);
    expect(out('list/flatten', { list: [1, [2, [3, [4]]]], depth: -1 })).toEqual([1, 2, 3, 4]);
    expect(out('list/range', { start: 3, end: 0, step: 1 })).toEqual([3, 2, 1, 0]);
    expect(out('list/range', { start: 0, end: 0.3, step: 0.1 })).toHaveLength(4);
    expect(out('list/range', { start: 0, end: 5, step: -2 })).toEqual([0, 2, 4]);
    for (const step of [0, NaN, 1e-9]) expect(run('list/range', { start: 0, end: 5, step }).problem).toBeTruthy();
    expect(['sum', 'average', 'minimum', 'maximum'].map((type) => out(`list/${type}`, { list: [] }))).toEqual([0, undefined, undefined, undefined]);
    expect(run('list/sum', { list: [1, '2'] })).toEqual({ out: undefined, problem: 'an item of the list is not a number' });
    const list = Array.from({ length: 50 }, (_, i) => i);
    const mixed = out('list/shuffle', { list });
    expect(mixed).not.toEqual(list);
    expect([...mixed].sort((x, y) => x - y)).toEqual(list);
    const [item, index] = out('list/pick_random', { list });
    expect(list[index]).toBe(item);
    expect(out('list/pick_random', { list: [] })).toEqual([undefined, -1]);
});

test('text', () => {
    expect(out('string/match_pattern', { text: 'abc', pattern: 'x' })).toEqual([false, '', [], []]);
    expect(out('string/match_pattern', { text: 'aAb', pattern: 'a(z)?', ignore_case: true })).toEqual([true, 'a', [null], ['a', 'A']]);
    expect(run('string/match_pattern', { text: 'a', pattern: '(' }).problem).toBe('the pattern is not a valid regular expression');
    expect(out('string/replace_pattern', { text: ['a1', 'b22'], pattern: '[0-9]+', with: '#' })).toEqual(['a#', 'b#']);
    expect(run('string/repeat', { text: 'ab', count: 1e9 }).problem).toBeTruthy();
    expect([out('string/repeat', { text: 'ab', count: 0 }), out('string/repeat', { text: 'ab', count: -3 })]).toEqual(['', '']);
    expect([out('string/pad', { text: '12345', length: 3 }), out('string/pad', { text: 'a', length: 3, fill: '.' }, { side: 'end' })]).toEqual(['12345', 'a..']);
    expect(out('string/title_case', { text: "it's élan vital" })).toBe("It's Élan Vital");
    expect(out('string/title_case', { text: 'the END' }, { each: 'first', lower_rest: false })).toBe('The END');
    for (const text of ['', 'é👍\n', 'a&b=c?']) {
        expect(out('string/base64_decode', { text: out('string/base64_encode', { text }) })).toBe(text);
        expect(out('string/url_decode', { text: out('string/url_encode', { text }) })).toBe(text);
    }
    expect([run('string/base64_decode', { text: '***' }).problem, run('string/url_decode', { text: '%zz' }).problem].every(Boolean)).toBe(true);
});

test('math', () => {
    expect(out('math/logarithm', { value: Math.E }, { natural: true })).toBe(1);
    expect(['0', '-1'].map((value) => run('math/logarithm', { value: Number(value) }).problem)).toEqual(Array(2).fill('a number of 0 or below has no logarithm'));
    expect(run('math/logarithm', { value: 5, base: 1 }).problem).toBeTruthy();
    expect(out('math/arctangent', { y: 1, x: 0 })).toBeCloseTo(Math.PI / 2);
    expect(out('math/constant', {}, { constant: 'tau' })).toBe(2 * Math.PI);
});

test('dates and ids', () => {
    const [time, text] = out('basic/now');
    expect(new Date(text).getTime()).toBe(time);
    expect(out('basic/format_date', { date: 0, format: 'YYYY/MM/DD HH:mm:ss.SSS', utc: true })).toBe('1970/01/01 00:00:00.000');
    expect(run('basic/format_date', { date: 'soon' }).problem).toBe('a date cannot be read');
    expect(out('basic/date_difference', { from: '2026-01-02', to: '2026-01-01', unit: 'hours' })).toBe(-24);
    const node = make(new LGraph(), 'basic/uuid');
    const read = () => { node.onExecute(); return node.getOutputData(0); };
    const first = read();
    expect(read()).toBe(first);
    node.onAction('new');
    expect(read()).not.toBe(first);
});

test('On Start fires once per run, and Sample and Hold keeps the sampled value', () => {
    const graph = new LGraph();
    const start = make(graph, 'events/on_start'), counter = make(graph, 'events/counter');
    start.connect(0, counter, 0);
    const step = (count) => { for (let i = 0; i < count; i++) graph.runStep(1); };
    graph.start(1e6); step(3);
    expect(counter.num).toBe(1);
    graph.stop(); graph.start(1e6); step(2); graph.stop();
    expect(counter.num).toBe(2);

    const hold = make(graph, 'events/sample_and_hold'), source = make(graph, 'basic/data');
    source.connect(0, hold, 0);
    const set = (value) => { source.setOutputData(0, value); hold.onExecute(); return hold.getOutputData(0); };
    expect(set(1)).toBeUndefined();
    hold.onAction('sample');
    expect([set(2), set(3)]).toEqual([1, 1]);
});

test('a Note keeps its text and has no slots', () => {
    const graph = new LGraph(), note = make(graph, 'widget/note', { value: 'one\ntwo' });
    note.flags.collapsed = true;
    expect(note.getCollapsedText()).toBe('one');
    const again = new LGraph(JSON.parse(JSON.stringify(graph.serialize())))._nodes[0];
    expect([again.properties.value, again.inputs?.length ?? 0, again.outputs?.length ?? 0, again.properties.wrap]).toEqual(['one\ntwo', 0, 0, true]);
});

test.each([['regex', 'string/match_pattern'], ['pi', 'math/constant'], ['log', 'math/logarithm'], ['comment', 'widget/note'], ['uuid', 'basic/uuid'], ['on start', 'events/on_start'],
    ['remove duplicates', 'list/unique'], ['today', 'basic/now'], ['leading zeros', 'string/pad'], ['atan2', 'math/arctangent'], ['sample and hold', 'events/sample_and_hold']])('searching %s finds %s among the first three', (text, type) => {
    expect(LiteGraph.nodeSearch.search(text).slice(0, 3).map((entry) => entry.type)).toContain(type);
});
