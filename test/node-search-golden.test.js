// Golden ranking cases for node search (agents/plans/2026-12-04-node-search.md, step 1).
// A case with `status: "target"` documents what the search should do but does not do yet: it runs
// as `test.failing`, so it reports as soon as a change fixes it; then switch it to "pass".
// Table of results: `node tools/bench-search.mjs --golden`.
import { LiteGraph } from '../src/litegraph.js';
import { loadGolden, loadCatalog, runCase, evaluate } from '../tools/search-golden.mjs';

const golden = loadGolden();
let types = [];

beforeAll(async () => {
    types = await loadCatalog(LiteGraph, golden.modules);
    LiteGraph.initialize();
});

test('every case names a known type and a valid status', () => {
    const named = golden.cases.flatMap((c) => [c.first, ...(c.top ?? []), ...(c.order ?? []), c.absent].filter(Boolean));
    expect(named.filter((type) => !types.includes(type))).toEqual([]);
    expect(golden.cases.filter((c) => !['pass', 'target'].includes(c.status)).map((c) => c.id)).toEqual([]);
    expect(golden.cases.filter((c) => c.status === 'target' && !c.step).map((c) => c.id)).toEqual([]);
    expect(new Set(golden.cases.map((c) => c.id)).size).toBe(golden.cases.length);
});

for (const testCase of golden.cases) {
    const run = testCase.status === 'target' ? test.failing : test;
    const label = `${testCase.id}: "${testCase.query}"${testCase.context ? ` from ${testCase.context.type} ${testCase.context.from}` : ''}`
        + (testCase.status === 'target' ? ` (target, step ${testCase.step})` : '');
    run(label, () => {
        const verdict = evaluate(testCase, runCase(LiteGraph, testCase, types));
        if (!verdict.ok) throw new Error(verdict.why);
    });
}
