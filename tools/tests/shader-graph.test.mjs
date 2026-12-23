import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

new Function(fs.readFileSync(new URL('../../vendor/gl-matrix-min.js', import.meta.url), 'utf8')).call(globalThis);
const { LiteGraph, LGraph, LGShaderContext } = await import('../../.lg/local-build/build/litegraph.full.js');

const make = type => LiteGraph.createNode(type);
const uniforms = node => node.subgraph.findNodesByType('shader::input/uniform');

test('shader graph reload preserves dynamic slot order, outer links and inner uniforms', () => {
    const graph = new LGraph();
    const source = graph.add(make('basic/const'));
    const shader = graph.add(make('texture/shaderGraph'));
    shader.removeInput(0);
    shader.addInput('gain', 'number');
    shader.addInput('in', 'texture');
    source.connect(0, shader, 0);
    const gain = uniforms(shader)[0];
    gain.connect(0, shader.subgraph.findNodesByType('shader::output/fragcolor')[0], 0);
    const saved = JSON.parse(JSON.stringify(graph.serialize()));
    const restored = new LGraph();
    let configured = 0;
    restored.events.on('node-added', ({ detail: { node } }) => {
        if (node.type === shader.type) node.subgraph.events.on('configured', () => { configured++; });
    });
    restored.configure(saved);
    const loaded = restored.getNodeById(shader.id);
    assert.deepEqual(loaded.inputs.map(input => input.name), ['gain', 'in']);
    assert.equal(loaded.getInputNode(0).id, source.id);
    assert.deepEqual(uniforms(loaded).map(node => node.properties.name), ['gain', 'in']);
    assert.equal(uniforms(loaded)[0].id, gain.id);
    assert.equal(configured, 1);
    assert.match(new LGShaderContext().computeCodeBlocks(loaded.subgraph).uniforms, /uniform float u_gain;/);
});

test('shader code generation reports a missing fragment output and resolves host-defined uniforms', () => {
    const shader = make('texture/shaderGraph');
    const context = new LGShaderContext();
    const uniform = uniforms(shader)[0];
    const version = shader.subgraph._version;
    uniform.setProperty('type', '');
    assert.ok(shader.subgraph._version > version);
    context.onGetPropertyInfo = name => {
        assert.equal(name, 'in');
        return { type: 'sampler2D' };
    };
    const compiled = context.computeCodeBlocks(shader.subgraph);
    assert.match(compiled.uniforms, /uniform sampler2D u_in;/);
    assert.match(compiled.fs_code, /texture2D\(u_in,/);
    assert.doesNotThrow(() => shader.getExtraMenuOptions()[0].callback());

    shader.subgraph.remove(shader.subgraph.findNodesByType('shader::output/fragcolor')[0]);
    assert.equal(context.computeCodeBlocks(shader.subgraph), null);
    assert.equal(context.computeShaderCode(shader.subgraph), null);
    const previous = LiteGraph.catch_exceptions;
    try {
        LiteGraph.catch_exceptions = true;
        assert.equal(context.computeShader(shader.subgraph), null);
        assert.doesNotThrow(() => shader.getExtraMenuOptions()[0].callback());
        LiteGraph.catch_exceptions = false;
        assert.throws(() => context.computeShader(shader.subgraph), /no fragment output/);
    } finally {
        LiteGraph.catch_exceptions = previous;
    }
});

test('GLSL function edits follow the signature and saved three-port step keeps its value wire', () => {
    const shader = make('texture/shaderGraph');
    const graph = shader.subgraph;
    const output = graph.findNodesByType('shader::output/fragcolor')[0];
    const func = graph.add(make('shader::math/func'));
    const value = graph.add(make('shader::const/const'));
    assert.ok(value);
    assert.equal(func.inputs.length, 1);
    func.setProperty('func', 'atan2');
    assert.deepEqual(func.inputs.map(slot => slot.name), ['y', 'x']);
    func.setProperty('func', 'smoothstep');
    assert.equal(func.inputs.length, 3);
    func.setProperty('func', 'floor');
    assert.equal(func.inputs.length, 1);
    func.setProperty('func', 'step');
    assert.equal(func.inputs.length, 2);
    func.addInput('legacy value', 'float');
    value.connect(0, func, 2);
    func.connect(0, output, 0);
    const copy = make('texture/shaderGraph');
    copy.configure(JSON.parse(JSON.stringify(shader.serialize())));
    const loaded = copy.subgraph.getNodeById(func.id);
    assert.equal(loaded.getInputNode(2).id, value.id);
    assert.match(new LGShaderContext().computeCodeBlocks(copy.subgraph).fs_code,
        new RegExp(`step\\(1\\.0, link_${value.id}_0\\)`));
});

test('cubemap uniforms and named stage helpers keep the host code blocks compatible', () => {
    const shader = make('texture/shaderGraph');
    const context = new LGShaderContext();
    uniforms(shader)[0].setProperty('type', 'cubemap');
    assert.match(context.computeCodeBlocks(shader.subgraph).uniforms, /uniform samplerCube u_in;/);
    context.addFunction('shared', 'shared code');
    context.addFunction('sample', 'stage code', { vs: true, fs: true });
    context.addFunction('sample', 'stage code', { fs: true });
    assert.equal(context._functions.shared, 'shared code');
    assert.equal(context._codeparts.vs_functions, 'stage code\n');
    assert.equal(context._codeparts.fs_functions, 'stage code\n');
    context.clear();
    context.addFunction('sample', 'new code', { fs: true });
    assert.equal(context._codeparts.fs_functions, 'new code\n');
});

test('dedicated execution ports do not become shader uniforms or move saved data ports', () => {
    const graph = new LGraph();
    const shader = graph.add(make('texture/shaderGraph'));
    shader.addInput('gain', 'number');
    const trigger = shader.addOnTriggerInput();
    shader.addOnExecutedOutput();
    assert.deepEqual(uniforms(shader).map(node => node.properties.name), ['in', 'gain']);
    const saved = JSON.parse(JSON.stringify(graph.serialize()));
    const copy = new LGraph();
    copy.configure(saved);
    const loaded = copy.getNodeById(shader.id);
    assert.equal(loaded.findInputSlot('onTrigger'), trigger);
    assert.deepEqual(loaded.inputs.map(({ name, type }) => [name, type]), shader.inputs.map(({ name, type }) => [name, type]));
    assert.deepEqual(uniforms(loaded).map(node => node.properties.name), ['in', 'gain']);
});

test('codegen-only contexts can be disposed repeatedly without losing host templates or code generation', () => {
    const shader = make('texture/shaderGraph');
    const context = new LGShaderContext();
    context.vs_template = 'host vertex template';
    context.dispose();
    context.dispose();
    assert.equal(context.vs_template, 'host vertex template');
    assert.match(context.computeCodeBlocks(shader.subgraph).uniforms, /sampler2D u_in/);
});

test('host-provided older LiteGL programs stay cached and dispose without a Shader.delete method', () => {
    const saved = globalThis.gl;
    const program = {}, vs = {}, fs = {};
    const deleted = [];
    const gl = { isProgram: value => value === program, deleteProgram: value => deleted.push(value),
        isShader: () => true, deleteShader: value => deleted.push(value) };
    const context = new LGShaderContext();
    const graph = new LGraph();
    let builds = 0;
    context.computeShader = () => { builds++; return { gl, program, vs_shader: vs, fs_shader: fs }; };
    globalThis.gl = gl;
    try {
        const shader = context.getShader(graph);
        assert.equal(context.getShader(graph), shader);
        assert.equal(builds, 1);
        context.dispose();
        context.dispose();
        assert.deepEqual(deleted, [program, vs, fs]);
    } finally { globalThis.gl = saved; }
});
