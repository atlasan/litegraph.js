// Saved graphs with one node of every type: what an earlier version saved loads without a loss,
// saving again changes nothing more, and upgrades apply once.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildDocument, documentLosses, DOCUMENTS_DIR, lossesOf, resave } from '../node-documents.mjs';
import { loadCatalog, withBrowserStubs } from '../node-reference.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
for (const level of ['log', 'info', 'debug', 'warn', 'error']) console[level] = () => {};
const catalog = await loadCatalog();
const { LiteGraph } = catalog;
const saved = fs.readdirSync(DOCUMENTS_DIR).filter((file) => file.endsWith('.json'));
// every saved graph of the repository: the shipped examples and the fixtures of older versions
const graphs = ['apps/editor/examples', 'apps/node-pack', 'test/fixtures', 'tools/execution-parity', 'tools/fixtures/headless']
    .flatMap((dir) => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).filter((file) => file.endsWith('.json')).map((file) => path.join(dir, file)))
    .flatMap((file) => {
        const content = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
        const entries = Array.isArray(content?.nodes) ? [[file, content]] : Object.entries(content ?? {}).map(([key, value]) => [`${file} ${key}`, value]);
        return entries.filter(([, value]) => Array.isArray(value?.nodes) && Array.isArray(value.links));
    });
const read = (file) => JSON.parse(fs.readFileSync(path.join(DOCUMENTS_DIR, file), 'utf8'));

// Losses that are meant, with the reason
const MEANT = [
    /^(litegraph_version|revision): /, // of the version that saves
];
const unexpected = (losses) => losses.filter((loss) => !MEANT.some((rule) => rule.test(loss)));

test('there is a document of a published version', () => assert.ok(saved.length));

for (const file of saved) {
    test(`${file}: every node loads as its type and keeps what was saved`, () => withBrowserStubs(() => {
        const document = read(file);
        const { graph, document: again } = resave(catalog, document);
        assert.deepEqual(graph.getMissingNodes(), []);
        assert.deepEqual(unexpected(documentLosses(document, again)), []);
        assert.deepEqual(resave(catalog, again).document, again, 'a second save changes nothing');
    }));

    test(`${file}: upgrades apply once, and stay applied`, () => withBrowserStubs(() => {
        const { graph } = resave(catalog, read(file));
        const offered = graph.getNodeUpgrades().map(({ type, id }) => `${type} ${id}`);
        assert.deepEqual(offered, ['basic/jsonparse json-parse-clear-invalid']);
        assert.deepEqual(graph.upgradeNodes().map(({ type, id }) => `${type} ${id}`), offered);
        const upgraded = graph.serialize();
        assert.deepEqual(graph.upgradeNodes(), []);
        assert.deepEqual(graph.serialize(), upgraded);
        const reopened = resave(catalog, upgraded);
        assert.deepEqual(reopened.graph.getNodeUpgrades(), []);
        assert.deepEqual(unexpected(documentLosses(upgraded, reopened.document)), []);
    }));

    test(`${file}: loads without a browser and keeps every node and wire`, () => {
        const document = read(file);
        const { document: again } = resave(catalog, document);
        assert.deepEqual(unexpected(documentLosses(document, again)), []);
    });

    test(`${file}: the mode migration leaves a migrated document alone`, () => {
        const document = read(file);
        assert.equal(catalog.LGraph.migrateModes(document).changed, 0);
        assert.deepEqual(document, read(file));
    });

    test(`${file}: a profile that switches nodes off, and a refused change, lose nothing`, () => withBrowserStubs(() => {
        const document = read(file);
        const { profiles } = LiteGraph;
        const graph = new catalog.LGraph();
        profiles.attach(graph, { profile: 'empty' });
        graph.configure(structuredClone(document));
        const off = graph.getMissingNodes().length;
        assert.ok(off > 250, `${off} nodes are off`);
        const save = () => JSON.parse(JSON.stringify(graph.serialize()));
        const saved = save();
        assert.deepEqual(unexpected(documentLosses(document, saved)), []);

        // the graph refuses to reload: nothing changes
        const cancel = (event) => event.preventDefault();
        graph.events.on('configuring', cancel);
        assert.throws(() => profiles.change(graph, 'all'), /cancelled/);
        graph.events.off('configuring', cancel);
        assert.equal(graph.getMissingNodes().length, off);
        assert.deepEqual(save(), saved);

        assert.equal(profiles.change(graph, 'all').applied, true);
        assert.deepEqual(graph.getMissingNodes(), []);
        assert.deepEqual(unexpected(documentLosses(document, save())), []);

        // the host locks the profile: the user cannot change it
        const all = save();
        profiles.attach(graph, { profile: 'all', policy: { locked: true, reason: 'Exam.' } });
        const refused = profiles.change(graph, 'empty');
        assert.equal(refused.applied, false);
        assert.match(refused.reason, /Exam/);
        assert.deepEqual(save(), all);
        profiles.detach?.(graph);
    }));
}

test(`${graphs.length} examples and older fixtures: a second save changes nothing, and upgrades apply once`, () => withBrowserStubs(() => {
    assert.ok(graphs.length > 40, `${graphs.length} graphs`);
    const problems = [];
    for (const [name, document] of graphs) {
        // fixtures without a compatibility marker need the choice a host makes
        const choose = { compatibilityProfile: 'legacy' };
        const once = resave(catalog, document, choose).document;
        const { graph, document: twice } = resave(catalog, once);
        // subgraph slots of old documents spell "any type" as "" or 0 until they are saved twice
        const changes = documentLosses(once, twice).concat(documentLosses(twice, once)).filter((loss) => !/(in|out)puts\.\d+\.type: was (""|0|"\*"), is (""|0|"\*")$/.test(loss));
        problems.push(...changes.map((loss) => `${name} ${loss}`));
        assert.deepEqual(resave(catalog, twice).document, twice, name);
        graph.upgradeNodes();
        if (graph.getNodeUpgrades().length) problems.push(`${name} still offers upgrades`);
    }
    assert.deepEqual(problems, []);
}));

test('a missing type with an inner graph loads as a placeholder and keeps that graph', () => {
    const node = { id: 1, type: 'gone/shader', pos: [0, 0], size: [100, 50], properties: {}, subgraph: { nodes: [{ id: 1, type: 'gone/inner', pos: [0, 0] }], links: [] } };
    const { graph, document } = resave(catalog, { nodes: [node], links: [], version: 0.4 });
    assert.deepEqual(graph.getMissingNodes().map(({ type }) => type), ['gone/shader']);
    // the inner graph is saved as a definition, as for a node that can run
    const { subgraph, ...rest } = node;
    assert.deepEqual(lossesOf(rest, document.nodes[0]), []);
    const definition = document.definitions.subgraphs.find(({ id }) => id === document.nodes[0].properties.subgraph_id);
    assert.deepEqual(definition.nodes, subgraph.nodes);
    assert.deepEqual(resave(catalog, document).document, document);
});

test('new nodes of every type save, load and save the same', () => withBrowserStubs(() => {
    const { document, failed } = buildDocument(catalog);
    assert.deepEqual(failed, []);
    assert.equal(document.nodes.length, Object.keys(LiteGraph.registered_node_types).length);
    const { document: again } = resave(catalog, document);
    assert.deepEqual(unexpected(documentLosses(document, again)), []);
    assert.deepEqual(resave(catalog, again).document, again);
}));

test('an older LiteGraph already in the process stops the load and is named', () => {
    const bundle = path.join(ROOT, '.lg/local-build/build_node/litegraph.cjs');
    const script = `globalThis.LiteGraph = { VERSION: '0.17.0', log_info() {} }; try { require(${JSON.stringify(bundle)}); } catch (error) { console.log(error.message); }`;
    const { stdout } = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8' });
    assert.match(stdout, /An older LiteGraph \(0\.17\.0\) is already loaded/);
});
