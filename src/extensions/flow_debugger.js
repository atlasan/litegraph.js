import { LiteGraph } from "../litegraph.js";
import { ExecutionDebugger } from "../executiondebugger.js";
import { showTracePanel } from "./execution_trace.js";
import { addToolPanelPart, addToolRow, documentOf, goToNode, toolButton, toolElement } from "./tool_panel.js";

/**
 * The flow debugger in the editor: breakpoints on nodes, pause and step, and the values each node
 * had. The core's ExecutionDebugger does the work; this draws the markers, adds to the Trace panel
 * and keeps the breakpoints. A document gets a debugger with its first breakpoint or watch.
 */

const DBG_ENABLED = "LiteGraph.Debug.Breakpoints";
const DBG_EVENTS = "LiteGraph.Debug.EventsWhilePaused";
const DBG_HELD = "LiteGraph.Debug.HeldEvents";
const DBG_KEEP = "LiteGraph.Debug.KeepBreakpoints";
const DBG_VALUES = "LiteGraph.Debug.RecordValues";
const DBG_LENGTH = "LiteGraph.Debug.ValueLength";
const DBG_CALLS = "LiteGraph.Debug.Calls";
const DBG_WATCH = "LiteGraph.Debug.WatchValues";
const DBG_COPIES = "LiteGraph.Debug.RunningCopies";
const DBG_FOLLOW = "LiteGraph.Debug.FollowStop";
const DBG_PANEL = "LiteGraph.Debug.OpenPanel";
const DBG_LABELS = "LiteGraph.Debug.ShowValues";
const DBG_COLOR = "LiteGraph.Debug.Color";
const DBG_STORED = "LiteGraph.Debug.Documents";

const DBG_HIGHLIGHT = "debug-stop";
/** documents whose breakpoints are stored on this computer; the one changed longest ago goes first */
const DBG_MAX_DOCUMENTS = 100;
/** the key of `graph.extra` with KeepBreakpoints "document" */
const DBG_EXTRA = "debug";
const DBG_LABEL_LENGTH = 24;

/** document -> {debug, id, at, editing, canvases, offs} */
const dbgViews = new WeakMap();
/** the views in use: a canvas shows the document, or something watches it without a canvas */
const dbgLive = new Set();
/** canvas -> the document it shows, or whose running copy it shows */
const dbgCanvases = new Map();

const dbgSetting = (id) => LiteGraph.settings.get(id);
const dbgIsObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const dbgHas = (data) => !!(data?.breakpoints?.length || data?.watches?.length);

function dbgOptions() {
    return {
        enabled: dbgSetting(DBG_ENABLED), events: dbgSetting(DBG_EVENTS), heldEvents: dbgSetting(DBG_HELD),
        values: dbgSetting(DBG_VALUES), valueLength: dbgSetting(DBG_LENGTH), calls: dbgSetting(DBG_CALLS),
        watchValues: dbgSetting(DBG_WATCH), copies: dbgSetting(DBG_COPIES),
    };
}

// where breakpoints are kept

function readStoredDebug(root) {
    const keep = dbgSetting(DBG_KEEP);
    const data = keep === "computer" ? dbgSetting(DBG_STORED)?.[root.id] : keep === "document" ? root.extra?.[DBG_EXTRA] : null;
    return dbgIsObject(data) ? data : null;
}

function storeDebug(view) {
    const { root } = view, keep = dbgSetting(DBG_KEEP), data = view.debug.toJSON();
    if (keep === "computer") {
        const { [root.id]: _before, ...others } = dbgIsObject(dbgSetting(DBG_STORED)) ? dbgSetting(DBG_STORED) : {};
        if (dbgHas(data)) others[root.id] = data;
        else if (!_before) return;
        LiteGraph.settings.set(DBG_STORED, Object.fromEntries(Object.entries(others).slice(-DBG_MAX_DOCUMENTS)));
    } else if (keep === "document") {
        root.extra ??= {};
        if (dbgHas(data)) root.extra[DBG_EXTRA] = data;
        else delete root.extra[DBG_EXTRA];
    }
}

// one debugger per document

/** true when `other` is a copy of `root` that runs; a host may ask by an id both share, so the one that runs is the copy */
function dbgIsCopy(root, other) {
    const { STATUS_RUNNING } = other.constructor;
    if (root === other || typeof root.isRunningCopy !== "function" || other.status !== STATUS_RUNNING || root.status === STATUS_RUNNING) return false;
    try { return !!root.isRunningCopy(other); } catch { return false; }
}

/** the document to debug for a graph: itself, or the one it is a running copy of */
function dbgDocumentOf(graph) {
    const root = graph?.rootGraph ?? graph;
    if (!root) return null;
    for (const other of [...[...dbgLive].map((view) => view.root), ...dbgCanvases.values()]) if (dbgIsCopy(other, root)) return other;
    return root;
}

/**
 * The debugger the editor uses for a document.
 * @param {object} graph any graph of the document
 * @param {{create?: boolean}} [options] `create` (default true) makes it when there is none yet
 * @returns {ExecutionDebugger|null}
 */
export function documentDebugger(graph, { create = true } = {}) {
    return dbgViewOf(graph, create)?.debug ?? null;
}

function dbgViewOf(graph, create = false) {
    const root = dbgDocumentOf(graph);
    if (!root) return null;
    const known = dbgViews.get(root);
    if (known || !create) return known ?? null;
    const debug = new ExecutionDebugger(root, dbgOptions());
    const view = { root, debug, id: root.id, at: 0, editing: null, canvases: new Set(), loading: false };
    dbgViews.set(root, view);
    for (const [canvas, shown] of [...dbgCanvases]) {
        if (shown === root) view.canvases.add(canvas);
        else if (dbgIsCopy(root, shown)) showDebugDocument(canvas, shown);
    }
    dbgLive.add(view);
    debug.events.on("changed", () => {
        if (!view.loading) storeDebug(view);
        // without a canvas it is kept only while it watches
        if (view.canvases.size || debug.active) dbgLive.add(view);
        else dbgLive.delete(view);
        dbgRedraw(view);
    });
    debug.events.on("paused", ({ detail }) => dbgStopped(view, detail));
    debug.events.on("resumed", () => dbgRedraw(view));
    debug.events.on("held", () => dbgRedraw(view));
    const stored = readStoredDebug(root);
    if (dbgHas(stored)) loadDebug(view, stored);
    return view;
}

function loadDebug(view, data) {
    view.loading = true;
    try { view.debug.load(data); } finally { view.loading = false; }
}

/** a canvas shows a document: brings back its breakpoints, also when another was loaded into the same graph */
function syncDebugDocument(root) {
    if (!root) return;
    let view = dbgViews.get(root);
    if (view && view.id === root.id) {
        // an undo brings back the document without them
        if (dbgSetting(DBG_KEEP) === "document" && dbgHas(view.debug.toJSON())) storeDebug(view);
        else if (!dbgHas(view.debug.toJSON())) loadDebug(view, readStoredDebug(root));
        return;
    }
    const data = readStoredDebug(root);
    if (!view && !dbgHas(data)) return;
    view ??= dbgViewOf(root, true);
    view.id = root.id;
    view.editing = null;
    loadDebug(view, data);
    dbgRedraw(view);
}

/** a canvas shows a graph of `shown` now; a document no canvas shows is not debugged, so it cannot stand still unseen */
function showDebugDocument(canvas, shown) {
    const before = dbgCanvases.get(canvas), root = dbgDocumentOf(shown);
    if (root) dbgCanvases.set(canvas, root);
    else dbgCanvases.delete(canvas);
    if (before !== root) {
        const left = before && dbgViews.get(before);
        left?.canvases.delete(canvas);
        if (left && !left.canvases.size) {
            dbgLive.delete(left);
            left.debug.detach();
        }
        canvas.clearHighlight?.(DBG_HIGHLIGHT);
        const view = root && dbgViews.get(root);
        if (view) {
            view.canvases.add(canvas);
            dbgLive.add(view);
            view.debug.configure(dbgOptions()).attach();
        }
        // it was open as a copy before its document was: both use the document's debugger now
        if (root) for (const [other, copy] of [...dbgCanvases]) if (dbgIsCopy(root, copy)) showDebugDocument(other, copy);
    }
    syncDebugDocument(root);
    const view = root && dbgViews.get(root);
    if (view) dbgHighlight(view, canvas);
}

function applyDebugOptions() {
    for (const view of dbgLive) { view.debug.configure(dbgOptions()); dbgRedraw(view); }
}

// at a stop

/** the call the panel and the canvas show: of the calls that ran, in the order they began */
const dbgCallAt = (view) => view.debug.moment?.calls[view.at] ?? null;

/** the canvas to show a stop on: the one in use, else one that is visible; a canvas without input is left alone */
function dbgCanvasOf(view) {
    const list = [...view.canvases].filter((canvas) => !canvas.options?.skip_events);
    return list.find((canvas) => canvas === LiteGraph.LGraphCanvas.active_canvas && canvas.canvas?.isConnected) ?? list.find((canvas) => canvas.canvas?.offsetParent) ?? list[0] ?? null;
}

function dbgStopped(view, moment) {
    const at = moment.hit ? moment.calls.findIndex((call) => call.order === moment.hit.order) : 0;
    view.at = Math.max(0, at);
    const canvas = dbgCanvasOf(view);
    if (canvas && moment.hit) {
        canvas._emit?.("debug-paused", { moment });
        // the panel first: opening it closes the others, and going to the node does not
        if (dbgSetting(DBG_PANEL) && canvas.tool_panel?.panel_id !== "trace") showTracePanel(canvas);
        if (dbgSetting(DBG_FOLLOW)) goToNode(canvas, moment.hit.path, { still: true });
        if (!canvas.tool_panel) canvas.showExecutionNotice(`Paused at ${moment.hit.title}`, 3000);
    }
    dbgRedraw(view);
}

function dbgHighlight(view, canvas) {
    const call = dbgCallAt(view);
    const node = call ? documentOf({ canvas })?.resolvePath(call.path) : null;
    if (node && node.graph === canvas.graph) canvas.setHighlight(DBG_HIGHLIGHT, [node], { color: dbgSetting(DBG_COLOR) });
    else canvas.clearHighlight(DBG_HIGHLIGHT);
}

function dbgRedraw(view) {
    view.labels = null;
    for (const canvas of view.canvases) {
        dbgHighlight(view, canvas);
        canvas.setDirty(true, false);
        if (canvas.tool_panel?.panel_id === "trace") canvas.tool_panel.refreshSoon();
    }
}

/** moves through what ran; the canvas follows */
function dbgWalk(view, canvas, at) {
    const calls = view.debug.moment?.calls ?? [];
    view.at = Math.max(0, Math.min(calls.length - 1, at));
    const call = calls[view.at];
    if (call && dbgSetting(DBG_FOLLOW)) goToNode(canvas, call.path, { still: true });
    dbgRedraw(view);
}

// on the canvas

/**
 * The values to write at the slots: what each node had given when the shown call began, and what the
 * shown node was given and gave. A call that began earlier but had not ended has given nothing yet.
 */
function dbgLabels(view) {
    if (view.labels) return view.labels;
    const labels = view.labels = new Map();
    const current = dbgCallAt(view);
    if (!current) return labels;
    for (const call of view.debug.moment.calls.slice(0, view.at)) {
        if (call.values?.outputs && call.seq < current.seq) labels.set(call.path, { outputs: call.values.outputs });
    }
    const values = current.values ?? view.debug.moment.hits.find((hit) => hit.order === current.order);
    if (values) labels.set(current.path, { inputs: values.inputs, outputs: values.outputs });
    return labels;
}

/** a recorded value for a small place; the whole value is in the panel */
const dbgBrief = (value) => dbgShort(typeof value.value === "number" ? String(Number(value.value.toPrecision(7))) : value.text);

const dbgShort = (text) => (text.length > DBG_LABEL_LENGTH ? `${text.slice(0, DBG_LABEL_LENGTH)}…` : text).replace(/\s+/g, " ");

function drawDebugLabels(canvas, ctx, view) {
    const color = dbgSetting(DBG_COLOR);
    ctx.font = `11px ${LiteGraph.NODE_FONT ?? "Arial"}`;
    ctx.textBaseline = "middle";
    const root = documentOf({ canvas });
    for (const [path, values] of dbgLabels(view)) {
        const node = root.resolvePath(path);
        if (!node || node.graph !== canvas.graph || node.flags?.collapsed) continue;
        for (const isInput of [true, false]) {
            const slots = isInput ? node.inputs : node.outputs;
            for (const value of (isInput ? values.inputs : values.outputs) ?? []) {
                const index = slots?.findIndex((slot) => slot?.name === value.name) ?? -1;
                if (index < 0 || (isInput && slots[index].link == null)) continue;
                const text = dbgBrief(value);
                if (!text) continue;
                const [x, y] = node.getConnectionPos(isInput, index);
                const width = ctx.measureText(text).width + 8, left = isInput ? x - width - 8 : x + 8;
                ctx.fillStyle = "rgba(20,20,20,0.88)";
                ctx.strokeStyle = color;
                ctx.lineWidth = 1;
                ctx.beginPath();
                if (ctx.roundRect) ctx.roundRect(left, y - 8, width, 16, 4);
                else ctx.rect(left, y - 8, width, 16);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = "#f4f4f4";
                ctx.textAlign = "left";
                ctx.fillText(text, left + 4, y + 0.5);
            }
        }
    }
}

function drawDebugMarkers(canvas, ctx) {
    const view = dbgViews.get(dbgCanvases.get(canvas));
    if (!view || !canvas.graph) return;
    ctx.save();
    const color = dbgSetting(DBG_COLOR), on = dbgSetting(DBG_ENABLED);
    const inner = new Set(), root = documentOf({ canvas });
    for (const point of view.debug.listBreakpoints()) {
        const node = root.resolvePath(point.path);
        if (!node) continue;
        const filled = on && point.enabled;
        if (node.graph !== canvas.graph) { // inside a subgraph: a small dot on the node to open
            let around = node.graph._subgraph_node;
            while (around && around.graph !== canvas.graph) around = around.graph?._subgraph_node;
            if (!around || inner.has(around)) continue;
            inner.add(around);
            const [left, top] = around.getBounding();
            ctx.beginPath();
            ctx.arc(left, top, 3.5, 0, Math.PI * 2);
            ctx.fillStyle = filled ? color : "#222";
            ctx.fill();
            ctx.strokeStyle = color;
            ctx.lineWidth = 1;
            ctx.stroke();
            continue;
        }
        const [x, y] = node.getBounding();
        ctx.beginPath();
        if (point.log) { ctx.moveTo(x, y - 7); ctx.lineTo(x + 7, y); ctx.lineTo(x, y + 7); ctx.lineTo(x - 7, y); ctx.closePath(); }
        else ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fillStyle = filled ? color : "#222";
        ctx.fill();
        ctx.strokeStyle = filled ? "#fff" : color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (point.when || point.every > 1) { // not every time
            ctx.beginPath();
            ctx.arc(x, y, 2, 0, Math.PI * 2);
            ctx.fillStyle = filled ? "#fff" : color;
            ctx.fill();
        }
    }
    if (view.debug.moment && dbgSetting(DBG_LABELS) && canvas.ds.scale >= 0.5) drawDebugLabels(canvas, ctx, view);
    ctx.restore();
}

// in the Trace panel

const DBG_COMPARE_TEXT = { equals: "=", differs: "≠", above: ">", below: "<" };

/** what makes a breakpoint stop, in words; "" when it always does */
function dbgPointText(point) {
    return [
        point.when && `${point.when.input} ${DBG_COMPARE_TEXT[point.when.is]} ${dbgShort(String(point.when.value))}`,
        point.every > 1 && `every ${point.every} times`,
        point.log && "logs only",
        point.count > 0 && `${point.count}×`,
    ].filter(Boolean).join(" · ");
}

function dbgNodeLink(panel, canvas, view, path, name) {
    const node = view.root.resolvePath(path);
    const text = node ? String(node.getTitle?.() || node.title || node.type) : name ?? path;
    const link = toolButton(panel, text || path, node ? `Show node ${path}` : `Node ${path} is not in the document now`, () => { goToNode(canvas, path); }, "lg-link-btn lg-tool-name");
    link.disabled = !node;
    return link;
}

function dbgValueRows(panel, view, call) {
    const watched = new Set(view.debug.listWatches().map(({ path, side, slot }) => `${side} ${slot} ${path}`));
    const list = (title, side, values) => {
        for (const value of values ?? []) {
            const text = toolElement(panel, "span", "lg-tool-text lg-debug-value", value.text === "" ? "(empty text)" : value.text);
            text.title = value.text;
            const row = addToolRow(panel, "lg-debug-row", `${title} ${value.name} ${value.text}`,
                toolElement(panel, "span", "lg-chip", title), toolElement(panel, "span", "lg-debug-name", value.name || "(no name)"), text);
            if (!side || !value.name) continue;
            const on = watched.has(`${side} ${value.name} ${call.path}`);
            row.append(toolButton(panel, on ? "Unwatch" : "Watch", on ? "Stop keeping the values of this slot" : "Keep the last values of this slot", () => {
                if (on) view.debug.removeWatch(call.path, side, value.name);
                else view.debug.addWatch(call.path, side, value.name);
            }));
        }
    };
    const hit = view.debug.moment.hits.find((one) => one.order === call.order);
    const values = call.values ?? hit;
    list("in", "input", values?.inputs);
    if (values?.param && values.param.text !== "undefined") list("event", null, [{ name: call.action ?? "value", ...values.param }]);
    list("out", "output", values?.outputs);
    // the property behind an input is what the input falls back to, not what the node was given
    const inputs = new Set(hit?.inputs.map((value) => value.name));
    list("property", null, hit?.properties.filter((value) => !inputs.has(value.name)));
    if (!values) panel.addNote(`The values of this call were not recorded (setting ${DBG_VALUES}).`, "lg-note lg-muted");
    if (call.error) panel.addNote(`Error: ${call.error.message ?? call.error}`, "lg-note");
}

const dbgCallText = (call) => (call.kind === "dropped" ? `refused: ${call.reason ?? ""}` : call.kind === "action" ? `event ${call.action ?? ""}`.trim() : "run");

function dbgPointEditor(panel, view, point) {
    const node = view.root.resolvePath(point.path), { debug } = view;
    const change = (options) => { debug.addBreakpoint(point.path, options); };
    const add = (row) => { panel.addRow(row).dataset.partOf = point.path; };
    const when = point.when ?? { input: "", is: "equals", value: "" };
    const inputs = (node?.inputs ?? []).filter((slot) => slot?.name && !LiteGraph.ExecutionEngine.isEventType(slot.type)).map((slot) => slot.name);
    if (when.input && !inputs.includes(when.input)) inputs.push(when.input);
    add({
        name: "debug_every", label: "Stop every … times", value: point.every, defaultValue: 1,
        info: { type: "number", min: 1, step: 1, precision: 0, tooltip: "1 stops each time the node runs, 10 every tenth time" },
        commit: (value) => change({ every: Math.max(1, Math.round(value)) }),
    });
    add({
        name: "debug_input", label: "Only if input", value: when.input, defaultValue: "",
        info: { type: "enum", values: { "(always)": "", ...Object.fromEntries(inputs.map((name) => [name, name])) }, tooltip: "Look at the value of this input before stopping" },
        commit: (input) => change({ when: input ? { ...when, input } : null }),
    });
    if (point.when) {
        add({
            name: "debug_is", label: "Compare", value: when.is,
            info: { type: "enum", values: { equals: "equals", "differs from": "differs", "is above": "above", "is below": "below" }, tooltip: "Above and below compare as numbers" },
            commit: (is) => change({ when: { ...when, is } }),
        });
        add({
            name: "debug_value", label: "With", value: String(when.value ?? ""), info: { type: "string", tooltip: "The value to compare with, as text" },
            commit: (value) => change({ when: { ...when, value } }),
        });
    }
    add({
        name: "debug_log", label: "Log only", value: point.log, defaultValue: false,
        info: { type: "boolean", tooltip: "Keep the values under Logged and do not stop" },
        commit: (log) => change({ log }),
    });
}

/** the stop and its controls, above what the Trace panel shows itself */
function renderDebugFirst(panel, canvas) {
    const view = dbgViewOf(canvas.graph);
    if (!view) return;
    const { debug } = view, { moment } = debug;
    const points = debug.listBreakpoints();
    if (!moment && !points.length && !debug.listWatches().length && !debug.paused) return;
    const line = toolElement(panel, "div", "lg-tool-line lg-debug-head");
    const go = (text, title, run) => { const button = toolButton(panel, text, title, run); line.append(button); return button; };
    const where = moment?.hit ? `at ${moment.hit.title}` : moment?.reason === "step" ? "after a step" : "";
    line.append(toolElement(panel, "span", "lg-tool-name lg-debug-state", moment ? `${moment.paused ? "Paused" : "Stopped here"} ${where}`.trim()
        : dbgSetting(DBG_ENABLED) ? "Waiting for a breakpoint" : "Breakpoints are off"));
    if (moment?.paused) {
        go("Continue", "Run the waiting events and go on", () => debug.resume());
        go("Step", debug.held.length ? "Run the event that waits longest, then pause again" : "Run one step of the graph, then pause again", () => debug.step());
        if (moment.graph === view.root) go("Stop graph", "Stop the graph", () => { moment.graph.stop(); });
    } else if (moment) go("Close", "Forget this stop", () => debug.resume());
    else if (dbgSetting(DBG_ENABLED)) go("Pause", "Pause as soon as something runs", () => debug.pause());
    panel._target.append(line);
    if (moment && !moment.paused) panel.addNote("The graph was not running, so there is nothing to continue. What ran is below.", "lg-note lg-muted");
    else if (moment?.hit) panel.addNote("The event or step this node ran in has finished. The values are those of that moment.", "lg-note lg-muted");
    const waiting = debug.held;
    if (waiting.length || debug.lost) {
        panel.addNote([
            waiting.length && `${waiting.length} event${waiting.length === 1 ? "" : "s"} waiting, next for ${waiting[0].title}.`,
            debug.lost && `${debug.lost} refused (setting ${DBG_HELD} or ${DBG_EVENTS}).`,
        ].filter(Boolean).join(" "), "lg-note");
    }

    const call = dbgCallAt(view);
    if (moment?.calls.length) {
        panel.addSection("Values", { id: "debug-values" });
        const walk = toolElement(panel, "div", "lg-tool-line");
        const back = toolButton(panel, "◀", "The call before", () => dbgWalk(view, canvas, view.at - 1));
        const next = toolButton(panel, "▶", "The call after", () => dbgWalk(view, canvas, view.at + 1));
        back.disabled = view.at <= 0;
        next.disabled = view.at >= moment.calls.length - 1;
        walk.append(back, next, toolElement(panel, "span", "lg-muted", `${view.at + 1} of ${moment.calls.length}`),
            dbgNodeLink(panel, canvas, view, call.path, call.title), toolElement(panel, "span", "lg-tool-text", dbgCallText(call)));
        panel._target.append(walk);
        dbgValueRows(panel, view, call);

        panel.addSection("What ran", { id: "debug-calls", collapsed: true });
        const most = dbgSetting("LiteGraph.Trace.Rows"), from = Math.max(0, Math.min(view.at - (most >> 1), moment.calls.length - most));
        moment.calls.slice(from, from + most).forEach((one, index) => {
            const at = from + index;
            const name = toolButton(panel, one.title, `Show the values of this call of node ${one.path}`, () => dbgWalk(view, canvas, at), "lg-link-btn lg-tool-name");
            const row = addToolRow(panel, `lg-trace-call${at === view.at ? " lg-debug-current" : ""}`, `${one.title} ${one.type} ${one.path}`,
                toolElement(panel, "span", "lg-muted", `${at + 1}`), name, toolElement(panel, "span", "lg-tool-text", dbgCallText(one)));
            row.style.setProperty("--lg-depth", String(Math.min(12, Math.max(0, (one.depth ?? 1) - 1))));
        });
        if (moment.calls.length > most) panel.addNote(`${moment.calls.length - most} more calls not shown; ◀ and ▶ reach them.`, "lg-note lg-muted");
    }

    if (points.length) {
        panel.addSection("Breakpoints", { id: "debug-breakpoints" });
        for (const point of points) {
            const toggle = toolElement(panel, "input");
            toggle.type = "checkbox";
            toggle.checked = point.enabled;
            toggle.title = "Stop here";
            toggle.addEventListener("change", () => { toggle.blur(); debug.addBreakpoint(point.path, { enabled: toggle.checked }); });
            const missing = !view.root.resolvePath(point.path);
            addToolRow(panel, "lg-debug-row", `breakpoint ${point.path}`, toggle, dbgNodeLink(panel, canvas, view, point.path),
                toolElement(panel, "span", "lg-tool-text", missing ? "not in the document now" : dbgPointText(point)),
                toolButton(panel, view.editing === point.path ? "Done" : "Edit", "When to stop", () => { view.editing = view.editing === point.path ? null : point.path; panel.refresh(); }),
                toolButton(panel, "✕", "Remove the breakpoint", () => { debug.removeBreakpoint(point.path); }, "lg-icon-btn"));
            if (view.editing === point.path) dbgPointEditor(panel, view, point);
        }
    }

    const watches = debug.listWatches();
    if (watches.length) {
        panel.addSection("Watches", { id: "debug-watches" });
        for (const { path, side, slot, values } of watches) {
            const last = values.at(-1);
            const text = toolElement(panel, "span", "lg-tool-text lg-debug-value", last ? last.text || "(empty text)" : "no value yet");
            text.title = values.map((value) => (value.count > 1 ? `${value.text}  (${value.count}×)` : value.text)).join("\n");
            addToolRow(panel, "lg-debug-row", `watch ${slot} ${path}`, toolElement(panel, "span", "lg-chip", side === "input" ? "in" : "out"),
                dbgNodeLink(panel, canvas, view, path), toolElement(panel, "span", "lg-debug-name", slot), text,
                toolButton(panel, "✕", "Remove the watch", () => { debug.removeWatch(path, side, slot); }, "lg-icon-btn"));
        }
    }

    const logged = debug.hits.filter((hit) => hit.log);
    if (logged.length) {
        panel.addSection("Logged", { id: "debug-log" });
        for (const hit of logged.slice(-dbgSetting("LiteGraph.Trace.Rows")).reverse()) {
            const line = (values) => (values ?? []).map((value) => `${value.name}: ${dbgBrief(value)}`).join(", ");
            const text = [line(hit.inputs), line(hit.outputs)].filter(Boolean).join(" → ");
            addToolRow(panel, "lg-debug-row", `log ${hit.title} ${text}`, toolElement(panel, "span", "lg-muted", `${hit.count}`),
                dbgNodeLink(panel, canvas, view, hit.path, hit.title), toolElement(panel, "span", "lg-tool-text lg-debug-value", text || "no values"));
        }
    }
    panel.addSection("Recorded", { id: "trace-recorded" });
}

// commands

const dbgTargets = (ctx) => (ctx.node ? [ctx.node] : ctx.selectedNodes ?? []).filter((node) => node?.graph && typeof node.getPath === "function");
const dbgPaused = (ctx) => !!documentDebugger(documentOf(ctx), { create: false })?.paused;
const dbgAllSet = (ctx) => {
    const debug = documentDebugger(documentOf(ctx), { create: false });
    return !!debug && dbgTargets(ctx).every((node) => debug.getBreakpoint(node));
};
const dbgSlotOf = (ctx) => {
    const slot = ctx.slot?.input ?? ctx.slot?.output;
    return ctx.node && slot?.name && !LiteGraph.ExecutionEngine.isEventType(slot.type) ? { side: ctx.slot.input ? "input" : "output", name: slot.name } : null;
};
const dbgIsWatched = (ctx) => {
    const slot = dbgSlotOf(ctx), debug = documentDebugger(documentOf(ctx), { create: false });
    return !!slot && !!debug?.listWatches().some((watch) => watch.path === ctx.node.getPath() && watch.side === slot.side && watch.slot === slot.name);
};

const debugCommands = [
    {
        id: "litegraph.debug.toggleBreakpoint",
        label: (ctx) => (dbgTargets(ctx).length && dbgAllSet(ctx) ? "Remove breakpoint" : "Add breakpoint"),
        category: "debug",
        when: (ctx) => dbgTargets(ctx).length > 0,
        run(ctx) {
            const nodes = dbgTargets(ctx), remove = dbgAllSet(ctx), debug = documentDebugger(documentOf(ctx));
            for (const node of nodes) remove ? debug.removeBreakpoint(node) : debug.addBreakpoint(node);
            return true;
        },
    },
    {
        id: "litegraph.debug.editBreakpoint",
        label: "Edit breakpoint…",
        category: "debug",
        when: (ctx) => !!ctx.canvas && dbgTargets(ctx).length === 1,
        run(ctx) {
            const [node] = dbgTargets(ctx), view = dbgViewOf(documentOf(ctx), true);
            if (!view.debug.getBreakpoint(node)) view.debug.addBreakpoint(node);
            view.editing = node.getPath();
            return !!showTracePanel(ctx.canvas);
        },
    },
    {
        id: "litegraph.debug.watch",
        label: (ctx) => (dbgIsWatched(ctx) ? "Stop watching" : "Watch values"),
        category: "debug",
        when: (ctx) => !!dbgSlotOf(ctx),
        run(ctx) {
            const slot = dbgSlotOf(ctx), debug = documentDebugger(documentOf(ctx));
            if (dbgIsWatched(ctx)) return debug.removeWatch(ctx.node, slot.side, slot.name);
            debug.addWatch(ctx.node, slot.side, slot.name);
            if (ctx.canvas) showTracePanel(ctx.canvas);
            return true;
        },
    },
    {
        id: "litegraph.debug.pause", label: "Pause", category: "debug",
        when: (ctx) => !!documentOf(ctx) && !dbgPaused(ctx),
        run: (ctx) => documentDebugger(documentOf(ctx)).pause(),
    },
    {
        id: "litegraph.debug.continue", label: "Continue", category: "debug",
        when: dbgPaused,
        run: (ctx) => documentDebugger(documentOf(ctx)).resume(),
    },
    {
        id: "litegraph.debug.step", label: "Step", category: "debug",
        when: dbgPaused,
        run: (ctx) => documentDebugger(documentOf(ctx)).step(),
    },
    {
        id: "litegraph.debug.toggleBreakpoints",
        label: () => (dbgSetting(DBG_ENABLED) ? "Switch breakpoints off" : "Switch breakpoints on"),
        category: "debug",
        when: () => true,
        run() { LiteGraph.settings.set(DBG_ENABLED, !dbgSetting(DBG_ENABLED)); return true; },
    },
    {
        id: "litegraph.debug.clear", label: "Remove all breakpoints and watches", category: "debug",
        when: (ctx) => dbgHas(documentDebugger(documentOf(ctx), { create: false })?.toJSON()),
        run(ctx) { documentDebugger(documentOf(ctx)).clear(); return true; },
    },
];

export const flowDebuggerExtension = {
    name: "litegraph.flow_debugger",
    label: "Flow Debugger",
    description: "Breakpoints on nodes (F9): the graph pauses after the step or event in which the node ran, and the Trace panel shows what each node was given and gave. Continue, step, conditions and watches. Off: nothing stops, the breakpoints stay stored.",
    toggleable: true,
    settings: [
        { id: DBG_ENABLED, name: "Stop at breakpoints", default: true, onChange: applyDebugOptions,
            tooltip: "Off: the breakpoints stay, nothing stops and nothing is attached to the nodes." },
        { id: DBG_EVENTS, name: "Events while paused", type: "combo", default: "hold", onChange: applyDebugOptions,
            options: [{ value: "hold", text: "Wait for Step or Continue" }, { value: "run", text: "Run at once" }, { value: "drop", text: "Refuse" }],
            tooltip: "What happens to clicks, timers and messages while a breakpoint has paused the graph. Run at once: the graph can change while you look. Refused events are listed in the Trace panel." },
        { id: DBG_HELD, name: "Events that wait", type: "number", default: 1000, min: 1, max: 100000, step: 100, onChange: applyDebugOptions,
            tooltip: "The most events that wait while paused; later ones are refused and counted." },
        { id: DBG_KEEP, name: "Keep breakpoints", type: "combo", default: "computer",
            options: [{ value: "computer", text: "On this computer" }, { value: "document", text: "In the document" }, { value: "session", text: "Until the page closes" }],
            tooltip: "Where breakpoints and watches are kept. On this computer: with your settings, never in the saved file. In the document: saved and shared with the graph. Used from the next change." },
        { id: DBG_VALUES, name: "Record values", type: "combo", default: "all", onChange: applyDebugOptions,
            options: [{ value: "all", text: "Of every node that runs" }, { value: "breakpoints", text: "Only at breakpoints" }],
            tooltip: "Of every node: you can walk through all that ran before a stop. Only at breakpoints: faster in large graphs. Nothing is recorded while the document has no breakpoint or watch." },
        { id: DBG_LENGTH, name: "Length of a recorded value", type: "number", default: 200, min: 10, max: 100000, step: 50, onChange: applyDebugOptions,
            tooltip: "Characters kept of a text or an object. Numbers and booleans are kept whole." },
        { id: DBG_CALLS, name: "Calls kept for a stop", type: "number", default: 1000, min: 10, max: 100000, step: 100, onChange: applyDebugOptions,
            tooltip: "How many of the last calls you can walk through at a stop." },
        { id: DBG_WATCH, name: "Values kept per watch", type: "number", default: 20, min: 1, max: 1000, step: 1, onChange: applyDebugOptions,
            tooltip: "The last different values a watch keeps; its tooltip lists them." },
        { id: DBG_COPIES, name: "Stop the running copy", default: true, onChange: applyDebugOptions,
            tooltip: "Also stop a copy of the document that the application runs, such as a game engine's Play." },
        { id: DBG_FOLLOW, name: "Go to the node at a stop", default: true,
            tooltip: "Move the canvas to the node where the graph stopped, also into a subgraph." },
        { id: DBG_PANEL, name: "Open the Trace panel at a stop", default: true,
            tooltip: "Off: a short message on the canvas says where it stopped." },
        { id: DBG_LABELS, name: "Show values on the canvas at a stop", default: true,
            onChange: () => { for (const view of dbgLive) dbgRedraw(view); },
            tooltip: "Write the values of that moment beside the slots." },
        { id: DBG_COLOR, name: "Breakpoint colour", type: "color", default: "#e5484d",
            onChange: () => { for (const view of dbgLive) dbgRedraw(view); },
            tooltip: "The colour of breakpoint markers, of the node where the graph stopped and of the values beside its slots." },
        { id: DBG_STORED, name: "Breakpoints by document", type: "json", default: () => ({}), hidden: true,
            tooltip: "The breakpoints and watches kept on this computer, by document id." },
    ],
    commands: debugCommands,
    keybindings: [{ combo: "f9", commandId: "litegraph.debug.toggleBreakpoint" }],
    menus: {
        node: (ctx) => [
            null, { command: "litegraph.debug.toggleBreakpoint" },
            ...(dbgTargets(ctx).length === 1 && dbgAllSet(ctx) ? [{ command: "litegraph.debug.editBreakpoint" }] : []),
        ],
        slot: (ctx) => (dbgSlotOf(ctx) ? [{ command: "litegraph.debug.watch" }] : []),
        canvas: (ctx) => (dbgPaused(ctx) ? [{ command: "litegraph.debug.continue" }, { command: "litegraph.debug.step" }] : []),
    },
    setup(ctx) {
        ctx.addDisposer(addToolPanelPart("trace", {
            first: renderDebugFirst,
            version: (canvas) => documentDebugger(canvas.graph, { create: false })?.version,
        }));
        ctx.onCanvas((canvas, scope) => {
            let offConfigured;
            const show = () => {
                const root = documentOf({ canvas });
                offConfigured?.();
                offConfigured = root?.events?.on("configured", () => syncDebugDocument(dbgDocumentOf(root)));
                showDebugDocument(canvas, root);
            };
            scope.onEvent("canvas-graph-changed", show);
            scope.on("onDrawForeground", (_info, c2d) => drawDebugMarkers(canvas, c2d));
            scope.addDisposer(() => {
                offConfigured?.();
                showDebugDocument(canvas, null);
                canvas.setDirty?.(true, false);
            });
            show();
        });
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_flowDebugger(graphcanvas) {
    if (!LiteGraph.extensions?.has(flowDebuggerExtension.name)) LiteGraph.registerExtension(flowDebuggerExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}

registerExtension_flowDebugger();
