// Fixed 400-step checksum (all variants must agree), then warm up and time for `ms`.
export function measure(step, nodes, ms) {
    let sum = 0;
    let index = 0;
    for (; index < 400; index++) sum += step(index * 0.015625);
    const batch = Math.max(1, Math.round(2000 / nodes));
    const run = (limit) => {
        const start = performance.now();
        let steps = 0;
        let sink = 0;
        do {
            for (let turn = 0; turn < batch; turn++) sink += step(index++ * 0.015625);
            steps += batch;
        } while (performance.now() - start < limit);
        return { ns: ((performance.now() - start) * 1e6) / steps / nodes, sink };
    };
    run(ms / 3);
    const { ns, sink } = run(ms);
    console.log(JSON.stringify({ checksum: sum.toPrecision(12), nsPerNode: Number(ns.toPrecision(4)), rssMB: Math.round(process.memoryUsage().rss / 1e6), finite: Number.isFinite(sink) }));
}
