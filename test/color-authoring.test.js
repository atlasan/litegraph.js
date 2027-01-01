import { readFileSync } from 'node:fs';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/graphics.js';

beforeAll(() => LiteGraph.initialize());

function createPalette(stops) {
    const graph = new LGraph();
    const source = graph.add(new LGraphNode());
    source.addOutput('value', 'number');
    let factor;
    source.onExecute = () => source.setOutputData(0, factor);
    const palette = graph.add(LiteGraph.createNode('color/palette'));
    palette.mode = LiteGraph.ALWAYS; // nothing reads the outputs here; a new Palette is On Request
    source.connect(0, palette, 0);
    for (const [index, name] of ['colorA', 'colorB', 'colorC', 'colorD'].entries()) {
        palette.setProperty(name, stops[index] ?? null);
    }
    return {
        palette,
        sample(value) {
            factor = value;
            graph.runStep(1);
            return [palette.getOutputData(0), palette.getOutputData(1)];
        },
    };
}

test('Palette keeps legacy slots, defaults and execution mode when reopening', () => {
    const url = new URL('../apps/editor/examples/wip_testing/allNodes_250219.JSON', import.meta.url);
    const saved = JSON.parse(readFileSync(url, 'utf8')).nodes.find(node => node.type === 'color/palette');
    const graph = new LGraph();
    graph.configure({ nodes: [saved], links: [] });
    const palette = graph.getNodeById(saved.id);
    const reopened = palette.serialize();
    for (const field of ['type', 'mode', 'properties', 'inputs', 'outputs']) {
        expect(reopened[field]).toEqual(saved[field]);
    }
    graph.runStep(1);
    expect(palette.getOutputData(0)).toEqual([68 / 255, 212.5 / 255, 212.5 / 255]);
    expect(palette.getOutputData(1)).toBe('rgba(68,213,213,1.0)');
});

test('A new Palette runs when a node reads it', () => {
    const graph = new LGraph();
    const palette = graph.add(LiteGraph.createNode('color/palette'));
    palette.setProperty('colorA', '#00ff00');
    for (const name of ['colorB', 'colorC', 'colorD']) palette.setProperty(name, null);
    const reader = graph.add(new LGraphNode());
    reader.addInput('color', 'color');
    let seen;
    reader.onExecute = () => { seen = reader.getInputData(0); };
    palette.connect(0, reader, 0);
    graph.runStep(1);
    expect(palette.mode).toBe(LiteGraph.ON_REQUEST);
    expect(seen).toEqual([0, 1, 0]);
});

test('Palette preserves interpolation, endpoints, midpoint fallback and output ownership', () => {
    const { sample } = createPalette(['#000000', null, '00FF00', '#0000ff88']);
    const midpoint = sample(NaN);
    expect(midpoint).toEqual([[0, 1, 0], 'rgba(0,255,0,1.0)']);
    expect(sample('0')).toEqual(midpoint);
    expect(sample(-Infinity)).toEqual([[0, 0, 0], 'rgba(0,0,0,1.0)']);
    expect(sample(Infinity)).toEqual([[0, 0, 1], 'rgba(0,0,255,1.0)']);
    const blended = sample(0.75);
    expect(blended).toEqual([[0, 0.5, 0.5], 'rgba(0,128,128,1.0)']);
    expect(sample(0.75)[0]).not.toBe(blended[0]);
});

test('Palette uses a single stop at every factor and clears the previous result without usable stops', () => {
    const { palette, sample } = createPalette([null, '#11aaff']);
    expect(sample(0.25)).toEqual([[17 / 255, 170 / 255, 1], 'rgba(17,170,255,1.0)']);
    palette.setProperty('colorB', ' #1aF ');
    palette.setProperty('colorC', 123);
    palette.setProperty('colorD', '#GG0000');
    expect(sample(0.5)).toEqual([[17 / 255, 170 / 255, 1], 'rgba(17,170,255,1.0)']);
    expect(palette.boxcolor).toBe('rgba(17,170,255,1.0)');
    palette.setProperty('colorB', '');
    expect(sample(0.5)).toEqual([null, null]);
    expect(palette.boxcolor).toBeNull();
});
