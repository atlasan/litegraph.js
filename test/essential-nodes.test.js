import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/events.js';
import '../src/nodes/interface.js';
import '../src/nodes/math.js';
import '../src/nodes/strings.js';
import '../src/nodes/lists.js';
import '../src/nodes/logic.js';
import '../src/nodes/objects.js';
import { readInventory, dispositionOf } from '../tools/node-inventory.mjs';

/** Every Essential type teaches its use, and each family keeps its promises on awkward data. */

const ESSENTIAL_PACKS = ['core', 'basic', 'events', 'math', 'strings', 'lists', 'logic', 'objects'];
const json = (value) => JSON.parse(JSON.stringify(value));
const reopen = (graph) => new LGraph(json(graph.serialize()));
const add = (graph, type, properties = {}) => {
    const node = graph.add(LiteGraph.createNode(type));
    for (const [name, value] of Object.entries(properties)) node.setProperty(name, value);
    return node;
};
const wire = (node, name, value) => {
    const index = node.findInputSlot(name);
    if (index < 0) throw new Error(`${node.type} has no input ${name}`);
    const slot = node.inputs[index];
    let source = slot.link == null ? null : node.graph.getNodeById(node.graph.links[slot.link].origin_id);
    if (!source) {
        source = add(node.graph, 'basic/data');
        source.outputs[0].type = slot.type;
        expect(source.connect(0, node, index)).toBeTruthy();
    }
    source.setOutputData(0, value);
};
const outputs = (node) => node.outputs.map((slot, index) => node.getOutputData(index));
/** the outputs of one node with wired inputs, by position */
const calc = (type, inputs = {}, properties = {}) => {
    const node = add(new LGraph(), type, properties);
    for (const [name, value] of Object.entries(inputs)) wire(node, name, value);
    node.doExecute();
    return outputs(node);
};
const one = (...args) => calc(...args)[0];
const problem = (type, inputs, properties) => {
    const node = add(new LGraph(), type, properties);
    for (const [name, value] of Object.entries(inputs)) wire(node, name, value);
    node.doExecute();
    return [node.getOutputData(0), node.getInvalidData().map((issue) => issue.reason).join('; ')];
};

let essential = [];
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    const inventory = readInventory();
    essential = Object.keys(LiteGraph.registered_node_types).filter((type) => {
        const pack = LiteGraph.packs.packOf(type)?.id;
        return ESSENTIAL_PACKS.includes(pack?.replace('litegraph/', '')) && dispositionOf(inventory, type, pack).tier === 'essential';
    });
});
beforeEach(() => { for (const level of ['log', 'info', 'debug', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); LiteGraph.actionHistory_enabled = false; });

describe('definitions', () => {
    test('every Essential type publishes what it builds, and explains it', () => {
        expect(essential.length).toBeGreaterThan(145);
        const problems = [];
        for (const type of essential) {
            const def = LiteGraph.getNodeDefinition(type);
            problems.push(...LiteGraph.checkNodeDefinition(type).map((text) => `${type}: ${text}`));
            for (const part of ['title', 'description', 'usage']) if (!(def[part]?.length > 1)) problems.push(`${type}: no ${part}`);
            if (!def.examples.length) problems.push(`${type}: no example`);
            for (const slot of [...(def.inputs ?? []), ...(def.outputs ?? [])]) if (!slot.tooltip) problems.push(`${type}: slot "${slot.name}" has no tooltip`);
            for (const [name, info] of Object.entries(def.properties ?? {})) if (!info.description) problems.push(`${type}: property ${name} has no description`);
        }
        expect(problems).toEqual([]);
    });

    test('every worked example is true', () => {
        let checked = 0;
        const wrong = [];
        for (const type of essential) {
            for (const example of LiteGraph.getNodeDefinition(type).examples) {
                if (typeof example === 'string' || type === 'basic/jsonparse') continue; // JSON Parse needs its action
                const node = add(new LGraph(), type, example.properties);
                for (const [name, value] of Object.entries(example.inputs ?? {})) wire(node, name, structuredClone(value));
                node.doExecute();
                for (const [name, value] of Object.entries(example.outputs)) {
                    const result = node.getOutputData(node.findOutputSlot(name));
                    if (JSON.stringify(result) !== JSON.stringify(value)) wrong.push(`${type} ${name}: ${JSON.stringify(result)}`);
                }
                checked++;
            }
        }
        expect(wrong).toEqual([]);
        expect(checked).toBeGreaterThan(100);
    });
});

describe('search', () => {
    test.each([
        ['+', 'math/add'], ['-', 'math/subtract'], ['*', 'math/multiply'], ['/', 'math/divide'], ['%', 'math/modulo'], ['^', 'math/power'],
        ['==', 'math/equal'], ['!=', 'math/not_equal'], ['<', 'math/less_than'], ['<=', 'math/less_than_or_equal'], ['>', 'math/greater_than'], ['>=', 'math/greater_than_or_equal'],
        ['minimum', 'math/minimum'], ['maximum', 'math/maximum'], ['sqrt', 'math/square_root'], ['sine', 'math/sine'], ['round', 'math/round'],
        ['remap', 'math/range'], ['trim', 'string/trim'], ['lowercase', 'string/lowercase'], ['uppercase', 'string/toUpperCase'],
        ['coalesce', 'basic/coalesce'], ['debounce', 'events/debounce'], ['make list', 'list/make'], ['make object', 'objects/make'],
    ])('%s finds %s first, once', (query, type) => {
        const found = LiteGraph.nodeSearch.search(query);
        expect(found[0].type).toBe(type);
        expect(found.filter((entry) => entry.type === type)).toHaveLength(1);
    });

    test('length is found from texts and from lists', () => {
        for (const query of ['text length', 'list length']) expect(LiteGraph.nodeSearch.search(query).slice(0, 3).map((entry) => entry.type)).toContain('basic/length');
    });
});

describe('values', () => {
    test('0, false and empty text are values', () => {
        for (const value of [0, false, '']) {
            expect(calc('basic/coalesce', { 'value 1': value, 'value 2': 5 })).toEqual([value]);
            expect(calc('basic/fallback', { value, fallback: 5 })).toEqual([value, false]);
            expect(['is_defined', 'is_null', 'is_valid'].map((type) => one(`basic/${type}`, { value }))).toEqual([true, false, true]);
        }
    });

    test('null, missing and not-a-number are told apart', () => {
        const all = (value) => ['is_defined', 'is_null', 'is_valid', 'type_of'].map((type) => one(`basic/${type}`, { value }));
        expect(all(null)).toEqual([true, true, false, 'null']);
        expect(all(undefined)).toEqual([false, false, false, 'undefined']);
        expect(all(NaN)).toEqual([true, false, false, 'nan']);
        expect(all(Infinity)).toEqual([true, false, false, 'number']);
        expect(calc('basic/fallback', { value: null, fallback: 0 })).toEqual([0, true]);
        expect(one('basic/coalesce', { 'value 1': null, 'value 2': undefined })).toBeUndefined();
    });

    test('To Boolean reads words and numbers, and reports the rest', () => {
        for (const [value, result] of [[1, true], [0, false], [-1, true], [NaN, false], [' YES ', true], ['off', false], ['', false]]) expect(one('basic/to_boolean', { value })).toBe(result);
        expect(one('basic/to_boolean', { value: null })).toBeUndefined();
        for (const value of ['secret', [], {}]) {
            const [result, reason] = problem('basic/to_boolean', { value });
            expect(result).toBeUndefined();
            expect(reason).toBeTruthy();
            expect(reason).not.toContain('secret');
        }
    });

    test('JSON Stringify and JSON Parse are each other\'s opposite', () => {
        for (const value of [null, 0, '', [1, { a: null }]]) expect(JSON.parse(one('basic/json_stringify', { value }))).toEqual(value);
        const loop = {}; loop.self = loop;
        expect(problem('basic/json_stringify', { value: loop })).toEqual([undefined, 'the value cannot be written as JSON']);
        expect(problem('basic/json_stringify', { value: () => 1 })[0]).toBeUndefined();
    });

    test('Assert passes, reports once, and stops the graph on request', () => {
        const graph = new LGraph();
        const node = add(graph, 'basic/assert', { message: 'Too small' });
        node.mode = LiteGraph.ALWAYS;
        const reports = [];
        graph.events.on('invalid-data', (event) => reports.push((event.detail ?? event).reason));
        node.addOutput('valid', 'boolean'); node.addOutput('error', 'string');
        wire(node, 'value', 5);
        wire(node, 'condition', true);
        const step = (condition) => { wire(node, 'condition', condition); node.doExecute(); return outputs(node); };
        expect(step(true)).toEqual([5, true, '']);
        expect([step(false), step(false)]).toEqual([[undefined, false, 'Too small'], [undefined, false, 'Too small']]);
        expect(reports).toEqual(['Too small']);
        expect(step(true)).toEqual([5, true, '']);
        node.setProperty('on_invalid', 'stop');
        graph.start(1000);
        try { step(false); } catch { /* unwinds a direct call */ }
        expect(node.getInvalidDataPolicy()).toBe('stop');
        graph.stop();
    });
});

describe('arithmetic and comparisons', () => {
    test('the fixed operations agree with Operation', () => {
        for (const [type, OP] of [['add', '+'], ['subtract', '-'], ['multiply', '*'], ['divide', '/'], ['modulo', '%'], ['power', '^'], ['minimum', 'min'], ['maximum', 'max']]) {
            for (const [A, B] of [[6, 7], [-2.5, 4], [0, 5], [5, 0], [0, 0], [-7, 3], [Infinity, 1]]) {
                expect([type, A, B, one(`math/${type}`, { A, B })]).toEqual([type, A, B, one('math/operation', { A, B }, { OP })]);
            }
        }
    });

    test('defaults leave the other operand unchanged', () => {
        for (const type of ['add', 'subtract', 'multiply', 'divide', 'power']) expect([type, one(`math/${type}`, { A: 6 })]).toEqual([type, 6]);
    });

    test('a wire wins even with 0, and the saved value returns after reopening', () => {
        const graph = new LGraph();
        const node = add(graph, 'math/add', { A: 6, B: 7 });
        const value = (at) => { at.doExecute(); return at.getOutputData(0); };
        expect(value(node)).toBe(13);
        wire(node, 'B', 0);
        expect([value(node), node.properties.B]).toEqual([6, 7]);
        wire(node, 'B', null);
        expect(value(node)).toBeUndefined();
        const again = reopen(graph).getNodeById(node.id);
        again.disconnectInput(1);
        expect(value(again)).toBe(13);
        expect(problem('math/add', { A: '6' })).toEqual([undefined, 'expected number, got string']);
    });

    test('rounding, roots, ranges', () => {
        expect([2.5, -2.5, 2.4].map((value) => one('math/round', { value }))).toEqual([3, -2, 2]);
        expect([one('math/round', { value: 1234.567, decimals: 2 }), one('math/round', { value: 1e308, decimals: 15 })]).toEqual([1234.57, 1e308]);
        expect([-2.9, 2.1].map((value) => one('math/ceiling', { value }))).toEqual([-2, 3]);
        expect(problem('math/square_root', { value: -1 })).toEqual([undefined, 'a negative number has no square root']);
        expect(problem('math/normalize', { value: 5, min: 2, max: 2 })).toEqual([undefined, 'min and max are equal']);
        expect([one('math/normalize', { value: 5, min: 10, max: 0 }), one('math/normalize', { value: 20, min: 0, max: 10 })]).toEqual([0.5, 2]);
        for (const [value, inside] of [[0, true], [10, true], [-1, false], [11, false]]) {
            expect(one('math/in_range', { value, min: 0, max: 10 })).toBe(inside);
            expect(one('math/in_range', { value, min: 10, max: 0 })).toBe(inside);
        }
        expect(one('math/sine', { value: Math.PI / 2 })).toBeCloseTo(1);
    });

    test('comparisons', () => {
        const table = [['equal', [false, true, false]], ['not_equal', [true, false, true]], ['less_than', [true, false, false]], ['less_than_or_equal', [true, true, false]], ['greater_than', [false, false, true]], ['greater_than_or_equal', [false, true, true]]];
        for (const [type, expected] of table) expect([type, [-1, 0, 1].map((A) => one(`math/${type}`, { A }))]).toEqual([type, expected]);
    });
});

test('logic: truth tables and empty lists', () => {
    const pairs = [[false, false], [false, true], [true, false], [true, true]];
    expect(pairs.map(([a, b]) => one('logic/xor', { a, b }))).toEqual([false, true, true, false]);
    expect(one('logic/xor', { a: true })).toBe(true);
    expect([[], [1, 'x'], [1, 0], [0, null, '']].map((list) => [one('logic/all', { list }), one('logic/any', { list })])).toEqual([[true, false], [true, true], [false, true], [false, false]]);
});

describe('text', () => {
    test('split and join keep empty fields, Unicode and literal separators', () => {
        for (const [text, separator] of [['a,,b,', ','], ['é·ü·👍', '·'], ['a.b.c', '.'], ['1$&2', '$&']]) {
            expect(one('string/join', { list: one('string/split', { str: text, separator }), separator })).toBe(text);
        }
        expect(one('string/join', { list: ['a', null, 0, { b: 1 }], separator: '|' })).toBe('a||0|{"b":1}');
        expect(one('string/join', { list: ['a', 'b'], separator: '' })).toBe('ab');
    });

    test('replace is literal, for all or the first match', () => {
        expect(one('string/replace', { text: 'a.b.c', find: '.', with: '$&' })).toBe('a$&b$&c');
        expect(one('string/replace', { text: 'a.b.c', find: '.', with: '-', all: false })).toBe('a-b.c');
        expect(one('string/replace', { text: 'abc', find: '', with: '-' })).toBe('abc');
    });

    test('a list of texts changes one by one, and the list itself stays', () => {
        const list = [' Ada ', 'BO'];
        expect([one('string/trim', { text: list }), one('string/lowercase', { text: list })]).toEqual([['Ada', 'BO'], [' ada ', 'bo']]);
        expect(list).toEqual([' Ada ', 'BO']);
        expect(problem('string/trim', { text: ['a', 5] })).toEqual([undefined, 'an item of the list is not text']);
        expect(one('string/trim', { text: ' a ' }, { side: 'end' })).toBe(' a');
    });

    test('slices, positions and tests', () => {
        for (const [start, length, result] of [[0, -1, 'hello'], [1, 3, 'ell'], [-3, -1, 'llo'], [-9, 2, 'he'], [9, 1, ''], [1, 0, '']]) expect(one('string/slice', { text: 'hello', start, length })).toBe(result);
        expect([one('string/index_of', { text: '👍a', find: 'a' }), one('string/index_of', { text: 'a', find: 'b' })]).toEqual([2, -1]);
        expect([one('string/starts_with', { text: 'Ada', find: 'a' }), one('string/ends_with', { text: 'Ada', find: 'a' })]).toEqual([false, true]);
    });

    test('Format fills names, positions and paths', () => {
        const format = (values, template, missing = 'keep') => one('string/format', { values, template }, { missing });
        expect(format({ name: 'Ada', at: { city: 'Rome' }, zero: 0 }, '{name} {at.city} {zero} {{x}} {nope}')).toBe('Ada Rome 0 {x} {nope}');
        expect(format({ name: null }, '<{name}>', 'empty')).toBe('<>');
        expect([format(['a', 'b'], '{1}{0}'), format(5, '{value}!'), format({}, '{constructor}{__proto__}', 'empty')]).toEqual(['ba', '5!', '']);
    });
});

describe('lists', () => {
    test('return new lists', () => {
        const list = [3, 1, 2];
        for (const [type, inputs] of [['insert', { value: 9 }], ['remove_at', {}], ['slice', {}], ['reverse', {}], ['sort', {}], ['filter_by_field', { value: 1 }], ['concat', null]]) {
            const result = one(`list/${type}`, inputs ? { list, ...inputs } : { 'list 1': list });
            expect(result).not.toBe(list);
            expect(list).toEqual([3, 1, 2]);
        }
    });

    test('positions inside, at the ends and outside', () => {
        const list = ['a', 'b', 'c'];
        for (const [index, result] of [[0, 'xabc'], [-1, 'abcx'], [-2, 'abxc'], [1, 'axbc'], [99, 'abcx'], [-99, 'xabc']]) expect(one('list/insert', { list, value: 'x', index }).join('')).toBe(result);
        for (const [index, result, removed] of [[0, 'bc', 'a'], [-1, 'ab', 'c'], [3, 'abc', undefined], [-4, 'abc', undefined]]) {
            const [rest, gone] = calc('list/remove_at', { list, index });
            expect([rest.join(''), gone]).toEqual([result, removed]);
        }
        for (const [start, length, result] of [[0, -1, 'abc'], [-2, 1, 'b'], [5, -1, ''], [0, 2, 'ab']]) expect(one('list/slice', { list, start, length }).join('')).toBe(result);
        expect([one('list/first', { list }), one('list/last', { list }), one('list/first', { list: [] }), one('list/last', { list: [] })]).toEqual(['a', 'c', undefined, undefined]);
    });

    test('sort by number, by text and by field, with missing values last', () => {
        const sort = (list, more = {}, compare = 'auto') => one('list/sort', { list, ...more }, { compare });
        expect([sort([10, 9, 1]), sort(['10', '9', '1']), sort(['10', '9', 'x'], {}, 'number'), sort([10, 9], {}, 'text')]).toEqual([[1, 9, 10], ['1', '10', '9'], ['9', '10', 'x'], [10, 9]]);
        expect(sort([2, null, 1, NaN], { order: 'descending' })).toEqual([2, 1, null, NaN]);
        const rows = [{ n: 'b', p: { v: 1 } }, { n: 'a', p: { v: 1 } }, { n: 'c' }, { n: 'd', p: { v: 0 } }];
        expect(sort(rows, { field: 'p.v' }).map((row) => row.n).join('')).toBe('dbac');
        expect(sort(rows, { field: 'p.v', order: 'descending' }).map((row) => row.n).join('')).toBe('badc');
        expect(problem('list/sort', { list: [1], order: 'up' })[0]).toBeUndefined();
    });

    test('filter by field, with typed values and missing fields', () => {
        const rows = [{ n: 5, on: true }, { n: 10, on: false }, { t: 'Ada' }, { n: null }];
        const filter = (field, operator, value) => one('list/filter_by_field', { list: rows, field, operator }, { value }).map((row) => rows.indexOf(row)).join('');
        expect([filter('n', '>', '5'), filter('n', '==', '5'), filter('n', '!=', '5'), filter('on', '==', 'false'), filter('t', 'contains', 'da')]).toEqual(['1', '0', '13', '1', '2']);
        expect([filter('n', 'exists', ''), filter('n', 'is missing', ''), filter('n', '>', ''), filter('toString', 'exists', '')]).toEqual(['013', '2', '', '']);
        expect(one('list/filter_by_field', { list: [1, 5, 9], operator: '>=', value: 5 })).toEqual([5, 9]);
        expect(problem('list/filter_by_field', { list: rows, operator: '~' })).toEqual([undefined, 'the operator is unknown']);
        expect(one('list/pluck_field', { list: rows, field: 'n' })).toEqual([5, 10, null, null]);
    });

    test('search uses the exact value', () => {
        expect([one('list/includes', { list: [1, NaN], value: '1' }), one('list/includes', { list: [NaN], value: NaN }), one('list/index_of', { list: ['a'], value: 'b' })]).toEqual([false, true, -1]);
    });
});

describe('growing inputs', () => {
    const names = (node) => node.inputs.map((slot) => slot.name);

    test('Make List grows, skips the free input, and shrinks', () => {
        const graph = new LGraph();
        const node = add(graph, 'list/make');
        const value = (at) => { at.doExecute(); return at.getOutputData(0); };
        expect(value(node)).toEqual([]);
        wire(node, 'item 1', 'a');
        wire(node, 'item 2', undefined);
        wire(node, 'item 3', 0);
        expect([names(node).length, value(node)]).toEqual([4, ['a', null, 0]]);
        const again = reopen(graph).getNodeById(node.id);
        expect(names(again)).toEqual(names(node));
        node.disconnectInput(2);
        node.disconnectInput(1);
        expect(names(node)).toEqual(['item 1', 'item 2']);
        node.disconnectInput(0);
        expect(names(node)).toEqual(['item 1', 'item 2']);
    });

    test('replacing a wire keeps the inputs, and one undo takes back a wire with its new input', () => {
        LiteGraph.actionHistory_enabled = true;
        const graph = new LGraph();
        const node = add(graph, 'list/concat');
        const lists = [0, 1, 2].map(() => add(graph, 'basic/array'));
        graph.onGraphChanged({ action: 'start', doSave: true });
        lists[0].connect(0, node, 0);
        lists[1].connect(0, node, 1);
        expect(names(node)).toHaveLength(3);
        lists[2].connect(0, node, 1);
        expect(names(node)).toHaveLength(3);
        graph.actionHistoryBack();
        graph.actionHistoryBack();
        expect(names(graph.getNodeById(node.id))).toHaveLength(2);
    });

    test('a pasted copy keeps every wire between the copied nodes', () => {
        const graph = new LGraph();
        const node = add(graph, 'list/make');
        const sources = ['a', 'b', 'c'].map((value) => add(graph, 'basic/string', { value }));
        sources.forEach((source, index) => source.connect(0, node, index));
        const copies = new Map([node, ...sources].map((original) => [original, graph.add(original.clone())]));
        sources.forEach((source, index) => copies.get(source).connect(0, copies.get(node), index));
        const copy = copies.get(node);
        expect(copy.inputs.map((slot) => slot.link != null)).toEqual([true, true, true, false]);
    });
});

describe('objects', () => {
    test('Make Object follows its field names and keeps their wires', () => {
        const graph = new LGraph();
        const node = add(graph, 'objects/make', { fields: 'name, age' });
        wire(node, 'name', 'Ada');
        wire(node, 'age', 36);
        const value = (at) => { at.doExecute(); return at.getOutputData(0); };
        expect(value(node)).toEqual({ name: 'Ada', age: 36 });
        node.setProperty('fields', 'name, years, city');
        expect(value(node)).toEqual({ name: 'Ada', years: 36 });
        const again = reopen(graph).getNodeById(node.id);
        expect(again.inputs.map((slot) => [slot.name, slot.link != null])).toEqual([['name', true], ['years', true], ['city', false]]);
        node.setProperty('fields', 'years');
        expect([value(node), node.inputs.length]).toEqual([{ years: 36 }, 1]);
        node.setProperty('fields', '__proto__');
        expect(Object.keys(value(node))).toEqual(['__proto__']);
        expect(Object.getPrototypeOf(value(node))).toBe(Object.prototype);
    });

    test('own fields only, and new objects', () => {
        const object = { a: 1, b: { c: [{ d: null }] } };
        expect(['a', 'toString', ''].map((key) => one('objects/has_key', { object, key }))).toEqual([true, false, false]);
        expect([one('objects/values', { object: { a: 1, b: 2 } }), one('objects/remove_key', { object, key: 'b' })]).toEqual([[1, 2], { a: 1 }]);
        expect(Object.keys(object)).toEqual(['a', 'b']);
        const path = (text) => calc('objects/get_path', { data: object, path: text });
        expect([path('b.c[0].d'), path('b.c[1].d'), path('constructor.name'), path('b.c.length')]).toEqual([[null, true], [undefined, false], [undefined, false], [1, true]]);
        expect(path('')[0]).toBe(object);
    });
});

describe('events', () => {
    /** a graph where `record(output)` lists what an event output sent, with the other outputs at that moment */
    const setup = (type, properties) => {
        const graph = new LGraph();
        const node = add(graph, type, properties);
        const sent = [];
        const target = graph.add(LiteGraph.createNode('events/log'));
        target.onAction = (_action, param) => sent.push([param, ...outputs(node).slice(1)]);
        node.connect(0, target, 0);
        const step = (seconds = 0.1) => { graph.elapsed_time = seconds; node.doExecute(); };
        return { graph, node, sent, step };
    };

    test('On Change: baseline, change, reset, and the value before the event', () => {
        const { node, sent, step } = setup('events/change');
        for (const value of [1, 1, 2, undefined, 2, NaN, NaN, 0]) { wire(node, 'value', value); step(); }
        expect(sent).toEqual([[2, 2, 1], [NaN, NaN, 2], [0, 0, NaN]]);
        node.actionDo('reset'); step();
        expect(sent).toHaveLength(3);
        const first = setup('events/change', { emit_first: true });
        wire(first.node, 'value', 5); first.step(); first.step();
        expect(first.sent).toEqual([[5, 5, undefined]]);
    });

    test('edges fire once per crossing, never for the starting value', () => {
        for (const [type, count] of [['events/rising_edge', 1], ['events/falling_edge', 2]]) {
            const { node, sent, step } = setup(type);
            for (const value of [true, true, false, false, true, 0]) { wire(node, 'condition', value); step(); }
            expect([type, sent.length]).toEqual([type, count]);
        }
    });

    test('Toggle State: its own state per node, set before the event', () => {
        const { graph, node, sent } = setup('events/toggle_state');
        const other = add(graph, 'events/toggle_state', { initial: true });
        for (const action of ['toggle', 'on', 'off', 'off', 'toggle']) node.actionDo(action);
        expect(sent).toEqual([[true, true], [false, false], [true, true]]);
        other.doExecute();
        expect(other.getOutputData(1)).toBe(true);
        expect(JSON.stringify(graph.serialize())).not.toContain('_state":');
    });

    test('Previous Value is one step behind', () => {
        const node = add(new LGraph(), 'events/previous_value');
        const seen = [1, 2, 3].map((value) => { wire(node, 'value', value); node.doExecute(); return node.getOutputData(0); });
        expect(seen).toEqual([undefined, 1, 2]);
    });

    test('Debounce passes the last event after the quiet time; cancel and stop drop it', () => {
        const { node, sent, step } = setup('events/debounce', { delay_ms: 250 });
        node.actionDo('event', 'a'); step(); step();
        node.actionDo('event', 'b'); step(); step();
        expect(sent).toEqual([]);
        step(); step();
        expect(sent.map(([param]) => param)).toEqual(['b']);
        node.actionDo('event', 'c'); node.actionDo('cancel'); step(1);
        node.actionDo('event', 'd'); node.onStop(); step(1);
        expect(sent).toHaveLength(1);
        const [again] = reopen(node.graph)._nodes;
        expect(again.properties.delay_ms).toBe(250);
    });

    test('Throttle passes the first event, and with trailing the last one', () => {
        const run = (properties) => {
            const { node, sent, step } = setup('events/throttle', { interval_ms: 250, ...properties });
            for (const param of ['a', 'b', 'c']) node.actionDo('event', param);
            step(); step(); step();
            node.actionDo('event', 'd');
            node.actionDo('reset');
            node.actionDo('event', 'e');
            return sent.map(([param]) => param).join('');
        };
        expect([run({}), run({ trailing: true })]).toEqual(['ade', 'ace']);
    });

    test('a new run starts fresh', () => {
        for (const type of ['events/change', 'events/rising_edge', 'events/toggle_state', 'events/previous_value']) {
            const { graph, node, sent, step } = setup(type);
            if (type === 'events/toggle_state') node.actionDo('on');
            else { wire(node, node.inputs[0].name, 0); step(); }
            const before = sent.length;
            graph.sendEventToAllNodes('onStart');
            if (type !== 'events/toggle_state') { wire(node, node.inputs[0].name, 1); }
            step();
            expect([type, type === 'events/previous_value' ? node.getOutputData(0) : sent.length]).toEqual([type, type === 'events/previous_value' ? undefined : before]);
        }
    });

    test('in every execution model a change reaches its target', () => {
        for (const { name } of LiteGraph.listExecutionModels()) {
            const graph = new LGraph();
            graph.executionModel = name;
            const source = add(graph, 'basic/const'), change = add(graph, 'events/change'), counter = add(graph, 'events/counter');
            source.connect(0, change, 0);
            change.connect(0, counter, 0);
            graph.applyExecutionModelModes?.();
            for (const value of [1, 2, 3]) { source.setProperty('value', value); graph.runStep(); }
            graph.runStep();
            expect([name, counter.num]).toEqual([name, 2]);
        }
    });
});

describe('controls added to older nodes', () => {
    test.each([
        ['math/lerp', ['A', 'B'], { f: 0.25 }, ['f']],
        ['math/range', ['in'], { in_min: 0, in_max: 10, out_min: 5, out_max: 6 }, ['in_min', 'in_max', 'out_min', 'out_max']],
        ['math/rand', [], { min: 2, max: 3 }, ['min', 'max']],
        ['math/scale', ['in'], { factor: 3 }, ['factor']],
        ['string/toFixed', ['a'], { precision: 2 }, ['precision']],
        ['string/split', ['str', 'separator'], { separator: ';' }, ['separator']],
        ['basic/array[]', ['array', 'index'], { index: 1 }, ['index']],
        ['basic/table[][]', ['table', 'row', 'col'], { row: 1, column: 2 }, ['row', 'col']],
    ])('%s: a saved node keeps its layout; a new one shows its settings', (type, inputs, properties, controls) => {
        const graph = new LGraph();
        const node = add(graph, type, properties);
        expect(controls.map((name) => !!node.getWidgetFromSlot(node.inputs[node.findInputSlot(name)]))).toEqual(controls.map(() => true));
        const data = json(graph.serialize());
        const [saved] = data.nodes;
        saved.inputs = inputs.map((name) => ({ name, type: node.inputs[node.findInputSlot(name)].type, link: null }));
        saved.size = [90, 30];
        delete saved.widgets_values;
        let old = new LGraph(data).getNodeById(node.id);
        for (let round = 0; round < 2; round++) {
            expect([old.inputs.map((slot) => slot.name), old.widgets ?? [], Array.from(old.size)]).toEqual([inputs, [], [90, 30]]);
            expect(old.properties).toMatchObject(properties);
            old = reopen(old.graph).getNodeById(node.id);
        }
        // and a new node keeps its controls through a round trip
        const again = reopen(graph).getNodeById(node.id);
        expect(again.widgets.map((widget) => widget.value)).toEqual(node.widgets.map((widget) => widget.value));
        expect(again.inputs).toHaveLength(node.inputs.length);
    });
});
