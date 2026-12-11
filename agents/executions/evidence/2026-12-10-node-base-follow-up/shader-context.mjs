// Native characterization, not an acceptance gate. Prints both successful
// drawing and context-restoration status against the selected fresh build.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = path.resolve(process.argv[2] || '.');
const load = name => import(pathToFileURL(path.join(root, name)).href);
const { createEditorApp } = await load('apps/editor/server.js');
const { findFirefox, launchFirefox } = await load('tools/browser/firefox-bidi.mjs');
const app = createEditorApp();
app.get('/context-review', (_req, res) => res.send('<!doctype html><script src="/vendor/gl-matrix-min.js"></script>'));
const server = app.listen(0, '127.0.0.1');
let browser;
try {
    await new Promise(resolve => server.once('listening', resolve));
    browser = await launchFirefox(findFirefox());
    const { context } = await browser.send('browsingContext.create', { type: 'tab' });
    await browser.send('browsingContext.navigate', { context, url: `http://127.0.0.1:${server.address().port}/context-review`, wait: 'complete' });
    const response = await browser.send('script.evaluate', { target: { context }, awaitPromise: true, expression: `(async () => {
        const { LiteGraph, LGraph } = await import('/build/litegraph.full.js');
        const { GL } = await import('/vendor/litegl.js');
        const results = [];
        for (const version of [1, 2]) {
            const gl = GL.create({canvas: document.createElement('canvas'), version});
            const graph = new LGraph();
            const shader = graph.add(LiteGraph.createNode('texture/shaderGraph'));
            const sink = graph.add(LiteGraph.createNode('basic/watch'));
            shader.connect(0, sink, 0);
            shader.setProperty('width', 2);
            shader.setProperty('height', 2);
            const constant = shader.subgraph.add(LiteGraph.createNode('shader::const/const'));
            constant.setProperty('value', 1);
            constant.connect(0, shader.subgraph.findNodesByType('shader::output/fragcolor')[0], 0);
            shader.onExecute();
            const before = shader.getOutputData(0)?.getPixels()[0];
            const loss = gl.getExtension('WEBGL_lose_context');
            if (!loss) throw new Error('WEBGL_lose_context unavailable');
            await new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error('Restore timed out')), 10000);
                gl.canvas.addEventListener('webglcontextrestored', () => { clearTimeout(timer); resolve(); }, {once: true});
                gl.canvas.addEventListener('webglcontextlost', event => {
                    event.preventDefault();
                    setTimeout(() => loss.restoreContext(), 100);
                }, {once: true});
                loss.loseContext();
            });
            let after = null, error = null;
            try {
                shader.onExecute();
                after = shader.getOutputData(0)?.getPixels()?.[0] ?? null;
            } catch (failure) { error = String(failure); }
            results.push({version, before, after, error, restored: before === 255 && after === 255});
        }
        return JSON.stringify(results);
    })()` });
    assert.equal(response.type, 'success', JSON.stringify(response.exceptionDetails));
    console.log(response.result.value);
} finally {
    await browser?.close();
    server.close();
}
