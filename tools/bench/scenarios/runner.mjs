// The headless runner as its clients see it: the real server in a child process, over its WebSocket.
// `run(client, graphs)` returns the numbers of one case: `ns` (less is better) and `counters`.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

async function latency(times, work) {
    const list = [];
    for (let index = 0; index < times; index++) { const start = performance.now(), spent = await work(index); list.push((typeof spent === 'number' ? spent : performance.now() - start) * 1e6); }
    return { ns: Math.min(...list), medianNs: median(list) };
}
/** opens and starts a workflow, lets it run for `ms`, and reads its steps, CPU time and messages */
async function running(client, file, ms) {
    await client.ask('open_graph', { file });
    await client.ask('control_graph', { graphId: file, action: 'start' });
    await sleep(300); // past the first steps
    const before = (await client.ask('control_graph', { graphId: file, action: 'status' })).data.iteration;
    client.received.execution_state = 0;
    const cpu = await client.cpu(), start = performance.now();
    await sleep(ms);
    const spent = performance.now() - start, used = (await client.cpu()) - cpu, messages = client.received.execution_state;
    const after = (await client.ask('control_graph', { graphId: file, action: 'status' })).data.iteration;
    await client.ask('unload_graph', { graphId: file });
    const steps = after - before;
    return { steps, spent, used, messages };
}

export default [
    {
        id: 'runner/boot', title: 'Start the server until it listens', unit: 'process', sizes: [1],
        run: async (client) => ({ ns: client.bootMs * 1e6 }),
    },
    {
        id: 'runner/open', title: 'Open a workflow (a new worker loads the library, unless a spare one is ready)', unit: 'open', sizes: [100],
        run: (client, graphs, size) => latency(5, async () => {
            const file = graphs.control(size);
            const start = performance.now();
            await client.ask('open_graph', { file });
            const spent = performance.now() - start;
            await client.ask('unload_graph', { graphId: file });
            await sleep(800); // a spare worker gets the time to load, as between two people opening something
            return spent;
        }),
    },
    {
        id: 'runner/status', title: 'A command and its answer', unit: 'command', sizes: [100],
        async run(client, graphs, size) {
            const file = graphs.control(size);
            await client.ask('open_graph', { file });
            const result = await latency(300, () => client.ask('control_graph', { graphId: file, action: 'status' }));
            await client.ask('unload_graph', { graphId: file });
            return result;
        },
    },
    {
        id: 'runner/update', title: 'Push a changed graph and get it back', unit: 'update', sizes: [1000],
        async run(client, graphs, size) {
            const file = graphs.control(size);
            const { data } = await client.ask('open_graph', { file });
            const result = await latency(8, () => client.ask('update_graph', { graphId: file, serializedGraph: data.serializedGraph }));
            await client.ask('unload_graph', { graphId: file });
            return result;
        },
    },
    {
        id: 'runner/step', title: 'CPU time per step of a running graph, with everything around it', unit: 'step', sizes: [1, 1000],
        async run(client, graphs, size) {
            const { steps, spent, used } = await running(client, graphs.control(size), 1500);
            return { ns: (used * 1e6) / Math.max(steps, 1), counters: { 'steps/s': Math.round(steps / (spent / 1000)), '% CPU': Math.round((used / spent) * 100) } };
        },
    },
    {
        id: 'runner/still', title: 'CPU time per step of a graph in which nothing changes', unit: 'step', sizes: [1000],
        async run(client, graphs, size) {
            const { steps, spent, used } = await running(client, graphs.still(size), 1500);
            return { ns: (used * 1e6) / Math.max(steps, 1), counters: { 'steps/s': Math.round(steps / (spent / 1000)), '% CPU': Math.round((used / spent) * 100) } };
        },
    },
    {
        id: 'runner/events', title: 'CPU time per step when an event runs through every node', unit: 'step', sizes: [100],
        async run(client, graphs, size) {
            const { steps, spent, used, messages } = await running(client, graphs.events(size), 1500);
            return { ns: (used * 1e6) / Math.max(steps, 1), counters: { 'steps/s': Math.round(steps / (spent / 1000)), '% CPU': Math.round((used / spent) * 100), 'messages/s': Math.round(messages / (spent / 1000)) } };
        },
    },
];
