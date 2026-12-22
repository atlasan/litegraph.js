import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import '../src/extensions/reroutes.js';

/**
 * Drawing quality levels (`LiteGraph.Canvas.Quality`): choosing a level sets the visual options it
 * covers once; balanced is the defaults; each option stays tunable; extensions add their options.
 */
const QUALITY = 'LiteGraph.Canvas.Quality';
const IDS = [QUALITY, 'LiteGraph.Canvas.LinkStyles', 'LiteGraph.Canvas.ValueTypeColors', 'LiteGraph.Canvas.ConnectedValues',
    'LiteGraph.Canvas.OverviewNodeType', 'LiteGraph.Group.TitleOverlay', 'LiteGraph.Canvas.Reroute.LinkMarkers',
    'LiteGraph.Canvas.Reroute.Shape', 'LiteGraph.Canvas.Reroute.Tangents', 'LiteGraph.Canvas.Reroute.ChainHover', 'LiteGraph.Canvas.Reroute.Nub', 'test.quality.option'];
let removeTest = null;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
});
beforeEach(() => jest.spyOn(console, 'info').mockImplementation(() => {}));
afterEach(() => {
    removeTest?.(); removeTest = null;
    for (const id of IDS) if (LiteGraph.settings.has(id)) LiteGraph.settings.reset(id);
    jest.restoreAllMocks();
});
const get = (id) => LiteGraph.settings.get(id);

test('balanced is the defaults; low and high set the core and reroute options once', () => {
    expect(get(QUALITY)).toBe('balanced');
    expect(get('LiteGraph.Canvas.LinkStyles')).toEqual(['labelled']);
    LiteGraph.settings.set(QUALITY, 'low');
    expect(get('LiteGraph.Canvas.LinkStyles')).toEqual([]);
    expect(get('LiteGraph.Canvas.ValueTypeColors')).toBe(false);
    expect(get('LiteGraph.Canvas.Reroute.Shape')).toBe('dot');
    expect(get('LiteGraph.Canvas.Reroute.Tangents')).toBe('horizontal');
    LiteGraph.settings.set(QUALITY, 'high');
    expect(get('LiteGraph.Canvas.LinkStyles')).toEqual(['labelled', 'dim-by-type', 'spotlight']);
    expect(get('LiteGraph.Canvas.OverviewNodeType')).toBe(true);
    expect(get('LiteGraph.Canvas.Reroute.Shape')).toBe('ring');
    LiteGraph.settings.set(QUALITY, 'balanced');
    for (const id of IDS.slice(1, 11)) {
        const def = LiteGraph.settings.getDefinition(id);
        expect(get(id)).toEqual(typeof def.default === 'function' ? def.default() : def.default);
    }
});

test('each option stays tunable after a level, and a settings file can set the level', () => {
    LiteGraph.settings.set(QUALITY, 'low');
    LiteGraph.settings.set('LiteGraph.Canvas.Reroute.Shape', 'ring');
    expect(get('LiteGraph.Canvas.Reroute.Shape')).toBe('ring');
    expect(get(QUALITY)).toBe('low');
    LiteGraph.settings.reset(QUALITY);
    const result = LiteGraph.settings.load(JSON.stringify({ litegraph_settings: 1, values: { [QUALITY]: 'high' } }), { strict: true });
    expect(result.refused).toEqual([]);
    expect(get('LiteGraph.Canvas.LinkStyles')).toContain('spotlight');
});

test('options added while a level is chosen take it unless already changed; the disposer removes them', () => {
    LiteGraph.settings.define({ id: 'test.quality.option', name: 'test', type: 'boolean', default: true });
    LiteGraph.settings.set(QUALITY, 'low');
    removeTest = LiteGraph.addQualityOptions({ 'test.quality.option': { low: false, high: true } });
    expect(get('test.quality.option')).toBe(false);
    removeTest();
    removeTest = null;
    LiteGraph.settings.set('test.quality.option', true);
    LiteGraph.settings.set(QUALITY, 'balanced');
    LiteGraph.settings.set(QUALITY, 'low');
    expect(get('test.quality.option')).toBe(true); // no longer a quality option
});
