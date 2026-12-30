import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import '../src/nodes/base.js';
import '../src/nodes/math.js';

// Host runtime contract B5: pack flavours (agents/plans/2026-12-07-host-runtime-contract.md)
class One { constructor() { this.addOutput('v', 'number'); } }
One.title = 'Flavour one';
class Two { constructor() { this.addOutput('v', 'number'); } }
Two.title = 'Flavour two';
class Loose { constructor() { this.addOutput('v', 'number'); } }
Loose.title = 'Flavour loose';

const disposers = [];
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.packs.register({ id: 'flv-a', version: '1.0.0', title: 'Flavour A' }, () => LiteGraph.registerNodeType('flv/a/one', One));
    LiteGraph.packs.register({ id: 'flv-b', version: '1.0.0', title: 'Flavour B' }, () => LiteGraph.registerNodeType('flv/b/two', Two));
    LiteGraph.registerNodeType('flv/loose', Loose);
});
beforeEach(() => { for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => {
    jest.restoreAllMocks();
    LiteGraph.settings.reset('LiteGraph.Packs.Flavor');
    LiteGraph.settings.reset('LiteGraph.Packs.Tunings');
    LiteGraph.packs.setDefaultFlavor(null);
    while (disposers.length) disposers.pop()();
});

const onlyA = () => {
    disposers.push(LiteGraph.packs.registerFlavor({ id: 'only-a', title: 'Only A', packs: ['flv-a', 'litegraph/'] }));
    LiteGraph.packs.setDefaultFlavor('only-a');
};
const listed = (options) => LiteGraph.palette.list(options).map((def) => def.type);
const searched = (text) => LiteGraph.nodeSearch.search(text).map(({ def }) => def.type);

describe('pack flavours', () => {
    test('the default flavour offers every pack, as before', () => {
        expect(LiteGraph.packs.activeFlavor().id).toBe('all');
        expect(listed()).toEqual(expect.arrayContaining(['flv/a/one', 'flv/b/two', 'flv/loose', 'math/operation']));
        expect(LiteGraph.packs.listFlavors().map((flavor) => flavor.id)).toEqual(expect.arrayContaining(['all', 'scripting', 'media', 'web']));
    });

    test('a host flavour leaves packs out of the palette and the search box; they still load and run', () => {
        onlyA();
        expect(LiteGraph.packs.activeFlavor().id).toBe('only-a');
        expect(listed()).toEqual(expect.arrayContaining(['flv/a/one', 'flv/loose', 'math/operation']));
        expect(listed()).not.toContain('flv/b/two');
        expect(searched('flavour two')).not.toContain('flv/b/two');
        expect(listed({ query: 'flavour two' })).not.toContain('flv/b/two');
        // is:all lifts the filter in both
        expect(searched('flavour two is:all')).toContain('flv/b/two');
        expect(listed({ query: 'flavour two is:all' })).toContain('flv/b/two');
        // a type without a pack is always offered
        expect(LiteGraph.packs.offersType('flv/loose')).toBe(true);

        const graph = new LGraph();
        graph.configure({ nodes: [{ id: 1, type: 'flv/b/two', pos: [0, 0], size: [100, 40], flags: {}, order: 0, mode: 0, outputs: [{ name: 'v', type: 'number', links: null }] }], links: [] });
        expect(graph.getNodeById(1)).toBeInstanceOf(Two);
    });

    test('the user\'s flavour wins over the host default; an unknown one falls back to it', () => {
        onlyA();
        LiteGraph.settings.set('LiteGraph.Packs.Flavor', 'all');
        expect(listed()).toContain('flv/b/two');
        LiteGraph.settings.set('LiteGraph.Packs.Flavor', 'gone');
        expect(LiteGraph.packs.activeFlavor().id).toBe('only-a');
    });

    test('tunings turn single packs on or off over the flavour', () => {
        onlyA();
        const changes = jest.fn();
        disposers.push(LiteGraph.packs.subscribeOffers(changes));
        LiteGraph.packs.setOffered('flv-b', true);
        expect(listed()).toContain('flv/b/two');
        expect(LiteGraph.packs.describeOffers().find((offer) => offer.id === 'flv-b')).toMatchObject({ title: 'Flavour B', types: 1, inFlavor: false, tuned: true, offered: true });
        LiteGraph.packs.setOffered('flv-a', false);
        expect(listed()).not.toContain('flv/a/one');
        // back to what the flavour says: no tuning is stored
        LiteGraph.packs.setOffered('flv-a', true);
        LiteGraph.packs.setOffered('flv-b', null);
        expect(LiteGraph.settings.get('LiteGraph.Packs.Tunings')).toEqual({});
        expect(changes).toHaveBeenCalledTimes(4);
    });

    test('the Add Node menu offers the flavour\'s packs only', () => {
        const menus = [];
        jest.spyOn(LiteGraph, 'ContextMenu').mockImplementation((entries) => { menus.push(entries); });
        LGraphCanvas.active_canvas = { graph: new LGraph(), filter: null, getCanvasWindow: () => ({}) };
        const open = (path) => {
            menus.length = 0;
            LGraphCanvas.onMenuAdd(null, {}, {}, null);
            let entries = menus.at(-1);
            for (const step of path) {
                entries.find((entry) => entry.content === step).callback(entries.find((entry) => entry.content === step), null, null, null);
                entries = menus.at(-1);
            }
            return entries.map((entry) => entry.content);
        };
        expect(open(['flv'])).toEqual(expect.arrayContaining(['a', 'b']));
        onlyA();
        expect(open(['flv'])).toEqual(['a', 'Flavour loose']);
        expect(open([])).toContain('math');
        disposers.push(LiteGraph.packs.registerFlavor({ id: 'only-b', packs: ['flv-b'] }));
        LiteGraph.settings.set('LiteGraph.Packs.Flavor', 'only-b');
        expect(open([])).not.toContain('math');
    });

    test('flavours are checked when registered', () => {
        expect(() => LiteGraph.packs.registerFlavor({ id: 'bad id!', packs: ['*'] })).toThrow(TypeError);
        expect(() => LiteGraph.packs.registerFlavor({ id: 'empty', packs: [] })).toThrow(TypeError);
        expect(() => LiteGraph.packs.setDefaultFlavor('never-registered')).toThrow(/no flavor/);
    });
});
