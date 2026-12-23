// Runs a saved graph on a host clock, without a canvas: the headless entry's reference use.
// node tools/fixtures/headless/run.mjs <bundle .js|.cjs> [graph.json] [steps] [step ms]
// Prints one JSON line per step: the step's time and every node output, by node title.
// tools/tests/headless-entry.test.mjs runs it against several bundles and compares the lines.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [bundle, graphFile = fileURLToPath(new URL('clock-graph.json', import.meta.url)), steps = '12', stepMs = '125'] = process.argv.slice(2);
const target = path.resolve(bundle);
const library = target.endsWith('.cjs') ? createRequire(import.meta.url)(target) : await import(pathToFileURL(target).href);
const { LiteGraph, LGraph } = library;
LiteGraph.debug_level = 0; // keep stdout to the result lines

const graph = new LGraph();
const result = graph.configureValidated(JSON.parse(fs.readFileSync(graphFile, 'utf8')), { source: path.basename(graphFile) });
if (!result.ok) throw new Error(`load failed: ${JSON.stringify(result.report)}`);

// the host owns time: a clock that moves only when the host says so (A1, graph.setClock)
let now = 0;
graph.setClock({ now: () => now });
for (let index = 0; index < Number(steps); index++) {
    now += Number(stepMs);
    graph.step(); // dt from the clock: stepMs / 1000 seconds
    const outputs = {};
    graph.visitNodes((node) => {
        outputs[node.title] = (node.outputs ?? []).map((_, slot) => node.getOutputValue(slot) ?? null);
    });
    console.log(JSON.stringify({ step: index + 1, time: graph.globaltime, outputs }));
}
