import { WebSocketServer, WebSocket } from 'ws';
import {
  openGraph, controlGraph, updateGraph, requestSync, getCurrentProcesses,
  getGraphStatus, unloadGraph, stopAllGraphs, setConsolePipeCallback, setStatusCallback, setExecutionStateCallback,
} from './graphManager.js';
import { logger } from '../logger.js';
import { upgradeRefusal } from './security.js';

export function setupWebSocket(server) {
  const wss = new WebSocketServer({
    server,
    maxPayload: 4 * 1024 * 1024,
    verifyClient: ({ origin, req }) => {
      const refusal = upgradeRefusal({ origin, host: req.headers.host });
      if (refusal) logger.warn(`Rejected WebSocket connection: ${refusal}`);
      return refusal === null;
    },
  });
  const send = (ws, message) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  };
  // one message for every client is serialized once, and not at all while nobody listens
  const broadcast = (message) => {
    let text;
    for (const ws of wss.clients) if (ws.readyState === WebSocket.OPEN) ws.send(text ??= JSON.stringify(message));
  };
  const activeGraphs = () => ({ type: 'active_graphs', data: {
    graphs: getCurrentProcesses().map((graphId) => ({ graphId, status: getGraphStatus(graphId) })),
  } });
  setConsolePipeCallback((graphId, level, message) => broadcast({ type: 'console', data: { graphId, level, message } }));
  setExecutionStateCallback((graphId, message) => broadcast({ type: 'execution_state', data: { graphId, message } }));
  setStatusCallback((graphId, status) => {
    broadcast({ type: 'graph_status', data: { graphId, status } });
    broadcast(activeGraphs());
  });
  wss.on('connection', (ws) => {
    send(ws, activeGraphs());
    // Preserve command order for each client, including open -> start -> update.
    let queue = Promise.resolve();
    ws.on('message', (message) => {
      let requestId;
      queue = queue.then(async () => {
        const packet = JSON.parse(message.toString());
        if (!packet || typeof packet !== 'object' || typeof packet.type !== 'string') throw new Error('Invalid message');
        requestId = typeof packet.requestId === 'string' ? packet.requestId.slice(0, 128) : undefined;
        const payload = packet.data || {};
        let result;
        let type;
        switch (packet.type) {
          case 'open_graph': result = await openGraph(payload.file, logger); type = 'graph_opened'; break;
          case 'control_graph': result = await controlGraph(payload.graphId, payload.action, logger, { dropQueued: payload.dropQueued, rate: payload.rate }); type = 'graph_status'; break;
          case 'update_graph': result = await updateGraph(payload.graphId, payload.serializedGraph, logger); type = 'graph_updated'; break;
          case 'request_sync': result = await requestSync(payload.graphId, logger); type = 'graph_sync'; break;
          case 'unload_graph': result = await unloadGraph(payload.graphId, logger); type = 'graph_status'; break;
          case 'stop_all_graphs': {
            const results = await stopAllGraphs(logger);
            const failed = results.find((item) => item.error);
            if (failed) throw new Error(failed.error);
            broadcast(activeGraphs());
            if (requestId) send(ws, { ...activeGraphs(), requestId });
            return;
          }
          case 'get_active_graphs': send(ws, activeGraphs()); return;
          default: throw new Error('Unknown event type');
        }
        if (result.error) throw Object.assign(new Error(result.error), result.report ? { report: result.report } : {});
        if (type === 'graph_updated') {
          for (const client of wss.clients) send(client, { type, data: result, requestId: client === ws ? requestId : undefined });
        } else send(ws, { type, data: result, requestId });
      }).catch((error) => send(ws, { type: 'error', data: error.report ? { message: error.message, report: error.report } : { message: error.message }, requestId }));
    });
  });
  wss.on('close', () => { setConsolePipeCallback(null); setStatusCallback(null); setExecutionStateCallback(null); });
  return wss;
}
