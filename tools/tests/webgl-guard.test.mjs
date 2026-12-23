// Texture and fx nodes need litegl (GL, Shader) and a live context (gl). These run
// against the built bundle, where those are plain globals the host page provides.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The editor loads gl-matrix as a global script before LiteGraph; do the same.
new Function(fs.readFileSync(new URL('../../vendor/gl-matrix-min.js', import.meta.url), 'utf8')).call(globalThis);
const { LiteGraph, LGraph, LGraphTexture } = await import('../../.lg/local-build/build/litegraph.js');

const GL_TYPES = Object.keys(LiteGraph.registered_node_types).filter((t) => /^(texture|fx)\//.test(t));
const BAD = [null, undefined, NaN, Infinity, {}, [], 'x', 42];

function withFakeWebGL(run) {
    const created = [];
    const textures = [];
    class FakeShader {
        static SCREEN_VERTEX_SHADER = 'vs';
        constructor(vs, fs) { this.vs = vs; this.fs = fs; created.push(this); }
    }
    class FakeTexture {
        constructor(w, h, opts) {
            Object.assign(this, { w, h, opts });
            textures.push(this);
        }
    }
    const saved = { GL: globalThis.GL, Shader: globalThis.Shader, gl: globalThis.gl };
    globalThis.GL = { Shader: FakeShader, Texture: FakeTexture };
    globalThis.Shader = FakeShader;
    globalThis.gl = { RGB: 1, CLAMP_TO_EDGE: 2, LINEAR: 3 };
    try { return run(created, FakeShader, textures); } finally {
        for (const [k, v] of Object.entries(saved)) {
            if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
        }
    }
}

test('texture and fx node types are all guarded', () => {
    assert.ok(GL_TYPES.length > 40, `only ${GL_TYPES.length} GL node types found`);
    assert.ok(GL_TYPES.includes('texture/shaderGraph'));
    assert.ok(GL_TYPES.includes('fx/lens'));
    for (const type of GL_TYPES) {
        assert.ok(LGraphTexture._webgl_guarded.has(LiteGraph.registered_node_types[type]), type);
    }
});

test('without WebGL every texture/fx node constructs and stays inert', () => {
    assert.equal(LGraphTexture.hasWebGL(), false);
    for (const type of GL_TYPES) {
        const node = LiteGraph.createNode(type);
        assert.ok(node, `${type} failed to construct`);
        for (const value of BAD) {
            node.getInputData = () => value;
            assert.doesNotThrow(() => node.onExecute?.(), `${type} onExecute(${String(value)})`);
        }
        for (const name of Object.keys(node.properties || {})) {
            assert.doesNotThrow(() => node.setProperty(name, node.properties[name]), `${type}.${name}`);
        }
    }
});

test('without WebGL a property change still keeps the new value', () => {
    const node = LiteGraph.createNode('texture/color');
    node.setProperty('precision', 3);
    assert.equal(node.properties.precision, 3);
});

test('a node created before WebGL builds its shader on first use once WebGL is up', () => {
    const node = LiteGraph.createNode('fx/vigneting');
    const ctor = node.constructor;
    assert.equal(ctor._shader, undefined, 'no shader may be built without WebGL');
    withFakeWebGL((created, FakeShader) => {
        assert.equal(LGraphTexture.hasWebGL(), true);
        let reached = false;
        node.getInputData = () => { reached = true; return null; };
        node.onExecute();
        assert.equal(reached, true, 'original onExecute runs once WebGL is available');
        assert.ok(ctor._shader instanceof FakeShader);
        assert.equal(created.length, 1);
        node.onExecute();
        assert.equal(created.length, 1, 'the shared shader is built once');
    });
});

test('with WebGL, constructors initialize shared shaders without allocating a lens target', () => {
    withFakeWebGL((_created, FakeShader, textures) => {
        const lens = LiteGraph.createNode('fx/lens');
        assert.ok(lens.constructor._shader instanceof FakeShader);
        assert.equal(textures.length, 0);
        const graph = LiteGraph.createNode('texture/shaderGraph');
        assert.match(graph._context.vs_template, /^#define VERTEX\nvs$/);
    });
});

test('texture/exposition sends the effective factor to the shader and preserves the local exposure', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('texture/exposition'));
    const source = graph.add(LiteGraph.createNode('basic/const'));
    const image = graph.add(LiteGraph.createNode('basic/const'));
    image.outputs[0].type = 'Texture';
    image.connect(0, node, 0);
    image.setOutputData(0, { width: 5, height: 5, type: 1 });
    node.isOutputConnected = () => true;
    node._temp_texture = { width: 5, height: 5, type: 1, drawTo() {} };
    node.setProperty('exposition', 2);
    source.connect(0, node, 1);
    withFakeWebGL(() => {
        source.setOutputData(0, 0);
        node.onExecute();
        assert.equal(node._uniforms.u_exposition, 0);
        assert.equal(node.properties.exposition, 2);
        source.setOutputData(0, undefined);
        node.onExecute();
        assert.equal(node.getOutputData(0), undefined);
        node.disconnectInput(1);
        node.onExecute();
        assert.equal(node._uniforms.u_exposition, 2);
    });
});

test('shaderGraph created without WebGL gets its vertex template on first use', () => {
    const node = LiteGraph.createNode('texture/shaderGraph');
    assert.equal(node._context.vs_template, '');
    withFakeWebGL(() => {
        node.isOutputConnected = () => false;
        node.getInputData = () => undefined;
        try { node.onExecute(); } catch { /* rendering needs a real context; only the template matters */ }
        assert.match(node._context.vs_template, /^#define VERTEX\nvs$/);
    });
});

test('geometry/points3D generates sphere points without litegl', () => {
    const node = LiteGraph.createNode('geometry/points3D');
    node.properties.mode = node.constructor.SPHERE;
    node.properties.num_points = 64;
    node.properties.radius = 2;
    assert.doesNotThrow(() => node.setProperty('regular', true));
    node.getInputData = () => undefined;
    node.setOutputData = () => {};
    assert.doesNotThrow(() => node.onExecute());
    const points = node.points;
    assert.ok(points && points.length >= 3, 'sphere points generated');
    {
        for (let i = 0; i < points.length; i += 3) {
            const r = Math.hypot(points[i], points[i + 1], points[i + 2]);
            assert.ok(Math.abs(r - 2) < 1e-5, `point ${i / 3} has radius ${r}`);
        }
    }
});

test('property changes skipped without WebGL are applied once WebGL is up', () => {
    const applied = [];
    class SavedCode {
        constructor() { this.properties = { code: 'default', other: 1 }; }
        onPropertyChanged(name, value) { applied.push([name, value]); }
        onExecute() { applied.push(['execute']); }
    }
    LGraphTexture.requireWebGL(SavedCode);
    const node = new SavedCode();
    node.properties.code = 'saved';
    node.onPropertyChanged('code', 'saved'); // what configure() does when restoring
    assert.deepEqual(applied, [], 'nothing runs without WebGL');
    withFakeWebGL(() => {
        node.onExecute();
        node.onExecute();
    });
    assert.deepEqual(applied, [['code', 'saved'], ['execute'], ['execute']], 'replayed once, before running');
});

test('FX controls keep authored properties across wired uniforms and disconnects', () => {
    withFakeWebGL(() => {
        globalThis.gl.disable = () => {};
        globalThis.GL.Mesh = { getScreenQuad: () => ({}) };
        const texture = { bind() {}, width: 8, height: 8 };
        const previousTarget = LGraphTexture.getTargetTexture;
        LGraphTexture.getTargetTexture = () => ({ drawTo: draw => draw() });
        try {
            for (const [type, property, uniform] of [
                ['fx/lens', 'aberration', 'u_aberration'],
                ['fx/generic', 'value1', 'u_value1'],
                ['fx/vigneting', 'intensity', 'u_intensity'],
            ]) {
                const graph = new LiteGraph.LGraph();
                const node = graph.add(LiteGraph.createNode(type));
                const source = graph.add(LiteGraph.createNode('basic/cast'));
                const image = graph.add(LiteGraph.createNode('basic/cast'));
                const output = graph.add(LiteGraph.createNode('basic/watch'));
                node.connect(0, output, 0);
                image.connect(0, node, 0);
                image.setOutputData(0, texture);
                node.setProperty(property, 7);
                const input = node.exposeSlotValue(true, property);
                const slot = node.inputs.indexOf(input);
                assert.equal(slot, 1);
                let uniforms;
                const shader = { uniforms(values) { uniforms = values; return this; }, draw() {} };
                const lookup = type === 'fx/generic' ? node.constructor.shaders : node.constructor;
                const key = type === 'fx/generic' ? node.properties.fx : '_shader';
                const previous = lookup[key];
                lookup[key] = shader;
                try {
                    assert.ok(source.connect(0, node, slot));
                    for (const [incoming, expected] of [[0, 0], [undefined, 1], [null, 1]]) {
                        source.setOutputData(0, incoming);
                        node.onExecute();
                        assert.equal(uniforms[uniform], expected, type);
                    }
                    node.disconnectInput(slot);
                    node.onExecute();
                    assert.equal(uniforms[uniform], 7);
                } finally { lookup[key] = previous; }
            }
        } finally { LGraphTexture.getTargetTexture = previousTarget; }
    });
});

test('bokeh uses a local shape asset only while its optional texture slot is disconnected', () => {
    withFakeWebGL(() => {
        const graph = new LiteGraph.LGraph();
        const node = graph.add(LiteGraph.createNode('fx/bokeh'));
        const source = graph.add(LiteGraph.createNode('basic/cast'));
        const image = graph.add(LiteGraph.createNode('basic/cast'));
        const output = graph.add(LiteGraph.createNode('basic/watch'));
        node.connect(0, output, 0);
        image.connect(0, node, 0);
        image.connect(0, node, 2);
        image.setOutputData(0, {});
        assert.equal(node.exposeSlotValue(true, 'threshold'), node.inputs[3]);
        node.addInput('Shape', 'Texture');
        node.properties.shape = 'star';
        const original = LGraphTexture.getTexture;
        const lookups = [];
        LGraphTexture.getTexture = name => { lookups.push(name); return null; };
        try {
            source.connect(0, node, 4);
            source.setOutputData(0, undefined);
            node.onExecute();
            assert.deepEqual(lookups, []);
            node.disconnectInput(4);
            node.onExecute();
            assert.deepEqual(lookups, ['star']);
        } finally { LGraphTexture.getTexture = original; }
    });
});

test('Texture reads its optional input with only the texture output wired and clears missing data', () => {
    withFakeWebGL(() => {
        const graph = new LGraph();
        const source = graph.add(LiteGraph.createNode('basic/cast'));
        const node = graph.add(LiteGraph.createNode('texture/texture'));
        const sink = graph.add(LiteGraph.createNode('basic/watch'));
        node.addInput('in', 'Texture');
        for (const [name, type] of node.onGetOutputs()) node.addOutput(name, type);
        source.connect(0, node, 0);
        node.connect(0, sink, 0);
        const texture = { filename: 'source', width: 8, height: 4, setParameter() {} };
        source.setOutputData(0, texture);
        node.onExecute();
        assert.equal(sink.getInputData(0), texture);
        assert.deepEqual(node.outputs.map(output => output._data), [texture, 'source', 8, 4, 2]);
        node.disconnectInput(0);
        node.onExecute();
        assert.deepEqual(node.outputs.map(output => output._data), [null, '', null, null, null]);
        assert.equal(node._last_tex, null);
    });
});

test('Texture accepts native drops and rejects superseded or removed reads', () => {
    withFakeWebGL(() => {
        const savedReader = globalThis.FileReader;
        const readers = [];
        globalThis.FileReader = class {
            constructor() { readers.push(this); }
            readAsDataURL() { this.method = 'image'; }
            readAsArrayBuffer() { this.method = 'dds'; }
            abort() { this.aborted = true; this.onloadend(); }
            complete(result) { this.result = result; this.onloadend(); }
        };
        GL.Texture.fromURL = url => ({ url });
        GL.Texture.fromDDSInMemory = data => ({ data });
        try {
            const graph = new LGraph();
            const node = graph.add(LiteGraph.createNode('texture/texture'));
            assert.equal(node.onDropFile(new File(['one'], 'first.png')), true);
            assert.equal(node.onDropFile(new File(['two'], 'second.DDS')), true);
            assert.equal(readers[0].method, 'image');
            assert.equal(readers[0].aborted, true);
            assert.equal(readers[1].method, 'dds');
            readers[0].complete('stale image');
            const data = new ArrayBuffer(16);
            readers[1].complete(data);
            assert.equal(node._drop_texture.data, data);
            assert.equal(node.serialize().properties.name, 'second.DDS');
            node.setProperty('name', 'named resource');
            assert.equal(node._drop_texture, null);
            node.onDropFile(new File(['three'], 'third.png'));
            graph.remove(node);
            readers[2].complete('removed image');
            assert.equal(readers[2].aborted, true);
            assert.equal(node.properties.name, 'named resource');
        } finally {
            if (savedReader === undefined) delete globalThis.FileReader;
            else globalThis.FileReader = savedReader;
        }
    });
});

test('Color preserves its serialized fallback and fills a recreated texture at the current color', () => {
    withFakeWebGL(() => {
        gl.UNSIGNED_BYTE = 11;
        gl.HIGH_PRECISION_FORMAT = 12;
        GL.Texture = class {
            constructor(_width, _height, options) { this.type = options.type; }
            fill(color) { this.color = Array.from(color); }
        };
        const graph = new LGraph();
        const source = graph.add(LiteGraph.createNode('basic/cast'));
        const color = graph.add(LiteGraph.createNode('texture/color'));
        color.configure({ properties: { color: [0.25, 0.5, 0.75, 1] } });
        color.addInput('RGB', 'vec3');
        color.addInput('A', 'number');
        source.connect(0, color, 0);
        source.setOutputData(0, [0.75, 0.5, 0.25]);
        color.onExecute();
        assert.deepEqual(color.outputs[0]._data.color, [0.75, 0.5, 0.25, 1]);
        assert.deepEqual(Array.from(color.serialize().properties.color), [0.25, 0.5, 0.75, 1]);
        color.disconnectInput(0);
        color.onExecute();
        const old = color.outputs[0]._data;
        assert.deepEqual(old.color, [0.25, 0.5, 0.75, 1]);
        color.setProperty('precision', LGraphTexture.HIGH);
        color.onExecute();
        assert.notEqual(color.outputs[0]._data, old);
        assert.deepEqual(color.outputs[0]._data.color, old.color);
    });
});

test('Downsample keeps a feedback input out of the scratch pool until replacement', () => {
    withFakeWebGL(() => {
        GL.TEXTURE_2D = 10;
        GL.TEXTURE_MAG_FILTER = 11;
        const pool = [];
        const make = () => ({
            texture_type: GL.TEXTURE_2D, width: 1, height: 1, gl, magFilter: 7,
            setParameter(parameter, value) { if (parameter === GL.TEXTURE_MAG_FILTER) this.magFilter = value; },
            copyTo(target) { assert.notEqual(target, this, 'cannot render into its own input'); },
        });
        GL.Texture.getTemporary = () => pool.pop() ?? make();
        GL.Texture.releaseTemporary = (texture, context) => {
            assert.equal(context, texture.gl);
            assert.ok(!pool.includes(texture));
            pool.push(texture);
        };
        const graph = new LGraph();
        const source = graph.add(LiteGraph.createNode('basic/cast'));
        const node = graph.add(LiteGraph.createNode('texture/downsample'));
        const sink = graph.add(LiteGraph.createNode('basic/watch'));
        source.connect(0, node, 0);
        node.connect(0, sink, 0);
        source.setOutputData(0, make());
        node.onExecute();
        const first = sink.getInputData(0);
        source.setOutputData(0, first);
        node.onExecute();
        const second = sink.getInputData(0);
        assert.notEqual(second, first);
        assert.deepEqual(pool, [first]);

        second.copyTo = () => { throw new Error('render failed'); };
        source.setOutputData(0, second);
        assert.throws(() => node.onExecute(), /render failed/);
        assert.equal(second.magFilter, 7);
        assert.equal(sink.getInputData(0), second);
        assert.deepEqual(pool, [first]);
        graph.remove(node);
        assert.deepEqual(pool, [first, second]);
    });
});

test('Preview skips unavailable readback and draws directly in its texture context', () => {
    withFakeWebGL(() => {
        gl.DEPTH_COMPONENT = 21;
        gl.DEPTH_STENCIL = 22;
        const graph = new LGraph();
        const source = graph.add(LiteGraph.createNode('basic/cast'));
        const preview = graph.add(LiteGraph.createNode('texture/preview'));
        source.connect(0, preview, 0);
        const drawn = [];
        const canvas = {
            save() {}, restore() {},
            drawImage(texture) { drawn.push(texture); },
        };
        const allowPreview = preview.constructor.allow_preview;
        preview.constructor.allow_preview = true;
        try {
            source.setOutputData(0, { format: gl.DEPTH_COMPONENT });
            preview.onDrawBackground(canvas);
            source.setOutputData(0, { ready: false });
            preview.onDrawBackground(canvas);
            assert.deepEqual(drawn, []);
            const texture = { gl: canvas, handler: {} };
            canvas.webgl = true;
            source.setOutputData(0, texture);
            preview.onDrawBackground(canvas);
            assert.deepEqual(drawn, [texture]);
        } finally {
            preview.constructor.allow_preview = allowPreview;
        }
    });
});

test('shared texture rendering copies back aliases and releases scratch on failure', () => {
    withFakeWebGL(() => {
        const operations = [];
        const target = { handler: {}, gl, width: 8, height: 4, drawTo: draw => draw() };
        const wrapper = { handler: target.handler };
        const scratch = {
            setParameter() {},
            drawTo(draw) {
                operations.push('scratch');
                draw();
                operations.push('framebuffer restored');
            },
            copyTo(destination) { assert.equal(destination, target); operations.push('copy'); },
        };
        GL.Texture.getTemporary = (width, height, options, context) => {
            assert.deepEqual([width, height, options, context], [8, 4, target, gl]);
            return scratch;
        };
        GL.Texture.releaseTemporary = (texture, context) => {
            assert.deepEqual([texture, context], [scratch, gl]);
            operations.push('release');
        };

        LGraphTexture._drawToTexture(target, [{}], () => operations.push('direct'));
        LGraphTexture._drawToTexture(target, [wrapper], () => operations.push('shader'));
        assert.deepEqual(operations, ['direct', 'scratch', 'shader', 'framebuffer restored', 'copy', 'release']);

        operations.length = 0;
        assert.throws(() => LGraphTexture._drawToTexture(target, [target], () => { throw new Error('shader failed'); }), /shader failed/);
        assert.deepEqual(operations, ['scratch', 'framebuffer restored', 'release']);
    });
});

test('Texture Mix preserves REUSE identity and keeps it out of the copy target cache', () => {
    withFakeWebGL(() => {
        gl.disable = () => {};
        GL.Mesh = { getScreenQuad: () => ({}) };
        const make = width => ({ width, height: width, bind() {}, drawTo: draw => draw() });
        const first = make(4);
        const larger = make(8);
        const owned = make(8);
        const graph = new LGraph();
        const node = graph.add(LiteGraph.createNode('texture/mix'));
        const a = graph.add(LiteGraph.createNode('basic/cast'));
        const b = graph.add(LiteGraph.createNode('basic/cast'));
        const sink = graph.add(LiteGraph.createNode('basic/watch'));
        a.connect(0, node, 0);
        b.connect(0, node, 1);
        node.connect(0, sink, 0);
        a.setOutputData(0, first);
        b.setOutputData(0, larger);
        node.setProperty('size_from_biggest', true);
        let copiedTo;
        GL.Texture.getTemporary = () => ({
            setParameter() {}, drawTo: draw => draw(),
            copyTo(target) { copiedTo = target; },
        });
        GL.Texture.releaseTemporary = () => {};
        const ctor = node.constructor;
        const previousShader = ctor._shader_factor;
        const previousTarget = LGraphTexture.getTargetTexture;
        ctor._shader_factor = { uniforms() { return this; }, draw() {} };
        LGraphTexture.getTargetTexture = (origin, cached, mode) => {
            assert.equal(origin, larger);
            if (mode === LGraphTexture.REUSE) return origin;
            assert.notEqual(cached, larger);
            return owned;
        };
        try {
            node.setProperty('precision', LGraphTexture.REUSE);
            node.onExecute();
            assert.equal(copiedTo, larger);
            assert.equal(sink.getInputData(0), larger);
            assert.equal(node.serialize().properties.precision, LGraphTexture.REUSE);
            node.setProperty('precision', LGraphTexture.COPY);
            node.onExecute();
            assert.equal(sink.getInputData(0), owned);
        } finally {
            ctor._shader_factor = previousShader;
            LGraphTexture.getTargetTexture = previousTarget;
        }
    });
});
