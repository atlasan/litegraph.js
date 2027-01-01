// The format `comfyui`: ComfyUI workflows read, edited and written back, and nodes from /object_info.
import fs from 'node:fs';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { registerInterop } from '../src/extensions/interop.js';
import { Interop } from '../src/extensions/interop_core.js';

const info = fs.readFileSync(new URL('./fixtures/interop/comfyui-object-info.json', import.meta.url), 'utf8');
const codes = (issues) => issues.map((issue) => issue.code);
let graph, removers;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    registerInterop();
});
beforeEach(() => {
    graph = new LGraph();
    removers = [];
});
afterEach(() => removers.forEach((remove) => remove()));

const node = (id, type, x, inputs, outputs, extra = {}) => ({ id, type, pos: [x, 0], size: [270, 100], flags: {}, order: id, mode: 0,
    inputs: inputs.map(([name, kind, link]) => ({ name, type: kind, link })), outputs: outputs.map(([name, kind, links]) => ({ name, type: kind, links })), properties: { 'Node name for S&R': type }, ...extra });
/** loader → sampler → decoder, with a group, a reroute on link 1 and a missing-end link */
const workflow = () => ({ id: 'w-1', revision: 0, last_node_id: 9, last_link_id: 7,
    nodes: [node(1, 'Load', 0, [], [['MODEL', 'MODEL', [1]]], { widgets_values: ['base.safetensors'] }),
        node(4, 'KSampler', 400, [['model', 'MODEL', 1]], [['LATENT', 'LATENT', [2]]], { widgets_values: [7, 'fixed', 20, 8, 'euler', 'normal', 1], mode: 4 }),
        node(9, 'Decode', 800, [['samples', 'LATENT', 2]], [['IMAGE', 'IMAGE', null]], { mode: 2, title: 'Mine' })],
    links: [[1, 1, 0, 4, 0, 'MODEL'], [2, 4, 0, 9, 0, 'LATENT']],
    groups: [{ id: 1, title: 'Sampling', bounding: [390, -80, 300, 220], color: '#3f789e', font_size: 24, flags: {} }], config: {},
    extra: { ds: { scale: 1, offset: [0, 0] }, linkExtensions: [{ id: 1, parentId: 3 }], reroutes: [{ id: 3, pos: [300, 20], linkIds: [1] }] }, version: 0.4 });
const open = (doc = workflow(), options = {}) => Interop.load(graph, JSON.stringify(doc), options);
const out = (options = {}) => {
    const { ok, text, issues } = Interop.write(graph, { format: 'comfyui', verify: true, ...options });
    expect(ok).toBe(true);
    return { doc: JSON.parse(text), issues };
};
const at = (key) => graph._nodes.find((entry) => entry.interop.key === String(key));

describe('ComfyUI workflows', () => {
    it('are recognised, shown with their states, and written back equal', () => {
        const result = open();
        expect(result).toMatchObject({ format: 'comfyui', inserted: true, counts: { nodes: 3, wires: 2, groups: 2 } });
        expect(codes(result.issues)).toEqual(['reroutes-kept', 'unnamed-values']);
        expect([1, 4, 9].map((key) => [at(key).title, at(key).mode])).toEqual([['Load', LiteGraph.ALWAYS], ['KSampler', LiteGraph.BYPASS], ['Mine', LiteGraph.NEVER]]);
        expect(out()).toEqual({ doc: workflow(), issues: [] });
    });

    it('files of LiteGraph itself are not taken for one', () => {
        const own = new LGraph();
        own.add(LiteGraph.createNode('basic/const'));
        expect(Interop.detect(JSON.stringify(own.serialize()))).toEqual([]);
        expect(Interop.detect(JSON.stringify({ ...workflow(), extra: {}, nodes: [{ id: 1, type: 'basic/const', pos: [0, 0] }], links: [] }))).toEqual([]);
    });

    it('version 1 keeps its form, and new links and nodes count on from its state', () => {
        const { last_node_id, last_link_id, links, extra: _extra, ...rest } = workflow();
        const one = { ...rest, version: 1, state: { lastGroupId: 1, lastNodeId: last_node_id, lastLinkId: last_link_id, lastRerouteId: 3 }, reroutes: [{ id: 3, pos: [300, 20], linkIds: [1] }],
            links: links.map(([id, origin_id, origin_slot, target_id, target_slot, type]) => ({ id, origin_id, origin_slot, target_id, target_slot, type, ...(id === 1 ? { parentId: 3 } : {}) })), extra: {} };
        open(one);
        expect(out().doc).toEqual(one);
        at(4).disconnectInput(0);
        at(1).connect(0, at(4), 0);
        const { doc } = out();
        expect(doc.links.find((link) => link.target_id === 4)).toEqual(one.links[0]); // the same wire drawn again
        const twin = graph.insertFragment({ litegraph_fragment: 1, nodes: [at(9).serialize()].map((item) => ({ ...item, inputs: item.inputs.map((input) => ({ ...input, link: null })) })), links: [], groups: [] }, [900, 300]).nodes[0];
        at(4).connect(0, twin, 0);
        const more = out().doc;
        expect(more.nodes.map((item) => item.id)).toEqual([1, 4, 9, 10]);
        expect(more.links.at(-1)).toEqual({ id: 8, origin_id: 4, origin_slot: 0, target_id: 10, target_slot: 0, type: 'LATENT' });
        expect(more.nodes[1].outputs[0].links).toEqual([2, 8]);
        expect(more.state).toMatchObject({ lastNodeId: 10, lastLinkId: 8 });
    });

    it('edits reach the file: title, place, state, values, wires and the reroutes of removed wires', () => {
        open();
        at(1).title = 'Model';
        at(1).pos = [at(1).pos[0] - 50, at(1).pos[1]];
        at(4).mode = LiteGraph.ALWAYS;
        at(4).setProperty('value 3', 30);
        at(4).disconnectInput(0);
        const { doc } = out();
        expect(doc.nodes[0]).toMatchObject({ title: 'Model', pos: [-50, 0], outputs: [{ links: [] }] });
        expect(doc.nodes[1]).toMatchObject({ mode: 0, widgets_values: [7, 'fixed', 30, 8, 'euler', 'normal', 1], inputs: [{ link: null }] });
        expect([doc.links, doc.extra.reroutes, doc.extra.linkExtensions]).toEqual([[[2, 4, 0, 9, 0, 'LATENT']], [], []]);
    });

    it('a few nodes make a workflow of their own', () => {
        open();
        const { doc, issues } = out({ nodes: [at(1), at(4)], groups: [] });
        expect([doc.version, doc.nodes.length, doc.links, doc.groups, doc.last_node_id, doc.last_link_id]).toEqual([0.4, 2, [[1, 1, 0, 4, 0, 'MODEL']], [], 4, 1]);
        expect(doc.nodes[1].outputs[0].links).toEqual([]);
        expect(codes(issues)).toEqual(['wire-left-out']);
    });

    it('a widget input is a socket only while something is wired to it', () => {
        const doc = workflow();
        doc.nodes[1].inputs.push({ name: 'seed', type: 'INT', widget: { name: 'seed' }, link: null }, { name: 'steps', type: 'INT', widget: { name: 'steps' }, link: 5 });
        doc.nodes[0].outputs.push({ name: 'INT', type: 'INT', links: [5] });
        doc.links.push([5, 1, 1, 4, 2, 'INT']);
        open(doc);
        expect(at(4).inputs.map((input) => input.name)).toEqual(['model', 'steps']);
        expect(out().doc).toEqual(doc);
    });

    it('a subgraph node takes its definitions along, also when it is kept', () => {
        const inner = { id: 'inner', name: 'Inner', nodes: [], links: [], inputs: [], outputs: [] };
        const outer = { id: 'outer', name: 'Outer', nodes: [{ id: 1, type: 'inner' }], links: [], inputs: [], outputs: [] };
        const doc = { ...workflow(), definitions: { subgraphs: [outer, inner, { ...inner, id: 'other' }] } };
        doc.nodes.push(node(5, 'outer', 1200, [], []));
        open(doc);
        expect(at(5).title).toBe('Outer');
        expect(out().doc).toEqual(doc);
        expect(out({ nodes: [at(5)], groups: [] }).doc.definitions.subgraphs).toEqual([outer, inner]);
        const { entry } = Interop.keep(graph, [at(5)]);
        expect(JSON.parse(entry.sample).definitions.subgraphs).toEqual([outer, inner]);
    });

    it('values named by the file itself stay an object; credentials go unless asked for', () => {
        const doc = workflow();
        doc.nodes[0].widgets_values = { model: 'a', api_key: 'pw-1' };
        const result = open(doc);
        expect(codes(result.issues)).toContain('secrets-removed');
        at(1).setProperty('model', 'b');
        expect(out().doc.nodes[0].widgets_values).toEqual({ model: 'b', api_key: '' });
        at(1).setProperty('api_key', 'pw-2');
        expect(codes(out().issues)).toContain('secrets-included');
    });
});

describe('the node list of a ComfyUI server', () => {
    const make = (type, options = {}) => Interop.create(graph, 'comfyui', type, { pos: [0, 0], ...options }).node;
    beforeEach(() => { removers.push(Interop.addPalette(info)); });

    it('gives sockets, values in their order and choices; leaves out what it cannot make correctly', () => {
        const sampler = Interop.paletteType('comfyui', 'KSampler');
        expect(Object.keys(sampler.fields)).toEqual(['seed', 'seed: afterwards', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise']);
        expect(sampler.slots.map((slot) => [slot.dir, slot.name, !!slot.required])).toEqual([['in', 'model', true], ['in', 'positive', true], ['in', 'negative', true], ['in', 'latent_image', true], ['out', 'LATENT', false]]);
        expect([sampler.fields.sampler_name.choices, sampler.fields.scheduler.choices]).toEqual([['euler', 'heun', 'dpmpp_2m'], ['normal', 'karras', 'simple']]);
        expect(Interop.readPalette(info).problems.map((problem) => problem.split(':')[0])).toEqual(['PackWidgetNode', 'DynamicNode']);
        expect(Interop.paletteType('comfyui', 'DynamicNode')).toBeNull();
        expect(() => Interop.addPalette('{"a":{"b":1}}')).toThrow(/not a palette/);
    });

    it('makes nodes ComfyUI can read, and says what is missing', () => {
        const [loader, sampler] = [make('CheckpointLoaderSimple'), make('KSampler')];
        make('LoadImage');
        loader.connect(0, sampler, 0);
        loader.setProperty('ckpt_name', 'gone.safetensors');
        const { doc, issues } = out();
        expect(doc.nodes.map((item) => [item.id, item.type, item.widgets_values])).toEqual([[1, 'CheckpointLoaderSimple', ['gone.safetensors']], [2, 'KSampler', [0, 'randomize', 20, 8, 'euler', 'normal', 1]], [3, 'LoadImage', ['example.png', 'image']]]);
        expect(doc.links).toEqual([[1, 1, 0, 2, 0, 'MODEL']]);
        expect(issues.map((issue) => issue.message)).toEqual(['Load Checkpoint: ckpt_name is "gone.safetensors", which this ComfyUI does not offer',
            'KSampler: nothing is wired to positive', 'KSampler: nothing is wired to negative', 'KSampler: nothing is wired to latent_image']);
    });

    it('names the values of a pasted workflow', () => {
        const result = open();
        expect(at(4).properties).toMatchObject({ seed: 7, 'seed: afterwards': 'fixed', steps: 20 });
        expect(result.issues.find((issue) => issue.code === 'unknown-types').message).toContain('Load, Decode');
        at(4).setProperty('steps', 30);
        expect(out().doc.nodes[1].widgets_values).toEqual([7, 'fixed', 30, 8, 'euler', 'normal', 1]);
    });
});
