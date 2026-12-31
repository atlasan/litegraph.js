// The timing loop. No imports, so the same file runs in Node, Bun, a compiled binary and a page.

const now = () => performance.now();

export function median(list) {
    const sorted = [...list].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Times `run()`: warm up, size a batch to `batchMs`, then take `samples` batches.
 * The fastest batch is the headline: other work on the machine only ever adds time, and batches
 * shorter than a scheduler slice leave many undisturbed. (Thread CPU time would exclude that work,
 * but Linux counts it in ticks of milliseconds.) The median and the spread say how far to trust it.
 * @param {() => unknown} run
 * @param {{ops?: number, warmMs?: number, batchMs?: number, samples?: number, before?: () => void}} [options]
 *   `ops`: what one run counts as (nodes stepped, ...); `before`: untimed work before every single run
 * @returns {{ns: number, medianNs: number, spread: number, runs: number}} nanoseconds per op
 */
export function measure(run, { ops = 1, warmMs = 100, batchMs = 1.5, samples = 60, maxMs = 200, before } = {}) {
    let runs = 0;
    const batch = (count) => {
        if (before) {
            let total = 0;
            for (let index = 0; index < count; index++) { before(); const start = now(); run(); total += now() - start; }
            runs += count;
            return total;
        }
        const start = now();
        for (let index = 0; index < count; index++) run();
        runs += count;
        return now() - start;
    };
    let spent = 0, count = 1, last = 0;
    while (spent < warmMs) {
        last = batch(count);
        spent += last;
        if (last < batchMs) count = Math.min(count * 2, 1 << 20);
        else break; // sized: the rest of the warm-up keeps this count
    }
    while (spent < warmMs) spent += (last = batch(count));
    count = Math.max(1, Math.round(count * Math.min(4, batchMs / Math.max(last, 1e-3))));
    const list = [];
    for (let index = 0, spent = 0; index < samples && (spent < maxMs || index < 5); index++) {
        const time = batch(count);
        spent += time;
        list.push((time * 1e6) / count / ops);
    }
    const ns = Math.min(...list), middle = median(list);
    return { ns, medianNs: middle, spread: middle ? (middle - ns) / ns : 0, runs };
}

/**
 * Times `run()` once per animation frame, as an editor draws. Batched draws queue raster work in the
 * browser faster than it can be done, and then measure that queue instead of the library.
 * `ns` is the lower quartile (a single lucky frame says little here); `intervalMs` is the median time
 * between frames, which includes the browser's own raster and compositing.
 */
export async function measureFrames(run, { frames = 60, warm = 10, before } = {}) {
    // a hidden page gets no animation frames: go on after 100 ms, at a slower pace
    const frame = () => new Promise((resolve) => {
        const timer = setTimeout(resolve, 100);
        requestAnimationFrame(() => { clearTimeout(timer); resolve(); });
    });
    const list = [], intervals = [];
    let last = 0;
    for (let index = 0; index < warm + frames; index++) {
        await frame();
        before?.();
        const start = now();
        run();
        const time = now() - start;
        if (index >= warm) { list.push(time * 1e6); intervals.push(start - last); }
        last = start;
    }
    const sorted = [...list].sort((a, b) => a - b), ns = sorted[sorted.length >> 2], middle = median(list);
    return { ns, medianNs: middle, spread: middle ? (middle - ns) / ns : 0, runs: warm + frames, intervalMs: median(intervals) };
}

/** Bytes allocated per op, in V8 with `--expose-gc` and a new space large enough not to be collected. */
export function measureBytes(run, { ops = 1, before, memory }) {
    // fill caches and lazy fields, and let V8 optimize: optimized code allocates less
    for (let index = 0, start = now(); index < 30 || now() - start < 250; index++) { before?.(); run(); }
    const list = [];
    for (let sample = 0; sample < 5; sample++) {
        globalThis.gc();
        const used = () => memory().heapUsed;
        let total = 0;
        for (let index = 0; index < 4; index++) {
            before?.();
            if (total > 8e6) globalThis.gc(); // a collection in the middle of a run would hide what it allocated
            const start = used();
            run();
            total += used() - start;
        }
        list.push(total / 4 / ops);
    }
    return Math.max(0, Math.min(...list));
}
