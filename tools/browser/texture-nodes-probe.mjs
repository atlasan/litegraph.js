// Draws every texture and effect node once with WebGL 1 and WebGL 2 in Firefox, and once more for
// each number format its precision setting offers. A node passes when it gives a texture (or draws,
// or measures) without a WebGL error. The camera is not opened. Run: npm run check:shaders
import assert from 'node:assert/strict';
import { createEditorApp } from '../../apps/editor/server.js';
import { findFirefox, launchFirefox } from './firefox-bidi.mjs';

const app = createEditorApp();
app.get('/probe', (_req, res) => res.send('<!doctype html><script src="/vendor/gl-matrix-min.js"></script>'));
const server = app.listen(0, '127.0.0.1');
let browser;
try {
    await new Promise((resolve) => server.once('listening', resolve));
    browser = await launchFirefox(findFirefox());
    // a page each: the nodes keep their compiled shaders, which belong to one WebGL context
    const problems = [];
    for (const version of [1, 2]) {
        const { context } = await browser.send('browsingContext.create', { type: 'tab' });
        await browser.send('browsingContext.navigate', { context, url: `http://127.0.0.1:${server.address().port}/probe`, wait: 'complete' });
        const response = await browser.send('script.evaluate', { target: { context }, awaitPromise: true, expression: `(${probe})(${version}).then(JSON.stringify)` });
        if (response.type === 'exception') throw new Error(JSON.stringify(response.exceptionDetails));
        const result = JSON.parse(response.result.value);
        process.stdout.write(`WebGL ${version}: ${result.drawn} draws of texture and effect nodes on ${result.renderer}\n${result.problems.map((text) => `  ${text}\n`).join('')}`);
        problems.push(...result.problems);
    }
    assert.deepEqual(problems, []);
} finally {
    await browser?.close();
    server.close();
}

async function probe(version) {
    const { LiteGraph, LGraph } = await import('/build/litegraph.full.js');
    const { GL } = await import('/vendor/litegl.js');
    LiteGraph.allow_scripts = true; // Canvas 2D runs its own default code
    const problems = [];
    let drawn = 0;
    let renderer = '';
    const types = Object.keys(LiteGraph.registered_node_types).filter((type) => /^(texture|fx)\//.test(type) && type !== 'texture/webcam');
    const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const gl = GL.create({ canvas, version, alpha: true });
    window.gl = gl;
    renderer = gl.getParameter(gl.RENDERER);
    const pixels = new Uint8Array(16 * 16 * 4);
    for (let i = 0; i < pixels.length; i += 4) pixels.set([(i / 4 % 16) * 16, i / 4 >> 2, 128, 255], i);
    const texture = () => new GL.Texture(16, 16, { format: gl.RGBA, pixel_data: pixels, filter: gl.LINEAR });
    // half black, half white: the average is a middle grey, which sampling one row would miss
    const halves = new Uint8Array(pixels.length).map((_v, i) => (i % 4 === 3 || i < pixels.length / 2 ? 255 : 0));
    for (const quality of [true, false]) {
        const graph = new LGraph();
        const node = graph.add(LiteGraph.createNode('texture/average'));
        node.setProperty('high_quality', quality);
        const source = graph.add(LiteGraph.createNode('basic/cast'));
        source.connect(0, node, 0);
        source.setOutputData(0, new GL.Texture(16, 16, { format: gl.RGBA, pixel_data: halves }));
        node.connect(2, graph.add(LiteGraph.createNode('basic/watch')), 0);
        node.onExecute();
        const light = node.getOutputData(2);
        if (!(Math.abs(light - 0.5) < (quality ? 0.02 : 0.35))) problems.push(`texture/average, WebGL ${version}, high_quality ${quality}: brightness ${light} instead of 0.5`);
    }
    const depth = () => new GL.Texture(16, 16, { format: gl.DEPTH_COMPONENT, type: gl.UNSIGNED_INT });
    for (const type of types) {
        const def = LiteGraph.getNodeDefinition(type);
        const offered = def.properties?.precision ? [2, 3, 4, 5, 1] : [null]; // default, low, high, reuse, pass through
        for (const precision of offered) {
            const say = (text) => problems.push(`${type}, WebGL ${version}${precision === null ? '' : `, precision ${precision}`}: ${text}`);
            try {
                const graph = new LGraph();
                const node = graph.add(LiteGraph.createNode(type));
                if (precision !== null) node.setProperty('precision', precision);
                const image = Object.assign(document.createElement('canvas'), { width: 8, height: 8 });
                image.getContext('2d').fillRect(0, 0, 8, 8);
                const input = type === 'texture/linear_depth' ? depth() : texture();
                (node.inputs ?? []).forEach((slot, index) => {
                    let value;
                    if (type === 'texture/fromdata') value = new Float32Array(16).fill(0.5);
                    else if (type === 'texture/cubemapToTexture2D' && index === 0) value = new GL.Texture(16, 16, { texture_type: gl.TEXTURE_CUBE_MAP });
                    else if (slot.type === 'image') value = image;
                    else if (String(slot.type).toLowerCase().includes('texture') && slot.name !== 'avg') value = index ? texture() : input;
                    else return;
                    const source = graph.add(LiteGraph.createNode('basic/cast'));
                    if (!source.connect(0, node, index)) return say(`input ${slot.name} does not connect`);
                    source.setOutputData(0, value);
                });
                if (type === 'texture/texture') { node.addInput('in', 'Texture'); const source = graph.add(LiteGraph.createNode('basic/cast')); source.connect(0, node, 0); source.setOutputData(0, input); }
                if (type === 'fx/bokeh') { node.addInput('Shape', 'Texture'); const source = graph.add(LiteGraph.createNode('basic/cast')); source.connect(0, node, node.inputs.length - 1); source.setOutputData(0, texture()); }
                const sinks = (node.outputs ?? []).map((_slot, index) => { const sink = graph.add(LiteGraph.createNode('basic/watch')); node.connect(index, sink, 0); return sink; });
                while (gl.getError()) { /* start clean */ }
                for (let step = 0; step < 2; step++) node.onExecute?.(); // the second step reuses its targets
                if (type === 'texture/preview') node.onDrawBackground(image.getContext('2d'));
                const error = gl.getError();
                if (error) say(`WebGL error ${error}`);
                if (node.has_error) say('its shader does not compile');
                drawn++;
                if (!sinks.length) continue;
                const result = node.getOutputData(0);
                const measures = type === 'texture/minmax' ? result?.length === 4 : result instanceof GL.Texture;
                if (!measures) { say(`gives ${result === null ? 'null' : typeof result}`); continue; }
                if (precision === 1 && node.inputs?.length && type !== 'texture/fromdata' && def.properties.precision.description.includes('pass through') && result !== input) say('does not pass the input through');
                // the setting decides the number format
                const bytes = result.type === gl.UNSIGNED_BYTE;
                if (precision === 3 && !bytes && def.properties.precision.description.includes('low uses 8')) say('low precision is not 8 bits');
                if (precision === 4 && bytes && def.properties.precision.description.includes('high uses')) say('high precision gives 8 bits');
                if (precision === 5 && def.properties.precision.description.includes('reuse draws') && result !== input) say('does not draw into the input');
            } catch (error) { say(error.message); }
        }
    }
    return { drawn, problems, renderer };
}
