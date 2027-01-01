import { LiteGraph } from "../litegraph.js";
import { ExecutionTrace } from "../executiontrace.js";
import { addToolRow, addToolSetting, closeToolPanel, copyToolText, documentOf, goToNode, openToolPanel, toolButton, toolElement } from "./tool_panel.js";

/**
 * The Trace panel: which nodes ran, how often, how long and in what order, recorded by the core's
 * ExecutionTrace. It records only while the panel is open and Record is on.
 */

const TRACE_ID = "trace";
const TRACE_LIMIT = "LiteGraph.Trace.Limit";
const TRACE_ROWS = "LiteGraph.Trace.Rows";
const TRACE_SORT = "LiteGraph.Trace.Sort";
const TRACE_REFUSED = "LiteGraph.Trace.Refused";
const TRACE_COPIES = "LiteGraph.Trace.RunningCopies";
const TRACE_REFRESH = "LiteGraph.Trace.Refresh";
const TRACE_SORTS = [
    { value: "selfMs", text: "Time in the node itself" }, { value: "ms", text: "Time with the nodes it calls" },
    { value: "maxMs", text: "Slowest single run" }, { value: "executions", text: "Times executed" }, { value: "errors", text: "Errors" },
];

/** one trace per document, kept while the document lives */
const documentTraces = new WeakMap();

/** The trace the panel shows for a document, made on first use. */
export function documentTrace(graph) {
    const root = graph?.rootGraph ?? graph;
    if (!root) return null;
    let trace = documentTraces.get(root);
    if (!trace) documentTraces.set(root, trace = new ExecutionTrace(root, { limit: LiteGraph.settings.get(TRACE_LIMIT) }));
    return trace;
}

function startTrace(trace) {
    const limit = LiteGraph.settings.get(TRACE_LIMIT);
    if (trace.limit !== limit) trace.limit = limit;
    trace.dropped = LiteGraph.settings.get(TRACE_REFUSED);
    trace.copies = LiteGraph.settings.get(TRACE_COPIES);
    return trace.start();
}

const traceMs = (ms) => `${ms >= 100 ? ms.toFixed(0) : ms >= 1 ? ms.toFixed(1) : ms.toFixed(3)} ms`;

/** Opens the Trace panel of the document a canvas shows. @returns {object|null} the panel */
export function showTracePanel(canvas, { toggle = false, record = false } = {}) {
    let trace = null;
    const settings = LiteGraph.settings;
    const link = (panel, path, title) => toolButton(panel, title || path, `Show node ${path}`, () => {
        if (!goToNode(canvas, path)) canvas.showExecutionNotice(`Node ${path} is no longer in the document`, 2500);
    }, "lg-link-btn lg-tool-name");
    const follow = () => {
        const current = documentTrace(documentOf({ canvas }));
        if (current === trace) return;
        const recording = trace?.recording;
        trace?.stop();
        trace = current;
        if (trace && recording) startTrace(trace);
    };
    const panel = openToolPanel(canvas, {
        id: TRACE_ID, title: "Trace", toggle,
        every: settings.get(TRACE_REFRESH), version: () => trace?.version,
        toolbar: { placeholder: "Search the nodes", modified: false },
        setup(opened) {
            opened.trace = () => trace;
            opened.addDisposer(() => trace?.stop());
        },
        render(opened) {
            follow();
            if (!trace) return;
            const rows = trace.summary(settings.get(TRACE_SORT));
            const most = settings.get(TRACE_ROWS);
            opened.addButton(trace.recording ? "Stop" : "Record", () => { trace.recording ? trace.stop() : startTrace(trace); opened.refresh(); }).title = trace.recording ? "Stop recording; the results stay" : "Record what runs from now on";
            opened.addButton("Clear", () => { trace.clear(); opened.refresh(); }).title = "Forget what was recorded";
            if (trace.total) opened.addButton("Copy", () => copyToolText(canvas, JSON.stringify(trace.toJSON(), null, 2), "Trace")).title = "Copy the trace as JSON";
            opened.addNote(trace.recording ? "Recording. Run the graph to see its nodes here." : trace.total ? "Stopped." : "Press Record, then run the graph.", "lg-note");
            if (!trace.total) return;
            addToolSetting(opened, TRACE_SORT, "First");

            opened.addSection("Nodes", { id: "nodes" });
            const longest = Math.max(...rows.map((row) => row.selfMs)) || 1;
            for (const row of rows.slice(0, most)) {
                const counts = [
                    row.executions && `${row.executions} run${row.executions === 1 ? "" : "s"}`,
                    row.actions && `${row.actions} event${row.actions === 1 ? "" : "s"}`,
                    row.dropped && `${row.dropped} refused`,
                ].filter(Boolean).join(", ");
                const calls = row.executions + row.actions;
                const info = toolElement(opened, "span", "lg-tool-text", `${counts}${calls ? ` · ${traceMs(row.selfMs)}` : ""}`);
                info.title = `In the node: ${traceMs(row.selfMs)}\nWith the nodes it calls: ${traceMs(row.ms)}\nAverage: ${traceMs(calls ? row.ms / calls : 0)}\nSlowest: ${traceMs(row.maxMs)}\nLast: ${traceMs(row.lastMs)}`;
                const line = addToolRow(opened, "lg-trace-node", `${row.title} ${row.type} ${row.path}`, link(opened, row.path, row.title), info);
                line.style.setProperty("--lg-share", `${(100 * row.selfMs) / longest}%`);
                if (row.errors) line.append(toolElement(opened, "span", "lg-chip lg-chip-warn", `${row.errors} error${row.errors === 1 ? "" : "s"}`));
            }
            if (rows.length > most) opened.addNote(`${rows.length - most} more nodes not shown (setting ${TRACE_ROWS}).`, "lg-note lg-muted");

            opened.addSection("Last calls", { id: "calls", collapsed: true });
            for (const entry of trace.entries().slice(-most).reverse()) {
                const text = entry.kind === "dropped" ? `refused: ${entry.reason ?? ""}` : `${entry.kind === "action" ? "event" : "run"} · ${traceMs(entry.ms)}`;
                const info = toolElement(opened, "span", "lg-tool-text", text);
                info.title = [entry.message, entry.scope != null ? `call ${entry.scope}` : "", entry.error ? String(entry.error.message ?? entry.error) : ""].filter(Boolean).join("\n");
                const line = addToolRow(opened, `lg-trace-call${entry.error ? " lg-problem-error" : ""}`, `${entry.title} ${entry.type} ${entry.path} ${text}`,
                    toolElement(opened, "span", "lg-muted", `${entry.seq}`), link(opened, entry.path, entry.title), info);
                line.style.setProperty("--lg-depth", String(Math.min(12, Math.max(0, entry.depth - 1))));
            }
            opened.endSection();
        },
    });
    if (panel && record && !trace.recording) {
        startTrace(trace);
        panel.refresh();
    }
    return panel;
}

export const executionTraceExtension = {
    name: "litegraph.execution_trace",
    label: "Execution Trace",
    description: "The Trace panel (Alt+T): record which nodes run, how often, how long and in what order, also inside subgraphs. It measures only while you record. Off: the panel is gone.",
    toggleable: true,
    settings: [
        { id: TRACE_LIMIT, name: "Calls a trace keeps", type: "number", default: 1000, min: 10, max: 100000, step: 100,
            tooltip: "How many of the last calls the Trace panel keeps. The counts and times per node cover every call. Used from the next Record." },
        { id: TRACE_ROWS, name: "Rows in the Trace panel", type: "number", default: 100, min: 10, max: 2000, step: 10,
            tooltip: "The most nodes and the most calls the Trace panel lists. More rows make each refresh slower." },
        { id: TRACE_SORT, name: "Trace panel order", type: "combo", default: "selfMs", options: TRACE_SORTS,
            tooltip: "What puts a node first in the Trace panel." },
        { id: TRACE_REFUSED, name: "Trace refused calls", default: true,
            tooltip: "Also record events and runs the execution rules refused, with the reason: why a node did not run. Used from the next Record." },
        { id: TRACE_COPIES, name: "Trace the running copy", default: true,
            tooltip: "Also record a copy of the document that the application runs, such as a game engine's Play. Used from the next Record." },
        { id: TRACE_REFRESH, name: "Trace panel refresh", type: "number", default: 500, min: 100, max: 10000, step: 100, unit: "ms",
            tooltip: "How often the Trace panel updates while it records. Used the next time it opens." },
    ],
    commands: [
        {
            id: "litegraph.trace.show",
            label: "Execution trace",
            category: "view",
            when: (ctx) => !!documentOf(ctx) && !!ctx.canvas,
            run: (ctx) => !!showTracePanel(ctx.canvas, { toggle: ctx.source !== "menu" }),
        },
        {
            id: "litegraph.trace.record",
            label: (ctx) => (documentTraces.get(documentOf(ctx))?.recording ? "Stop recording the trace" : "Record an execution trace"),
            category: "view",
            when: (ctx) => !!documentOf(ctx) && !!ctx.canvas,
            run(ctx) {
                const trace = documentTrace(documentOf(ctx));
                if (!trace.recording) return !!showTracePanel(ctx.canvas, { record: true });
                trace.stop();
                return true;
            },
        },
    ],
    keybindings: [{ combo: "alt+t", commandId: "litegraph.trace.show" }],
    setup(ctx) {
        ctx.menus.register("canvas", () => [{ command: "litegraph.trace.show" }]);
        ctx.onCanvas((canvas) => () => closeToolPanel(canvas, TRACE_ID));
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_executionTrace(graphcanvas) {
    if (!LiteGraph.extensions?.has(executionTraceExtension.name)) LiteGraph.registerExtension(executionTraceExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}

registerExtension_executionTrace();
