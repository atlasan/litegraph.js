// litegl was ported from a global script to an ES module. These cover what that port
// broke: helpers that lost `static`, globals the file still reads unqualified, and
// classes that were never attached to GL. Texture/fx nodes failed on all of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const root = new URL('../../', import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), 'utf8');

// litegl expects a browser page with gl-matrix already loaded.
globalThis.window ??= globalThis;
new Function(read('vendor/gl-matrix-min.js')).call(globalThis);
const { GL, Shader } = await import('../../vendor/litegl.js');

// Minimal WebGL context: enough for a Shader to compile, link and introspect.
function fakeContext() {
    const calls = { sources: [] };
    const gl = {
        context_id: 0, webgl_version: 1, shaders: {},
        VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
        ACTIVE_UNIFORMS: 5, ACTIVE_ATTRIBUTES: 6,
        createProgram: () => ({}),
        createShader: (type) => ({ type }),
        shaderSource: (shader, source) => calls.sources.push(source),
        compileShader() {},
        getShaderParameter: () => true,
        attachShader() {},
        linkProgram() {},
        getProgramParameter: (program, name) => (name === 4 ? true : 0),
    };
    return { gl, calls };
}

test('Shader and Mesh helpers called as Shader.x() / Mesh.x() are static', () => {
    for (const name of ['injectCode', 'compileSource', 'getBlendShader', 'getBlurShader',
        'getCubemapShowShader', 'getCubemapCopyShader', 'getFlatShader']) {
        assert.equal(typeof Shader[name], 'function', `Shader.${name}`);
    }
    for (const name of ['plane', 'plane2D', 'point', 'cube', 'box', 'circle', 'cylinder',
        'cone', 'sphere', 'grid', 'icosahedron']) {
        assert.equal(typeof GL.Mesh[name], 'function', `Mesh.${name}`);
    }
});

test('GL exposes Texture and is published globally like the original litegl', () => {
    assert.equal(typeof GL.Texture, 'function');
    assert.equal(GL.Texture.name, 'Texture');
    assert.equal(globalThis.GL, GL);
    assert.equal(typeof globalThis.getTime, 'function');
});

test('a Shader compiles both stages with the WebGL define injected', () => {
    const { gl, calls } = fakeContext();
    const saved = globalThis.gl;
    globalThis.gl = gl;
    try {
        const shader = new Shader('void main(){}', '#version 300 es\nvoid main(){}', { A: 1 });
        assert.equal(shader.gl, gl);
        assert.deepEqual(calls.sources, [
            '#define WEBGL1\n#define A 1\nvoid main(){}',
            '#version 300 es\n#define WEBGL1\n#define A 1\n\nvoid main(){}',
        ]);
    } finally {
        globalThis.gl = saved;
    }
});

// Static check: as modules these files run in strict mode, so any name that is neither
// declared nor a real global is a ReferenceError waiting for its code path.
test('litegl and the WebGL node files only use declared names', () => {
    const require = createRequire(new URL('package.json', root));
    const espree = require('espree');
    const { analyze } = require('eslint-scope');
    const browser = ['window', 'document', 'location', 'Image', 'XMLHttpRequest', 'WebGLRenderbuffer'];
    const glMatrix = ['glMatrix', 'vec2', 'vec3', 'vec4', 'mat3', 'mat4', 'quat'];
    const litegl = read('vendor/litegl.js');
    // what litegl itself publishes with `global.X = ...`
    const published = [...litegl.matchAll(/global\.(\w+)\s*=/g)].map((m) => m[1]);
    const allowed = {
        'vendor/litegl.js': [...browser, ...glMatrix, ...published, 'WBin'],
        // LS is litescene, checked through window.LS; enableWebGLCanvas through typeof
        'src/nodes/gltextures.js': [...browser, ...glMatrix, 'LS', 'enableWebGLCanvas'],
        'src/nodes/glfx.js': ['LS'],
        'src/nodes/glshaders.js': [],
        // its WebGL nodes register only once litegl has published GL and gl
        'src/nodes/geometry.js': [...glMatrix, 'GL', 'gl'],
    };
    for (const [file, ok] of Object.entries(allowed)) {
        const ast = espree.parse(read(file), { ecmaVersion: 'latest', sourceType: 'module', range: true });
        const free = analyze(ast, { ecmaVersion: 2022, sourceType: 'module' }).globalScope.through
            .map((ref) => ref.identifier.name)
            .filter((name) => !(name in globalThis) && !ok.includes(name));
        assert.deepEqual([...new Set(free)], [], file);
    }
});

test('Texture.uploadData accepts null options', () => {
    const fake = { bound: 0 };
    const texture = Object.create(GL.Texture.prototype);
    Object.assign(texture, { gl: { ...fakeContext().gl, texImage2D() {}, pixelStorei() {}, bindTexture() {}, generateMipmap() {} }, width: 1, height: 1,
        texture_type: GL.TEXTURE_2D, format: 1, type: 1, bind() { fake.bound++; } });
    assert.doesNotThrow(() => texture.uploadData(new Uint8Array(4), null, true));
    assert.equal(fake.bound, 1);
});

// Class.member reads where the member is only an instance field: static pixel_shader
// written as a field, a cache checked under a name it is never stored under, and so on.
test('node classes only read static members through the class', () => {
    const require = createRequire(new URL('package.json', root));
    const espree = require('espree');
    // optional hooks an embedding app may assign
    const hooks = ['LGAudio.onProcessAudioURL', 'LGraphTexture.storeTexture', 'MIDIInterface.on_message'];
    const builtin = ['prototype', 'name', 'call', 'apply', 'bind', 'length'];
    const walk = (n, f) => {
        if (!n || typeof n.type !== 'string') return;
        f(n);
        for (const v of Object.values(n)) {
            if (Array.isArray(v)) v.forEach((c) => walk(c, f));
            else if (v && typeof v.type === 'string') walk(v, f);
        }
    };
    const files = ['src/lgraphnode.js', ...fs.readdirSync(new URL('src/nodes/', root)).filter((f) => f.endsWith('.js')).map((f) => `src/nodes/${f}`)];
    const problems = [];
    for (const file of files) {
        const ast = espree.parse(read(file), { ecmaVersion: 'latest', sourceType: 'module', loc: true });
        const statics = {};
        walk(ast, (n) => {
            if (n.type === 'ClassDeclaration' && n.id) {
                statics[n.id.name] = new Set(n.body.body.filter((m) => m.static && m.key?.name).map((m) => m.key.name));
            }
        });
        walk(ast, (n) => {
            if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && statics[n.left.object.name]) {
                statics[n.left.object.name].add(n.left.property.name);
            }
        });
        walk(ast, (n) => {
            if (n.type !== 'MemberExpression' || n.computed || !statics[n.object.name]) return;
            const ref = `${n.object.name}.${n.property.name}`;
            if (!statics[n.object.name].has(n.property.name) && !builtin.includes(n.property.name) && !hooks.includes(ref)) {
                problems.push(`${file}:${n.loc.start.line} ${ref}`);
            }
        });
    }
    assert.deepEqual(problems, []);
});

function trackedContext() {
    const { gl, calls } = fakeContext();
    calls.programs = [];
    calls.stages = [];
    gl.context_generation = 0;
    gl.detachShader = () => {};
    gl.deleteProgram = program => calls.programs.push(program);
    gl.deleteShader = stage => calls.stages.push(stage);
    return { gl, calls };
}

test('Shader relinking retains its native program, releases owned stages and deletes through the original context once', () => {
    const saved = globalThis.gl;
    const { gl, calls } = trackedContext();
    globalThis.gl = gl;
    try {
        const shader = new Shader('void main(){}', 'void main(){}');
        const previous = [shader.program, shader.vs_shader, shader.fs_shader];
        shader.updateShader('void main(){}', 'void main(){}');
        assert.equal(shader.program, previous[0]);
        assert.equal(calls.programs.length, 1);
        assert.notEqual(calls.programs[0], previous[0]);
        const temporary = calls.programs[0];
        assert.deepEqual(calls.stages, previous.slice(1));
        const replacement = [shader.program, shader.vs_shader, shader.fs_shader];
        // Another renderer becoming current must not receive this renderer's deletes.
        globalThis.gl = trackedContext().gl;
        shader.delete();
        shader.delete();
        assert.deepEqual(calls.programs, [temporary, replacement[0]]);
        assert.deepEqual(calls.stages, [...previous.slice(1), ...replacement.slice(1)]);
        assert.equal(shader.program, null);
    } finally { globalThis.gl = saved; }
});

test('a failed Shader edit keeps the prior program and releases newly allocated stages/programs', () => {
    const saved = globalThis.gl;
    const { gl, calls } = trackedContext();
    globalThis.gl = gl;
    try {
        const shader = new Shader('void main(){}', 'void main(){}');
        const previous = [shader.program, shader.vs_shader, shader.fs_shader];
        gl.getShaderParameter = stage => stage.type !== gl.FRAGMENT_SHADER;
        gl.getShaderInfoLog = () => 'bad fragment';
        assert.throws(() => shader.updateShader('void main(){}', 'broken'), /bad fragment/);
        assert.equal(shader.program, previous[0]);
        assert.equal(calls.stages.length, 2);
        assert.equal(calls.programs.length, 0);
        assert.ok(!calls.stages.includes(previous[1]));
        gl.getShaderParameter = () => true;
        gl.getProgramParameter = () => false;
        gl.getProgramInfoLog = () => 'bad link';
        assert.throws(() => shader.updateShader('void main(){}', 'void main(){}'), /bad link/);
        assert.equal(shader.program, previous[0]);
        assert.equal(calls.stages.length, 4);
        assert.equal(calls.programs.length, 1);
        assert.notEqual(calls.programs[0], previous[0]);
        shader.delete();
    } finally { globalThis.gl = saved; }
});

test('Shader cleanup never deletes borrowed compiled stages or stale handles from a lost epoch', () => {
    const saved = globalThis.gl;
    const { gl, calls } = trackedContext();
    globalThis.gl = gl;
    try {
        const vertex = { compiled: 'vertex' }, fragment = { compiled: 'fragment' };
        const shader = new Shader(vertex, fragment);
        shader.delete();
        assert.equal(calls.programs.length, 1);
        assert.deepEqual(calls.stages, []);
        const lost = new Shader('void main(){}', 'void main(){}');
        gl.context_generation++;
        lost.delete();
        assert.equal(calls.programs.length, 1);
        assert.deepEqual(calls.stages, []);
    } finally { globalThis.gl = saved; }
});

test('Texture and FBO delete only their own original-context handles, once', () => {
    const saved = globalThis.gl;
    const deleted = [];
    const original = { deleteTexture: value => deleted.push(['texture', value]),
        deleteFramebuffer: value => deleted.push(['framebuffer', value]) };
    const texture = Object.assign(Object.create(GL.Texture.prototype), { gl: original, handler: {} });
    const fbo = Object.assign(Object.create(GL.FBO.prototype), { gl: original, handler: {} });
    const handles = [texture.handler, fbo.handler];
    globalThis.gl = { deleteTexture() { assert.fail('wrong texture context'); },
        deleteFramebuffer() { assert.fail('wrong framebuffer context'); } };
    try {
        texture.delete(); texture.delete();
        fbo.delete(); fbo.delete();
        assert.deepEqual(deleted, [['texture', handles[0]], ['framebuffer', handles[1]]]);
    } finally { globalThis.gl = saved; }
});
