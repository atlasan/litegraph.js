import { Worker } from 'node:worker_threads';
import { repositoryUrl } from '../../../tools/app-root.mjs';
import { resolveWorkflow } from './config.js';

const runners = new Map();
let nextRequestId = 0;
let consolePipeCallback = null;
let executionStateCallback = null;
let statusCallback = null;
const timeoutMs = 10000;

// workers that have loaded the library and wait for a workflow (RUNNER_SPARE_WORKERS, default 1)
const spares = [];

const workerUrl = new URL('apps/runner/graphRunners/graphRunner.js', repositoryUrl(import.meta.url, '../../../'));
function startWorker(filePath) {
  return new Worker(workerUrl, { workerData: filePath });
}

/** Starts the missing spare workers. Each keeps the memory of one loaded library. */
export function prepareWorkers() {
  const setting = process.env.RUNNER_SPARE_WORKERS?.trim();
  const count = setting ? Number(setting) : 1;
  const wanted = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 1;
  while (spares.length < wanted) {
    const worker = startWorker(null);
    const drop = () => { const at = spares.indexOf(worker); if (at >= 0) spares.splice(at, 1); };
    worker.on('error', drop);
    worker.on('exit', drop);
    worker.unref(); // a waiting worker does not keep the process alive
    spares.push(worker);
  }
}

export async function closeSpareWorkers() {
  await Promise.all(spares.splice(0).map((worker) => worker.terminate()));
}

function takeWorker(filePath) {
  const spare = spares.shift();
  if (!spare) return startWorker(filePath);
  spare.ref();
  spare.postMessage({ open: filePath });
  return spare;
}

function publish(entry, status) {
  entry.status = status;
  statusCallback?.(entry.graphId, status);
}

function request(entry, action, data = {}) {
  return new Promise((resolve, reject) => {
    const requestId = ++nextRequestId;
    const timer = setTimeout(() => {
      entry.pending.delete(requestId);
      reject(new Error(`Worker command timed out: ${action}`));
    }, timeoutMs);
    entry.pending.set(requestId, { resolve, reject, timer });
    try {
      entry.worker.postMessage({ requestId, action, ...data });
    } catch (error) {
      clearTimeout(timer);
      entry.pending.delete(requestId);
      reject(error);
    }
  });
}

function rejectPending(entry, error) {
  for (const pending of entry.pending.values()) {
    clearTimeout(pending.timer);
    pending.reject(error);
  }
  entry.pending.clear();
}

async function getEntry(graphId) {
  const entry = runners.get(graphId);
  if (!entry || entry.unloading) throw new Error('Graph is not loaded');
  await entry.ready;
  return entry;
}

async function attempt(operation, logger) {
  try { return await operation(); }
  catch (error) {
    logger?.error(error.message);
    // a refused workflow carries the validated loader's report (LiteGraph.validateGraphData)
    return error.report ? { error: error.message, report: error.report } : { error: error.message };
  }
}

export async function openGraph(file, logger) {
  return attempt(async () => {
    const { graphId, filePath } = resolveWorkflow(file);
    let entry = runners.get(graphId);
    if (entry?.unloading) throw new Error('Graph is unloading');
    if (!entry) {
      const worker = takeWorker(filePath);
      entry = { graphId, worker, status: 'loading', pending: new Map() };
      runners.set(graphId, entry);
      worker.on('message', (message) => {
        if (runners.get(graphId) !== entry) return;
        if (message.event === 'console') consolePipeCallback?.(graphId, message.level, message.message);
        if (message.event === 'execution-state') executionStateCallback?.(graphId, message.message);
        if (message.status && !entry.unloading) publish(entry, message.status);
        const pending = entry.pending.get(message.requestId);
        if (pending) {
          clearTimeout(pending.timer);
          entry.pending.delete(message.requestId);
          if (message.error) pending.reject(Object.assign(new Error(message.error), message.report ? { report: message.report } : {}));
          else pending.resolve({ graphId, ...message });
        }
      });
      worker.on('error', (error) => {
        rejectPending(entry, error);
        if (!entry.unloading) publish(entry, 'error');
        logger?.error(`Worker ${graphId}: ${error.message}`);
      });
      worker.on('exit', (code) => {
        rejectPending(entry, new Error(`Worker exited (${code})`));
        if (runners.get(graphId) === entry) {
          runners.delete(graphId);
          publish(entry, entry.unloading ? 'unloaded' : 'error');
        }
      });
      entry.ready = request(entry, 'status');
    }
    try {
      await entry.ready;
      const opened = await request(entry, 'sync');
      prepareWorkers(); // after this one is ready, so the two do not share a core
      return opened;
    } catch (error) {
      await entry.worker.terminate();
      if (runners.get(graphId) === entry) runners.delete(graphId);
      throw error;
    }
  }, logger);
}

export const loadGraph = openGraph;

export async function controlGraph(graphId, action, logger, { dropQueued, rate } = {}) {
  return attempt(async () => {
    if (!['start', 'stop', 'status', 'clear', 'rate'].includes(action)) throw new Error('Unsupported graph action');
    if (action === 'rate' && rate === undefined) throw new Error('The rate action needs a rate');
    const options = {};
    if (action === 'stop' && dropQueued === true) options.dropQueued = true;
    if ((action === 'start' || action === 'rate') && rate !== undefined) options.rate = rate;
    return request(await getEntry(graphId), action, options);
  }, logger);
}

export async function updateGraph(graphId, serializedGraph, logger) {
  return attempt(async () => request(await getEntry(graphId), 'update', { serializedGraph }), logger);
}

export async function requestSync(graphId, logger) {
  return attempt(async () => request(await getEntry(graphId), 'sync'), logger);
}

export async function unloadGraph(graphId, logger) {
  return attempt(async () => {
    const entry = await getEntry(graphId);
    entry.unloading = true;
    try { await request(entry, 'clear'); }
    finally { await entry.worker.terminate(); }
    return { graphId, status: 'unloaded' };
  }, logger);
}

export function getCurrentProcesses() { return Array.from(runners.keys()); }
export function getGraphStatus(graphId) { return runners.get(graphId)?.status || 'unloaded'; }
export function isGraphRunning(graphId) { return getGraphStatus(graphId) === 'running'; }
export async function stopAllGraphs(logger) {
  return Promise.all(getCurrentProcesses().map((id) => controlGraph(id, 'stop', logger)));
}
export async function unloadAllGraphs(logger) {
  return Promise.all(getCurrentProcesses().map((id) => unloadGraph(id, logger)));
}
export function setConsolePipeCallback(callback) { consolePipeCallback = callback; }
/** receives (graphId, message) for every execution-state message of a worker (protocol v1, see LiteGraph.ExecutionState) */
export function setExecutionStateCallback(callback) { executionStateCallback = callback; }
export function setStatusCallback(callback) { statusCallback = callback; }
