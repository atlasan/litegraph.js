import { LiteGraph } from "../litegraph.js";
import { PanelHost } from "../panels.js";

/**
 * What the panels of the bundled extensions share. A canvas shows one tool panel at a time, in the
 * place of Details and Options. Opening a subgraph or another document keeps it open: it draws again
 * for what the canvas shows then.
 */

/** panel id -> what other extensions add to it */
const toolPanelParts = new Map();

/**
 * Adds to a tool panel of another extension.
 * @param {string} id the panel
 * @param {{first?: (panel: object, canvas: object) => void, last?: (panel: object, canvas: object) => void,
 *   version?: (canvas: object) => *}} part `first` and `last` draw above and below the panel's own
 *   content; `version` is watched like the panel's own
 * @returns {() => void} removes it
 */
export function addToolPanelPart(id, part) {
    if (!toolPanelParts.has(id)) toolPanelParts.set(id, new Set());
    toolPanelParts.get(id).add(part);
    return () => toolPanelParts.get(id).delete(part);
}

/**
 * Opens a tool panel, or closes it when it is the open one and `toggle` is set.
 * @param {object} canvas
 * @param {{id: string, title: string, toggle?: boolean, toolbar?: object, every?: number,
 *   version?: () => *, setup?: (panel: object) => void, render: (panel: object) => void}} def
 *   `render` fills the panel; panel.refresh() runs it again, never while a field is being edited.
 *   With `every` (ms) it also runs when `version()` gave another value since the last time.
 * @returns {object|null} the panel; null without a DOM or when it was closed
 */
export function openToolPanel(canvas, def) {
    const host = canvas?.canvas?.parentNode;
    if (!host || typeof canvas.createPanel !== "function") return null;
    const same = canvas.tool_panel?.panel_id === def.id ? canvas.tool_panel : null;
    if (same) {
        if (def.toggle) same.close();
        else same.refresh();
        return def.toggle ? null : same;
    }
    canvas.closePanels();
    const panel = canvas.createPanel(def.title, {
        closable: true, id: def.id, window: canvas.getCanvasWindow?.(),
        onClose() { if (canvas.tool_panel === panel) canvas.tool_panel = null; },
    });
    canvas.tool_panel = panel;
    panel.id = `${def.id}-panel`;
    panel.classList.add("settings", "lg-tool-panel");
    if (def.toolbar) panel.addToolbar(def.toolbar);
    const doc = panel.ownerDocument;
    const editing = () => panel.contains(doc.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(doc.activeElement.tagName) && doc.activeElement !== panel.search_input;
    const parts = () => [...(toolPanelParts.get(def.id) ?? [])];
    const version = () => [def.version?.(), ...parts().map((part) => part.version?.(canvas))].join(" ");
    let drawn;
    panel.refresh = () => {
        const scroll = panel.content.scrollTop;
        panel.clear();
        panel.footer.replaceChildren();
        // what comes before the first section goes here, above it
        panel._target = toolElement(panel, "div", "lg-tool-head");
        panel.content.insertBefore(panel._target, panel.empty_element);
        for (const part of parts()) part.first?.(panel, canvas);
        def.render(panel);
        for (const part of parts()) part.last?.(panel, canvas);
        panel.applyFilter();
        panel.content.scrollTop = scroll;
        drawn = version();
    };
    let queued = false;
    /** refresh() once after this turn, and only when nobody is typing in the panel */
    panel.refreshSoon = () => {
        if (queued) return;
        queued = true;
        queueMicrotask(() => {
            queued = false;
            if (canvas.tool_panel === panel && !editing()) panel.refresh();
        });
    };
    def.setup?.(panel);
    panel.refresh();
    if (def.every) {
        // a redraw between press and release would swallow the click
        let pressed = false;
        const press = (event) => { pressed = event.type === "pointerdown"; };
        for (const type of ["pointerdown", "pointerup", "pointercancel"]) doc.addEventListener(type, press, true);
        const timer = setInterval(() => { if (!pressed && version() !== drawn && !editing()) panel.refresh(); }, def.every);
        panel.addDisposer(() => {
            clearInterval(timer);
            for (const type of ["pointerdown", "pointerup", "pointercancel"]) doc.removeEventListener(type, press, true);
        });
    }
    panel.addDisposer(canvas.events?.on("canvas-graph-changed", panel.refreshSoon));
    panel.addDisposer(canvas.events?.on("disposed", () => panel.close()));
    PanelHost.place(panel, host);
    return panel;
}

/** Closes a tool panel if it is the open one, e.g. when its extension is switched off. */
export function closeToolPanel(canvas, id) {
    if (canvas?.tool_panel?.panel_id === id) canvas.tool_panel.close();
}

/** An element with a class and text. */
export function toolElement(panel, tag, className, text) {
    const el = panel.ownerDocument.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

/** A button that runs `run`. */
export function toolButton(panel, text, title, run, className = "lg-btn") {
    const button = toolElement(panel, "button", className, text);
    button.type = "button";
    if (title) button.title = title;
    button.addEventListener("click", run);
    return button;
}

/** A row that sets a combo setting and draws the panel again. */
export function addToolSetting(panel, id, label) {
    const def = LiteGraph.settings.getDefinition(id);
    return panel.addRow({
        name: id, label, value: LiteGraph.settings.get(id),
        info: { type: "enum", tooltip: def.tooltip, values: Object.fromEntries(def.options.map(({ text, value }) => [text, value])) },
        commit(value) {
            LiteGraph.settings.set(id, value);
            setTimeout(() => { if (panel.isConnected) panel.refresh(); }, 0);
        },
    });
}

/** Adds a row of your own elements to the open section; `search` is the text the search field finds. */
export function addToolRow(panel, className, search, ...children) {
    const row = toolElement(panel, "div", `property lg-row ${className}`);
    row.dataset.order = String(panel._row_counter++);
    row.dataset.search = String(search).toLowerCase();
    row.setValue = () => {};
    row.append(...children);
    panel._target.append(row);
    panel._rows.push(row);
    return row;
}

/**
 * Shows a node on the canvas wherever it is in the document: leaves or opens subgraphs as needed,
 * selects it and brings it into view.
 * @param {object} canvas
 * @param {object|string} target a node, or its path (LGraphNode.getPath)
 * @param {{still?: boolean}} [options] `still`: leave the view as it is when the node is in sight
 * @returns {boolean} false when the document no longer has it
 */
export function goToNode(canvas, target, { still = false } = {}) {
    const root = canvas?.graph?.rootGraph;
    if (!root) return false;
    const path = typeof target === "string" ? target : target?.getPath?.();
    const node = root.resolvePath(path);
    if (!node) return false;
    // the graphs from the root to the node's own
    const steps = String(path).split(":").filter(Boolean);
    const graphs = [root];
    for (let i = 1; i < steps.length; i++) graphs.push(root.resolvePath(steps.slice(0, i).join(":"))?.subgraph);
    if (graphs.some((graph) => !graph)) return false;
    const shown = [...(canvas._graph_stack ?? []), canvas.graph];
    let same = 0;
    while (same < graphs.length && shown[same] === graphs[same]) same++;
    if (same === 0) canvas.setGraph(root); // the canvas was set to an inner graph directly
    else canvas.closeSubgraphTo(same - 1);
    for (const graph of graphs.slice(Math.max(1, same))) canvas.openSubgraph(graph);
    canvas.selectNodes([node]);
    const area = freeCanvasArea(canvas);
    if (!still || !isInArea(canvas, node, area)) canvas.revealNodes([node], { area });
    return true;
}

/** the part of the canvas the open tool panel leaves free, [x, y, width, height]; null for all of it */
function freeCanvasArea(canvas) {
    const panel = canvas.tool_panel?.getBoundingClientRect?.(), view = canvas.canvas?.getBoundingClientRect?.();
    if (!panel?.width || !view?.width || canvas.viewport) return null;
    const before = panel.left - view.left, after = view.right - panel.right;
    // too narrow beside the panel: the whole canvas, as without one
    if (Math.max(before, after) < 200 || panel.bottom <= view.top || panel.top >= view.bottom) return null;
    return before > after ? [0, 0, before, view.height] : [view.width - after, 0, after, view.height];
}

function isInArea(canvas, node, area) {
    const [x, y, width, height] = area ?? [0, 0, canvas.cssWidth, canvas.cssHeight], { scale, offset } = canvas.ds;
    const [left, top, w, h] = node.getBounding();
    const from = [(left + offset[0]) * scale, (top + offset[1]) * scale];
    return scale >= 0.5 && from[0] >= x && from[1] >= y && from[0] + w * scale <= x + width && from[1] + h * scale <= y + height;
}

/** The root graph of what a command or canvas shows. */
export const documentOf = (ctx) => ctx?.graph?.rootGraph ?? ctx?.graph ?? ctx?.canvas?.graph?.rootGraph ?? null;

/** Copies text to the clipboard when the page may, and says so on the canvas. */
export function copyToolText(canvas, text, what) {
    const clipboard = canvas?.getCanvasWindow?.()?.navigator?.clipboard;
    if (!clipboard?.writeText) return false;
    clipboard.writeText(text).then(
        () => canvas.showExecutionNotice(`${what} copied`, 2000),
        () => canvas.showExecutionNotice(`${what} not copied: the browser refused the clipboard`, 4000));
    return true;
}

/** Asks for a name on the canvas; blank input does nothing. */
export function askToolName(canvas, title, value, event, use) {
    canvas.prompt(title, value, (text) => {
        const name = String(text ?? "").trim();
        if (name) use(name);
    }, event, { type: "string", multiline: false, singleWord: false });
}
