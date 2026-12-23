import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { NodeSearch } from '../src/nodesearch.js';
import '../src/nodes/base.js';
import '../src/nodes/math.js';

/** One rule for what editors offer (nodeSearch.offering), presets, and the Number node (node baseline, phase 7). */

const register = (type, def = {}, statics = {}) => {
    class Offered { static def = { display_name: type, description: 'x', ...def }; }
    LiteGraph.registerNodeType(type, Object.assign(Offered, statics));
};
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.registerCapability('offer-device', { probe: () => false });
    register('offer/plain');
    register('offer/hidden', { hidden: true });
    register('offer/old', { deprecated: true });
    register('offer/device', { capabilities: ['offer-device'] });
    register('offer/shader', {}, { filter: 'offer-filter' });
});
beforeEach(() => { for (const level of ['log', 'info', 'debug', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => { LiteGraph.settings.reset('LiteGraph.Search.ShowUnsupported'); jest.restoreAllMocks(); });

const TYPES = ['plain', 'hidden', 'old', 'device', 'shader'].map((name) => `offer/${name}`);
const offered = (context) => TYPES.filter(LiteGraph.nodeSearch.offering(context)).map((type) => type.slice(6));

test('hidden, deprecated, unsupported and foreign types are not offered; a query or a setting lifts it', () => {
    const graph = new LGraph();
    expect(offered({ graph })).toEqual(['plain']);
    expect(offered({ graph, query: NodeSearch.parseQuery('is:deprecated') })).toEqual(['plain', 'old']);
    expect(offered({ graph, query: NodeSearch.parseQuery('is:unsupported') })).toEqual(['plain', 'device']);
    expect(offered({ graph, query: NodeSearch.parseQuery('is:all') })).toEqual(['plain', 'old', 'device']);
    LiteGraph.settings.set('LiteGraph.Search.ShowUnsupported', true);
    expect(offered({ graph })).toEqual(['plain', 'device']);
    graph.filter = 'offer-filter';
    expect(offered({ graph })).toEqual(['shader']);
    expect(offered({ graph, anyGraph: true })).toEqual(['plain', 'device', 'shader']);
    expect(LiteGraph.nodeSearch.offers('offer/unknown', { graph })).toBe(false);
});

test('the palette follows the same rule, browsing and searching', () => {
    const graph = new LGraph();
    const list = (query) => LiteGraph.palette.list({ graph, query }).map((def) => def.type).filter((type) => type.startsWith('offer/')).sort();
    expect(list()).toEqual(['offer/plain']);
    expect(list('offer')).toEqual(['offer/plain']);
    expect(list('offer is:unsupported')).toEqual(['offer/device']);
});

describe('Number', () => {
    const control = (node) => node.widgets[0].options;

    test('a new one is signed; unsigned keeps it at 0 or above and gives the limit back', () => {
        const node = LiteGraph.createNode('basic/const');
        expect(control(node).min).toBeLessThan(0);
        node.setProperty('value', -5);
        node.onExecute();
        expect(node.getOutputData(0)).toBe(-5);
        node.setProperty('unsigned', true);
        expect([node.properties.value, node.widgets[0].value, control(node).min]).toEqual([0, 0, 0]);
        node.setProperty('value', -3);
        expect(node.properties.value).toBe(0);
        node.setProperty('min', -10);
        expect(control(node).min).toBe(0);
        node.setProperty('unsigned', false);
        expect(control(node).min).toBe(-10);
        node.setProperty('value', -3);
        expect(node.properties.value).toBe(-3);
    });

    test('saved graphs keep their limit; unsigned survives saving', () => {
        const load = (properties) => { const graph = new LGraph(); graph.configure({ nodes: [{ id: 1, type: 'basic/const', properties }], links: [] }); return graph.getNodeById(1); };
        const old = load({ value: 4, precision: 2, step: 1, min: 0, max: 10 });
        expect([old.properties.value, control(old).min, control(old).max, control(old).precision]).toEqual([4, 0, 10, 2]);
        const again = load(JSON.parse(JSON.stringify(load({ value: 7, unsigned: true }).serialize())).properties);
        expect([again.properties.value, control(again).min]).toEqual([7, 0]);
    });

    test.each([['Integer', { precision: 0, unsigned: false }], ['Unsigned Number', { precision: 12, unsigned: true }], ['Unsigned Integer', { precision: 0, unsigned: true }]])('search offers %s, ready to use', (title, expected) => {
        const found = LiteGraph.nodeSearch.search(title, { providers: true })[0];
        expect([found.type, found.def.title]).toEqual(['basic/const', title]);
        const node = LiteGraph.nodeSearch.resolveItem(found.id, {}).provider.create(found.item);
        expect(node.properties).toMatchObject(expected);
        expect(node.title).toBe(title);
        expect(control(node)).toMatchObject({ precision: expected.precision, min: expected.unsigned ? 0 : -Number.MAX_SAFE_INTEGER });
    });
});
