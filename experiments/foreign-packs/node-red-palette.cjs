// What Node-RED packs declare about their nodes (the .html half) and what they ask of RED (the .js half).
// The declarations run with a recording stub. node:vm is not a security boundary: use it on packages you trust.
const fs = require('fs'),
    path = require('path'),
    vm = require('vm');
const S = path.resolve(process.argv[2] ?? path.join(__dirname, 'work'));
const packs = [path.join(S, 'node_modules/@node-red/nodes')];
for (const d of Object.keys(JSON.parse(fs.readFileSync(path.join(S, 'package.json'))).dependencies))
    if (d !== 'node-red') packs.push(path.join(S, 'node_modules', d));
const any = () => {
    const f = function() {
        return any()
    };
    return new Proxy(f, {
        get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function*() {} : k === 'length' ? 0 : k ===
            'then' ? undefined : any(),
        apply: () => any(),
        construct: () => any()
    })
};
const walk = (d, o = []) => {
    for (const e of fs.readdirSync(d, {
            withFileTypes: true
        })) {
        if (e.name === 'node_modules' || e.name === 'locales' || e.name === 'examples' || e.name === 'test') continue;
        const p = path.join(d, e.name);
        e.isDirectory() ? walk(p, o) : o.push(p)
    }
    return o
};
const rows = [];
for (const pack of packs) {
    const pj = JSON.parse(fs.readFileSync(path.join(pack, 'package.json')));
    const map = pj['node-red']?.nodes;
    const js = map ? Object.values(map).map(f => path.join(pack, f)) : walk(pack).filter(f => f.endsWith('.js') && fs.existsSync(f.replace(
        /\.js$/, '.html')));
    const types = [],
        errs = [],
        apis = {};
    for (const f of js) {
        const h = f.replace(/\.js$/, '.html');
        if (!fs.existsSync(h)) {
            errs.push('no html ' + path.basename(f));
            continue
        }
        const html = fs.readFileSync(h, 'utf8');
        const RED = new Proxy({
            nodes: new Proxy({
                registerType: (n, d) => types.push({
                    n,
                    d,
                    f: path.basename(f)
                })
            }, {
                get: (t, k) => t[k] ?? any()
            }),
            _: s => String(s)
        }, {
            get: (t, k) => t[k] ?? any()
        });
        const ctx = {
            RED,
            $: any(),
            jQuery: any(),
            window: any(),
            document: any(),
            console: {
                log() {},
                warn() {},
                error() {}
            },
            setTimeout() {},
            ace: any(),
            monaco: any(),
            location: any(),
            navigator: any()
        };
        vm.createContext(ctx);
        for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
            if (!/type\s*=\s*["']?(text|application)\/javascript/i.test(m[1]) && /type=/i.test(m[1])) continue;
            if (!m[2].trim()) continue;
            try {
                vm.runInContext(m[2], ctx, {
                    timeout: 2000
                })
            } catch (e) {
                errs.push(path.basename(f) + ': ' + e.message.slice(0, 80))
            }
        }
        const src = fs.readFileSync(f, 'utf8');
        for (const m of src.matchAll(/\bRED\.([a-zA-Z]+(?:\.[a-zA-Z]+)?)/g)) apis[m[1]] = (apis[m[1]] || 0) + 1;
    }
    const cfg = types.filter(t => t.d.category === 'config');
    const vis = types.filter(t => t.d.category !== 'config');
    const field = {};
    let typedInput = 0,
        cfgref = 0,
        fields = 0;
    for (const t of vis)
        for (const [k, v] of Object.entries(t.d.defaults || {})) {
            fields++;
            if (v && v.type) cfgref++;
            const y = v?.value === null ? 'null' : Array.isArray(v?.value) ? 'array' : typeof v?.value;
            field[y] = (field[y] || 0) + 1
        }
    rows.push({
        pack: pj.name + '@' + pj.version,
        visible: vis.length,
        config: cfg.length,
        portsKnown: vis.filter(t => Number.isInteger(t.d.inputs) && Number.isInteger(t.d.outputs)).length,
        variableOutputs: vis.filter(t => t.d.defaults?.outputs).length,
        fields,
        cfgref,
        field,
        creds: types.filter(t => t.d.credentials).length,
        errs,
        apis
    });
    if (process.argv[3]) console.log(vis.map(t => t.n + ':' + t.d.inputs + '/' + t.d.outputs).join(' '));
}
for (const r of rows) {
    console.log(JSON.stringify({
        ...r,
        apis: Object.entries(r.apis).sort((a, b) => b[1] - a[1]).slice(0, 22).map(x => x.join(' ')).join(', ')
    }))
}