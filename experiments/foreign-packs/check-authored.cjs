// Gives the flows of author-flows.mjs to a real Node-RED: every type must be known and every node made,
// the flows must come back unchanged, and the wired flow must answer as expected, also when it is put
// together from kept nodes. Other packs are checked when this Node-RED finds them: in the same
// node_modules, or in a second folder. Usage: node check-authored.cjs [work folder] [folder with packs]
const fs = require('fs'),
    http = require('http'),
    os = require('os'),
    path = require('path');
const work = path.resolve(process.argv[2] ?? path.join(__dirname, 'work'));
const RED = require(path.join(work, 'node_modules/node-red'));
const read = (name) => JSON.parse(fs.readFileSync(path.join(work, name), 'utf8'));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'litegraph-node-red-'));
const packFolder = process.argv[3] && path.resolve(process.argv[3], 'node_modules');
if (packFolder) {
    // Node-RED looks for packs in its user folder, by the dependencies of the package.json there
    fs.symlinkSync(packFolder, path.join(userDir, 'node_modules'), 'dir');
}
let got = [];
const failures = [];
const expect = (ok, message) => { if (!ok) failures.push(message); };

RED.init(http.createServer(), {
    userDir, httpAdminRoot: false, httpNodeRoot: false, disableEditor: true, credentialSecret: false,
    logging: { console: { level: 'off' } },
    functionGlobalContext: { sink: (value) => got.push(value) },
});

/** resolves when the deployed flows have started */
const deploy = async (flows) => {
    const started = new Promise((done) => RED.events.once('flows:started', done));
    await RED.runtime.flows.setFlows({ flows: { flows: structuredClone(flows) } });
    await Promise.race([started, wait(10000)]);
    const stored = (await RED.runtime.flows.getFlows({})).flows;
    expect(JSON.stringify(stored) === JSON.stringify(flows), 'Node-RED returned the flows changed');
};

(async () => {
    const ready = new Promise((done) => RED.events.once('flows:started', done)); // the empty flows of a new folder
    await RED.start();
    await Promise.race([ready, wait(10000)]);
    const all = read('authored-all.json');
    const known = new Set((await RED.runtime.nodes.getNodeList({})).flatMap((set) => set.types));
    const placed = all.filter((item) => !['tab', 'group'].includes(item.type));
    const unknown = placed.filter((item) => !known.has(item.type));
    expect(!unknown.length, `unknown types: ${unknown.map((item) => item.type).join(', ')}`);
    await deploy(all);
    const missing = placed.filter((item) => !RED.nodes.getNode(item.id));
    expect(!missing.length, `not made: ${missing.map((item) => item.type).join(', ')}`);

    let answers = 0;
    for (const name of ['authored-flow.json', 'authored-kept.json']) {
        const flow = read(name);
        await deploy(flow);
        got = [];
        const start = RED.nodes.getNode(flow.find((item) => item.name === 'start')?.id);
        for (const payload of [21, 3]) {
            start?.receive({ payload });
            await wait(200);
        }
        expect(JSON.stringify(got) === JSON.stringify([42, 'small: 3 (sorted)']), `${name} answered ${JSON.stringify(got)}`);
        answers += got.length;
    }

    const packs = read('authored-packs.json');
    const inPacks = packs.filter((item) => !['tab', 'group'].includes(item.type));
    const usable = inPacks.filter((item) => known.has(item.type));
    let made = 0;
    if (usable.length) {
        await deploy(packs.filter((item) => item.type === 'tab' || usable.includes(item)));
        const lost = usable.filter((item) => !RED.nodes.getNode(item.id));
        made = usable.length - lost.length;
        // a node may refuse to start without a server or an entity: LiteGraph must have said that something is missing
        const warned = new Set(read('authored-packs-warned.json'));
        const surprising = lost.filter((item) => !warned.has(item.type));
        expect(!surprising.length, `refused without a warning: ${surprising.map((item) => item.type).join(', ')}`);
    }
    const absent = inPacks.filter((item) => !known.has(item.type)).map((item) => item.type);
    console.log(`other packs: ${made}/${usable.length} nodes started, the others lack a setting we warned about${absent.length ? `; ${absent.length} not installed here: ${absent.join(', ')}` : ''}`);
    console.log(`authored flows in Node-RED ${RED.version()}: ${placed.length - missing.length}/${placed.length} nodes made, ${answers}/4 answers${failures.length ? ' FAIL' : ''}`);
})().catch((error) => failures.push(error.stack ?? String(error))).finally(async () => {
    for (const failure of failures) console.log(`  ${failure}`);
    await Promise.race([Promise.resolve(RED.stop()).catch(() => {}), wait(3000)]);
    fs.rmSync(userDir, { recursive: true, force: true });
    process.exit(failures.length ? 1 : 0);
});
