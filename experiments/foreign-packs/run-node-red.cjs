// Runs flows.cjs in the real Node-RED runtime and saves what arrives at each sink: the reference for run-litegraph.mjs.
const S = require('path').resolve(process.argv[2] ?? __dirname + '/work'),
    http = require('http'),
    fs = require('fs'),
    path = require('path');
const flows = require('./flows.cjs');
const RED = require(S + '/node_modules/node-red');
const got = {};
const userDir = path.join(S, 'user-dir');
fs.mkdirSync(userDir, {
    recursive: true
});
RED.init(http.createServer(), {
    userDir,
    httpAdminRoot: false,
    httpNodeRoot: false,
    disableEditor: true,
    nodesDir: [S + '/node_modules/node-red-node-random', S + '/node_modules/node-red-contrib-moment'],
    logging: {
        console: {
            level: 'off'
        }
    },
    functionGlobalContext: {
        sink: (z, m) => (got[z] ??= []).push(flows.clean(m))
    },
    credentialSecret: false
});
(async () => {
    await RED.start();
    await new Promise(r => setTimeout(r, 1500));
    const all = [];
    flows.forEach((f, i) => {
        const z = 'f' + i;
        all.push({
            id: z,
            type: 'tab',
            label: f.name
        }, ...flows.expand(f, z), {
            id: z + '-sink',
            type: 'function',
            z,
            func: `global.get('sink')('${z}',msg);`,
            outputs: 1,
            wires: [
                []
            ]
        })
    });
    await RED.runtime.flows.setFlows({
        flows: {
            flows: all
        }
    });
    await new Promise(r => setTimeout(r, 1000));
    for (const [i, f] of flows.entries()) {
        const n = RED.nodes.getNode('f' + i + '-0');
        for (const m of f.msgs) n?.receive(structuredClone(m))
    }
    await new Promise(r => setTimeout(r, 900));
    fs.writeFileSync(path.join(S, 'node-red.json'), JSON.stringify(flows.map((f, i) => got['f' + i] ?? [])));
    const t = (await RED.runtime.nodes.getNodeList({})).filter(n => n.err);
    console.log('flows with output', Object.keys(got).length, 'load errors', t.map(x => x.id + ':' + x.err));
    process.exit(0)
})();