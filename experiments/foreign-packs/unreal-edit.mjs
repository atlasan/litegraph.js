import fs from 'node:fs';
import path from 'node:path';
import {
    fileURLToPath
} from 'node:url';
// Can Unreal text be edited and still read back? Checked with our own reader only, never in Unreal.

const R = fileURLToPath(new URL('../..', import.meta.url));
const S = process.argv[2] ?? fileURLToPath(new URL('./work', import.meta.url));
const log = console.log;
for (const k of ['log', 'info', 'warn', 'debug']) console[k] = () => {};
await import(R + '/build/litegraph.js');
const {
    Interop,
    registerInterop
} = await import(R + '/build/litegraph.interop.js');
registerInterop({
    only: ['unreal']
});
// whole template literals only; no regex over object nesting
const blobs = new Map();
const walk = d => {
    for (const e of fs.readdirSync(d, {
            withFileTypes: true
        })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith('.js'))
            for (const m of fs.readFileSync(p, 'utf8').matchAll(/`([^`]*Begin Object[^`]*)`/g))
                if (!m[1].includes('${')) blobs.set(m[1].replace(/\\\\/g, '\\'), e.name)
    }
};
walk(S + '/ueblueprint/tests');
const st = {
        blobs: blobs.size,
        read: 0,
        nodes: 0,
        moved: 0,
        movedOk: 0,
        rewired: 0,
        rewiredOk: 0,
        cloneOk: 0,
        clones: 0
    },
    bad = [];
const read = t => Interop.read(t, {
    format: 'unreal'
});
const wires = r => r.foreign.edges.map(e => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`).sort().join();
for (const [t, f] of blobs) {
    const r = read(t);
    if (!r.ok) {
        bad.push(f + ': ' + r.issues.map(i => i.code + ' ' + i.message)[0].slice(0, 110));
        continue
    }
    st.read++;
    st.nodes += r.foreign.nodes.length;
    // move: change only NodePosX lines of one node, reread, compare everything else
    const n = r.foreign.nodes[0];
    if (n?.raw && /NodePosX=/.test(n.raw)) {
        st.moved++;
        const t2 = t.replace(n.raw, n.raw.replace(/NodePosX=-?\d+/, 'NodePosX=4242'));
        const r2 = read(t2);
        if (r2.ok && r2.foreign.nodes[0].pos[0] === 4242 && wires(r2) === wires(r) && t2.split('\n').filter((l, i) => l !== t.split('\n')[
                i]).length === 1) st.movedOk++
    }
    // unlink the first wire on both pins, reread
    const e = r.foreign.edges[0];
    if (e) {
        st.rewired++;
        const cut = (txt, from, to) => {
            const node = r.foreign.nodes.find(x => x.key === from.node);
            if (!node) return txt;
            const raw = node.raw.split('\n').map(l => l.includes('PinId=' + from.port) ? l.replace(new RegExp(
                `${to.node} ${to.port},?`), '').replace('LinkedTo=(),', '') : l).join('\n');
            return txt.replace(node.raw, raw)
        };
        const t3 = cut(cut(t, e.from, e.to), e.to, e.from);
        const r3 = read(t3);
        if (r3.ok && r3.foreign.edges.length === r.foreign.edges.length - 1) st.rewiredOk++
    }
    // learn from paste: a copy with fresh name, node guid and pin ids is a separate valid node
    if (n?.raw) {
        st.clones++;
        const hex = () => [...Array(32)].map(() => '0123456789ABCDEF' [Math.random() * 16 | 0]).join('');
        const ids = new Map();
        const c = n.raw.replaceAll(n.key, n.key + '_c').replace(/NodeGuid=\w+/, () => 'NodeGuid=' + hex()).replace(/PinId=(\w+)/g, (_, i) =>
            'PinId=' + (ids.get(i) ?? ids.set(i, hex()).get(i))).replace(/LinkedTo=\([^)]*\),?/g, '');
        const r4 = read(t + '\n' + c);
        if (r4.ok && r4.foreign.nodes.length === r.foreign.nodes.length + 1 && wires(r4) === wires(r)) st.cloneOk++
    }
}
log(st, 'not read:', bad.length, [...new Set(bad.map(b => b.split(':')[0]))]);