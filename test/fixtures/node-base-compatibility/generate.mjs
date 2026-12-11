// Explicit regeneration only: requires an archived c19e52f4 source tree.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2];
const out = process.argv[3];
if (!root || !out) throw new Error('Usage: node generate.mjs <archived-c19e52f4-root> <output-directory>');
const expected = {
    "src/nodes/base.js": "5d55aa06f7d55df7a3906b43791124f0778c299efbde12f2057d1d5703d43470",
    "src/nodes/watch.js": "348b30f139f95554016b4cfb84e979f8f811bf27fcfe606f0b97bf7b796df9f0",
    "src/nodes/interface.js": "c00f0ef043c083298f25f829ba6e60397e10fedadf036dcc090c03e94a8e76df",
    "src/lgraphnode.js": "7e3957e9b997484ae9b7635e2ca002297f720259d47c917b18670f4829cbc8f3",
    "src/lgraph.js": "172c3f5fb367ed29f04cf1492f51087baf39783f0be736b0eaa9956a1e8c189e"
};
for (const [file, hash] of Object.entries(expected)) {
    if (createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex') !== hash) {
        throw new Error('Historical fixture source mismatch: ' + file);
    }
}
fs.mkdirSync(out, { recursive: true });

const { LiteGraph } = await import(pathToFileURL(path.join(root, 'src/litegraph.js')));
const { LGraph } = await import(pathToFileURL(path.join(root, 'src/lgraph.js')));
LiteGraph.initialize();
for (const pack of ['base', 'watch', 'interface']) await import(pathToFileURL(path.join(root, `src/nodes/${pack}.js`)));
globalThis.fetch = () => { throw new Error('Fixture generation must not fetch'); };
function graph(name) { const g = new LGraph(); g.id = `compatibility-${name}`; g.config.execution = 'legacy'; return g; }
function add(g, type, properties = {}, pos = [0, 0]) {
    const n = LiteGraph.createNode(type); Object.assign(n.properties, properties); n.pos = pos; g.add(n);
    for (const w of n.widgets ?? []) if (w.options?.property in n.properties) w.value = n.properties[w.options.property];
    return n;
}
function save(name, g) { fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(g.serialize(), null, 2) + '\n'); }
{
    const g = graph('values');
    const source = add(g, 'basic/const', { value: 3 }, [20, 40]);
    const compare = add(g, 'basic/CompareValues', { A: 7, B: 3 }, [240, 40]);
    const watch = add(g, 'basic/watch', {}, [480, 40]);
    source.connect(0, compare, 0); compare.connect(0, watch, 0);
    const array = add(g, 'basic/array', { value: '[1,2]', persistent: true }, [20, 200]);
    const length = add(g, 'basic/array_length', {}, [240, 200]); array.connect(0, length, 0);
    save('values', g);
}
{
    const g = graph('script-c');
    const a = add(g, 'basic/const', { value: 2 }, [20, 40]);
    const b = add(g, 'basic/const', { value: 3 }, [20, 140]);
    const script = add(g, 'basic/script', { onExecute: 'DATA.calls=(DATA.calls||0)+1; return (A||0)+(B||0)+(C||0);' }, [240, 40]);
    const value = add(g, 'basic/cast', {}, [480, 40]);
    const historicalC = add(g, 'basic/cast', {}, [480, 140]);
    script.addOutput('C', ''); a.connect(0, script, 0); b.connect(0, script, 1);
    script.connect(0, value, 0); script.connect(1, historicalC, 0);
    save('script-c', g);
}
{
    const g = graph('file-relative');
    const file = add(g, 'basic/file', { url: 'assets/report.json', type: 'json' }, [20, 40]);
    const sink = add(g, 'basic/cast', {}, [260, 40]); file.connect(0, sink, 0);
    const url = add(g, 'basic/string', { value: 'assets/override.json' }, [20, 180]);
    save('file-relative', g);
}
{
    const g = graph('console');
    const message = add(g, 'basic/string', { value: 'wired message' }, [20, 40]);
    const logger = add(g, 'basic/console', { msg: 'saved fallback' }, [260, 40]);
    const button = add(g, 'widget/button', { message: false }, [20, 180]);
    logger.addInput('warn', LiteGraph.ACTION); message.connect(0, logger, 1); button.connect(0, logger, 2);
    save('console', g);
}
{
    const g = graph('watch-displays');
    const source = add(g, 'basic/data', { value: '{"nested":{"count":2}}' }, [20, 40]);
    const text = add(g, 'basic/watch', { display: 'text', font_family: 'Courier', font_size: 18, clip: true }, [260, 40]);
    const tree = add(g, 'basic/watch', { display: 'tree', clip_area: false }, [260, 220]);
    source.connect(0, text, 0); source.connect(0, tree, 0);
    save('watch-displays', g);
}

// An explicit older alias-shape case, not an unmodified c19e52f4 serialization.
// watch/value's data input comes from the bundled testingLibThree.JSON; the
// watch_advanced shape is also retained in catalog-boundaries.test.js.
{
    const data = JSON.parse(fs.readFileSync(path.join(out, 'watch-displays.json'), 'utf8'));
    data.id = 'compatibility-watch-migrations';
    delete data.config.execution;
    delete data.litegraph_version;
    delete data.litegraph_modes;
    data.nodes[1].type = 'basic/watch_advanced';
    delete data.nodes[1].properties.display;
    data.nodes[2].type = 'watch/value';
    data.nodes[2].inputs[0].name = 'data';
    data.nodes[2].inputs[0].type = '';
    delete data.nodes[2].properties.display;
    fs.writeFileSync(path.join(out, 'watch-migrations.json'), JSON.stringify(data, null, 2) + '\n');
}
