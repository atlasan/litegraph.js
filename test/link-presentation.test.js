import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LinkConnector } from '../src/linkconnector.js';
import { ComfyInterop } from '../src/extensions/comfy_interop.js';

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Step {
        constructor() { this.addInput('in', 'number'); this.addOutput('out', 'number'); }
        onExecute() { this.setOutputData(0, (this.getInputData(0) ?? 0) + 1); }
    }
    LiteGraph.registerNodeType('lp/step', Step);
});

function setup() {
    const graph = new LGraph();
    const [a, b, c] = [0, 250, 500].map(x => {
        const node = LiteGraph.createNode('lp/step');
        node.pos = [x, 0];
        graph.add(node);
        return node;
    });
    return { graph, a, b, c, link: a.connect(0, b, 0) };
}
const presentation = { label: 'gain', hidden: true };

test.each([0.4, 1])('presentation survives both encodings from %s without changing execution', version => {
    const { graph, link } = setup();
    const doc = ComfyInterop.exportWorkflow(graph, { version });
    if (version === 1) Object.assign(doc.links[0], presentation);
    else doc.extra.linkPresentation = { [link.id]: presentation };
    const loaded = new LGraph();
    expect(ComfyInterop.importWorkflow(loaded, doc).error).toBe(false);
    expect(loaded.links[link.id]).toMatchObject(presentation);
    loaded.runStep(1);
    expect(loaded.getNodeById(link.target_id).getOutputData(0)).toBe(2);
    const v1 = ComfyInterop.exportWorkflow(loaded, { version: 1 });
    expect(v1.links[0]).toMatchObject(presentation);
    expect(v1.extra.linkPresentation).toBeUndefined();
    const legacy = ComfyInterop.exportWorkflow(loaded);
    expect(legacy.links[0]).toHaveLength(6);
    expect(legacy.extra.linkPresentation[link.id]).toEqual(presentation);
    loaded.removeLink(link.id);
    expect(loaded.serialize().extra.linkPresentation).toBeUndefined();
});

test('explicit false and empty label win over stale table entries', () => {
    const { graph, link } = setup();
    const doc = ComfyInterop.exportWorkflow(graph, { version: 1 });
    doc.extra.linkPresentation = { [link.id]: presentation, 999: presentation };
    Object.assign(doc.links[0], { hidden: false, label: '' });
    expect(new LGraph(doc).serialize().extra.linkPresentation).toEqual({ [link.id]: { hidden: false, label: '' } });
});

test('shared route and presentation survive cancel and reconnect', () => {
    const { graph, a, b, c, link } = setup();
    const route = graph.addReroute([180, 90], link);
    const siblingTarget = LiteGraph.createNode('lp/step');
    graph.add(siblingTarget);
    const sibling = a.connect(0, siblingTarget, 0);
    Object.assign(sibling, { parentId: route.id, label: 'other' });
    Object.assign(link, presentation);
    const connector = new LinkConnector();
    connector.moveInputLink(b, 0);
    connector.cancel();
    expect(graph.links[b.inputs[0].link]).toMatchObject(presentation);
    connector.moveInputLink(b, 0);
    connector.dropOnNode(c, 0);
    expect(graph.links[c.inputs[0].link]).toMatchObject({ ...presentation, parentId: route.id, origin_id: a.id });
    expect(graph.links[sibling.id]).toMatchObject({ label: 'other', parentId: route.id });
    expect(sibling.hidden).toBeUndefined();
});

test('convert, export, reopen and unpack preserve scoped presentation', () => {
    const { graph, a, b, c, link } = setup();
    Object.assign(link, presentation);
    b.connect(0, c, 0).label = 'outside';
    graph.convertToSubgraph([a, b]);
    const doc = ComfyInterop.exportWorkflow(graph, { version: 1 });
    expect(doc.definitions.subgraphs[0].links.some(l => l.hidden && l.label === 'gain')).toBe(true);
    const restored = new LGraph();
    ComfyInterop.importWorkflow(restored, doc);
    restored.unpackSubgraph(restored._nodes.find(n => n.subgraph));
    expect(Object.values(restored.links).map(l => l.label).sort()).toEqual(['gain', 'outside']);
});
