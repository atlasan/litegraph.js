import { parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { format } from 'node:util';
import { assertAllowedGraph, graphPolicyNotes, scriptsAllowed, renamedType, typePolicy } from '../nodePolicy.js';
import { requireBundle } from '../../../tools/app-root.mjs';
import { bundlePath } from '../../../tools/local-build.mjs';
import { compiledScope, isOn, stepRate } from './settings.js';

const require = createRequire(import.meta.url);
const { LiteGraph, LGraph, GraphLoader, StepPacer } = requireBundle(require, bundlePath('build_node/litegraph_nodejs.full.cjs'));
LiteGraph.logging_set_level(process.env.LOG_LEVEL === 'debug' ? 4 : 2);
// the Node.js build enables script nodes (math/formula, basic/script, ...); a pushed workflow must
// not run arbitrary code unless the operator opts in (RUNNER_ALLOW_SCRIPTS=1 or RUNNER_ALLOW_SYS=1)
LiteGraph.allow_scripts = scriptsAllowed();
LiteGraph.ExecutionEngine.skipUnchanged = isOn(process.env.RUNNER_SKIP_UNCHANGED);

for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
  console[level] = (...args) => parentPort.postMessage({
    event: 'console', level: level === 'log' ? 'info' : level, message: format(...args),
  });
}

// the nodes of a graph that run on request although it says Always (RUNNER_ON_REQUEST)
const onRequest = new WeakMap();
/** the workflow as it is saved, with the modes its nodes have there */
function saved(target) {
  const save = () => target.serialize();
  return onRequest.get(target)?.asSaved(save) ?? save();
}

async function configure(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.nodes) || !Array.isArray(data.links)) {
    throw new Error('Workflow must contain nodes and links arrays');
  }
  // automatic replacement mappings (renamed types) change types while loading: check what loads
  const replacedType = (type) => {
    const mapping = LiteGraph.getNodeReplacement?.(type);
    return mapping?.auto && LiteGraph.settings?.get('LiteGraph.Packs.AutoReplace') !== false ? mapping.new_type : renamedType(type);
  };
  const isRegistered = (type) => Object.hasOwn(LiteGraph.registered_node_types, type);
  // validated loader: bounds, runtime-only fields, malformed links and the type policy, before
  // anything is constructed; a refusal carries the structured report to the client
  const checked = LiteGraph.validateGraphData(data, { allowType: typePolicy(isRegistered, { replacedType }) });
  if (!checked.ok) {
    let message = `Workflow refused: ${GraphLoader.formatReport(checked.report)}`;
    // type refusals keep the policy's message, with the settings that enable each type
    if (checked.report.issues.some((issue) => issue.code === 'type-refused')) {
      try { assertAllowedGraph(data, isRegistered, { replacedType }); } catch (error) { message = error.message; }
    }
    throw Object.assign(new Error(message), { report: checked.report });
  }
  data = checked.data;
  if (checked.report.issues.length) console.warn(`Workflow loaded with notes: ${GraphLoader.formatReport(checked.report, 10)}`);
  assertAllowedGraph(data, isRegistered, { replacedType }); // defence in depth: unchanged policy check
  for (const note of graphPolicyNotes(data)) console.warn(note); // shown in the runner page log
  const candidate = new LGraph();
  // execution errors name the failing node by its path ("3:7:2" inside subgraphs)
  candidate.events.on('node-error', (event) => {
    const { node, path, error } = event.detail;
    console.error(`Node error at ${path ?? '?'}${node?.type ? ` (${node.type})` : ''}: ${error?.message ?? error}`);
  });
  // node status, progress and errors in the shared execution-state shape (one message per change)
  candidate.events.on('execution-state', (event) => {
    parentPort.postMessage({ event: 'execution-state', message: event.detail.message });
  });
  try {
    if (candidate.configure(data)) throw new Error('Workflow contains unsupported nodes');
    await candidate.whenReady();
    if (isOn(process.env.RUNNER_ON_REQUEST)) {
      const { ExecutionEngine } = LiteGraph, pure = ExecutionEngine.runPureOnRequest(candidate);
      onRequest.set(candidate, pure);
      if (!ExecutionEngine.rulesFor(candidate).frame_pull) console.warn(`RUNNER_ON_REQUEST changes nothing here: the workflow runs under the "${ExecutionEngine.modelNameFor(candidate)}" execution model, and only "ancestors" runs nodes on request`);
      else if (pure.nodes.length) console.log(`${pure.nodes.length} pure node(s) run on request (RUNNER_ON_REQUEST); the workflow keeps its modes`);
    }
    return candidate;
  } catch (error) {
    try { await candidate.clearAsync(); } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], `Workflow configuration failed: ${error.message}; cleanup failed: ${cleanupError.message}`);
    }
    throw error;
  }
}

let graph = null;
let loadError = null;
/** a workflow that fails to load is reported to the first command (with its report), not thrown */
async function load(file) {
  try { graph = await configure(JSON.parse(fs.readFileSync(file, 'utf8'))); }
  catch (error) { loadError = error; }
}
const running = () => graph.status === LGraph.STATUS_RUNNING;
const status = () => !graph ? 'error' : running() ? 'running' : 'stopped';

// how often a running graph steps; "auto" is worked out for each graph when it starts
let rate = stepRate(process.env, StepPacer, console.warn);
const stepsPerSecond = () => (rate === 'auto' ? StepPacer.rateFor(graph) : rate);
// runs the parts of a graph that only compute as compiled code (docs/guide.md, "Compiled graphs")
const scope = compiledScope(process.env);
const createCompiledStepper = scope && requireBundle(require, bundlePath('build_node/litegraph.compile.cjs')).createCompiledStepper;

// the compiled steps of the graph while it runs (RUNNER_COMPILED)
let compiled = null;

async function start() {
  if (!createCompiledStepper) return graph.startAsync(0, { rate });
  await graph.startAsync(0, { manual: true });
  if (compiled || !running()) return;
  const target = graph;
  const run = { stepper: createCompiledStepper(target, scope), pacer: null };
  run.pacer = new StepPacer(() => {
    if (target.status !== LGraph.STATUS_RUNNING) { halt(run); return; }
    if (target.paused) return;
    const timing = { time: 0.001 * (target.now() - target.starttime) };
    if (!run.stepper) { target.step(timing); return; }
    try {
      run.stepper.step(timing);
      if (run.stepper.compiled) target.iteration++; // the engine counts its own steps
    }
    catch (error) {
      // the engine runs this graph from here on: it applies the graph's error policy
      console.warn(`Compiled execution stopped${error.node ? ` at ${error.node.getPath?.()} (${error.node.type})` : ''}: ${error.message}`);
      run.stepper.flush();
      run.stepper = null;
    }
  }, stepsPerSecond());
  compiled = run;
  run.pacer.start();
}

function halt(run = compiled) {
  if (!run) return;
  run.pacer.stop();
  run.stepper?.flush();
  if (compiled === run) compiled = null;
}

/** a new rate for this graph, also while it runs; throws for one that is not a rate */
function setRate(value) {
  if (value === undefined) return;
  rate = StepPacer.normalize(value);
  if (compiled) compiled.pacer.rate = stepsPerSecond();
  else graph.setStepRate(rate);
}

// started with a workflow, or without one as a spare that gets it in its first message
let commands = workerData ? load(workerData) : Promise.resolve();
parentPort.on('message', (message) => {
  commands = commands.then(() => message.open ? load(message.open) : handleCommand(message));
});

async function handleCommand({ requestId, action, serializedGraph, dropQueued, rate: newRate }) {
  if (loadError) {
    parentPort.postMessage({ requestId, error: loadError.message, ...(loadError.report ? { report: loadError.report } : {}), status: 'error' });
    return;
  }
  try {
    let data = {};
    switch (action) {
      case 'start': {
        const reason = graph.getExecutionBlockReason();
        if (reason) throw new Error(reason);
        setRate(newRate);
        await start();
        break;
      }
      case 'rate': setRate(newRate); break;
      case 'stop': await graph.stopAsync({ dropQueued: dropQueued === true }); halt(); break;
      case 'clear': halt(); await graph.clearAsync(); break;
      case 'status': break;
      case 'sync': compiled?.stepper?.flush(); data.serializedGraph = saved(graph); break;
      case 'update': {
        const replacement = await configure(serializedGraph);
        const wasRunning = status() === 'running';
        halt();
        try { await graph.clearAsync(); }
        catch (error) {
          await replacement.clearAsync();
          throw error;
        }
        graph = replacement;
        if (wasRunning && !graph.getExecutionBlockReason()) await start();
        data.serializedGraph = saved(graph);
        break;
      }
      default: throw new Error(`Unknown command: ${action}`);
    }
    const executionBlocked = graph.getExecutionBlockReason();
    if (executionBlocked) data.executionBlocked = executionBlocked;
    parentPort.postMessage({ requestId, status: status(), iteration: graph.iteration, stepRate: rate, stepsPerSecond: stepsPerSecond(), ...data });
  } catch (error) {
    parentPort.postMessage({ requestId, error: error.message, ...(error.report ? { report: error.report } : {}), status: status() });
  }
}
