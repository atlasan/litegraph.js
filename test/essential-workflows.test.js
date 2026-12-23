import fs from 'node:fs';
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

/** The three Essential-only workflows of the node baseline, before and after saving, with only the Essential packs on. */

const open = (name) => {
    const graph = new LGraph();
    const report = LiteGraph.profiles.attach(graph, { profile: 'essential' });
    expect(report).toBeTruthy();
    graph.configure(JSON.parse(fs.readFileSync(new URL(`../apps/editor/examples/essentials/${name}.json`, import.meta.url), 'utf8')));
    return graph;
};
const reopen = (graph) => {
    const copy = new LGraph();
    LiteGraph.profiles.attach(copy, { profile: 'essential' });
    copy.configure(JSON.parse(JSON.stringify(graph.serialize())));
    return copy;
};
const titled = (graph, title) => graph._nodes.find((node) => node.title === title);
const allActive = (graph) => {
    const types = graph._nodes.map((node) => node.type);
    expect(types.filter((type) => LiteGraph.packs.get(LiteGraph.packs.packOf(type)?.id)?.tier !== 'essential')).toEqual([]);
    expect(graph.getMissingNodes()).toEqual([]);
};

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
});
beforeEach(() => { for (const level of ['log', 'info', 'debug', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

test('data processing: select, trim, join and inspect', () => {
    let graph = open('data-processing');
    for (let round = 0; round < 2; round++) {
        allActive(graph);
        titled(graph, 'Adults only').setProperty('value', '18');
        graph.runStep();
        expect(titled(graph, 'Result').value).toBe('2 adults: Ada, Cleo');
        titled(graph, 'Adults only').setProperty('value', '10');
        graph.runStep();
        expect(titled(graph, 'Result').value).toBe('3 adults: Ada, Bo, Cleo');
        expect(titled(graph, 'People').getOutputData(0)[0].name).toBe(' Ada ');
        graph = reopen(graph);
    }
});

test('automation: one result per round, then a reset', () => {
    let graph = open('automation');
    for (let round = 0; round < 2; round++) {
        allActive(graph);
        const seen = [];
        const count = titled(graph, 'Count'), results = titled(graph, 'Results');
        titled(graph, 'Tick').mode = LiteGraph.NEVER; // the test sends the ticks
        const order = graph._nodes.find((node) => node.type === 'events/sequence' && node.inputs[0].link != null && graph.links[node.inputs[0].link].origin_id === titled(graph, 'Tick').id);
        for (let tick = 0; tick < 18; tick++) {
            order.actionDo('');
            graph.runStep();
            seen.push([count.num, results.num]);
        }
        expect(seen.slice(0, 9)).toEqual([[1, 0], [2, 0], [3, 0], [4, 0], [5, 1], [6, 1], [7, 1], [0, 1], [1, 1]]);
        expect(seen[17]).toEqual([2, 2]);
        graph = reopen(graph);
    }
});

test('the timer drives the automation by itself', () => {
    const graph = open('automation');
    let now = 1000;
    jest.spyOn(LiteGraph, 'getTime').mockImplementation(() => now);
    graph.starttime = graph.last_update_time = now;
    for (let step = 0; step < 80; step++) { now += 250; graph.runStep(); }
    expect(titled(graph, 'Results').num).toBeGreaterThan(5);
});

test('reusable logic: a saved factor, a wired factor, and a limit', () => {
    let graph = open('reusable-logic');
    for (let round = 0; round < 2; round++) {
        allActive(graph);
        const factor = titled(graph, 'Factor');
        const results = () => { graph.runStep(); return ['12 × 3', '12 × Factor'].map((title) => titled(graph, title).value); };
        factor.setProperty('value', 2);
        expect(results()).toEqual([36, 24]);
        factor.setProperty('value', 0);
        expect(results()).toEqual([36, 0]);
        factor.setProperty('value', 50);
        expect(results()).toEqual([36, 100]);
        graph = reopen(graph);
    }
    const own = titled(graph, 'Own factor'), wired = titled(graph, 'Wired factor');
    expect(wired.properties.subgraph_id).toBe(own.properties.subgraph_id);
    wired.disconnectInput(wired.findInputSlot('factor'));
    graph.runStep();
    expect(titled(graph, '12 × Factor').value).toBe(36);
});
