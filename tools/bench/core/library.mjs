// Loads one LiteGraph build. `base` is a directory URL (file: or http:), so Node, Bun and pages share it.
//
//   src        the modules of src/, with the node families the scenarios use
//   headless | core | full | standard | mini     a bundle of build/ under `base`

const BUNDLES = { headless: 'litegraph.headless.js', full: 'litegraph.full.js', standard: 'litegraph.js', mini: 'litegraph.mini.js' };
export const BUILDS = ['src', ...Object.keys(BUNDLES)];
const FAMILIES = ['base', 'events', 'interface', 'input', 'math', 'math3d', 'strings', 'logic', 'objects', 'watch'];

export async function loadLibrary(base, build = 'src') {
    const at = (file) => new URL(file, base).href;
    const start = performance.now();
    let compile = null;
    if (build === 'src') {
        const { LiteGraph } = await import(at('src/litegraph.js'));
        LiteGraph.debug_level = 0;
        for (const family of FAMILIES) await import(at(`src/nodes/${family}.js`));
        await import(at('src/nodes/lists.js')).catch(() => {}); // older commits have no list nodes
        await import(at('src/init_litegraph.js'));
        compile = await Promise.all(['plan', 'mixed'].map((file) => import(at(`src/compile/${file}.js`)))).then((parts) => Object.assign({}, ...parts), () => null);
    } else {
        if (!BUNDLES[build]) throw new Error(`unknown build "${build}" (${BUILDS.join(', ')})`);
        await import(at(`build/${BUNDLES[build]}`));
        compile = await import(at('build/litegraph.compile.js')).catch(() => null);
    }
    const { LiteGraph } = globalThis;
    await LiteGraph.LibraryManager?.ready;
    return prepare(LiteGraph, compile, performance.now() - start);
}

/** the library as scenarios receive it */
export function prepare(LiteGraph, compile, loadMs = 0) {
    LiteGraph.debug_level = 0;
    LiteGraph.catch_exceptions = false;
    return { LiteGraph, LGraph: LiteGraph.LGraph, LGraphCanvas: LiteGraph.LGraphCanvas, compile, loadMs };
}
