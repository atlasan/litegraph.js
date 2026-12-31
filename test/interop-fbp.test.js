// FBP graphs (NoFlo): processes are known by name, initial packets are properties, groups are lists.
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { registerInterop } from '../src/extensions/interop.js';
import { Interop } from '../src/extensions/interop_core.js';

const plain = (value) => JSON.parse(JSON.stringify(value));
const codes = (result) => result.issues.map((issue) => issue.code);
const at = (x, y, more = {}) => ({ metadata: { x, y, ...more } });
const wire = (from, out, to, into, more = {}) => ({ src: { process: from, port: out }, tgt: { process: to, port: into }, ...more });
const packet = (data, to, into, more = {}) => ({ data, tgt: { process: to, port: into }, ...more });

/** a file with everything the schema has */
const file = () => ({
    caseSensitive: false,
    properties: { name: 'Count lines', environment: { type: 'noflo-nodejs', content: '' } },
    inports: { file: { process: 'Read', port: 'in', metadata: { x: -100, y: 0 } } },
    outports: { total: { process: 'core/Output_ab12', port: 'out' }, lost: { process: 'Nobody', port: 'out' } },
    groups: [{ name: 'Input', nodes: ['Read', 'Split'], metadata: { description: 'reads' } }, { name: 'Empty', nodes: [] }, { name: 'Partly', nodes: ['Gone', 'Count'] }],
    processes: {
        Read: { component: 'filesystem/ReadFile', ...at(0, 0) },
        Split: { component: 'strings/SplitStr', ...at(216, 0, { routes: [1] }) },
        Count: { component: 'packets/Counter', ...at(432, 0) },
        'core/Output_ab12': { component: 'core/Output', ...at(648, 36, { label: 'Show' }) },
    },
    connections: [
        packet('utf-8', 'Read', 'encoding'),
        wire('Read', 'OUT', 'Split', 'in', { metadata: { route: 3 } }),
        packet({ min: 1, token: 'abc' }, 'Count', 'options'),
        packet('first', 'Split', 'delimiter'),
        packet('second', 'Split', 'delimiter'),
        wire('Split', 'out', 'Count', 'in'),
        wire('Count', 'count', 'core/Output_ab12', 'in'),
        wire('Read', 'error', 'core/Output_ab12', 'in'),
        { src: { process: 'Count', port: 'more', index: 1 }, tgt: { process: 'Count', port: 'in' } },
        wire('Elsewhere', 'out', 'Count', 'reset'),
        packet(5, 'Elsewhere', 'in'),
    ],
});

let graph, removers;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    registerInterop();
});
beforeEach(() => { graph = new LGraph(); removers = []; });
afterEach(() => removers.forEach((remove) => remove()));

const load = (source = file(), options = {}) => {
    const result = Interop.load(graph, JSON.stringify(source), { keepSecrets: true, ...options });
    if (!result.ok) throw new Error(result.issues.at(-1).message);
    return result;
};
const out = (options = {}, from = graph) => {
    const result = Interop.write(from, { format: 'fbp', ...options });
    if (!result.ok) throw new Error(result.issues[0].message);
    return { ...result, json: JSON.parse(result.text) };
};
const node = (key) => graph._nodes.find((entry) => entry.interop.key === key);
/** a copy of the nodes and groups with these keys, far from the others */
const copy = (keys, groups = []) => {
    const nodes = graph._nodes.filter((entry) => keys.includes(entry.interop.key));
    const { links } = graph.serialize();
    const place = new Map(nodes.map((entry, i) => [entry.id, i]));
    const fragment = {
        litegraph_fragment: 1,
        nodes: nodes.map((entry) => {
            const data = plain(entry.serialize());
            data.inputs?.forEach((input) => { input.link = null; });
            data.outputs?.forEach((output) => { output.links = null; });
            return data;
        }),
        links: links.filter((link) => place.has(link[1]) && place.has(link[3])).map((link) => [place.get(link[1]), link[2], place.get(link[3]), link[4], null, []]),
        groups: groups.map((group) => plain(group.serialize())),
    };
    return graph.insertFragment(fragment, [5000, 5000]).nodes;
};

test('a file comes back equal and in order, also after saving the graph', () => {
    const result = load();
    expect(result).toMatchObject({ format: 'fbp', counts: { nodes: 4, wires: 4, groups: 3 } });
    expect(codes(result)).toEqual(['outside-wires', 'hidden-wires']);
    const again = new LGraph();
    again.configure(plain(graph.serialize()));
    const written = out({ verify: true }, again);
    expect(written.text).toBe(JSON.stringify(file(), null, 2));
    expect(codes(written)).toEqual(['outside-ports', 'secrets-included']);
});

test('titles, ports, packets and groups are shown', () => {
    load();
    expect(graph._nodes.map((entry) => entry.title)).toEqual(['Read', 'Split', 'Count', 'Show']);
    expect(node('Read').properties).toEqual({ encoding: 'utf-8' });
    expect(node('Split').properties).toEqual({ delimiter: 'first', 'delimiter (2)': 'second' });
    expect(node('Read').inputs.map((input) => input.name)).toEqual(['encoding', 'in']); // "in" is an exported port
    expect(node('Read').outputs.map((output) => output.name)).toEqual(['OUT', 'error']);
    expect(node('core/Output_ab12').inputs.map((input) => input.interop_port)).toEqual(['in', 'in']); // two wires, two slots
    expect(graph._groups.map((group) => group.title)).toEqual(['Count lines', 'Input', 'Partly']);
});

test('a new title is the new name everywhere; a label is only a label', () => {
    load();
    node('Read').title = 'Open';
    node('Count').title = 'Split'; // taken
    node('core/Output_ab12').title = 'Print';
    const { json, issues } = out();
    expect(codes({ issues })).toEqual(['name-changed', 'outside-ports', 'secrets-included']);
    expect(Object.keys(json.processes)).toEqual(['Open', 'Split', 'Split2', 'core/Output_ab12']);
    expect(json.processes['core/Output_ab12'].metadata.label).toBe('Print');
    expect(json.inports.file).toEqual({ process: 'Open', port: 'in', metadata: { x: -100, y: 0 } });
    expect(json.groups.map((group) => group.nodes)).toEqual([['Open', 'Split'], [], ['Gone', 'Split2']]);
    expect(json.connections[0]).toEqual(packet('utf-8', 'Open', 'encoding'));
    expect(json.connections[1]).toEqual(wire('Open', 'OUT', 'Split', 'in', { metadata: { route: 3 } }));
    expect(json.connections[8]).toEqual({ src: { process: 'Split2', port: 'more', index: 1 }, tgt: { process: 'Split2', port: 'in' } });
    expect(json.connections[9]).toEqual(wire('Elsewhere', 'out', 'Split2', 'reset'));
});

test('two titles can be swapped', () => {
    load();
    node('Read').title = 'Split';
    node('Split').title = 'Read';
    const { processes, connections } = out().json;
    expect(new Set(Object.keys(processes)).size).toBe(4);
    const [reader, splitter] = ['filesystem/ReadFile', 'strings/SplitStr'].map((component) => Object.keys(processes).find((name) => processes[name].component === component));
    expect(connections[1]).toMatchObject({ src: { process: reader }, tgt: { process: splitter } });
});

test('packets are changed, added and taken away as properties', () => {
    load();
    Object.assign(node('Read').properties, { encoding: 'latin1', 'in[2]': false });
    delete node('Split').properties.delimiter;
    const { json } = out();
    expect(json.connections[0]).toEqual(packet('latin1', 'Read', 'encoding'));
    expect(json.connections.filter((entry) => entry.tgt.port === 'delimiter')).toEqual([packet('second', 'Split', 'delimiter')]);
    expect(json.connections.at(-1)).toEqual({ data: false, tgt: { process: 'Read', port: 'in', index: 2 } });
});

test('wires are added and removed; ports with an index keep it', () => {
    load({ processes: { A: { component: 'a', ...at(0, 0) }, B: { component: 'b', ...at(200, 0) }, C: { component: 'c', ...at(400, 0) } },
        connections: [{ src: { process: 'A', port: 'out', index: 0 }, tgt: { process: 'B', port: 'in', index: 3 } }, wire('B', 'out', 'C', 'in')] });
    node('C').disconnectInput(0);
    node('A').connect(0, node('C'), 0);
    expect(out().json.connections).toEqual([
        { src: { process: 'A', port: 'out', index: 0 }, tgt: { process: 'B', port: 'in', index: 3 } },
        { src: { process: 'A', port: 'out', index: 0 }, tgt: { process: 'C', port: 'in' } }]);
});

test('IN and in are one port, unless the file is case sensitive', () => {
    const source = (more) => ({ ...more, processes: { A: { component: 'a' }, B: { component: 'b' } }, connections: [wire('A', 'OUT', 'B', 'IN'), wire('A', 'out', 'B', 'in')] });
    load(source({}));
    expect([node('A').outputs, new Set(node('B').inputs.map((input) => input.interop_port))].map((list) => list.length ?? list.size)).toEqual([1, 1]);
    expect(out().json).toEqual(source({}));
    graph.clear();
    load(source({ caseSensitive: true }));
    expect(node('A').outputs.map((output) => output.name)).toEqual(['OUT', 'out']);
    expect(out().json).toEqual(source({ caseSensitive: true }));
    expect(out({ nodes: [node('A')], groups: [] }).json).toEqual({ caseSensitive: true, processes: { A: { component: 'a' } }, connections: [] });
});

test('copies get names of their own and are wired to each other', () => {
    load();
    copy(['Read', 'Split'], [graph._groups[1]]);
    const { json } = out();
    expect(Object.keys(json.processes).slice(4)).toEqual(['Read2', 'Split2']);
    expect(json.connections.slice(11)).toEqual([packet('utf-8', 'Read2', 'encoding'), wire('Read2', 'OUT', 'Split2', 'in', { metadata: { route: 3 } }), packet('first', 'Split2', 'delimiter'), packet('second', 'Split2', 'delimiter')]);
    expect(json.groups).toEqual([...file().groups, { name: 'Input2', nodes: ['Read2', 'Split2'], metadata: { description: 'reads' } }]);
    expect(json.inports).toEqual(file().inports);
});

test('a node dragged into a group or out of it changes its members', () => {
    load();
    const [, input] = graph._groups;
    node('Split').pos[1] += 900;
    const [x, y] = input._bounding;
    node('Count').pos = [x + 60, y + 60];
    const { groups, processes } = out().json;
    expect(groups[0].nodes).toEqual(['Read', 'Count']);
    expect(processes.Split.metadata).toEqual({ x: 216, y: 600, routes: [1] });
});

test('processes without a place are arranged by their wires, and written with one once a node moved', () => {
    const source = { processes: { C: { component: 'c' }, A: { component: 'a' }, B: { component: 'b' } }, connections: [wire('A', 'out', 'B', 'in'), wire('B', 'out', 'C', 'in'), wire('C', 'out', 'B', 'back')] };
    expect(codes(load(source))).toEqual(['guessed-ports', 'no-position']);
    const x = (key) => node(key).pos[0];
    expect(x('A')).toBeLessThan(x('B'));
    expect(new Set(graph._nodes.map((entry) => entry.pos.join())).size).toBe(3);
    expect(out().json).toEqual(source);
    node('C').pos[1] += 300;
    expect(Object.values(out().json.processes).every((item) => Number.isFinite(item.metadata.x) && Number.isFinite(item.metadata.y))).toBe(true);
});

test('credentials are removed by port name and by the mark "secure", and reported when written', () => {
    const source = { processes: { Web: { component: 'w', ...at(0, 0) } }, connections: [packet('pw-1', 'Web', 'apikey'), packet('pw-2', 'Web', 'login', { metadata: { secure: true } }), packet({ user: 'a', password: 'pw-3' }, 'Web', 'options'), packet('pw-4', 'Gone', 'token')] };
    const result = load(source, { keepSecrets: false });
    expect(JSON.stringify(graph.serialize())).not.toContain('pw-');
    expect(result.issues.find((issue) => issue.code === 'secrets-removed').message).toMatch(/Web \(apikey\), Web \(login\), Web \(password\), Gone \(token\)/);
    expect(codes(out())).toEqual([]);
    node('Web').properties.login = 'pw-5';
    expect(out().issues).toEqual([expect.objectContaining({ code: 'secrets-included', message: expect.stringMatching(/Web login/) })]);
});

test('a graph inside another file is found; other JSON is not taken for one', () => {
    const source = { title: 'x', main: file() };
    load(source);
    expect(out().json).toEqual(source);
    for (const other of [{ processes: {}, connections: [] }, { processes: { a: {} }, connections: [] }, { processes: { a: { component: 'x' } }, connections: [{ src: 1 }] }, { processes: [{ component: 'x' }] }, plain(graph.serialize())]) {
        expect(Interop.detect(JSON.stringify(other)).map((entry) => entry.id)).not.toContain('fbp');
    }
});

test('names of every kind survive', () => {
    const names = ['7', '__proto__', 'constructor', 'a [1]', '<b>'];
    const source = JSON.parse(`{"processes": {${names.map((name) => `${JSON.stringify(name)}: {"component": "x"}`).join()}}, "connections": []}`);
    source.connections = [wire('__proto__', 'out', '7', '__proto__'), packet(1, 'constructor', 'constructor')];
    load(source);
    expect(JSON.stringify(out().json)).toBe(JSON.stringify(source));
});
